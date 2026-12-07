"use client";

import { MessageCircle, X } from "lucide-react";
import { useRef, useState, useTransition } from "react";
import { askAssistant, confirmProposals } from "@/lib/actions";
import type { ChatTurn, Proposal } from "@/lib/agent";

const STARTERS = ["What needs my attention today?", "Accept all matches waiting for review", "Which customers should we stop supplying?"];

export function Assistant() {
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [input, setInput] = useState("");
  const [busy, start] = useTransition();
  const end = useRef<HTMLDivElement>(null);
  const scroll = () => setTimeout(() => end.current?.scrollIntoView({ behavior: "smooth" }), 50);

  const send = (text: string) => {
    if (!text.trim() || busy) return;
    const next: ChatTurn[] = [...turns, { role: "user", text: text.trim() }];
    setTurns(next); setProposals([]); setInput(""); scroll();
    start(async () => {
      try {
        const reply = await askAssistant(next);
        setTurns([...next, { role: "assistant", text: reply.text }]);
        setProposals(reply.proposals);
      } catch {
        setTurns([...next, { role: "assistant", text: "Could not reach the app. Refresh and try again." }]);
      }
      scroll();
    });
  };

  const confirm = () => start(async () => {
    try {
      const text = await confirmProposals(proposals.map(({ key, action }) => ({ key, action })));
      setTurns((t) => [...t, { role: "assistant", text }]);
      setProposals([]);
    } catch {
      setTurns((t) => [...t, { role: "assistant", text: "Could not save. Refresh and check what was recorded." }]);
    }
    scroll();
  });

  if (!open)
    return <button className="btn fixed bottom-5 right-5 shadow-lg" onClick={() => setOpen(true)}><MessageCircle size={16} /> Ask AI</button>;

  return (
    <section aria-label="AI assistant" className="fixed bottom-5 right-5 z-50 flex h-[34rem] max-h-[85vh] w-[26rem] max-w-[calc(100vw-2.5rem)] flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl">
      <header className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
        <p className="text-sm font-semibold">AI assistant</p>
        <button aria-label="Close" onClick={() => setOpen(false)}><X size={16} /></button>
      </header>
      <div className="flex-1 space-y-3 overflow-y-auto p-4 text-sm" aria-live="polite">
        {!turns.length && STARTERS.map((s) => <button key={s} className="btn-ghost block w-full text-left" onClick={() => send(s)}>{s}</button>)}
        {turns.map((t, i) => (
          <p key={i} className={`whitespace-pre-wrap rounded-2xl px-3 py-2 ${t.role === "user" ? "ml-8 bg-slate-900 text-white" : "mr-8 bg-slate-100"}`}>{t.text}</p>
        ))}
        {proposals.length > 0 && (
          <div className="rounded-2xl border border-indigo-200 bg-indigo-50 p-3">
            <p className="font-semibold">{proposals.length} action(s) waiting for you</p>
            <ul className="my-2 list-disc space-y-1 pl-4 text-xs">{proposals.map((p) => <li key={p.key}>{p.label}</li>)}</ul>
            <div className="flex gap-2">
              <button className="btn" disabled={busy} onClick={confirm}>Confirm all</button>
              <button className="btn-ghost" disabled={busy} onClick={() => setProposals([])}>Cancel</button>
            </div>
          </div>
        )}
        {busy && <p className="text-slate-500">Working…</p>}
        <div ref={end} />
      </div>
      <form className="flex gap-2 border-t border-slate-100 p-3" onSubmit={(e) => { e.preventDefault(); send(input); }}>
        <input className="field" value={input} onChange={(e) => setInput(e.target.value)} placeholder="Message the assistant" aria-label="Message the assistant" maxLength={2000} />
        <button className="btn" disabled={busy || !input.trim()}>Send</button>
      </form>
    </section>
  );
}
