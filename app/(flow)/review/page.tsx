import { Decide } from "@/components/forms";
import { Badge, Empty, Section } from "@/components/ui";
import { inr, short } from "@/lib/dates";
import { loadState } from "@/lib/service";

export default async function Review() {
  const { result: r } = await loadState();
  const waiting = r.receipts.filter((x) => x.status === "REVIEW" || x.status === "EXCEPTION");
  const decided = r.receipts.filter((x) => (x.status === "ACCEPTED" || x.status === "REJECTED") && !x.posted);
  return (
    <>
      <Section title="3. Receipts that need a person" hint="Only exceptions land here.">
        {!waiting.length ? <Empty>Nothing waiting.</Empty> : (
          <ul className="divide-y divide-slate-100">
            {waiting.map((x) => (
              <li key={x.key} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <p className="text-sm font-semibold">{x.customer} · {inr(x.amount)} <Badge tone={x.status === "REVIEW" ? "amber" : "red"}>{x.status}</Badge></p>
                  <p className="text-xs text-slate-500">{short(x.date)} · {x.desc}</p>
                  <p className="text-sm text-slate-700">{x.flags.join("; ")}{x.alloc.length ? ` → ${x.alloc.map((a) => a.inv).join(", ")}` : ""}</p>
                </div>
                <Decide k={x.key} choices={x.alloc.length
                  ? [{ action: "accept", label: "Accept match" }, { action: "reject", label: "Reject", ghost: true }]
                  : [{ action: "accept", label: "Keep on account" }]} />
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section title="Credit notes without an approver" hint="Not counted until the releaser approves.">
        {!r.pendingCreditNotes.length ? <Empty>None.</Empty> : r.pendingCreditNotes.map((c) => (
          <div key={c.no} className="flex flex-wrap items-center justify-between gap-3 py-2">
            <p className="text-sm"><b>{c.no}</b> · {c.customer} · {inr(c.amount)} against {c.invoice} · {c.reason}</p>
            <Decide k={`cn:${c.no}:${c.amount}`} choices={[{ action: "approve", label: "Approve credit note" }]} notePlaceholder="Note (optional)" />
          </div>
        ))}
      </Section>
      {decided.length > 0 && (
        <Section title="Already decided">
          {decided.map((x) => (
            <div key={x.key} className="flex items-center justify-between gap-3 py-1.5 text-sm">
              <span>{x.customer} · {inr(x.amount)} · {x.status.toLowerCase()}</span>
              <Decide k={x.key} choices={[{ action: "undo", label: "Undo", ghost: true }]} />
            </div>
          ))}
        </Section>
      )}
    </>
  );
}
