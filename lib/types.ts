export type Row = Record<string, string>;

export type DocKind =
  | "sales_register" | "customer_master" | "credit_notes" | "bank" | "branch_invoice"
  | "vendor_master" | "ap_bills";

export type BankRow = {
  bank: string; date: string; desc: string; ref: string;
  withdrawal: number; deposit: number; balance: number;
};

export type BranchInvoice = {
  no: string; date: string; gstin: string; name: string;
  taxable: number; tax: number; printed: number;
};

export type Doc = { id: number; kind: DocKind; name: string; rows: unknown[]; uploadedBy: string; uploadedAt: string };

export type Settings = {
  asOf: string;            // receivables cut-off
  today: string;           // blank = real date in India
  holdAfterDays: number;
  smallBalance: number;
  salaryFloor: number;
  salaryBank: string;
  msme: string[];          // vendor codes confirmed as micro / small
  holidays: string[];
};

export type Decision = { key: string; action: string; note: string; actor: string; role: Role; at: string };
export type Role = "preparer" | "releaser";

export type Alloc = { inv: string; cash: number; tds: number; disc: number };

export type ReceiptStatus = "AUTO" | "REVIEW" | "EXCEPTION" | "BOUNCED" | "ACCEPTED" | "REJECTED";

export type Receipt = {
  key: string; bank: string; date: string; ref: string; desc: string; amount: number;
  customer: string; customerCode: string; alloc: Alloc[]; flags: string[]; bounced: string;
  status: ReceiptStatus; posted: boolean; blocked: string[];
};

export type Invoice = {
  no: string; date: string; due: string; cust: string; customer: string;
  taxable: number; total: number; cn: number; open: number; source: "Tally" | "Branch";
};

export type Hold = {
  code: string; customer: string; action: "STOP" | "HOLD" | "CHASE" | "SUPPLY";
  netOpen: number; overdue: number; oldest: number; reason: string; overridden?: string;
};

export type BillLine = {
  key: string; bill: string; vendorCode: string; vendor: string; vendorInvoice: string; msme: boolean;
  amount: number; pay: number; due: string; daysLate: number;
  decision: "PAY_NOW" | "PAY_FRIDAY" | "SCHEDULE" | "PAID" | "DUPLICATE" | "UNAPPROVED";
  payOn: string; notes: string[]; noPO: boolean; account: string;
  bankRisk: null | { vendorKey: string; newLast4: string; oldLast4: string; suspect: boolean; via: string; verified: string };
  stage: "open" | "prepared" | "released";
};

export type Result = {
  today: string; asOf: string; holdDate: string; friday: string;
  receipts: Receipt[]; otherCredits: BankRow[]; invoices: Invoice[];
  unapplied: { customer: string; amount: number }[];
  holds: Hold[]; bills: BillLine[];
  pendingCreditNotes: { no: string; customer: string; invoice: string; amount: number; reason: string }[];
  dso: { month: number; onTerms: number; targetReceivables: number; forecastReceivables: number };
  cash: { balances: { bank: string; balance: number; date: string }[]; projection: { date: string; balance: number }[] };
  totals: { gross: number; net: number; overdue: number };
  issues: string[];
  missing: DocKind[];
};
