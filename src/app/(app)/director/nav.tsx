"use client";
import { ReactNode, useEffect, useRef } from "react";

// Menu and tabs of /director. The open part and tab live in the URL (?tab=ads&sub=adwise),
// so a reload or a shared link opens the same screen. Old links: ?view=tl | tc.

export type Tab = "overview" | "telecalling" | "field" | "ads" | "paisa" | "whatsapp" | "complaints" | "check";
type Sub = { key: string; label: string; admin?: boolean };
type Item = { key: Tab; label: string; icon: ReactNode; subs: Sub[] };

const I = ({ d }: { d: string }) => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="shrink-0"><path d={d} /></svg>
);

export const MENU: Item[] = [
  { key: "overview", label: "Overview", icon: <I d="M4 4h7v7H4zM13 4h7v4h-7zM13 11h7v9h-7zM4 14h7v6H4z" />, subs: [] },
  { key: "telecalling", label: "Telecalling", icon: <I d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A15 15 0 0 1 4 5a1 1 0 0 1 1-1z" />,
    subs: [{ key: "aaj", label: "Aaj" }, { key: "chart", label: "30 din ke chart" }, { key: "review", label: "Telecaller Review" }] },
  { key: "field", label: "Field sales", icon: <I d="M12 21s-7-6-7-11a7 7 0 0 1 14 0c0 5-7 11-7 11zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z" />,
    subs: [{ key: "visits", label: "Aaj ki visits" }, { key: "result", label: "Result baaki" }, { key: "staff", label: "Staff-wise" }, { key: "orders", label: "Orders" }, { key: "deals", label: "Bade deals" }, { key: "chart", label: "Chart" }, { key: "review", label: "TL Review" }] },
  { key: "ads", label: "Ads", icon: <I d="M4 10v4h3l8 4V6l-8 4H4zM18.5 9a4 4 0 0 1 0 6M8 14l1 6h2" />,
    subs: [{ key: "overview", label: "Overview" }, { key: "chart", label: "Roz ke chart" }, { key: "adwise", label: "Ad-wise" }, { key: "uncalled", label: "Call nahi hui" }, { key: "paisa", label: "Ads ka Paisa", admin: true }, { key: "weekly", label: "Hafta-vaar", admin: true }] },
  { key: "paisa", label: "Paisa", icon: <I d="M7 5h10M7 9h10M7 5h3a4 4 0 0 1 0 8H7l7 7" />, subs: [{ key: "emi", label: "Advance aur EMI" }, { key: "chart", label: "EMI chart" }] },
  { key: "whatsapp", label: "WhatsApp & RCS", icon: <I d="M4 20l1.3-4A8 8 0 1 1 8 18.7zM9 10h6M9 13h4" />, subs: [{ key: "aaj", label: "Aaj" }, { key: "chart", label: "30 din ke chart" }] },
  { key: "complaints", label: "Complaints", icon: <I d="M12 4l9 16H3zM12 10v4M12 17v.01" />, subs: [] },
  { key: "check", label: "Data ki jaanch", icon: <I d="M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5L20 20M8 10.5l2 2 3-3.5" />, subs: [] },
];

export const subsOf = (tab: Tab, admin: boolean) => MENU.find((m) => m.key === tab)!.subs.filter((s) => admin || !s.admin);

const EVENT = "director-view";
export function subscribeView(cb: () => void) {
  window.addEventListener("popstate", cb);
  window.addEventListener(EVENT, cb);
  return () => {
    window.removeEventListener("popstate", cb);
    window.removeEventListener(EVENT, cb);
  };
}
// "ads/adwise" (a string, so useSyncExternalStore can compare it).
export function readView(): string {
  const p = new URLSearchParams(window.location.search);
  const item = MENU.find((m) => m.key === p.get("tab"));
  if (!item) {
    const old = p.get("view");
    return old === "tl" ? "field/review" : old === "tc" ? "telecalling/review" : "overview/";
  }
  return `${item.key}/${(item.subs.find((s) => s.key === p.get("sub")) ?? item.subs[0])?.key ?? ""}`;
}
export function go(tab: Tab, sub?: string) {
  const u = new URL(window.location.href);
  u.searchParams.delete("view");
  u.searchParams.set("tab", tab);
  if (sub) u.searchParams.set("sub", sub);
  else u.searchParams.delete("sub");
  window.history.replaceState(null, "", u.toString());
  window.dispatchEvent(new Event(EVENT));
}

const Count = ({ n }: { n?: number }) => (n ? <span className="rounded-full bg-accent px-1.5 text-[11px] font-semibold leading-[18px] tabular-nums text-white">{n}</span> : null);

// On a phone the rows scroll sideways: bring the open one into view.
function useInView(key: string) {
  const ref = useRef<HTMLButtonElement>(null);
  // Braces matter: new Chrome returns a promise here, which React would call as a cleanup.
  useEffect(() => {
    void ref.current?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [key]);
  return ref;
}

export function Menu({ tab, badges }: { tab: Tab; badges: Partial<Record<string, number>> }) {
  const open = useInView(tab);
  return (
    <nav aria-label="Director dashboard" className="flex shrink-0 gap-1 overflow-x-auto border-b border-line bg-white px-2 py-1.5 [scrollbar-width:none] md:w-[196px] md:flex-col md:overflow-y-auto md:border-b-0 md:border-r md:p-2.5">
      {MENU.map((m) => (
        <button key={m.key} ref={tab === m.key ? open : undefined} onClick={() => go(m.key)} aria-current={tab === m.key ? "page" : undefined}
          className={`flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm ${tab === m.key ? "bg-brand-soft font-semibold text-brand" : "hover:bg-canvas"}`}>
          {m.icon}{m.label}<span className="ml-auto flex"><Count n={badges[m.key]} /></span>
        </button>
      ))}
    </nav>
  );
}

export function Tabs({ tab, sub, admin, badges }: { tab: Tab; sub: string; admin: boolean; badges: Partial<Record<string, number>> }) {
  const subs = subsOf(tab, admin);
  const open = useInView(`${tab}/${sub}/${admin}`);
  if (!subs.length) return null;
  return (
    <div className="flex shrink-0 gap-1 overflow-x-auto overflow-y-hidden border-b border-line bg-white px-3 [scrollbar-width:none]">
      {subs.map((s) => (
        <button key={s.key} ref={sub === s.key ? open : undefined} onClick={() => go(tab, s.key)} aria-current={sub === s.key ? "true" : undefined}
          className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm ${sub === s.key ? "border-brand font-semibold text-brand" : "border-transparent text-mute hover:text-ink"}`}>
          {s.label}<Count n={badges[`${tab}/${s.key}`]} />
        </button>
      ))}
    </div>
  );
}
