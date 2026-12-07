/** Search by meaning over the computed records, using OpenAI embeddings. */
import { openai } from "./openai";
import type { Result } from "./types";

const cache = new Map<string, number[]>();

async function embed(texts: string[]) {
  const missing = [...new Set(texts)].filter((t) => !cache.has(t));
  for (let i = 0; i < missing.length; i += 100) {
    const input = missing.slice(i, i + 100);
    const { data } = await openai<{ data: { index: number; embedding: number[] }[] }>("embeddings", { model: "text-embedding-3-small", input });
    for (const d of data) cache.set(input[d.index], d.embedding);
  }
  return texts.map((t) => cache.get(t)!);
}

function records(r: Result): string[] {
  const line = (type: string, o: object) => `${type} ${JSON.stringify(o)}`;
  return [
    ...r.receipts.map((x) => line("receipt", x)),
    ...r.invoices.map((x) => line("invoice", x)),
    ...r.bills.map((x) => line("vendor bill", x)),
    ...r.holds.map((x) => line("supply decision", x)),
    ...r.otherCredits.map((x) => line("non-customer bank credit", x)),
    ...r.issues.map((x) => `data problem: ${x}`),
  ];
}

export async function searchRecords(r: Result, query: string, top = 8) {
  const docs = records(r);
  if (!docs.length || !query.trim()) return [];
  const [q, ...vectors] = await embed([query.slice(0, 500), ...docs]);
  // OpenAI embeddings are unit length, so the dot product is the cosine similarity
  return vectors.map((v, i) => ({ score: v.reduce((s, x, j) => s + x * q[j], 0), record: docs[i] }))
    .sort((a, b) => b.score - a.score).slice(0, top);
}
