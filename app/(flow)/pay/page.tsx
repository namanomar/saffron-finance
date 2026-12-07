import { Decide } from "@/components/forms";
import { Badge, Empty, Section, Stat, Table } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { inr, short } from "@/lib/dates";
import { loadState } from "@/lib/service";
import type { BillLine } from "@/lib/types";

const LABEL: Record<BillLine["decision"], [string, "red" | "amber" | "blue" | "grey" | "green"]> = {
  PAY_NOW: ["Overdue: pay now", "red"], PAY_FRIDAY: ["Pay this week", "amber"], SCHEDULE: ["Scheduled", "blue"],
  PAID: ["Already paid", "grey"], DUPLICATE: ["Duplicate", "grey"], UNAPPROVED: ["Not approved", "amber"],
};

export default async function Pay() {
  const role = await requireRole();
  const { result: r, settings } = await loadState();
  const payable = r.bills.filter((b) => b.pay);
  const skipped = r.bills.filter((b) => !b.pay);
  const risks = [...new Map(r.bills.filter((b) => b.bankRisk && b.pay).map((b) => [b.vendorCode, b])).values()];

  const control = (b: BillLine) => {
    if (b.stage === "released") return <><Badge tone="green">Released</Badge><Decide k={`release:${b.key}`} choices={[{ action: "undo", label: "Undo", ghost: true }]} /></>;
    if (b.stage === "prepared")
      return role === "releaser"
        ? <Decide k={`release:${b.key}`} choices={[{ action: "release", label: "Release" }]} notePlaceholder={b.noPO ? "Delivery proof checked" : undefined} />
        : <><Badge tone="amber">Waiting for releaser</Badge><Decide k={`prepare:${b.key}`} choices={[{ action: "undo", label: "Undo", ghost: true }]} /></>;
    return role === "preparer"
      ? <Decide k={`prepare:${b.key}`} choices={[{ action: "prepare", label: "Prepare" }]} />
      : <Badge>Waiting for preparer</Badge>;
  };

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-4">
        {r.cash.balances.map((c) => <Stat key={c.bank} label={`${c.bank} balance`} value={inr(c.balance)} hint={`as on ${short(c.date)}`} />)}
        {r.cash.projection.slice(1).slice(-2).map((p) => (
          <Stat key={p.date} label={`After payments of ${short(p.date)}`} value={inr(p.balance)} alert={p.balance < settings.salaryFloor}
            hint="Before salaries, rent, tax and new receipts" />
        ))}
      </div>
      {risks.length > 0 && (
        <Section title="Verify changed bank accounts first" hint="Call the vendor on a number already on file. Never use details from the change request.">
          {risks.map((b) => {
            const k = b.bankRisk!;
            return (
              <div key={b.vendorCode} className="flex flex-wrap items-center justify-between gap-3 py-2">
                <div className="text-sm">
                  <b>{b.vendor}</b> {k.suspect && <Badge tone="red">Likely fraud</Badge>} {k.verified && <Badge tone="green">Verified ..{k.verified}</Badge>}
                  <p className="text-xs text-slate-500">New ..{k.newLast4}{k.oldLast4 && ` · old ..${k.oldLast4}`} · {k.via}</p>
                </div>
                <Decide k={k.vendorKey} choices={k.verified ? [{ action: "undo", label: "Undo", ghost: true }] : [{ action: "verify", label: "Record verification" }]}
                  notePlaceholder={k.verified ? undefined : "4 digits, who you called, number"} />
              </div>
            );
          })}
        </Section>
      )}
      <Section title="6. Payment run" hint="The preparer prepares, the releaser releases. Money moves only in your bank, by a person."
        action={<a className="btn-ghost" href="/api/export/payments">Download released list</a>}>
        {!payable.length ? <Empty>Nothing to pay.</Empty> : (
          <Table head={["Bill", "Vendor", "Pay", "Due", "When", "Notes", "Approval"]}>
            {payable.map((b) => (
              <tr key={b.key}>
                <td className="td">{b.bill}</td>
                <td className="td">{b.vendor} {b.msme && <Badge tone="blue">MSME</Badge>}</td>
                <td className="td whitespace-nowrap">{inr(b.pay)}</td>
                <td className="td whitespace-nowrap">{short(b.due)}{b.daysLate > 0 && <div className="text-xs text-rose-600">{b.daysLate} days late</div>}</td>
                <td className="td"><Badge tone={LABEL[b.decision][1]}>{LABEL[b.decision][0]}</Badge><div className="mt-1 text-xs">{short(b.payOn)}</div></td>
                <td className="td max-w-52 text-xs text-slate-500">{b.notes.join("; ")}</td>
                <td className="td"><div className="flex flex-col items-end gap-1">{control(b)}</div></td>
              </tr>
            ))}
          </Table>
        )}
      </Section>
      <Section title="Blocked from payment">
        {!skipped.length ? <Empty>None.</Empty> : (
          <Table head={["Bill", "Vendor", "Amount", "Why"]}>
            {skipped.map((b) => (
              <tr key={b.bill}>
                <td className="td">{b.bill}</td><td className="td">{b.vendor}</td><td className="td">{inr(b.amount)}</td>
                <td className="td"><Badge tone={LABEL[b.decision][1]}>{LABEL[b.decision][0]}</Badge> <span className="text-xs text-slate-500">{b.notes.join("; ")}</span></td>
              </tr>
            ))}
          </Table>
        )}
      </Section>
    </>
  );
}
