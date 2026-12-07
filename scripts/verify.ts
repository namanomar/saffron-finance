/**
 * Runs the real parsers and engine on a data folder and checks the figures.
 * Usage: npm run verify -- <data_dir>   (expectations are for the November 2026 files)
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_SETTINGS } from "../lib/db";
import { run } from "../lib/engine";
import { tallyXml } from "../lib/exports";
import { parseFile } from "../lib/parse";
import type { Decision, Doc } from "../lib/types";

const dir = process.argv[2] ?? "../data";
const demo = process.argv[3] ?? "demo-files";
const docs: Doc[] = [];
const add = (name: string, kind: Doc["kind"], rows: unknown[]) =>
  docs.push({ id: docs.length + 1, kind, name, rows, uploadedBy: "test", uploadedAt: "" });

const files = [
  ...readdirSync(dir).filter((f) => /\.(csv|pdf)$/.test(f)).map((f) => join(dir, f)),
  ...readdirSync(join(dir, "nagpur_branch_invoices")).map((f) => join(dir, "nagpur_branch_invoices", f)),
  ...readdirSync(demo).filter((f) => f.endsWith(".csv")).map((f) => join(demo, f)),
];
for (const path of files) {
  const name = path.split(/[\\/]/).at(-1)!;
  try {
    const p = await parseFile(name, new Uint8Array(readFileSync(path)));
    add(name, p.kind, p.rows);
    console.log("read", name, "->", p.kind, p.rows.length);
  } catch (e) {
    console.log("skip", name, "->", (e as Error).message);
  }
}
// the scanned invoice is typed by hand in the app
add("NGP-0091 (typed)", "branch_invoice", [{ no: "NGP-0091", date: "2026-11-16", name: "Patil & Sons", gstin: "27AAEFP6619M1ZR", taxable: 28000, tax: 3360, printed: 31360 }]);

const settings = { ...DEFAULT_SETTINGS, today: "2026-12-07", msme: ["V01", "V02"] };
const approve: Decision = { key: "cn:CN-0042:105000", action: "approve", note: "", actor: "releaser", role: "releaser", at: "2026-12-07T00:00:00Z" };
const r = run(docs, settings, [approve]);

let failed = 0;
const check = (label: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(ok ? "PASS" : "FAIL", label, ok ? "" : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
};
const n = (s: string) => r.receipts.filter((x) => x.status === s).length;
check("receipts", r.receipts.length, 23);
check("auto/review/exception/bounced", [n("AUTO"), n("REVIEW"), n("EXCEPTION"), n("BOUNCED")], [14, 7, 1, 1]);
check("open receivables", [r.totals.gross, r.totals.net, r.totals.overdue], [1251390, 1177890, 420630]);
const holds = (a: string) => r.holds.filter((h) => h.action === a).map((h) => h.customer.split(" ")[0]).sort();
check("stop", holds("STOP"), ["Metro", "Shree", "Vidarbha"]);
check("hold", holds("HOLD"), ["Wardha"]);
check("chase", holds("CHASE"), ["Ganesh", "Nandi"]);
check("to pay", r.bills.filter((b) => b.pay).map((b) => [b.bill, b.pay, b.payOn]), [
  ["B-506", 164000, "2026-12-07"], ["B-508", 42500, "2026-12-07"], ["B-511", 318000, "2026-12-07"],
  ["B-513", 69000, "2026-12-07"], ["B-514", 98000, "2026-12-18"], ["B-515", 240000, "2026-12-24"]]);
check("blocked", r.bills.filter((b) => !b.pay).map((b) => [b.bill, b.decision]), [
  ["B-503", "PAID"], ["B-509", "DUPLICATE"], ["B-510", "UNAPPROVED"], ["B-512", "PAID"]]);
check("Sharma flagged", r.bills.find((b) => b.bill === "B-506")?.bankRisk?.suspect, true);
check("cash after 24 Dec", r.cash.projection.at(-1)?.balance, 929250.55);
check("DSO", [Math.round(r.dso.month), Math.round(r.dso.onTerms)], [32, 47]);
check("unapproved CN stays out", run(docs, settings, []).pendingCreditNotes.map((c) => c.no), ["CN-0042"]);
check("tally xml has every auto receipt", (tallyXml(r.receipts.filter((x) => x.status === "AUTO")).match(/<VOUCHER /g) ?? []).length, 14);
console.log(r.issues.join("\n"));
process.exit(failed ? 1 : 0);
