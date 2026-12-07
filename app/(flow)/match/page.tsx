import { Badge, Empty, Section, Stat, Table } from "@/components/ui";
import { inr, short } from "@/lib/dates";
import { loadState } from "@/lib/service";

const TONE = { AUTO: "green", ACCEPTED: "green", REVIEW: "amber", EXCEPTION: "red", REJECTED: "red", BOUNCED: "grey" } as const;

export default async function Match() {
  const { result: r } = await loadState();
  const of = (s: string) => r.receipts.filter((x) => x.status === s);
  const total = (s: string) => inr(of(s).reduce((a, x) => a + x.amount, 0));
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-4">
        <Stat label="Automatic" value={String(of("AUTO").length)} hint={total("AUTO")} />
        <Stat label="Needs a check" value={String(of("REVIEW").length)} hint={total("REVIEW")} />
        <Stat label="Cannot apply" value={String(of("EXCEPTION").length)} hint={total("EXCEPTION")} />
        <Stat label="Bounced" value={String(of("BOUNCED").length)} hint={total("BOUNCED")} />
      </div>
      <Section title="2. Receipts matched to invoices" action={<a className="btn-ghost" href="/api/export/matching">Download CSV</a>}>
        {!r.receipts.length ? <Empty>Import a bank statement, sales register and customer master.</Empty> : (
          <Table head={["Date", "Customer", "Received", "Applied to", "Status", "Why"]}>
            {r.receipts.map((x) => (
              <tr key={x.key}>
                <td className="td whitespace-nowrap">{short(x.date)}<div className="text-xs text-slate-400">{x.ref}</div></td>
                <td className="td">{x.customer}</td>
                <td className="td whitespace-nowrap">{inr(x.amount)}</td>
                <td className="td">
                  {x.alloc.length ? x.alloc.map((a) => (
                    <div key={a.inv} className="whitespace-nowrap">{a.inv} · {inr(a.cash)}{a.tds ? ` + TDS ${inr(a.tds)}` : ""}{a.disc ? ` + discount ${inr(a.disc)}` : ""}</div>
                  )) : "On account"}
                </td>
                <td className="td"><Badge tone={TONE[x.status]}>{x.status}</Badge></td>
                <td className="td max-w-xs text-xs text-slate-500">{x.flags.join("; ")}</td>
              </tr>
            ))}
          </Table>
        )}
      </Section>
      <Section title="Money in that is not a customer receipt">
        {!r.otherCredits.length ? <Empty>None.</Empty> : (
          <ul className="text-sm">{r.otherCredits.map((t) => <li key={t.ref}>{short(t.date)} · {inr(t.deposit)} · {t.desc}</li>)}</ul>
        )}
      </Section>
    </>
  );
}
