"use client";
import { ReactNode, useEffect, useState } from "react";
import { inputCls, useLoad } from "@/components/ui";
import { ADS_RULES, AdsWeekly, ISO_DAY, Trend, WeekRow, adRanges } from "@/lib/ads";

// "Ads ka hisaab: hafta-vaar" (owner's request 17 Dec 2026). Admin only.
// The range lives in the URL (?from=&to=) so a link can be shared.

const inr = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");
const money = (n: number | null) => (n === null ? "—" : inr(n));
const dm = (iso: string) => new Date(iso + "T00:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
type Src = "all" | "Meta" | "Google";

function readUrl(fallback: { from: string; to: string }) {
  const q = new URLSearchParams(window.location.search);
  const from = q.get("from") ?? "", to = q.get("to") ?? "";
  return ISO_DAY.test(from) && ISO_DAY.test(to) ? { from, to } : fallback;
}

export function WeeklyAds({ today }: { today: string }) {
  const ranges = adRanges(today);
  const [range, setRange] = useState(() => readUrl(ranges.default));
  const [src, setSrc] = useState<Src>("all");
  useEffect(() => {
    const u = new URL(window.location.href);
    u.searchParams.set("from", range.from);
    u.searchParams.set("to", range.to);
    window.history.replaceState(null, "", u.toString());
  }, [range]);
  const { data, error } = useLoad<{ weekly: AdsWeekly | null }>(`/api/director?part=weekly&from=${range.from}&to=${range.to}`, 5 * 60 * 1000);
  const w = data?.weekly;
  const v = w?.views[src];
  const quick: [string, { from: string; to: string }][] = [["Is hafte", ranges.thisWeek], ["Pichhla hafta", ranges.lastWeek], ["Pichhle 4 hafte", ranges.last4], ["Is mahine", ranges.thisMonth]];
  const set = (k: "from" | "to", val: string) => ISO_DAY.test(val) && setRange({ ...range, [k]: val });

  return (
    <div className="space-y-3 rounded-xl border border-line bg-white p-4">
      <div className="flex flex-wrap items-end gap-3">
        <h3 className="mr-auto text-sm font-semibold">Ads ka hisaab: hafta-vaar</h3>
        <label className="text-xs text-mute">From<input type="date" className={inputCls + " mt-1 w-40"} value={range.from} max={range.to} onChange={(e) => set("from", e.target.value)} /></label>
        <label className="text-xs text-mute">To<input type="date" className={inputCls + " mt-1 w-40"} value={range.to} min={range.from} max={today} onChange={(e) => set("to", e.target.value)} /></label>
      </div>
      <div className="flex flex-wrap gap-2">
        {quick.map(([label, r]) => (
          <Chip key={label} on={r.from === range.from && r.to === range.to} onClick={() => setRange(r)}>{label}</Chip>
        ))}
        <span className="mx-1 w-px bg-line" />
        {(["all", "Meta", "Google"] as const).map((s) => <Chip key={s} on={src === s} onClick={() => setSrc(s)}>{s === "all" ? "Sab" : s}</Chip>)}
      </div>

      {!w || !v ? (
        <p className="text-sm text-mute">{error || (data && !w ? "Website Leads sheet abhi nahi padhi ja saki." : "Hisaab ho raha hai...")}</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Tile label="Kul kharcha" value={v.total.spend ? inr(v.total.spend) : "—"} sub={`${dm(w.from)} – ${dm(w.to)}`} />
            <Tile label="Cost per lead" value={money(v.total.cpl)} sub={`${v.total.leads} leads`} />
            <Tile label="Cost per meeting fix" value={money(v.total.cpm)} sub={`${v.total.meetings} meetings`} />
            <Tile label="Cost per order" value={money(v.total.cpo)} sub={`${v.total.orders} orders · ${v.total.kw} kW`} />
          </div>

          <div className="max-h-[60dvh] overflow-auto rounded-xl border border-line">
            <table className="w-full min-w-[1080px] text-sm tabular-nums">
              <thead className="sticky top-0 z-[1] bg-canvas text-right text-xs text-mute [&_th:first-child]:text-left">
                <tr>
                  {["Hafta", "Kharcha", "Leads", "Kamzor", "Call hui", "Connected", "Meeting fix", "Visit", "Order", "kW", "₹/lead", "₹/meeting", "₹/order"].map((h) => <th key={h} className="whitespace-nowrap px-3 py-2 font-medium">{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {v.weeks.map((r) => <Line key={r.start} r={r} />)}
                <Line r={v.total} total />
              </tbody>
            </table>
          </div>
          <p className="text-xs text-mute">
            Ginti ka niyam: lead us hafte mein gini jaati hai jis hafte woh aayi. Uski meeting, visit aur order bhi usi hafte ke khaate mein jaate hain (cohort), chahe baad mein hue hon.
            Isliye naye hafton mein order kam dikhenge; <span className="rounded bg-amber-100 px-1 text-amber-800">pak raha hai</span> = us hafte ki leads {ADS_RULES.ripeningDays} din se nayi hain.
            Kharcha us hafte mein jis hafte kharch hua. Hafta Somvaar se Ravivaar. ₹ column: <span className="text-emerald-700">▼</span> pichhle hafte se sasta, <span className="text-accent">▲</span> {ADS_RULES.worsePct}%+ mehnga. Kharcha 0 ya ginti 0 ho to &quot;—&quot;.
          </p>

          <div className="grid gap-5 lg:grid-cols-2">
            <Points title="AD KI KAMZORI" empty="Is range mein koi kamzori nahi mili." items={w.weak} />
            <Points title="TEAM KI SUSTI" empty="Is range mein team ki taraf se koi susti nahi mili. 👍" items={w.slow} />
          </div>
        </>
      )}
    </div>
  );
}

function Line({ r, total }: { r: WeekRow; total?: boolean }) {
  const cell = "whitespace-nowrap px-3 py-2";
  return (
    <tr className={`border-t border-line text-right [&>td:first-child]:text-left ${total ? "bg-canvas font-semibold" : ""}`}>
      <td className={cell}>
        {total ? "Kul" : `${dm(r.start)} – ${dm(r.end)}`}
        {!total && r.ripening ? <span className="ml-1.5 rounded bg-amber-100 px-1 text-[10px] font-normal text-amber-800" title={`Is hafte ki leads ${ADS_RULES.ripeningDays} din se nayi hain: meeting / order abhi aa rahe hain`}>pak raha hai</span> : null}
      </td>
      <td className={cell}>{r.spend ? inr(r.spend) : "—"}</td>
      <td className={cell}>{r.leads}</td>
      <td className={cell}>{r.junk}</td>
      <td className={cell}>{r.called}</td>
      <td className={cell}>{r.connected}</td>
      <td className={cell}>{r.meetings}</td>
      <td className={cell}>{r.visits}</td>
      <td className={cell}>{r.orders}</td>
      <td className={cell}>{r.kw}</td>
      <td className={cell}>{money(r.cpl)}<Arrow t={r.trend.cpl} /></td>
      <td className={cell}>{money(r.cpm)}<Arrow t={r.trend.cpm} /></td>
      <td className={cell}>{money(r.cpo)}<Arrow t={r.trend.cpo} /></td>
    </tr>
  );
}

const Arrow = ({ t }: { t: Trend }) =>
  t === "better" ? <span className="ml-1 text-emerald-600" title="Pichhle hafte se sasta">▼</span>
  : t === "worse" ? <span className="ml-1 text-accent" title={`Pichhle hafte se ${ADS_RULES.worsePct}%+ mehnga`}>▲</span>
  : null;

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return <button onClick={onClick} className={`rounded-full border px-3 py-1 text-xs ${on ? "border-brand bg-brand text-white" : "border-line text-mute hover:bg-canvas"}`}>{children}</button>;
}

function Tile({ label, value, sub }: { label: string; value: ReactNode; sub: string }) {
  return (
    <div className="rounded-xl border border-line bg-white p-3">
      <div className="text-xs text-mute">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
      <div className="truncate text-xs text-mute">{sub}</div>
    </div>
  );
}

function Points({ title, items, empty }: { title: string; items: string[]; empty: string }) {
  return (
    <div>
      <h3 className="mb-2 text-xs font-semibold text-mute">{title} ({items.length})</h3>
      {items.length ? (
        <ul className="space-y-1.5">
          {items.map((t, i) => <li key={i} className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">● {t}</li>)}
        </ul>
      ) : <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{empty}</p>}
    </div>
  );
}