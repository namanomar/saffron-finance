import { Empty, Section, Table } from "@/components/ui";
import { updateSettings } from "@/lib/actions";
import { requireRole } from "@/lib/auth";
import { inr } from "@/lib/dates";
import { getRuns } from "@/lib/db";
import { loadState } from "@/lib/service";

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });

export default async function History() {
  const role = await requireRole();
  const [{ settings: s, decisions }, runs] = await Promise.all([loadState(), getRuns()]);
  const fields: [string, string, string][] = [
    ["asOf", "Receivables cut-off (yyyy-mm-dd)", s.asOf],
    ["today", "Pretend today is (blank = real date)", s.today],
    ["holdAfterDays", "Stop supply after days overdue", String(s.holdAfterDays)],
    ["salaryFloor", "Salary floor (₹)", String(s.salaryFloor)],
    ["msme", "Extra MSME vendor codes (V01, V02)", s.msme.join(", ")],
    ["holidays", "Bank holidays", s.holidays.join(", ")],
  ];
  return (
    <>
      <Section title="Settings" hint={role === "releaser" ? "Changes are logged." : "Only the releaser can change these."}>
        <form action={updateSettings} className="grid gap-3 sm:grid-cols-3">
          {fields.map(([n, label, v]) => (
            <label key={n} className="text-xs font-medium text-slate-600">{label}
              <input className="field mt-1" name={n} defaultValue={v} key={v} disabled={role !== "releaser"} />
            </label>
          ))}
          {role === "releaser" && <button className="btn justify-center sm:col-span-3">Save settings</button>}
        </form>
      </Section>
      <Section title="Run history">
        {!runs.length ? <Empty>No runs yet.</Empty> : (
          <Table head={["When", "Trigger", "Auto / receipts", "Open receivables", "Overdue", "Pay now"]}>
            {runs.map((x) => (
              <tr key={x.id}>
                <td className="td">{when(x.at)}</td><td className="td">{x.trigger}</td>
                <td className="td">{x.summary.auto} / {x.summary.receipts}</td>
                <td className="td">{inr(x.summary.openReceivables)}</td><td className="td">{inr(x.summary.overdue)}</td><td className="td">{inr(x.summary.toPayNow)}</td>
              </tr>
            ))}
          </Table>
        )}
      </Section>
      <Section title="Approval log">
        {!decisions.length ? <Empty>No decisions yet.</Empty> : (
          <Table head={["When", "Who", "Action", "Item", "Note"]}>
            {[...decisions].reverse().slice(0, 100).map((d, i) => (
              <tr key={i}>
                <td className="td whitespace-nowrap">{when(d.at)}</td><td className="td">{d.role}</td><td className="td">{d.action}</td>
                <td className="td break-all text-xs">{d.key}</td><td className="td max-w-xs break-words text-xs">{d.note}</td>
              </tr>
            ))}
          </Table>
        )}
      </Section>
    </>
  );
}
