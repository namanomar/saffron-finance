/** Postgres in production (DATABASE_URL). Embedded PGlite on a local folder otherwise. */
import type { Decision, Doc, DocKind, Role, Settings } from "./types";

type Query = <T = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<T[]>;

const SCHEMA = [
  `create table if not exists documents (id serial primary key, kind text not null, name text not null,
     rows text not null, uploaded_by text not null, uploaded_at timestamptz not null default now())`,
  `create table if not exists decisions (id serial primary key, key text not null, action text not null,
     note text not null default '', actor text not null, role text not null, at timestamptz not null default now())`,
  `create table if not exists settings (id int primary key, value text not null)`,
  `create table if not exists runs (id serial primary key, at timestamptz not null default now(),
     trigger text not null, summary text not null)`,
];

const globalDb = globalThis as unknown as { __db?: Promise<Query> };

async function connect(): Promise<Query> {
  let query: Query;
  if (process.env.DATABASE_URL) {
    const { default: postgres } = await import("postgres");
    const sql = postgres(process.env.DATABASE_URL, { max: 3, prepare: false });
    query = async <T>(text: string, params: unknown[] = []) => (await sql.unsafe(text, params as never[])) as unknown as T[];
  } else {
    if (process.env.VERCEL) throw new Error("DATABASE_URL is not set");
    const { PGlite } = await import("@electric-sql/pglite");
    const { mkdirSync } = await import("node:fs");
    mkdirSync(".data", { recursive: true });
    const pg = new PGlite(".data/pg");
    query = async <T>(text: string, params: unknown[] = []) => (await pg.query<T>(text, params)).rows;
  }
  for (const s of SCHEMA) await query(s);
  return query;
}

export function db(): Promise<Query> {
  globalDb.__db ??= connect().catch((e) => { globalDb.__db = undefined; throw e; });
  return globalDb.__db;
}

export const DEFAULT_SETTINGS: Settings = {
  asOf: "2026-11-30", today: "", holdAfterDays: 15, smallBalance: 5000, salaryFloor: 1_000_000,
  salaryBank: "Northstar", msme: [], holidays: ["2026-12-25"],
};

const iso = (d: unknown) => new Date(d as string).toISOString();

export async function getDocs(): Promise<Doc[]> {
  const q = await db();
  const rows = await q<Record<string, string>>("select * from documents order by id");
  return rows.map((r) => ({ id: Number(r.id), kind: r.kind as DocKind, name: r.name, rows: JSON.parse(r.rows), uploadedBy: r.uploaded_by, uploadedAt: iso(r.uploaded_at) }));
}

export async function addDoc(kind: DocKind, name: string, rows: unknown[], by: string) {
  const q = await db();
  await q("insert into documents (kind, name, rows, uploaded_by) values ($1,$2,$3,$4)", [kind, name, JSON.stringify(rows), by]);
}

export async function deleteDoc(id: number) {
  await (await db())("delete from documents where id = $1", [id]);
}

export async function getDecisions(): Promise<Decision[]> {
  const q = await db();
  const rows = await q<Record<string, string>>("select * from decisions order by id");
  return rows.map((r) => ({ key: r.key, action: r.action, note: r.note, actor: r.actor, role: r.role as Role, at: iso(r.at) }));
}

export async function addDecision(key: string, action: string, note: string, role: Role) {
  const q = await db();
  await q("insert into decisions (key, action, note, actor, role) values ($1,$2,$3,$4,$5)", [key, action, note, role, role]);
}

export async function getSettings(): Promise<Settings> {
  const [row] = await (await db())<{ value: string }>("select value from settings where id = 1");
  return { ...DEFAULT_SETTINGS, ...(row ? JSON.parse(row.value) : {}) };
}

export async function saveSettings(s: Settings) {
  await (await db())("insert into settings (id, value) values (1, $1) on conflict (id) do update set value = excluded.value", [JSON.stringify(s)]);
}

export async function addRun(trigger: string, summary: unknown) {
  await (await db())("insert into runs (trigger, summary) values ($1, $2)", [trigger, JSON.stringify(summary)]);
}

export async function getRuns() {
  const rows = await (await db())<Record<string, string>>("select * from runs order by id desc limit 50");
  return rows.map((r) => ({ id: Number(r.id), at: iso(r.at), trigger: r.trigger, summary: JSON.parse(r.summary) as Record<string, number> }));
}
