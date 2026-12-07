import type { Receipt, Result } from "./types";

const xml = (s: string) => s.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]!);
const BANK_LEDGER: Record<string, string> = { Northstar: "Northstar Bank Current A/c", Coastal: "Coastal Bank Collections A/c" };

// Tally sign convention: a debit is negative with ISDEEMEDPOSITIVE=Yes
function entry(ledger: string, amount: number, bills: [string, string, number][] = []) {
  return `<ALLLEDGERENTRIES.LIST><LEDGERNAME>${xml(ledger)}</LEDGERNAME><ISDEEMEDPOSITIVE>${amount < 0 ? "Yes" : "No"}</ISDEEMEDPOSITIVE><AMOUNT>${amount.toFixed(2)}</AMOUNT>`
    + bills.map(([n, t, a]) => `<BILLALLOCATIONS.LIST><NAME>${xml(n)}</NAME><BILLTYPE>${t}</BILLTYPE><AMOUNT>${a.toFixed(2)}</AMOUNT></BILLALLOCATIONS.LIST>`).join("")
    + "</ALLLEDGERENTRIES.LIST>";
}

function voucher(r: Receipt) {
  let bills: [string, string, number][] = r.alloc.map((a) => [a.inv, "Agst Ref", a.cash + a.tds + a.disc]);
  if (!bills.length) bills = [[r.ref, "On Account", r.amount]];
  let x = `<TALLYMESSAGE><VOUCHER VCHTYPE="Receipt" ACTION="Create"><DATE>${r.date.replace(/-/g, "")}</DATE><VOUCHERTYPENAME>Receipt</VOUCHERTYPENAME><REFERENCE>${xml(r.ref)}</REFERENCE><NARRATION>${xml(r.desc)}</NARRATION><PARTYLEDGERNAME>${xml(r.customer)}</PARTYLEDGERNAME>`;
  x += entry(r.customer, bills.reduce((s, b) => s + b[2], 0), bills);
  x += entry(BANK_LEDGER[r.bank] ?? r.bank, -r.amount);
  for (const [k, ledger] of [["tds", "TDS Receivable 194Q"], ["disc", "Cash Discount Allowed"]] as const) {
    const t = r.alloc.reduce((s, a) => s + a[k], 0);
    if (t) x += entry(ledger, -t);
  }
  return x + "</VOUCHER></TALLYMESSAGE>";
}

export const postable = (r: Result) =>
  r.receipts.filter((x) => !x.posted && !x.blocked.length && (x.status === "AUTO" || x.status === "ACCEPTED"));

export const tallyXml = (receipts: Receipt[]) =>
  "<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>Vouchers</REPORTNAME></REQUESTDESC><REQUESTDATA>"
  + receipts.map(voucher).join("") + "</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>";

// leading = + - @ would run as a formula in Excel
const cell = (v: unknown) => {
  let s = String(v ?? "");
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const csv = (head: string[], rows: unknown[][]) => "﻿" + [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");

export function exportFile(kind: string, r: Result): { name: string; type: string; body: string } | null {
  const text = "text/csv; charset=utf-8";
  switch (kind) {
    case "tally":
      return { name: `receipts-${r.today}.xml`, type: "application/xml", body: tallyXml(postable(r)) };
    case "matching":
      return { name: "collections-matching.csv", type: text, body: csv(
        ["Bank", "Date", "Ref", "Customer", "Receipt", "Applied to", "Status", "Notes"],
        r.receipts.map((x) => [x.bank, x.date, x.ref, x.customer, x.amount, x.alloc.map((a) => `${a.inv}: ${a.cash}`).join("; ") || "on account", x.status, x.flags.join("; ")])) };
    case "receivables":
      return { name: "receivables.csv", type: text, body: csv(["Customer", "Invoice", "Date", "Due", "Open"],
        [...r.invoices.map((i) => [i.customer, i.no, i.date, i.due, i.open]), ...r.unapplied.map((u) => [u.customer, "(unapplied credit)", "", "", -u.amount])]) };
    case "holds":
      return { name: "supply-holds.csv", type: text, body: csv(["Action", "Customer", "Net open", "Overdue", "Oldest days", "Reason"],
        r.holds.map((h) => [h.action, h.customer, h.netOpen, h.overdue, h.oldest, h.overridden ?? h.reason])) };
    case "payments":
      return { name: `released-payments-${r.today}.csv`, type: text, body: csv(["Bill", "Vendor", "Vendor invoice", "Amount", "Account ending", "Pay on"],
        r.bills.filter((b) => b.stage === "released").map((b) => [b.bill, b.vendor, b.vendorInvoice, b.pay, b.account, b.payOn])) };
    default:
      return null;
  }
}
