"use client";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ReactNode } from "react";
import { useLoad } from "./ui";

type User = { id: number; name: string; role: string };
const NAV = [
  { href: "/dashboard", label: "Dashboard", icon: "▦", min: 1 },
  { href: "/inbox", label: "Inbox", icon: "✉", min: 1 },
  { href: "/leads", label: "Leads", icon: "☰", min: 1 },
  { href: "/campaigns", label: "Campaigns", icon: "➤", min: 2 },
  { href: "/visits", label: "Site visits", icon: "⌂", min: 1 },
  { href: "/flow", label: "Auto-reply flow", icon: "⚙", min: 2 },
  { href: "/team", label: "Team", icon: "☺", min: 3 },
];
const RANK: Record<string, number> = { agent: 1, manager: 2, admin: 3 };

export default function Shell({ user, dryRun, children }: { user: User; dryRun: boolean; children: ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const { data } = useLoad<{ counts: { unread: number; needs: number } }>("/api/chats?filter=none", 15000);
  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
    router.refresh();
  }
  return (
    <div className="flex h-screen flex-col md:flex-row">
      <aside className="flex shrink-0 items-center gap-1 border-b border-line bg-white px-2 py-1.5 md:w-56 md:flex-col md:items-stretch md:border-b-0 md:border-r md:p-3">
        <div className="flex items-center gap-2 px-1 md:mb-4 md:px-2 md:py-1">
          <Image src="/logo.png" alt="Sarvatra Energy" width={38} height={32} priority />
          <div className="hidden leading-tight md:block">
            <div className="text-sm font-semibold">WhatsApp Desk</div>
            <div className="text-[11px] text-mute">Sarvatra Energy</div>
          </div>
        </div>
        <nav className="flex flex-1 gap-1 overflow-x-auto md:flex-col md:overflow-visible">
          {NAV.filter((n) => RANK[user.role] >= n.min).map((n) => {
            const on = path.startsWith(n.href);
            return (
              <Link key={n.href} href={n.href} className={`flex items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-sm ${on ? "bg-brand-soft font-semibold text-brand" : "text-ink hover:bg-canvas"}`}>
                <span className="hidden w-4 text-center md:inline">{n.icon}</span>
                {n.label}
                {n.href === "/inbox" && data?.counts?.needs ? <span className="ml-auto rounded-full bg-accent px-1.5 text-[11px] font-semibold text-white">{data.counts.needs}</span> : null}
              </Link>
            );
          })}
        </nav>
        <div className="hidden border-t border-line pt-3 md:block">
          {dryRun ? <div className="mb-2 rounded-lg bg-amber-50 px-2.5 py-2 text-[11px] leading-snug text-amber-800">Test mode: WhatsApp abhi connect nahi hai. Koi message asli customer ko nahi jayega.</div> : null}
          <div className="px-2 text-sm font-medium">{user.name}</div>
          <div className="px-2 text-[11px] capitalize text-mute">{user.role}</div>
          <button onClick={logout} className="mt-2 w-full rounded-lg px-2 py-1.5 text-left text-sm text-mute hover:bg-canvas">Logout</button>
        </div>
        <button onClick={logout} className="rounded-lg px-2 py-1.5 text-sm text-mute md:hidden">Logout</button>
      </aside>
      <main className="min-h-0 min-w-0 flex-1">{children}</main>
    </div>
  );
}
