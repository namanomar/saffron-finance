import { Decide } from "@/components/forms";
import { Badge, Empty, Section, Stat, Table } from "@/components/ui";
import { diffDays, inr, short } from "@/lib/dates";
import { loadState } from "@/lib/service";

const TONE = { STOP: "red", HOLD: "amber", CHASE: "blue", SUPPLY: "green" } as const;

export default async function Collect() {
  const { result: r } = await loadState();
  const by = new Map<string, number>();
  for (const i of r.invoices) by.set(i.customer, (by.get(i.customer) ?? 0) + i.open);
  const bars = [...by].sort((a, b) => b[1] - a[1]);
  const max = bars[0]?.[1] ?? 1;
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-4">
        <Stat label="Open receivables" value={inr(r.totals.gross)} hint={`${inr(r.totals.net)} after unapplied credits`} />
        <Stat label="Overdue at cut-off" value={inr(r.totals.overdue)} />
        <Stat label="DSO (month sales)" value={`${r.dso.month.toFixed(0)} days`} />
        <Stat label="Next month end, if all pay on time" value={`${r.dso.onTerms.toFixed(0)} days`} alert={r.dso.onTerms > 25}
          hint={`25 days needs ≤ ${inr(Math.round(r.dso.targetReceivables))}; forecast ${inr(r.dso.forecastReceivables)}`} />
      </div>
      <Section title={`5. Supply decisions from ${short(r.holdDate)}`} hint="Only the releaser can override, with a reason. Import the latest statements first."
        action={<a className="btn-ghost" href="/api/export/holds">Download CSV</a>}>
        {!r.holds.length ? <Empty>No open balances.</Empty> : (
          <Table head={["Action", "Customer", "Net open", "Overdue", "Reason", "Override"]}>
            {r.holds.map((h) => (
              <tr key={h.code}>
                <td className="td"><Badge tone={TONE[h.action]}>{h.action}</Badge></td>
                <td className="td">{h.customer}</td>
                <td className="td whitespace-nowrap">{inr(h.netOpen)}</td>
                <td className="td whitespace-nowrap">{inr(h.overdue)}</td>
                <td className="td text-xs text-slate-500">{h.overridden ?? h.reason}</td>
                <td className="td">
                  {h.overridden
                    ? <Decide k={`hold:${h.code}:${r.holdDate}`} choices={[{ action: "undo", label: "Undo", ghost: true }]} />
                    : (h.action === "STOP" || h.action === "HOLD") &&
                      <Decide k={`hold:${h.code}:${r.holdDate}`} choices={[{ action: "SUPPLY", label: "Allow", ghost: true }]} notePlaceholder="Reason" />}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Section>
      <Section title="Who owes what">
        <div className="space-y-2">
          {bars.map(([name, v]) => (
            <div key={name} className="grid grid-cols-[minmax(8rem,16rem)_1fr_7rem] items-center gap-3 text-sm">
              <span className="truncate">{name}</span>
              <span className="h-2.5 rounded-full bg-slate-100"><span className="block h-full rounded-full bg-indigo-500" style={{ width: `${(v / max) * 100}%` }} /></span>
              <span className="text-right tabular-nums">{inr(v)}</span>
            </div>
          ))}
        </div>
      </Section>
      <Section title="Open invoices" action={<a className="btn-ghost" href="/api/export/receivables">Download CSV</a>}>
        <Table head={["Customer", "Invoice", "Due", "Open", "Days overdue"]}>
          {r.invoices.map((i) => (
            <tr key={i.no}>
              <td className="td">{i.customer}</td><td className="td">{i.no}</td><td className="td">{short(i.due)}</td>
              <td className="td">{inr(i.open)}</td><td className="td">{Math.max(0, diffDays(r.asOf, i.due))}</td>
            </tr>
          ))}
        </Table>
      </Section>
    </>
  );
}
