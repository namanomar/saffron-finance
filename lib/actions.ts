"use server";
/** Every action re-checks the session and rebuilds the state; the browser is never trusted. */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { OpenAIError } from "./openai";
import { readInvoiceScan, type Scan } from "./scan";
import { checkProposal, runAgent, type ChatTurn, type Proposal } from "./agent";
import { endSession, openAccess, requireRole, roleForPassword, startSession } from "./auth";
import { parseDate } from "./dates";
import { addDecision, addDoc, deleteDoc, getSettings, saveSettings } from "./db";
import { importFiles, loadState, snapshot } from "./service";
import type { BranchInvoice, Role } from "./types";

export type FormState = { error?: string; ok?: string; report?: { name: string; ok: boolean; message: string }[] };

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const done = () => revalidatePath("/", "layout");

export async function login(_: FormState, f: FormData): Promise<FormState> {
  const role = roleForPassword(str(f, "password"));
  if (!role) {
    await new Promise((r) => setTimeout(r, 800));
    return { error: "Wrong password" };
  }
  await startSession(role);
  redirect("/import");
}

/** Open mode only: act as the other person without a password. */
export async function switchRole() {
  if (!openAccess) return;
  await startSession((await requireRole()) === "releaser" ? "preparer" : "releaser");
  done();
}

export async function logout() {
  await endSession();
  redirect("/login");
}

export async function upload(_: FormState, f: FormData): Promise<FormState> {
  const role = await requireRole();
  const files = f.getAll("files").filter((x): x is File => x instanceof File && x.size > 0);
  if (!files.length) return { error: "Choose at least one file" };
  const report = await importFiles(files, role);
  done();
  return { report };
}

export async function addBranchInvoice(_: FormState, f: FormData): Promise<FormState> {
  const role = await requireRole();
  try {
    const inv: BranchInvoice = {
      no: str(f, "no").toUpperCase(), date: parseDate(str(f, "date")), name: str(f, "name"), gstin: str(f, "gstin").toUpperCase(),
      taxable: Number(str(f, "taxable")), tax: Number(str(f, "tax")), printed: Number(str(f, "printed")),
    };
    if (!inv.no || !inv.name || !inv.gstin || !(inv.taxable > 0) || !(inv.tax >= 0) || !(inv.printed > 0))
      return { error: "Fill in every field with valid amounts" };
    await addDoc("branch_invoice", `${inv.no} (typed)`, [inv], role);
    await snapshot(`invoice typed by ${role}`);
    done();
    return { ok: `${inv.no} added` };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Could not save" };
  }
}

export async function readScan(f: FormData): Promise<{ values?: Scan; error?: string; warning?: string }> {
  await requireRole();
  const file = f.get("scan");
  if (!(file instanceof File) || !/\.pdf$/i.test(file.name) || !file.size || file.size > 4_000_000) return { error: "Choose one PDF under 4 MB" };
  if (!process.env.OPENAI_API_KEY) return { error: "No OPENAI_API_KEY in app/.env.local" };
  try {
    const values = await readInvoiceScan(file.name, new Uint8Array(await file.arrayBuffer()));
    const known = (await loadState()).docs.some((d) => d.kind === "customer_master" && (d.rows as Record<string, string>[]).some((c) => c["GSTIN"] === values.gstin.toUpperCase()));
    return { values, warning: known ? undefined : "This GSTIN is not in the customer master. Check it against the scan." };
  } catch (e) {
    console.error("scan:", e instanceof Error ? e.message : e);
    return { error: "Could not read the scan. Type the values by hand." };
  }
}

export async function removeDocument(f: FormData) {
  await requireRole();
  await deleteDoc(Number(str(f, "id")));
  done();
}

export async function updateSettings(f: FormData) {
  const role = await requireRole();
  if (role !== "releaser") return;
  const list = (k: string) => str(f, k).split(/[\s,]+/).filter(Boolean);
  const old = await getSettings();
  await saveSettings({
    ...old,
    asOf: str(f, "asOf") || old.asOf,
    today: str(f, "today"),
    holdAfterDays: Number(str(f, "holdAfterDays")) || old.holdAfterDays,
    salaryFloor: Number(str(f, "salaryFloor")) || old.salaryFloor,
    msme: list("msme").map((s) => s.toUpperCase()),
    holidays: list("holidays"),
  });
  await addDecision("settings", "changed", JSON.stringify(Object.fromEntries(f)).slice(0, 500), role);
  done();
}

/**
 * Single entry point for approvals. Rules:
 *  preparer prepares payments; releaser releases them, approves credit notes, verifies bank details, overrides holds.
 */
export async function decide(_: FormState, f: FormData): Promise<FormState> {
  try {
    await applyDecision(f);
    return {};
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e) throw e; // Next redirects
    return { error: e instanceof Error ? e.message : "Could not save" };
  }
}

async function applyDecision(f: FormData) {
  const role = await requireRole();
  const key = str(f, "key"), action = str(f, "action"), note = str(f, "note").slice(0, 300);
  const { result } = await loadState();
  const need = (r: Role) => { if (role !== r) throw new Error(`Only the ${r} can do this`); };
  const kind = key.split(":")[0];

  if (kind === "receipt") {
    if (!["accept", "reject", "undo"].includes(action)) throw new Error("Unknown action");
    if (result.receipts.find((r) => r.key === key)?.posted) throw new Error("Already posted to Tally");
  } else if (kind === "posted") {
    if (action !== "posted" && action !== "undo") throw new Error("Unknown action");
  } else if (kind === "intally") {
    if (action !== "confirm" && action !== "undo") throw new Error("Unknown action");
  } else if (kind === "cn") {
    need("releaser");
  } else if (kind === "hold") {
    need("releaser");
    if (action !== "undo" && !note) throw new Error("Give a reason for the override");
  } else if (kind === "bank") {
    need("releaser");
    const risk = result.bills.find((b) => b.bankRisk?.vendorKey === key)?.bankRisk;
    if (!risk) throw new Error("Nothing to verify");
    if (action !== "undo") {
      const last4 = note.slice(0, 4);
      if (!/^\d{4} .{5,}/.test(note)) throw new Error("Enter the 4 digits, then who you called and on which saved number");
      if (risk.suspect && last4 === risk.newLast4) throw new Error("That is the suspect account. It cannot be approved here.");
      if (risk.oldLast4 && last4 !== risk.oldLast4 && last4 !== risk.newLast4) throw new Error("Digits match neither account on record");
    }
  } else if (kind === "prepare" || kind === "release") {
    const bill = result.bills.find((b) => `${kind}:${b.key}` === key);
    if (!bill || !bill.pay) throw new Error("This bill cannot be paid");
    need(kind === "prepare" ? "preparer" : "releaser");
    if (action !== "undo" && kind === "release") {
      if (bill.stage !== "prepared") throw new Error("It must be prepared first");
      if (bill.bankRisk && !bill.bankRisk.verified) throw new Error("Verify the vendor's bank account first");
      if (bill.noPO && !note) throw new Error("No PO: record the delivery proof you checked");
    }
  } else throw new Error("Unknown decision");

  await addDecision(key, action, note, role);
  done();
}

export async function markPosted() {
  const role = await requireRole();
  const { result } = await loadState();
  for (const r of result.receipts)
    if (!r.posted && !r.blocked.length && (r.status === "AUTO" || r.status === "ACCEPTED"))
      await addDecision("posted:" + r.key, "posted", "", role);
  done();
}

export async function rerun() {
  const role = await requireRole();
  await snapshot(`manual run by ${role}`);
  done();
}

export async function askAssistant(history: ChatTurn[]): Promise<{ text: string; proposals: Proposal[] }> {
  const role = await requireRole();
  const say = (text: string) => ({ text, proposals: [] });
  if (!process.env.OPENAI_API_KEY) return say("No API key yet. Put OPENAI_API_KEY=your-key in app/.env.local and restart the app.");
  const turns = history.slice(-12).map((t): ChatTurn => ({ role: t.role === "assistant" ? "assistant" : "user", text: String(t.text).slice(0, 4000) }));
  while (turns.length && turns[0].role !== "user") turns.shift();
  if (!turns.length) return say("Type a message first.");
  try {
    return await runAgent(turns, role);
  } catch (e) {
    console.error("assistant:", e instanceof Error ? e.message : e);
    if (e instanceof OpenAIError) {
      if (e.status === 401) return say("The API key was rejected. Check app/.env.local.");
      if (e.status === 429) return say("OpenAI limit or credit reached. Try later or check billing.");
      return say(`OpenAI error ${e.status}. See the server log.`);
    }
    return say("The assistant failed. See the server log.");
  }
}

/** Runs what the user confirmed. Each item is re-checked against the current state and the role rules. */
export async function confirmProposals(items: { key: string; action: string }[]): Promise<string> {
  const role = await requireRole();
  let saved = 0;
  const failed: string[] = [];
  for (const item of items.slice(0, 100)) {
    try {
      const { result } = await loadState();
      const checked = checkProposal(result, role, String(item.key), String(item.action));
      if (typeof checked === "string") throw new Error(checked);
      const f = new FormData();
      f.set("key", checked.key);
      f.set("action", checked.action);
      f.set("note", "confirmed from AI assistant");
      await applyDecision(f);
      saved++;
    } catch (e) {
      failed.push(e instanceof Error ? e.message : "Could not save");
    }
  }
  return `Saved ${saved} action(s).${failed.length ? ` Not saved: ${failed.join("; ")}` : ""}`;
}
