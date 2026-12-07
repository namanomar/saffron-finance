import { addDoc, addRun, getDecisions, getDocs, getSettings } from "./db";
import { run } from "./engine";
import { parseFile } from "./parse";

export async function loadState() {
  const [docs, settings, decisions] = await Promise.all([getDocs(), getSettings(), getDecisions()]);
  return { docs, settings, decisions, result: run(docs, settings, decisions) };
}

/** Recompute and keep a snapshot, so there is a history of what the numbers were. */
export async function snapshot(trigger: string) {
  const { result: r } = await loadState();
  const count = (s: string) => r.receipts.filter((x) => x.status === s).length;
  const summary = {
    receipts: r.receipts.length, auto: count("AUTO"), review: count("REVIEW"), exceptions: count("EXCEPTION"),
    openReceivables: r.totals.gross, overdue: r.totals.overdue,
    toPayNow: r.bills.filter((b) => b.decision === "PAY_NOW").reduce((a, b) => a + b.pay, 0), issues: r.issues.length,
  };
  await addRun(trigger, summary);
  return summary;
}

/** One bad file never blocks the others. */
export async function importFiles(files: File[], by: string) {
  const report: { name: string; ok: boolean; message: string }[] = [];
  for (const f of files) {
    try {
      if (f.size > 4_000_000) throw new Error("Larger than 4 MB");
      const { kind, rows } = await parseFile(f.name, new Uint8Array(await f.arrayBuffer()));
      await addDoc(kind, f.name, rows, by);
      report.push({ name: f.name, ok: true, message: `${kind.replace(/_/g, " ")}: ${rows.length} row(s)` });
    } catch (e) {
      report.push({ name: f.name, ok: false, message: e instanceof Error ? e.message : "Could not read file" });
    }
  }
  if (report.some((r) => r.ok)) await snapshot(`import by ${by}`);
  return report;
}
