const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DAY = 86_400_000;

const make = (y: number, m: number, d: number) => {
  const t = new Date(Date.UTC(y, m - 1, d));
  if (t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) throw new Error(`Invalid date ${d}-${m}-${y}`);
  return t.toISOString().slice(0, 10);
};

/** Accepts 2026-11-30, 30/11/2026, 30/11/26, 30-11-2026, 30-Nov-2026. Always day-first. */
export function parseDate(s: string): string {
  const v = s.trim();
  let m = v.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return make(+m[1], +m[2], +m[3]);
  m = v.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})$/);
  if (m) return make(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
  m = v.match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/);
  if (m) return make(+m[3], MONTHS.indexOf(m[2].toLowerCase()) + 1, +m[1]);
  throw new Error(`Unrecognised date "${s}"`);
}

const ms = (iso: string) => Date.parse(iso + "T00:00:00Z");
export const addDays = (iso: string, n: number) => new Date(ms(iso) + n * DAY).toISOString().slice(0, 10);
export const diffDays = (a: string, b: string) => Math.round((ms(a) - ms(b)) / DAY);
export const weekday = (iso: string) => new Date(ms(iso)).getUTCDay();
export const todayIndia = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
export const short = (iso: string) =>
  iso ? new Date(ms(iso)).toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" }) : "";
export const inr = (n: number) => "₹" + n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
