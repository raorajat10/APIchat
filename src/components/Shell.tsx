"use client";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ReactNode, useEffect, useState } from "react";
import { Button, Field, Modal, api, inputCls, useLoad } from "./ui";

type User = { id: number; name: string; role: string };
// Who sees which screen. Manager: only Director, Dashboard, Inbox, Leads and Site visits (owner's rule 11 Dec 2026;
// Director added 12 Dec 2026, and the API also checks settings "director".access).
const NAV = [
  { href: "/director", label: "Director", icon: "★", roles: ["manager", "admin"] },
  { href: "/dashboard", label: "Dashboard", icon: "▦", roles: ["agent", "manager", "admin"] },
  { href: "/inbox", label: "Inbox", icon: "✉", roles: ["agent", "manager", "admin"] },
  { href: "/leads", label: "Leads", icon: "☰", roles: ["agent", "manager", "admin"] },
  { href: "/campaigns", label: "Campaigns", icon: "➤", roles: ["admin"] },
  { href: "/auto", label: "Auto campaign", icon: "⟳", roles: ["admin"] },
  { href: "/visits", label: "Site visits", icon: "⌂", roles: ["agent", "manager", "admin"] },
  { href: "/rcs", label: "RCS", icon: "◈", roles: ["manager", "admin"] },
  { href: "/flow", label: "Auto-reply flow", icon: "⚙", roles: ["admin"] },
  { href: "/team", label: "Team", icon: "☺", roles: ["admin"] },
];

export default function Shell({ user, dryRun, children }: { user: User; dryRun: boolean; children: ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const nav = NAV.filter((n) => n.roles.includes(user.role));
  // The Director dashboard has its own menu: from md up this one shrinks to a narrow icon rail.
  const rail = path.startsWith("/director");
  const allowed = nav.some((n) => path.startsWith(n.href));
  const { data } = useLoad<{ counts: { unread: number; needs: number } }>("/api/chats?filter=none", 15000);
  const home = nav[0]?.href ?? "/leads";
  useEffect(() => {
    if (!allowed) router.replace(home);
  }, [allowed, home, router]);
  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
    router.refresh();
  }
  return (
    <div className="flex h-screen flex-col md:flex-row">
      <aside className={`flex shrink-0 items-center gap-1 border-b border-line bg-white px-2 py-1.5 md:flex-col md:items-stretch md:border-b-0 md:border-r ${rail ? "md:w-14 md:p-1.5" : "md:w-56 md:p-3"}`}>
        <div className={`flex items-center gap-2 px-1 md:mb-4 md:py-1 ${rail ? "md:justify-center md:px-0" : "md:px-2"}`}>
          <Image src="/logo.png" alt="Sarvatra Energy" width={38} height={32} priority />
          <div className={`hidden leading-tight ${rail ? "" : "md:block"}`}>
            <div className="text-sm font-semibold">WhatsApp Desk</div>
            <div className="text-[11px] text-mute">Sarvatra Energy</div>
          </div>
        </div>
        <nav className="flex flex-1 gap-1 overflow-x-auto md:flex-col md:overflow-visible">
          {nav.map((n) => {
            const on = path.startsWith(n.href);
            return (
              <Link key={n.href} href={n.href} title={rail ? n.label : undefined} aria-label={rail ? n.label : undefined} className={`flex items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-sm ${rail ? "relative md:justify-center md:px-0" : ""} ${on ? "bg-brand-soft font-semibold text-brand" : "text-ink hover:bg-canvas"}`}>
                <span className="hidden w-4 text-center md:inline">{n.icon}</span>
                {rail ? <span className="md:hidden">{n.label}</span> : n.label}
                {n.href === "/inbox" && data?.counts?.needs ? <span className={`ml-auto rounded-full bg-accent px-1.5 text-[11px] font-semibold text-white ${rail ? "md:absolute md:-top-0.5 md:right-0 md:px-1 md:text-[10px]" : ""}`}>{data.counts.needs}</span> : null}
              </Link>
            );
          })}
        </nav>
        {rail ? (
          <div className="hidden border-t border-line pt-2 text-center md:block">
            {dryRun ? <div title="Test mode: WhatsApp abhi connect nahi hai. Koi message asli customer ko nahi jayega." className="mb-1 rounded bg-amber-50 py-0.5 text-[10px] font-semibold text-amber-800">TEST</div> : null}
            <button onClick={logout} title={`Logout (${user.name})`} aria-label="Logout" className="inline-flex rounded-lg p-2.5 text-mute hover:bg-canvas">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9" /></svg>
            </button>
          </div>
        ) : null}
        <div className={`hidden border-t border-line pt-3 ${rail ? "" : "md:block"}`}>
          {dryRun ? <div className="mb-2 rounded-lg bg-amber-50 px-2.5 py-2 text-[11px] leading-snug text-amber-800">Test mode: WhatsApp abhi connect nahi hai. Koi message asli customer ko nahi jayega.</div> : null}
          <div className="px-2 text-sm font-medium">{user.name}</div>
          <div className="px-2 text-[11px] capitalize text-mute">{user.role}</div>
          <button onClick={logout} className="mt-2 w-full rounded-lg px-2 py-1.5 text-left text-sm text-mute hover:bg-canvas">Logout</button>
        </div>
        <button onClick={logout} className="rounded-lg px-2 py-1.5 text-sm text-mute md:hidden">Logout</button>
      </aside>
      <main className="flex min-h-0 min-w-0 flex-1 flex-col">
        {user.role === "admin" && !dryRun ? <WalletBar /> : null}
        <div className="min-h-0 flex-1">{allowed ? children : null}</div>
      </main>
    </div>
  );
}

type WalletData = { live: boolean; wallet: { amount: number; since: string } | null; month_spent: number | null; spent: number | null; balance: number | null; error: string };
const inr = (n: number) => "₹" + n.toLocaleString("en-IN", { maximumFractionDigits: 2 });

// Admin only: WhatsApp balance = recharge / budget entered here minus what Meta reports as spent.
function WalletBar() {
  const { data, reload } = useLoad<WalletData>("/api/wallet", 10 * 60 * 1000);
  const [open, setOpen] = useState(false);
  if (!data?.live) return null;
  const w = data.wallet;
  const low = w && data.balance !== null && (data.balance < 500 || data.balance < w.amount * 0.1);
  return (
    <div className="flex shrink-0 items-center justify-end gap-3 border-b border-line bg-white px-5 py-1.5 text-sm">
      {data.month_spent !== null ? <span className="text-xs text-mute">Is mahine kharcha: <b className="text-ink">{inr(data.month_spent)}</b></span> : null}
      <button onClick={() => setOpen(true)} title="WhatsApp ka recharge / budget badlein" className={`rounded-full border px-3 py-1 font-semibold ${low ? "border-red-200 bg-red-50 text-accent" : "border-emerald-200 bg-emerald-50 text-emerald-700"}`}>
        {w && data.balance !== null ? `WhatsApp balance: ${inr(data.balance)}` : "WhatsApp balance set karein"}
      </button>
      {data.error ? <span className="text-xs text-accent" title={data.error}>Meta se data nahi aaya</span> : null}
      {open ? <WalletForm data={data} onClose={() => setOpen(false)} onDone={() => { setOpen(false); reload(); }} /> : null}
    </div>
  );
}

function WalletForm({ data, onClose, onDone }: { data: WalletData; onClose: () => void; onDone: () => void }) {
  const [today] = useState(() => new Date(Date.now() + 19800000).toISOString().slice(0, 10));
  const [amount, setAmount] = useState(String(data.wallet?.amount ?? ""));
  const [since, setSince] = useState(data.wallet?.since ?? today);
  const [msg, setMsg] = useState("");
  async function save() {
    try {
      await api("/api/wallet", { method: "PUT", body: { amount: Number(amount), since } });
      onDone();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    }
  }
  return (
    <Modal title="WhatsApp balance" onClose={onClose}>
      <div className="space-y-3">
        <p className="text-xs text-mute">Meta bacha hua balance seedha nahi batata, sirf kharcha batata hai. Isliye: <b>balance = aap ka recharge (ya budget) − us din se Meta ka kharcha</b>. Meta ka kharcha kuch ghante der se update hota hai, isliye yeh andaza hai. Asli bill Meta Business Settings → Billing mein dekhein.</p>
        {data.wallet ? <p className="rounded-lg bg-canvas px-3 py-2 text-sm">{inr(data.wallet.amount)} ({data.wallet.since} se) − kharcha {inr(data.spent ?? 0)} = <b>{inr(data.balance ?? 0)}</b></p> : null}
        <Field label="Recharge / budget (₹)"><input type="number" min={1} className={inputCls} value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label="Kis din se (recharge ki date)"><input type="date" max={today} className={inputCls} value={since} onChange={(e) => setSince(e.target.value)} /></Field>
        <div className="flex items-center gap-3"><Button onClick={save}>Save</Button><span className="text-sm text-accent">{msg}</span></div>
      </div>
    </Modal>
  );
}
