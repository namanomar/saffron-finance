import { BranchInvoiceForm, UploadForm } from "@/components/forms";
import { Badge, Empty, Section, Table } from "@/components/ui";
import { removeDocument } from "@/lib/actions";
import { short } from "@/lib/dates";
import { loadState } from "@/lib/service";

export default async function Import() {
  const { docs, result: r } = await loadState();
  return (
    <>
      <Section title="1. Import files" hint="Upload again any time. Newer bank rows and masters replace older ones.">
        <UploadForm />
        {r.missing.length > 0 && <p className="mt-3 text-sm text-amber-700">Still needed: {r.missing.map((m) => m.replace(/_/g, " ")).join(", ")}</p>}
      </Section>
      <Section title="Branch invoice not readable?" hint="Scanned invoices have no text, so type them here.">
        <BranchInvoiceForm />
      </Section>
      <Section title="Data problems found">
        {r.issues.length ? <ul className="list-disc space-y-1 pl-5 text-sm">{r.issues.map((x) => <li key={x}>{x}</li>)}</ul> : <Empty>None.</Empty>}
      </Section>
      <Section title="Loaded files">
        {!docs.length ? <Empty>Nothing yet.</Empty> : (
          <Table head={["File", "Type", "Rows", "By", ""]}>
            {docs.map((d) => (
              <tr key={d.id}>
                <td className="td">{d.name}</td>
                <td className="td"><Badge tone="blue">{d.kind.replace(/_/g, " ")}</Badge></td>
                <td className="td">{d.rows.length}</td>
                <td className="td">{d.uploadedBy}, {short(d.uploadedAt.slice(0, 10))}</td>
                <td className="td text-right">
                  <form action={removeDocument}><input type="hidden" name="id" value={d.id} /><button className="text-xs text-rose-600 hover:underline">Remove</button></form>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Section>
    </>
  );
}
