/** Turns uploaded files into typed rows. The file type is detected from its content, not its name. */
import { getDocumentProxy } from "unpdf";
import { parseDate } from "./dates";
import type { BankRow, BranchInvoice, DocKind, Row } from "./types";

export type Parsed = { kind: DocKind; rows: unknown[] };

export function parseCsv(text: string): Row[] {
  const out: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell.replace(/\r$/, "")); out.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell.replace(/\r$/, "")); out.push(row); }
  const [head, ...body] = out.filter((r) => r.some((x) => x.trim()));
  if (!head) throw new Error("File is empty");
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? "").trim()])));
}

const num = (s: string) => Number((s || "0").replace(/,/g, ""));

const SIGNATURES: [DocKind, string[]][] = [
  ["sales_register", ["Voucher No", "Party GSTIN", "Invoice Total", "Taxable Value", "Date"]],
  ["customer_master", ["Customer Code", "Customer Name", "GSTIN", "Credit Days"]],
  ["credit_notes", ["CN No", "Against Invoice", "Amount (incl GST)", "Approved By"]],
  ["vendor_master", ["Vendor Code", "Vendor Name", "Payment Terms (days)"]],
  ["ap_bills", ["Bill No", "Vendor Code", "Vendor Invoice No", "Bill Date", "Approved By"]],
];

function csvDoc(text: string, fileName: string): Parsed {
  const rows = parseCsv(text);
  const cols = Object.keys(rows[0] ?? {});
  const has = (need: string[]) => need.every((c) => cols.includes(c));
  const found = SIGNATURES.find(([, need]) => has(need));
  if (found) return { kind: found[0], rows };
  if (has(["Txn Date", "Description", "Ref No", "Closing Balance"])) {
    const missing = ["Withdrawal", "Deposit"].filter((c) => !cols.includes(c) && !cols.includes(`${c} Amt`));
    if (missing.length) throw new Error(`Bank CSV has no ${missing.join(" or ")} column; not imported`);
    const bank = /coastal/i.test(fileName) ? "Coastal" : "Northstar";
    return {
      kind: "bank",
      rows: rows.map((r): BankRow => ({
        bank, date: parseDate(r["Txn Date"]), desc: r["Description"], ref: r["Ref No"],
        withdrawal: num(r["Withdrawal Amt"] ?? r["Withdrawal"]), deposit: num(r["Deposit Amt"] ?? r["Deposit"]),
        balance: num(r["Closing Balance"]),
      })),
    };
  }
  throw new Error("Unrecognised CSV columns");
}

/** Rebuild visual lines from the positions of text fragments. */
async function pdfLines(data: Uint8Array): Promise<string[]> {
  const pdf = await getDocumentProxy(data);
  const lines: string[] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const { items } = await (await pdf.getPage(p)).getTextContent();
    const at: { x: number; y: number; s: string }[] = [];
    for (const it of items) if ("str" in it && it.str.trim()) at.push({ x: it.transform[4], y: it.transform[5], s: it.str });
    at.sort((a, b) => b.y - a.y || a.x - b.x);
    let group: typeof at = [];
    const flush = () => { if (group.length) lines.push(group.sort((a, b) => a.x - b.x).map((g) => g.s).join(" ")); group = []; };
    for (const f of at) { if (group.length && Math.abs(group[0].y - f.y) > 3) flush(); group.push(f); }
    flush();
  }
  return lines;
}

function coastal(lines: string[]): Parsed {
  const text = lines.join("\n");
  const opening = text.match(/Opening balance\s+([\d,]+\.\d\d)/i);
  if (!opening) throw new Error("No opening balance found in bank statement");
  let prev = num(opening[1]);
  const rows: BankRow[] = [];
  for (const line of lines) {
    const m = line.match(/^(\d\d\/\d\d\/\d\d)\s+(.+?)\s+(CSB-\d+)\s+([\d,]+\.\d\d)\s+([\d,]+\.\d\d)\s*$/);
    if (!m) continue;
    const amount = num(m[4]), balance = num(m[5]), credit = balance > prev;
    rows.push({ bank: "Coastal", date: parseDate(m[1]), desc: m[2], ref: m[3], withdrawal: credit ? 0 : amount, deposit: credit ? amount : 0, balance });
    prev = balance;
  }
  const expected = lines.filter((l) => /^\d\d\/\d\d\/\d\d\s/.test(l)).length;
  if (!rows.length || rows.length !== expected) throw new Error(`Read ${rows.length} of ${expected} statement lines; not imported`);
  return { kind: "bank", rows };
}

function branchInvoice(lines: string[]): Parsed {
  const text = lines.join("\n");
  const get = (re: RegExp, what: string) => {
    const m = text.match(re);
    if (!m) throw new Error(`Could not read ${what}. Enter this invoice by hand.`);
    return m[1].trim();
  };
  const amount = (label: string) => num(get(new RegExp(`${label}[^\\n]*?([\\d,]+\\.\\d\\d)\\s*$`, "m"), label));
  const invoice: BranchInvoice = {
    no: get(/Invoice No:\s*([A-Z]+-\d+)/, "invoice number"),
    date: parseDate(get(/Date:\s*(\d\d-\d\d-\d{4})/, "date")),
    name: get(/Bill To:\s*(.+)/, "customer"),
    gstin: get(/Buyer GSTIN:\s*(\w+)/, "GSTIN"),
    taxable: amount("Taxable value"),
    tax: (/IGST/.test(text) ? amount("IGST") : amount("CGST") + amount("SGST")),
    printed: amount("Invoice Total"),
  };
  return { kind: "branch_invoice", rows: [invoice] };
}

export async function parseFile(name: string, data: Uint8Array): Promise<Parsed> {
  if (/\.csv$/i.test(name)) return csvDoc(new TextDecoder().decode(data), name);
  if (/\.pdf$/i.test(name)) {
    const lines = await pdfLines(data);
    if (!lines.length) throw new Error("Scanned image with no text. Read it with AI (or type it) in the branch invoice section below.");
    return /TAX INVOICE/i.test(lines.join(" ")) ? branchInvoice(lines) : coastal(lines);
  }
  throw new Error("Only CSV and PDF files are accepted");
}
