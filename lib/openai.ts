/** Minimal OpenAI calls over fetch. The key stays on the server. */
export class OpenAIError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function openai<T>(path: string, body: object): Promise<T> {
  const res = await fetch(`https://api.openai.com/v1/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120_000),
  });
  const json = await res.json();
  if (!res.ok) throw new OpenAIError(res.status, json.error?.message ?? "request failed");
  return json as T;
}

export const chatModel = () => process.env.OPENAI_MODEL || "gpt-4.1";
