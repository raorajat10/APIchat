"use client";
import { ReactNode, useEffect, useRef, useState } from "react";
import { Card } from "@/components/ui";
import type { DirectorReport, TelecallerReport } from "@/lib/director";

// Small pieces shared by the parts of /director (layout of 29 Dec 2026).

export const inr = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");
export const lakh = (n: number) => (n >= 100000 ? "₹" + (n / 100000).toFixed(n >= 1e7 ? 0 : 1) + " L" : inr(n));
export const dmy = (iso: string) => (iso ? new Date(iso + "T00:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short" }) : "");
export const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
export const dd = (iso: string) => iso.slice(8, 10) + "/" + iso.slice(5, 7);
export const mon = (ym: string) => new Date(ym + "-01T00:00:00").toLocaleDateString("en-IN", { month: "short" });
export const money = (n: number | null) => (n === null ? "—" : inr(n));
export const cumulative = (v: number[]) => v.reduce<number[]>((a, x) => [...a, (a[a.length - 1] ?? 0) + x], []);
// "78.0 kW · 5 kW khaali": orders whose "System Size (kW)" is empty count as 0.
export const kwLabel = (kw: number, noKw?: number) => `${kw.toFixed(1)} kW${noKw ? ` · ${noKw} kW khaali` : ""}`;

// The list behind a Dashboard number (DashList.tsx); undefined for 0 = not clickable.
export type DashPick = { title: string; key: string; when?: "month"; tc?: string; n: number };
export type Show = (title: string, key: string, n: number, o?: { when?: "month"; tc?: string }) => (() => void) | undefined;

export const team = (r: DirectorReport) => {
  const tc = r.presales.filter((t) => t.ok);
  return { tc, sum: (f: (t: TelecallerReport) => number) => tc.reduce((a, t) => a + f(t), 0) };
};

// A part that fits the screen on a laptop: its children share the height, long lists scroll inside.
export const Fill = ({ children }: { children: ReactNode }) => <div className="flex flex-col gap-3 md:h-full md:min-h-0">{children}</div>;

// A card with a fixed title; the content scrolls inside it (sticky table headers stay visible).
export function ScrollCard({ title, note, children, className = "" }: { title: ReactNode; note?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <Card className={`flex min-w-0 flex-col md:min-h-0 ${className}`}>
      <div className="flex shrink-0 flex-wrap items-baseline gap-x-3 px-4 pb-2 pt-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        {note ? <span className="text-xs text-mute">{note}</span> : null}
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-4 pb-3">{children}</div>
    </Card>
  );
}

// Table with a sticky header; "num" columns are right-aligned together with their header.
export type Col = { h: string; num?: boolean; cls?: string };
export function DataTable({ cols, rows, empty, min = 560 }: { cols: Col[]; rows: ReactNode[][]; empty: string; min?: number }) {
  if (!rows.length) return <p className="text-sm text-mute">{empty}</p>;
  const cls = (c: Col, i: number) => `${i < cols.length - 1 ? "pr-4" : ""} ${c.num ? "whitespace-nowrap text-right tabular-nums" : ""} ${c.cls ?? ""}`;
  return (
    <table className="w-full text-sm" style={{ minWidth: min }}>
      <thead className="sticky top-0 z-[1] bg-white text-left text-xs text-mute">
        <tr>{cols.map((c, i) => <th key={c.h} className={`whitespace-nowrap py-2 font-medium ${cls({ ...c, cls: "" }, i)}`}>{c.h}</th>)}</tr>
      </thead>
      <tbody>{rows.map((r, k) => <tr key={k} className="border-t border-line align-top">{r.map((x, i) => <td key={i} className={`py-2 ${cls(cols[i], i)}`}>{x}</td>)}</tr>)}</tbody>
    </table>
  );
}

// Charts, 2 per row, sized so that all rows fit the screen without scrolling.
const CHART_EXTRA = 82; // card padding + title + legend
export function ChartGrid({ rows, children }: { rows: number; children: (height: number) => ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [h, setH] = useState(200);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const wide = window.matchMedia("(min-width: 1024px)");
    const fit = () => setH(wide.matches ? Math.max(120, Math.min(340, Math.floor((el.clientHeight - (rows - 1) * 12) / rows) - CHART_EXTRA)) : 200);
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [rows]);
  return <div ref={ref} className="md:h-full md:min-h-0"><div className="grid gap-3 lg:grid-cols-2">{children(h)}</div></div>;
}

export function Part({ title, note, children, className = "" }: { title?: string; note?: string; children: ReactNode; className?: string }) {
  return (
    <Card className={`shrink-0 px-4 py-3 ${className}`}>
      {title ? (
        <div className="mb-2 flex flex-wrap items-baseline gap-x-3">
          <h2 className="text-sm font-semibold">{title}</h2>
          {note ? <span className="text-xs text-mute">{note}</span> : null}
        </div>
      ) : null}
      {children}
    </Card>
  );
}

export function ChartBox({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-w-0 rounded-xl border border-line bg-white p-3">
      <h3 className="mb-2 text-xs font-semibold text-mute">{title}</h3>
      {children}
    </div>
  );
}

export function Tile({ label, value, sub, tone, onClick }: { label: string; value: ReactNode; sub?: string; tone?: "bad"; onClick?: () => void }) {
  const Box = onClick ? "button" : "div";
  return (
    <Box onClick={onClick} title={onClick ? "List dekho" : undefined} className={`rounded-xl border p-3 text-left ${onClick ? "cursor-pointer hover:border-brand hover:shadow-sm" : ""} ${tone === "bad" ? "border-red-200 bg-red-50" : "border-line bg-white"}`}>
      <div className="text-xs text-mute">{label}</div>
      <div className={`mt-1 text-2xl font-semibold tabular-nums ${tone === "bad" ? "text-accent" : ""}`}>{value}</div>
      {sub ? <div className="text-xs text-mute">{sub}</div> : null}
      {onClick ? <div className="text-[10px] text-brand">list dekho</div> : null}
    </Box>
  );
}

export function Bar({ v, of, onClick, right }: { v: number; of: number; onClick?: () => void; right?: boolean }) {
  const p = of ? Math.min(100, pct(v, of)) : 0;
  const color = !of ? "bg-slate-300" : p >= 80 ? "bg-emerald-500" : p >= 50 ? "bg-amber-400" : "bg-accent";
  return (
    <div className={right ? "ml-auto w-24 text-right" : "min-w-[84px]"}>
      <div className="tabular-nums">{onClick ? <button onClick={onClick} title="List dekho" className="font-bold underline decoration-dotted underline-offset-2 hover:text-brand">{v}</button> : <b>{v}</b>}{of ? <span className="text-xs text-mute"> / {of}</span> : null}</div>
      <div className="mt-1 h-1.5 rounded-full bg-canvas"><div className={`h-1.5 rounded-full ${color}`} style={{ width: `${p}%` }} /></div>
    </div>
  );
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return <div className="flex items-center justify-between gap-3 border-t border-line py-1.5 text-sm first:border-t-0"><span className="text-mute">{label}</span><span className="text-right">{children}</span></div>;
}

export function List({ rows, empty }: { rows: [ReactNode, ReactNode, ReactNode][]; empty: string }) {
  if (!rows.length) return <p className="text-sm text-mute">{empty}</p>;
  return (
    <ul className="divide-y divide-line rounded-xl border border-line">
      {rows.map(([a, b, c], i) => (
        <li key={i} className="flex items-center gap-3 px-3 py-2 text-sm">
          <div className="min-w-0 flex-1"><div className="truncate font-medium">{a}</div><div className="truncate text-xs text-mute">{b}</div></div>
          <div className="shrink-0 text-right">{c}</div>
        </li>
      ))}
    </ul>
  );
}

export const Empty = ({ text }: { text: string }) => <p className="rounded-lg bg-canvas px-3 py-3 text-sm text-mute">{text}</p>;

export const SubLink = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => <button onClick={onClick} className="cursor-pointer underline decoration-dotted underline-offset-2 hover:text-brand">{children}</button>;
