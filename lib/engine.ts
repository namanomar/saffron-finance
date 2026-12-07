/**
 * Pure function: (documents, settings, decisions, today) -> result.
 * No database, no network. Never posts to Tally and never moves money.
 */
import { addDays, diffDays, parseDate, todayIndia, weekday } from "./dates";
import type {
  BankRow, BillLine, BranchInvoice, Decision, Doc, DocKind, Hold, Invoice, Receipt, Result, Row, Settings,
} from "./types";

const money = (s: unknown) => {
  const n = Number(String(s ?? "").replace(/,/g, "").trim() || 0);
  if (!Number.isFinite(n)) throw new Error(`Not a number: "${s}"`);
  return n;
};
const r2 = (n: number) => Math.round(n * 100) / 100;
const sum = <T>(xs: T[], f: (x: T) => number) => r2(xs.reduce((a, x) => a + f(x), 0));
const norm = (s: string) =>
  s.toUpperCase().replace(/&/g, " AND ").replace(/\b(PVT|LTD|LLP|CO)\b/g, " ").replace(/[^A-Z ]/g, " ")
    .split(/\s+/).filter(Boolean).join(" ");
const fmt = (n: number) => n.toLocaleString("en-IN");

type Customer = { name: string; gstin: string; days: number; contact: string; notes: string };
type Inv = Omit<Invoice, "customer">;
type Rc = {
  bank: string; date: string; ref: string; desc: string; amount: number; cust: string;
  alloc: Receipt["alloc"]; flags: string[]; bounced: string;
};

export function latestDecisions(decisions: Decision[]) {
  const map = new Map<string, Decision>();
  for (const d of [...decisions].sort((a, b) => a.at.localeCompare(b.at))) {
    if (d.action === "undo") map.delete(d.key);
    else map.set(d.key, d);
  }
  return map;
}

function combos<T>(items: T[], test: (s: T[]) => boolean): T[][] {
  const found: T[][] = [];
  const n = Math.min(items.length, 16); // bounded: 2^16 subsets
  for (let mask = 1; mask < 1 << n; mask++) {
    const s = items.slice(0, n).filter((_, i) => mask & (1 << i));
    if (s.length > 1 && test(s)) found.push(s);
  }
  return found;
}

export function run(docs: Doc[], settings: Settings, decisions: Decision[]): Result {
  const today = settings.today || todayIndia();
  const asOf = settings.asOf;
  let friday = today;
  while (weekday(friday) !== 5) friday = addDays(friday, 1);
  let holdDate = addDays(today, 1);
  while (weekday(holdDate) !== 1) holdDate = addDays(holdDate, 1);

  const dec = latestDecisions(decisions);
  const issues: string[] = [];
  const ordered = [...docs].sort((a, b) => a.id - b.id);
  const latest = (kind: DocKind) => (ordered.filter((d) => d.kind === kind).at(-1)?.rows ?? []) as Row[];
  const missing = (["customer_master", "sales_register", "bank", "vendor_master", "ap_bills"] as DocKind[])
    .filter((k) => !ordered.some((d) => d.kind === k));

  // ---- customers
  const cust = new Map<string, Customer>();
  const alias = new Map<string, string>();
  const byGstin = new Map<string, string>();
  for (const r of latest("customer_master")) {
    const code = r["Customer Code"], g = r["GSTIN"], name = r["Customer Name"];
    const main = byGstin.get(g);
    if (main) {
      alias.set(norm(name), main);
      issues.push(`${code} '${name}' shares GSTIN ${g} with ${main}; merged. Credit days kept: ${cust.get(main)!.days} (duplicate says ${r["Credit Days"]}).`);
      continue;
    }
    byGstin.set(g, code);
    cust.set(code, { name, gstin: g, days: money(r["Credit Days"]), contact: r["Contact Person"] ?? "", notes: r["Notes"] ?? "" });
    alias.set(norm(name), code);
    const m = (r["Notes"] ?? "").match(/Group company of (.+)/);
    if (m) alias.set(norm(m[1]), code);
  }
  const custName = (c: string) => cust.get(c)?.name ?? c;
  const addUnknown = (code: string, name: string, gstin: string, why: string) => {
    cust.set(code, { name, gstin, days: 30, contact: "", notes: "Not in customer master" });
    alias.set(norm(name), code);
    issues.push(why);
  };

  // ---- invoices
  const inv = new Map<string, Inv>();
  const addInvoice = (no: string, date: string, code: string, taxable: number, total: number, source: Inv["source"]) =>
    inv.set(no, { no, date, due: addDays(date, cust.get(code)!.days), cust: code, taxable, total, cn: 0, open: total, source });

  for (const r of latest("sales_register")) {
    const no = r["Voucher No"], g = r["Party GSTIN"];
    if (inv.has(no)) {
      issues.push(`${no} appears twice in the Tally export (${fmt(money(r["Invoice Total"]))}); counted once.`);
      continue;
    }
    let code = byGstin.get(g);
    if (!code) {
      code = "NEW-" + g;
      if (!cust.has(code)) addUnknown(code, r["Party Name"], g, `${no}: ${r["Party Name"]} is not in the customer master. 30 days assumed.`);
    }
    addInvoice(no, parseDate(r["Date"]), code, money(r["Taxable Value"]), money(r["Invoice Total"]), "Tally");
  }
  const branch = new Map<string, BranchInvoice>();
  for (const d of ordered) if (d.kind === "branch_invoice") for (const b of d.rows as BranchInvoice[]) branch.set(b.no, b);
  for (const b of [...branch.values()].sort((a, c) => a.no.localeCompare(c.no))) {
    if (inv.has(b.no)) continue; // already entered in Tally
    let code = byGstin.get(b.gstin);
    if (!code) {
      code = "NEW-" + b.no;
      addUnknown(code, b.name, b.gstin, `${b.no}: ${b.name} is not in the customer master and GSTIN '${b.gstin}' has ${b.gstin.length} characters (15 expected). 30 days assumed.`);
    }
    const total = r2(b.taxable + b.tax);
    if (total !== b.printed)
      issues.push(`${b.no}: printed total ${fmt(b.printed)} but lines + tax = ${fmt(total)}. Using ${fmt(total)}; a corrected invoice is needed.`);
    addInvoice(b.no, b.date, code, b.taxable, total, "Branch");
  }

  // ---- credit notes: only approved ones count
  const pendingCreditNotes: Result["pendingCreditNotes"] = [];
  for (const r of latest("credit_notes")) {
    const no = r["CN No"], amt = money(r["Amount (incl GST)"]), target = inv.get(r["Against Invoice"]);
    if (!target) { issues.push(`${no} points to unknown invoice ${r["Against Invoice"]}.`); continue; }
    if (!r["Approved By"]?.trim() && dec.get(`cn:${no}:${amt}`)?.action !== "approve") {
      pendingCreditNotes.push({ no, customer: custName(target.cust), invoice: target.no, amount: amt, reason: r["Reason"] ?? "" });
      continue;
    }
    target.open = r2(target.open - amt);
    target.cn = r2(target.cn + amt);
  }

  // ---- bank rows (merged across uploads, newest wins per reference)
  const bankMap = new Map<string, BankRow>();
  for (const d of ordered) if (d.kind === "bank") for (const t of d.rows as BankRow[]) bankMap.set(`${t.bank}|${t.ref}`, t);
  const txns = [...bankMap.values()].sort((a, b) => a.date.localeCompare(b.date) || a.ref.localeCompare(b.ref, "en"));
  const last = new Map<string, BankRow>();
  for (const bank of new Set(txns.map((t) => t.bank))) {
    // walk the balance chain so same-day rows may arrive in any order
    let rest = txns.filter((t) => t.bank === bank);
    let prev: BankRow | undefined;
    while (rest.length) {
      const day = rest[0].date;
      const next = rest.find((t) => t.date === day && (!prev || Math.abs(prev.balance - t.withdrawal + t.deposit - t.balance) < 0.01))
        ?? rest[0];
      if (prev && Math.abs(prev.balance - next.withdrawal + next.deposit - next.balance) >= 0.01)
        issues.push(`${bank}: running balance does not tie at ${next.ref}. A statement row is missing or wrong.`);
      prev = next;
      rest = rest.filter((t) => t !== next);
    }
    last.set(bank, prev!);
  }

  // ---- matching
  const receipts: Rc[] = [];
  const otherCredits: BankRow[] = [];
  const names = [...alias.entries()].sort((a, b) => b[0].length - a[0].length);
  const payer = (desc: string): [string, string] | null => {
    const d = norm(desc);
    for (const [name, code] of names) {
      const p = name.split(" ");
      if (name && (d.includes(name) || (p.length > 2 && d.includes(`${p[0]} ${p[1]} ENT`)))) return [code, "name"];
    }
    for (const [code, c] of cust) {
      const p = c.contact.toUpperCase().split(/\s+/);
      if (p.length === 2 && desc.toUpperCase().includes(`/${p[0]} ${p[1][0]}/`)) return [code, "contact"];
    }
    return null;
  };
  const refs = (desc: string) => [
    ...[...desc.matchAll(/INV[\s-]*(\d{4})/g)].map((m) => "INV-" + m[1]),
    ...[...desc.matchAll(/NGP[\s-]*(\d{2,4})/g)].map((m) => "NGP-" + m[1].padStart(4, "0")),
  ].filter((x) => inv.has(x));
  const apply = (rc: Rc, no: string, cash: number, tds = 0, disc = 0) => {
    rc.alloc.push({ inv: no, cash, tds, disc });
    const i = inv.get(no)!;
    i.open = r2(i.open - cash - tds - disc);
  };

  const match = (rc: Rc) => {
    const { cust: code, amount: amt, date } = rc;
    const c = cust.get(code)!;
    const quoted = refs(rc.desc);
    const wrong = quoted.filter((n) => inv.get(n)!.cust !== code);
    const named = quoted.filter((n) => inv.get(n)!.cust === code);
    if (wrong.length) rc.flags.push(`narration quotes ${wrong[0]}, which belongs to ${custName(inv.get(wrong[0])!.cust)}`);
    if (named.length && inv.get(named[0])!.open <= 0) {
      rc.flags.push(`${named[0]} was already paid: possible duplicate payment, keep on account and ask customer`);
      return;
    }
    const open = [...inv.values()].filter((i) => i.cust === code && i.open > 0 && i.date <= date)
      .sort((a, b) => a.date.localeCompare(b.date));
    for (const i of named.length ? named.map((n) => inv.get(n)!) : open) {
      const tds = c.notes.includes("194Q") ? r2(i.taxable * 0.001) : 0;
      const disc = c.notes.includes("2/10") ? r2(i.total * 0.02) : 0;
      if (amt === i.open) {
        apply(rc, i.no, amt);
        if (i.cn) rc.flags.push(`net of approved credit note ${fmt(i.cn)}`);
        return;
      }
      if (tds && amt === r2(i.open - tds)) return apply(rc, i.no, amt, tds);
      if (disc && amt === r2(i.open - disc)) {
        const day = diffDays(date, i.date);
        if (day <= 10) return apply(rc, i.no, amt, 0, disc);
        apply(rc, i.no, amt);
        rc.flags.push(`took 2% (${fmt(disc)}) on day ${day}, allowed only to day 10; left open`);
        return;
      }
    }
    if (!named.length) {
      const c2 = combos(open, (s) => Math.abs(sum(s, (i) => i.open) - amt) < 0.01);
      if (c2.length === 1) { for (const i of c2[0]) apply(rc, i.no, i.open); return; }
    }
    if (named.length && amt < inv.get(named[0])!.open) {
      const no = named[0];
      apply(rc, no, amt);
      for (const old of receipts)
        if (old !== rc && old.cust === code && !old.alloc.length && !old.bounced && old.amount === inv.get(no)!.open) {
          apply(old, no, old.amount);
          old.flags = old.flags.filter((f) => f !== "no unique invoice: on account");
          old.flags.push(`first part of ${no}; linked once the balance receipt arrived`);
        }
      rc.flags.push(`part payment of ${no}`);
      return;
    }
    rc.flags.push("no unique invoice: on account");
  };

  const rcKey = (t: { bank: string; ref: string }, amount: number) => `receipt:${t.bank}:${t.ref}:${amount}`;
  for (const t of txns) {
    const bounce = t.desc.match(/CHQ RTN-(\d+)/);
    if (bounce && t.withdrawal) {
      for (const rc of receipts)
        if (rc.desc.includes(bounce[1]) && !rc.bounced) {
          rc.bounced = t.ref;
          for (const a of rc.alloc) inv.get(a.inv)!.open = r2(inv.get(a.inv)!.open + a.cash + a.tds + a.disc);
          rc.flags.push(`cheque bounced (${t.ref}); allocation reversed`);
        }
      continue;
    }
    if (!t.deposit) continue;
    if (t.desc.includes("SWEEP") && t.desc.includes("TRF")) { otherCredits.push(t); continue; }
    const p = payer(t.desc);
    if (!p) { otherCredits.push(t); continue; }
    const rc: Rc = { bank: t.bank, date: t.date, ref: t.ref, desc: t.desc, amount: t.deposit, cust: p[0], alloc: [], flags: [], bounced: "" };
    if (p[1] === "contact") rc.flags.push("payer identified only by contact person's name");
    if (t.desc.includes("HOLDINGS")) rc.flags.push("paid by group company: get written confirmation");
    receipts.push(rc);
    if (dec.get(rcKey(rc, rc.amount))?.action === "reject") rc.flags.push("match rejected by reviewer: kept on account");
    else match(rc);
  }

  const outReceipts: Receipt[] = receipts.map((rc) => {
    const key = rcKey(rc, rc.amount);
    const branchNos = rc.alloc.filter((a) => inv.get(a.inv)!.source === "Branch").map((a) => a.inv);
    const flags = [...rc.flags, ...(branchNos.length ? ["invoice not yet in Tally"] : [])];
    const soft = rc.flags.filter((f) => !f.startsWith("net of") && !f.startsWith("part payment"));
    let status: Receipt["status"] = rc.bounced ? "BOUNCED" : !rc.alloc.length ? "EXCEPTION"
      : soft.length || branchNos.length ? "REVIEW" : "AUTO";
    const d = dec.get(key)?.action;
    if (!rc.bounced && d === "accept") status = "ACCEPTED";
    if (d === "reject") status = "REJECTED";
    return {
      key, bank: rc.bank, date: rc.date, ref: rc.ref, desc: rc.desc, amount: rc.amount, customer: custName(rc.cust),
      customerCode: rc.cust, alloc: rc.alloc, flags, bounced: rc.bounced, status, posted: dec.has("posted:" + key),
      blocked: branchNos.filter((n) => !dec.has("intally:" + n)),
    };
  });

  // control total: invoices - credit notes - settlements = open
  const settled = sum(receipts.filter((r) => !r.bounced), (r) => sum(r.alloc, (a) => a.cash + a.tds + a.disc));
  const all = [...inv.values()];
  if (Math.abs(sum(all, (i) => i.total - i.cn) - settled - sum(all, (i) => i.open)) >= 0.01)
    throw new Error("Control total failed: receivables do not tie to invoices less settlements.");
  for (const i of all) if (i.open < -0.01) issues.push(`${i.no} is over-applied by ${fmt(-i.open)}.`);
  if (txns.some((t) => t.date > asOf))
    issues.push(`Some bank rows are dated after the cut-off ${asOf}; they are included in matching. Move the cut-off in Settings.`);

  // ---- receivables
  const unapplied = new Map<string, number>();
  for (const rc of receipts) if (!rc.alloc.length && !rc.bounced) unapplied.set(rc.cust, r2((unapplied.get(rc.cust) ?? 0) + rc.amount));
  const openItems = all.filter((i) => i.open > 0.01)
    .sort((a, b) => custName(a.cust).localeCompare(custName(b.cust)) || a.date.localeCompare(b.date));

  // ---- supply holds
  const holds: Hold[] = [...new Set(openItems.map((i) => i.cust))].map((code) => {
    const items = openItems.filter((i) => i.cust === code).sort((a, b) => a.due.localeCompare(b.due));
    let credit = unapplied.get(code) ?? 0, overdue = 0, oldest = 0;
    for (const i of items) {
      const net = r2(i.open - Math.min(i.open, credit));
      credit = r2(credit - (i.open - net));
      if (i.due < holdDate && net > 0) { overdue = r2(overdue + net); oldest = Math.max(oldest, diffDays(holdDate, i.due)); }
    }
    const bounced = receipts.some((r) => r.cust === code && r.bounced);
    let action: Hold["action"], reason: string;
    if (code.startsWith("NEW-")) [action, reason] = ["HOLD", "unverified customer: not in master"];
    else if (overdue > 0 && overdue <= settings.smallBalance && !bounced) [action, reason] = ["SUPPLY", "small short payment to recover"];
    else if (oldest > settings.holdAfterDays || (bounced && overdue)) [action, reason] = ["STOP", `oldest ${oldest} days overdue${bounced ? "; cheque bounced" : ""}`];
    else if (overdue) [action, reason] = ["CHASE", `${oldest} days overdue`];
    else [action, reason] = ["SUPPLY", "nothing overdue net of credits"];
    const o = dec.get(`hold:${code}:${holdDate}`);
    return {
      code, customer: custName(code), action: (o?.action as Hold["action"]) ?? action,
      netOpen: r2(sum(items, (i) => i.open) - (unapplied.get(code) ?? 0)), overdue, oldest, reason,
      overridden: o ? `${o.actor} changed from ${action}: ${o.note}` : undefined,
    };
  });
  const order = { STOP: 0, HOLD: 1, CHASE: 2, SUPPLY: 3 };
  holds.sort((a, b) => order[a.action] - order[b.action] || b.overdue - a.overdue);

  // ---- DSO
  const gross = sum(openItems, (i) => i.open);
  const month = asOf.slice(0, 7);
  const monthInv = all.filter((i) => i.date.startsWith(month) && i.date <= asOf);
  const monthSales = sum(monthInv, (i) => i.total - i.cn);
  const [y, m] = month.split("-").map(Number);
  const nextEnd = new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10);
  const nextDays = Number(nextEnd.slice(8));
  const monthDays = Number(asOf.slice(8));
  // balance at next month end if everyone pays on the due date and next month repeats this one
  const forecast = r2(sum(openItems.filter((i) => i.due > nextEnd), (i) => i.open)
    + sum(monthInv.filter((i) => addDays(i.due, 30) > nextEnd), (i) => i.total - i.cn));
  const dso = {
    month: monthSales ? (gross / monthSales) * monthDays : 0,
    onTerms: monthSales ? (forecast / monthSales) * nextDays : 0,
    targetReceivables: (25 * monthSales) / nextDays,
    forecastReceivables: forecast,
  };

  // ---- vendor payments
  const vend = new Map(latest("vendor_master").map((r) => [r["Vendor Code"], r]));
  const debits = txns.filter((t) => t.withdrawal);
  const seen = new Map<string, string>();
  const usedDebits = new Set<BankRow>();
  const bills: BillLine[] = [];
  const squash = (s: string) => s.replace(/[/ ]/g, "");
  for (const b of latest("ap_bills")) {
    const code = b["Vendor Code"], v = vend.get(code);
    if (!v) { issues.push(`Bill ${b["Bill No"]}: vendor ${code} is not in the vendor master; not scheduled.`); continue; }
    const name = v["Vendor Name"], amount = money(b["Amount (incl GST)"]);
    const billed = parseDate(b["Bill Date"]), msme = settings.msme.includes(code) || /^yes/i.test(v["MSME (Udyam)"] ?? "");
    if (!msme && /unknown/i.test(v["MSME (Udyam)"] ?? "") && !issues.some((x) => x.startsWith(`${name}: MSME`)))
      issues.push(`${name}: MSME status unknown in the vendor master. Confirm it in Settings.`);
    const terms = money(v["Payment Terms (days)"]);
    const due = addDays(billed, msme ? Math.min(terms, 45) : terms);
    const keys = [b["Vendor Invoice No"], b["PO No"]].filter(Boolean).map(squash);
    const first = norm(name).split(" ")[0];
    // a part payment (short receipt) also counts as paid, so match the expected net amount too
    const grn = (b["GRN Note"] ?? "").match(/(\d+) of (\d+)/);
    const netAmount = grn ? r2((amount * +grn[1]) / +grn[2]) : amount;
    const paid = debits.find((t) => !usedDebits.has(t) && (t.withdrawal === amount || t.withdrawal === netAmount)
      && norm(t.desc).includes(first) && keys.some((k) => squash(t.desc).includes(k)));
    const notes: string[] = [];
    let pay = amount, payOn = "", decision: BillLine["decision"];
    const dupKey = `${code}|${b["Vendor Invoice No"]}`;
    if (paid) {
      usedDebits.add(paid); decision = "PAID"; pay = 0;
      notes.push(`${paid.ref} on ${paid.date}`);
    } else if (seen.has(dupKey)) {
      decision = "DUPLICATE"; pay = 0; notes.push(`same vendor invoice as ${seen.get(dupKey)}`);
    } else if (!b["Approved By"]?.trim()) {
      decision = "UNAPPROVED"; pay = 0; notes.push(`due ${due}`);
    } else {
      if (grn) { pay = netAmount; notes.push(`short receipt ${grn[0]}: pay for goods received, hold ${fmt(r2(amount - pay))}`); }
      if (due <= friday) {
        decision = due < today ? "PAY_NOW" : "PAY_FRIDAY";
        payOn = due < today ? today : due < friday ? due : friday;
      } else {
        payOn = friday;
        while (addDays(payOn, 7) <= due) payOn = addDays(payOn, 7);
        while (settings.holidays.includes(payOn)) payOn = addDays(payOn, -1);
        decision = "SCHEDULE";
      }
      if (!b["PO No"]) notes.push("no PO: confirm delivery proof first");
    }
    if (!seen.has(dupKey)) seen.set(dupKey, b["Bill No"]);

    let bankRisk: BillLine["bankRisk"] = null;
    let account = v["Bank A/c (last 4)"] ?? "";
    if (v["Bank Details Changed On"]) {
      const via = v["Change Requested Via"] ?? "";
      const from = via.match(/[\w.+-]+@([\w.-]+)/)?.[1]?.toLowerCase();
      const known = v["Accounts Email"]?.split("@")[1]?.toLowerCase();
      const oldLast4 = via.match(/old A\/c ending (\d{4})/i)?.[1] ?? "";
      const vendorKey = `bank:${code}:${account}`;
      const verified = dec.get(vendorKey)?.note.match(/^\d{4}/)?.[0] ?? "";
      bankRisk = { vendorKey, newLast4: account, oldLast4, suspect: !!from && !!known && from !== known, via, verified };
      account = verified;
    }
    const key = `bill:${b["Bill No"]}:${pay}`;
    const prepared = dec.has("prepare:" + key);
    const released = prepared && dec.has("release:" + key) && (!bankRisk || !!bankRisk.verified);
    const discount = (v["Early Pay Discount"] ?? "").match(/(\d+)% .*?(\d+) days/);
    if (discount && pay) {
      const end = addDays(billed, +discount[2]);
      notes.push(end < today ? `${discount[1]}% discount window closed ${end}` : `${discount[1]}% discount till ${end}`);
    }
    bills.push({
      key, bill: b["Bill No"], vendorCode: code, vendor: name, vendorInvoice: b["Vendor Invoice No"], msme, amount, pay, due,
      daysLate: pay ? Math.max(0, diffDays(today, due)) : 0, decision, payOn, notes, noPO: !b["PO No"], account, bankRisk,
      stage: released ? "released" : prepared ? "prepared" : "open",
    });
  }

  // ---- cash floor on the salary account
  const salary = last.get(settings.salaryBank);
  const projection: { date: string; balance: number }[] = [];
  if (salary) {
    let bal = salary.balance;
    projection.push({ date: salary.date, balance: bal });
    for (const d of [...new Set(bills.filter((b) => b.pay).map((b) => b.payOn))].sort()) {
      bal = r2(bal - sum(bills.filter((b) => b.pay && b.payOn === d), (b) => b.pay));
      projection.push({ date: d, balance: bal });
    }
  }

  const net = r2(gross - [...unapplied.values()].reduce((a, b) => a + b, 0));
  return {
    today, asOf, holdDate, friday, receipts: outReceipts, otherCredits,
    invoices: openItems.map((i) => ({ ...i, customer: custName(i.cust) })),
    unapplied: [...unapplied].map(([c, amount]) => ({ customer: custName(c), amount })),
    holds, bills, pendingCreditNotes, dso,
    cash: { balances: [...last.values()].map((t) => ({ bank: t.bank, balance: t.balance, date: t.date })), projection },
    totals: { gross, net, overdue: sum(openItems.filter((i) => i.due < asOf), (i) => i.open) },
    issues, missing,
  };
}
