"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "motion/react";
import { Check, CircleAlert } from "lucide-react";

export type Step = { href: string; label: string; state: "done" | "attention" | "waiting"; note: string };

export function Pipeline({ steps }: { steps: Step[] }) {
  const path = usePathname();
  return (
    <nav aria-label="Workflow" className="card !p-3">
      <ol className="flex gap-1 overflow-x-auto">
        {steps.map((s, i) => {
          const active = path === s.href;
          const dot = s.state === "done" ? "bg-emerald-500 text-white" : s.state === "attention" ? "bg-amber-400 text-amber-950" : "bg-slate-200 text-slate-500";
          return (
            <li key={s.href} className="relative min-w-32 flex-1">
              <Link href={s.href} aria-current={active ? "step" : undefined} className="relative block rounded-xl px-3 py-2">
                {active && <motion.span layoutId="active-step" className="absolute inset-0 rounded-xl bg-indigo-50 ring-1 ring-indigo-200" transition={{ type: "spring", stiffness: 380, damping: 32 }} />}
                <span className="relative flex items-center gap-2">
                  <motion.span initial={{ scale: 0.6 }} animate={{ scale: 1 }} className={`grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold ${dot}`}>
                    {s.state === "done" ? <Check size={14} /> : s.state === "attention" ? <CircleAlert size={14} /> : i + 1}
                  </motion.span>
                  <span>
                    <span className="block text-sm font-semibold">{s.label}</span>
                    <span className="block whitespace-nowrap text-xs text-slate-500">{s.note}</span>
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
