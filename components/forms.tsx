"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { addBranchInvoice, decide, login, readScan, upload, type FormState } from "@/lib/actions";

const Err = ({ state }: { state: FormState }) =>
  state.error ? <p role="alert" className="text-xs font-medium text-rose-600">{state.error}</p> : null;

export function LoginForm() {
  const [state, action, busy] = useActionState(login, {});
  return (
    <form action={action} className="space-y-3">
      <input className="field" type="password" name="password" placeholder="Password" autoComplete="current-password" required />
      <button className="btn w-full justify-center" disabled={busy}>{busy ? "Checking…" : "Sign in"}</button>
      <Err state={state} />
    </form>
  );
}

export function UploadForm() {
  const [state, action, busy] = useActionState(upload, {});
  const chosen = useRef<File[]>([]);
  // a scanned PDF cannot be imported as text, so hand it to the AI reader below
  useEffect(() => {
    const scan = chosen.current.find((f) => state.report?.some((r) => r.name === f.name && r.message.startsWith("Scanned image")));
    if (scan) window.dispatchEvent(new CustomEvent("read-scan", { detail: scan }));
  }, [state]);
  return (
    <form action={action} className="space-y-3">
      <label className="block rounded-2xl border-2 border-dashed border-slate-300 p-6 text-center transition hover:border-indigo-400">
        <span className="block text-sm font-medium">Drop or choose bank statements, Tally export, masters, bills and branch invoices</span>
        <span className="mt-1 block text-xs text-slate-500">CSV or PDF, under 4 MB in total. The type is detected from the content.</span>
        <input type="file" name="files" multiple accept=".csv,.pdf" className="mt-3 text-sm" required onChange={(e) => { chosen.current = [...(e.target.files ?? [])]; }} />
      </label>
      <details open className="rounded-xl border border-slate-200 p-3 text-xs text-slate-600">
        <summary className="cursor-pointer font-medium">What each file needs</summary>
        <p className="mt-2">Any file name works, except a Coastal bank CSV, which must have &quot;coastal&quot; in its name (other bank CSVs are read as Northstar). Column names must match exactly and be on the first line. Excel files are not read.</p>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>Sales register: Voucher No, Date, Party GSTIN, Taxable Value, Invoice Total</li>
          <li>Customer master: Customer Code, Customer Name, GSTIN, Credit Days</li>
          <li>Credit notes: CN No, Against Invoice, Amount (incl GST), Approved By</li>
          <li>Vendor master: Vendor Code, Vendor Name, Payment Terms (days)</li>
          <li>Open bills: Bill No, Vendor Code, Vendor Invoice No, Bill Date, Approved By</li>
          <li>Bank CSV: Txn Date, Description, Ref No, Withdrawal (or Withdrawal Amt), Deposit (or Deposit Amt), Closing Balance</li>
          <li>PDF: only the Coastal statement and branch tax invoices in the November layout, with selectable text</li>
        </ul>
        <p className="mt-2">These are the columns used to recognise a file. Other columns from the November files are still needed.</p>
      </details>
      <button className="btn" disabled={busy}>{busy ? "Reading files…" : "Import and run"}</button>
      <Err state={state} />
      <ul className="space-y-1 text-sm">
        {state.report?.map((r, i) => (
          <li key={i} className={r.ok ? "text-emerald-700" : "text-rose-600"}>{r.ok ? "✓" : "✕"} {r.name}: {r.message}</li>
        ))}
      </ul>
    </form>
  );
}

export function BranchInvoiceForm() {
  const [state, action, busy] = useActionState(addBranchInvoice, {});
  const fields = [["no", "Invoice no (NGP-0091)"], ["date", "Date (dd-mm-yyyy)"], ["name", "Customer"], ["gstin", "Customer GSTIN"],
    ["taxable", "Taxable value"], ["tax", "Total tax"], ["printed", "Printed invoice total"]];
  const [scan, setScan] = useState<Awaited<ReturnType<typeof readScan>>>({});
  const [reading, startReading] = useTransition();
  const read = (file?: File) => {
    if (!file) return;
    const data = new FormData();
    data.set("scan", file);
    startReading(async () => setScan(await readScan(data)));
  };
  useEffect(() => {
    const onScan = (e: Event) => read((e as CustomEvent<File>).detail);
    window.addEventListener("read-scan", onScan);
    return () => window.removeEventListener("read-scan", onScan);
  }, []);
  return (
    <>
      <label className="mb-3 block text-sm">
        <span className="mr-2 font-medium">Read a scan with AI</span>
        <input type="file" name="scan" accept=".pdf" aria-label="Scanned invoice PDF" onChange={(e) => read(e.target.files?.[0])} />
        <span className="block text-xs text-slate-500">The PDF is sent to OpenAI. Compare every value with the scan before adding.</span>
        {reading && <span className="text-xs text-slate-500">Reading…</span>}
        {scan.error && <span role="alert" className="text-xs text-rose-600">{scan.error}</span>}
        {scan.values && <span className="text-xs text-amber-700">Filled in from the scan. Check, then click Add invoice.</span>}
        {scan.warning && <span role="alert" className="block text-xs font-medium text-rose-600">{scan.warning}</span>}
      </label>
      <form key={JSON.stringify(scan.values)} action={action} className="grid gap-2 sm:grid-cols-4">
        {fields.map(([n, p]) => <input key={n} className="field" name={n} placeholder={p} aria-label={p} defaultValue={scan.values?.[n as keyof typeof scan.values]} required />)}
        <button className="btn justify-center" disabled={busy}>Add invoice</button>
        <div className="sm:col-span-4"><Err state={state} />{state.ok && <p className="text-xs text-emerald-700">{state.ok}</p>}</div>
      </form>
    </>
  );
}

type Choice = { action: string; label: string; ghost?: boolean };

/** One approval control: hidden key, one or more actions, optional note, inline error. */
export function Decide({ k, choices, notePlaceholder }: { k: string; choices: Choice[]; notePlaceholder?: string }) {
  const [state, action, busy] = useActionState(decide, {});
  return (
    <form action={action} className="flex flex-wrap items-center justify-end gap-2">
      <input type="hidden" name="key" value={k} />
      {notePlaceholder && <input className="field !w-64" name="note" placeholder={notePlaceholder} aria-label={notePlaceholder} />}
      {choices.map((c) => (
        <button key={c.action + c.label} className={c.ghost ? "btn-ghost" : "btn"} name="action" value={c.action} disabled={busy}>{c.label}</button>
      ))}
      <Err state={state} />
    </form>
  );
}
