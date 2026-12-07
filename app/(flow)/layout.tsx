import Link from "next/link";
import { Assistant } from "@/components/agent";
import { Pipeline, type Step } from "@/components/pipeline";
import { logout, rerun, switchRole } from "@/lib/actions";
import { openAccess, requireRole } from "@/lib/auth";
import { inr, short } from "@/lib/dates";
import { postable } from "@/lib/exports";
import { loadState } from "@/lib/service";

export const dynamic = "force-dynamic";

export default async function FlowLayout({ children }: { children: React.ReactNode }) {
  const role = await requireRole();
  const { result: r, settings } = await loadState();

  const loaded = !r.missing.length;
  const review = r.receipts.filter((x) => x.status === "REVIEW" || x.status === "EXCEPTION").length + r.pendingCreditNotes.length;
  const toPost = postable(r).length;
  const stops = r.holds.filter((h) => h.action === "STOP" || h.action === "HOLD").length;
  const toPay = r.bills.filter((b) => b.pay && b.stage !== "released").length;
  const state = (n: number): Step["state"] => (!loaded ? "waiting" : n ? "attention" : "done");
  const steps: Step[] = [
    { href: "/import", label: "Import", state: loaded ? "done" : "attention", note: loaded ? "Files loaded" : `${r.missing.length} missing` },
    { href: "/match", label: "Match", state: loaded ? "done" : "waiting", note: `${r.receipts.filter((x) => x.status === "AUTO").length}/${r.receipts.length} automatic` },
    { href: "/review", label: "Review", state: state(review), note: `${review} waiting` },
    { href: "/post", label: "Post", state: state(toPost), note: `${toPost} ready for Tally` },
    { href: "/collect", label: "Collect", state: state(stops), note: `${stops} stop / hold` },
    { href: "/pay", label: "Pay", state: state(toPay), note: `${toPay} to approve` },
  ];

  // alerts that must be visible on every screen
  const alerts: string[] = [];
  for (const b of r.bills)
    if (b.bankRisk?.suspect && !b.bankRisk.verified && !alerts.some((a) => a.startsWith(b.vendor)))
      alerts.push(`${b.vendor}: bank change to ..${b.bankRisk.newLast4} came from a look-alike email domain. Do not pay that account.`);
  const low = r.cash.projection.find((p) => p.balance < settings.salaryFloor);
  if (low) alerts.push(`${settings.salaryBank} falls to ${inr(low.balance)} on ${short(low.date)}, below the ${inr(settings.salaryFloor)} salary floor.`);

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4 sm:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Saffron Valley Foods</h1>
          <p className="text-sm text-slate-500">{openAccess ? "acting as" : "signed in as"} <b>{role}</b></p>
        </div>
        <div className="flex gap-2">
          <Link href="/history" className="btn-ghost">History &amp; settings</Link>
          <form action={rerun}><button className="btn">Run ▶</button></form>
          {openAccess
            ? <form action={switchRole}><button className="btn-ghost">Switch to {role === "releaser" ? "preparer" : "releaser"}</button></form>
            : <form action={logout}><button className="btn-ghost">Sign out</button></form>}
        </div>
      </header>
      <Pipeline steps={steps} />
      {alerts.map((a) => (
        <div key={a} role="alert" className="rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">⚠ {a}</div>
      ))}
      <main className="pb-16">{children}</main>
      <Assistant />
    </div>
  );
}
