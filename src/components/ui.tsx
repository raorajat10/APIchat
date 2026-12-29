"use client";
import { ReactNode, useCallback, useEffect, useState } from "react";

export async function api<T = Record<string, unknown>>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(path, {
    method: opts.method || (opts.body ? "POST" : "GET"),
    headers: opts.body ? { "Content-Type": "application/json" } : undefined,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (res.status === 401 && typeof window !== "undefined") {
    window.location.reload();
    throw new Error("Login zaroori hai.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || "Kuch galat ho gaya.");
  return data as T;
}

// Loads data, refreshes on an interval, and exposes a manual reload.
export function useLoad<T>(path: string | null, everyMs = 0) {
  // Data is stored with the path it came from, so a slow response for an old
  // path can never show up under a new one.
  const [state, setState] = useState<{ path: string | null; data: T | null; error: string }>({ path: null, data: null, error: "" });
  const reload = useCallback(async () => {
    if (!path) return;
    try {
      const d = await api<T>(path);
      setState({ path, data: d, error: "" });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setState((s) => ({ path, data: s.path === path ? s.data : null, error: msg }));
    }
  }, [path]);
  useEffect(() => {
    const first = setTimeout(reload, 0);
    const t = everyMs
      ? setInterval(() => {
          if (!document.hidden) reload();
        }, everyMs)
      : null;
    return () => {
      clearTimeout(first);
      if (t) clearInterval(t);
    };
  }, [reload, everyMs]);
  const match = state.path === path;
  return { data: match ? state.data : null, error: match ? state.error : "", reload };
}

export function Button({ children, onClick, kind = "primary", disabled, type = "button", className = "" }: { children: ReactNode; onClick?: () => void; kind?: "primary" | "ghost" | "danger"; disabled?: boolean; type?: "button" | "submit"; className?: string }) {
  const styles = {
    primary: "bg-brand text-white hover:bg-brand-dark",
    ghost: "bg-white text-ink border border-line hover:bg-canvas",
    danger: "bg-white text-accent border border-line hover:bg-red-50",
  }[kind];
  return (
    <button type={type} onClick={onClick} disabled={disabled} className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition disabled:opacity-50 disabled:cursor-not-allowed ${styles} ${className}`}>
      {children}
    </button>
  );
}

export const inputCls = "w-full rounded-lg border border-line bg-white px-3 py-2 text-sm outline-none focus:border-brand";

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-mute">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-xs text-mute">{hint}</span> : null}
    </label>
  );
}

const STAGE_COLORS: Record<string, string> = {
  Hot: "bg-red-100 text-red-700",
  "Visit booked": "bg-emerald-100 text-emerald-700",
  Converted: "bg-emerald-100 text-emerald-700",
  Interested: "bg-amber-100 text-amber-800",
  "Quote sent": "bg-amber-100 text-amber-800",
  Qualified: "bg-blue-100 text-blue-700",
  "Opted out": "bg-slate-200 text-slate-600",
  "Not now": "bg-slate-100 text-slate-600",
};
export function Badge({ children, tone }: { children: ReactNode; tone?: string }) {
  const cls = tone ?? STAGE_COLORS[String(children)] ?? "bg-slate-100 text-slate-700";
  return <span className={`inline-block whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-medium ${cls}`}>{children}</span>;
}

// fill: the screen lays out and scrolls its own content (Director dashboard).
export function Page({ title, sub, actions, children, fill }: { title: string; sub?: string; actions?: ReactNode; children: ReactNode; fill?: boolean }) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className={`flex flex-wrap items-center gap-3 border-b border-line bg-white px-5 ${fill ? "py-2 md:py-3" : "py-3.5"}`}>
        <div className="min-w-0 flex-1">
          <h1 className="text-base font-semibold">{title}</h1>
          {sub ? <p className={`text-xs text-mute ${fill ? "max-md:line-clamp-2" : ""}`}>{sub}</p> : null}
        </div>
        {actions}
      </div>
      <div className={fill ? "min-h-0 flex-1" : "min-h-0 flex-1 overflow-auto p-5"}>{children}</div>
    </div>
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-xl border border-line bg-white ${className}`}>{children}</div>;
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="max-h-[90vh] w-full max-w-lg overflow-auto rounded-2xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center">
          <h2 className="flex-1 text-base font-semibold">{title}</h2>
          <button onClick={onClose} className="rounded-md px-2 py-1 text-mute hover:bg-canvas" aria-label="Close">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function phone(wa: string) {
  return wa.length === 12 && wa.startsWith("91") ? `+91 ${wa.slice(2, 7)} ${wa.slice(7)}` : "+" + wa;
}
export function when(v: string | null | undefined) {
  if (!v) return "";
  const d = new Date(v);
  const now = new Date();
  return d.toDateString() === now.toDateString()
    ? d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
}
