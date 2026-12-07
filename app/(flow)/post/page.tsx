import { Decide } from "@/components/forms";
import { Empty, Section, Table } from "@/components/ui";
import { markPosted } from "@/lib/actions";
import { inr, short } from "@/lib/dates";
import { postable } from "@/lib/exports";
import { loadState } from "@/lib/service";

export default async function Post() {
  const { result: r } = await loadState();
  const ready = postable(r);
  const blocked = [...new Set(r.receipts.filter((x) => !x.posted).flatMap((x) => x.blocked))];
  const posted = r.receipts.filter((x) => x.posted).length;
  return (
    <>
      <Section title="4. Post receipts to Tally"
        hint="Download, import into Tally, then mark as posted so nothing is imported twice. Test on a copy of the company first."
        action={ready.length > 0 && (
          <div className="flex gap-2">
            <a className="btn" href="/api/export/tally">Download Tally XML ({ready.length})</a>
            <form action={markPosted}><button className="btn-ghost">Mark these as posted</button></form>
          </div>
        )}>
        {!ready.length ? <Empty>Nothing ready. {posted} already posted.</Empty> : (
          <Table head={["Date", "Ref", "Customer", "Amount", "Invoices"]}>
            {ready.map((x) => (
              <tr key={x.key}>
                <td className="td">{short(x.date)}</td><td className="td">{x.ref}</td><td className="td">{x.customer}</td>
                <td className="td">{inr(x.amount)}</td><td className="td">{x.alloc.map((a) => a.inv).join(", ") || "On account"}</td>
              </tr>
            ))}
          </Table>
        )}
      </Section>
      {blocked.length > 0 && (
        <Section title="Waiting for branch invoices to be entered in Tally">
          {blocked.map((no) => (
            <div key={no} className="flex items-center justify-between gap-3 py-1.5 text-sm">
              <span>{no}</span>
              <Decide k={`intally:${no}`} choices={[{ action: "confirm", label: "It is in Tally now", ghost: true }]} />
            </div>
          ))}
        </Section>
      )}
    </>
  );
}
