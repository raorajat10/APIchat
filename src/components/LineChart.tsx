"use client";
import { ReactNode, useEffect, useRef, useState } from "react";

// Small dependency-free line chart for the Director dashboard: one y-axis,
// 2px lines, recessive grid, legend (2+ series) plus end labels, and a
// crosshair + tooltip on hover / touch. Colours: validated categorical slots
// (blue, orange, aqua, yellow) in fixed order — a series keeps its colour.
export const SERIES = ["#257de0", "#f47230", "#00b894", "#f2a600"];

// null = no value yet (e.g. a future month): the line stops there.
export type Series = { name: string; values: (number | null)[]; color?: string; dashed?: boolean };

export function LineChart({ labels, series, height = 200, format = (n: number) => n.toLocaleString("en-IN"), empty = "Abhi data nahi." }: {
  labels: string[]; series: Series[]; height?: number; format?: (n: number) => string; empty?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(600);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const all = series.flatMap((s) => s.values).filter((v): v is number => v !== null);
  const lastOf = (s: Series) => { for (let i = s.values.length - 1; i >= 0; i--) if (s.values[i] !== null) return i; return 0; };
  const hasData = all.some((v) => v > 0);
  const pad = { l: 44, r: series.length > 1 ? 24 + Math.max(...series.map((s) => (trim(s.name) + " " + short(s.values[lastOf(s)] ?? 0)).length)) * 6.2 : 16, t: 10, b: 24 };
  const iw = w - pad.l - pad.r, ih = height - pad.t - pad.b;
  const max = niceMax(Math.max(1, ...all));
  const n = labels.length;
  const x = (i: number) => pad.l + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw);
  const y = (v: number) => pad.t + ih - (v / max) * ih;
  const ticks = [0, max / 2, max];
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 70))));
  // End labels: nudge apart so they never overlap.
  const ends = series.map((s, k) => ({ k, y: y(s.values[lastOf(s)] ?? 0) })).sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 13) ends[i].y = ends[i - 1].y + 13;
  const endY = new Map(ends.map((e) => [e.k, e.y]));

  function onMove(clientX: number) {
    const r = ref.current?.getBoundingClientRect();
    if (!r || n < 1) return;
    const px = clientX - r.left;
    setHover(Math.max(0, Math.min(n - 1, Math.round(((px - pad.l) / iw) * (n - 1)))));
  }

  return (
    <div ref={ref} className="relative w-full select-none">
      {series.length > 1 ? (
        <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-mute">
          {series.map((s, k) => (
            <span key={s.name} className="inline-flex items-center gap-1.5">
              <svg width="18" height="8" aria-hidden><line x1="1" y1="4" x2="17" y2="4" stroke={s.color ?? SERIES[k]} strokeWidth="2" strokeDasharray={s.dashed ? "4 3" : undefined} strokeLinecap="round" /></svg>
              {s.name}
            </span>
          ))}
        </div>
      ) : null}
      <svg width={w} height={height} role="img" aria-label={series.map((s) => s.name).join(", ")}
        onMouseMove={(e) => onMove(e.clientX)} onMouseLeave={() => setHover(null)} onTouchStart={(e) => onMove(e.touches[0].clientX)} onTouchMove={(e) => onMove(e.touches[0].clientX)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={pad.l + iw} y1={y(t)} y2={y(t)} stroke="#e7eaee" strokeWidth="1" />
            <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" fontSize="10" fill="#8a94a3">{short(t)}</text>
          </g>
        ))}
        {labels.map((l, i) => (i % every === 0 || i === n - 1) && (i === n - 1 || n - 1 - i >= every * 0.6) ? (
          <text key={i} x={x(i)} y={height - 6} textAnchor="middle" fontSize="10" fill="#8a94a3">{l}</text>
        ) : null)}
        {hasData ? series.map((s, k) => {
          const c = s.color ?? SERIES[k];
          let d = "", pen = false;
          s.values.forEach((v, i) => {
            if (v === null) return void (pen = false);
            d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
            pen = true;
          });
          const li = lastOf(s);
          return (
            <g key={s.name}>
              <path d={d} fill="none" stroke={c} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" strokeDasharray={s.dashed ? "5 4" : undefined} />
              <circle cx={x(li)} cy={y(s.values[li] ?? 0)} r="4" fill={c} stroke="#fff" strokeWidth="2" />
              {series.length > 1 ? <text x={x(li) + 8} y={(endY.get(k) ?? 0) + 4} fontSize="11" fill="#475467">{trim(s.name)} {short(s.values[li] ?? 0)}</text> : null}
            </g>
          );
        }) : <text x={pad.l + iw / 2} y={pad.t + ih / 2} textAnchor="middle" fontSize="12" fill="#8a94a3">{empty}</text>}
        {hover !== null && hasData ? (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + ih} stroke="#98a2b3" strokeWidth="1" strokeDasharray="3 3" />
            {series.map((s, k) => (s.values[hover] === null ? null : <circle key={s.name} cx={x(hover)} cy={y(s.values[hover] ?? 0)} r="4" fill={s.color ?? SERIES[k]} stroke="#fff" strokeWidth="2" />))}
          </g>
        ) : null}
      </svg>
      {hover !== null && hasData ? (
        <div className="pointer-events-none absolute z-10 rounded-lg border border-line bg-white px-2.5 py-1.5 text-xs shadow-md"
          style={{ left: Math.min(Math.max(0, x(hover) + 10), w - 150), top: series.length > 1 ? 28 : 4 }}>
          <div className="mb-0.5 font-semibold">{labels[hover]}</div>
          {series.map((s, k) => (
            <div key={s.name} className="flex items-center gap-1.5 whitespace-nowrap">
              <span className="inline-block h-2 w-2 rounded-full" style={{ background: s.color ?? SERIES[k] }} />
              {s.name}: <b className="tabular-nums">{s.values[hover] === null ? "—" : format(s.values[hover] ?? 0)}</b>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function niceMax(v: number) {
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const m = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((f) => f * p >= v) ?? 10;
  return m * p;
}
const short = (v: number) => (v >= 1e7 ? (v / 1e7).toFixed(1) + "Cr" : v >= 1e5 ? (v / 1e5).toFixed(1) + "L" : v >= 1000 ? (v / 1000).toFixed(v >= 1e4 ? 0 : 1) + "k" : String(Math.round(v * 10) / 10));
const trim = (s: string) => (s.length > 9 ? s.slice(0, 8) + "…" : s);

// The sales flow as one line of steps: each step's number, and the % that
// moved on from the step before. Weakest hand-off is highlighted.
// onClick on a step / its gap (the ones lost since the step before) opens the list behind it.
export type FlowStep = { label: string; value: number; sub?: ReactNode; onClick?: () => void; gap?: { n: number; label: string; onClick: () => void } };
export function FlowLine({ steps }: { steps: FlowStep[] }) {
  const rates = steps.map((s, i) => (i && steps[i - 1].value ? Math.round((s.value / steps[i - 1].value) * 100) : null));
  const valid = rates.filter((r): r is number => r !== null);
  const worst = valid.length > 1 ? Math.min(...valid) : null;
  return (
    <div className="overflow-x-auto">
      <div className={`flex items-center ${steps.some((s) => s.gap) ? "min-w-[960px]" : "min-w-[640px]"}`}>
        {steps.map((s, i) => (
          <div key={s.label} className="flex flex-1 items-center">
            {i ? (
              <div className={`flex shrink-0 flex-col items-center ${s.gap ? "w-24" : "w-16"}`}>
                <span className={`text-[11px] font-semibold tabular-nums ${rates[i] === worst ? "text-accent" : "text-mute"}`}>{rates[i] === null ? "—" : rates[i] + "%"}</span>
                <div className="relative h-0.5 w-full bg-line"><span className="absolute -right-0.5 -top-[5px] text-[10px] leading-none text-mute">▶</span></div>
                {s.gap ? (
                  <button onClick={s.gap.onClick} title={`${s.gap.label}: list dekho`} className="mt-1 cursor-pointer rounded-md px-1 py-0.5 text-center text-[10px] leading-tight text-mute hover:bg-brand-soft hover:text-brand">
                    <b className="tabular-nums underline decoration-dotted underline-offset-2">{s.gap.n}</b><br />{s.gap.label}
                  </button>
                ) : null}
              </div>
            ) : null}
            <div className={`flex-1 rounded-xl border px-3 py-2.5 text-center ${i === steps.length - 1 ? "border-emerald-200 bg-emerald-50" : "border-line bg-white"}`}>
              {s.onClick ? (
                <button onClick={s.onClick} className="block w-full cursor-pointer rounded-lg hover:bg-brand-soft">
                  <span className="block text-xl font-semibold tabular-nums">{s.value.toLocaleString("en-IN")}</span>
                  <span className="block text-[11px] font-medium">{s.label}</span>
                  <span className="block text-[10px] text-brand">list dekho</span>
                </button>
              ) : (
                <>
                  <div className="text-xl font-semibold tabular-nums">{s.value.toLocaleString("en-IN")}</div>
                  <div className="text-[11px] font-medium">{s.label}</div>
                </>
              )}
              {s.sub ? <div className="text-[10px] text-mute">{s.sub}</div> : null}
            </div>
          </div>
        ))}
      </div>
      {worst !== null ? <p className="mt-2 text-xs text-mute">Laal % = sabse kamzor kadam. Wahan sudhaar se sabse zyada orders badhenge.</p> : null}
    </div>
  );
}
