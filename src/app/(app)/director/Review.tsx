"use client";
import { ReactNode, useEffect, useState } from "react";
import { Card, inputCls, useLoad } from "@/components/ui";
import { AD_SOURCES, AdLeadRow } from "@/lib/ads";
import {
  CallRow, FvRow, ISO, Range, TcReview, TlReview, UNCLEAR, byName, daysBetween, flagsOf, FLAGS, notClosedList, reviewRanges, tcFilter, tlFilter,
} from "@/lib/review";

// "TL Review" (Tushar) and "Telecaller Review" (Priyanshi) – spec claude/director-review-screens-spec.md v3.
// Every number is a button: it opens the list of rows behind it, filtered with the
// SAME function that counted it (lib/review.ts), so the two always agree.

type Data = { today: string; range: Range; tl: TlReview; tc: (TcReview & { error?: string }) | null; telecallers: string[]; fvError: string | null };
// ads = leads of "5. Ads" on the Dashboard view (page.tsx); why = show the "Kyun kamzor" column.
export type Open = { title: string; note?: ReactNode; fv?: FvRow[]; calls?: CallRow[]; ads?: AdLeadRow[]; why?: boolean; loading?: string };

const inr = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");
const dm = (iso: string | null) => (iso ? iso.slice(8, 10) + "/" + iso.slice(5, 7) : "—");
const pc = (n: number | null) => (n === null ? "—" : n + "%");

function readUrl(key: string) {
  return typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get(key) ?? "";
}

export function Review({ view, today }: { view: "tl" | "tc"; today: string }) {
  const ranges = reviewRanges(today);
  const [range, setRange] = useState<Range>(() => {
    const f = readUrl("rfrom"), t = readUrl("rto");
    return ISO.test(f) && ISO.test(t) ? { from: f, to: t } : ranges.month;
  });
  const [tc, setTc] = useState(() => readUrl("tc"));
  const [open, setOpen] = useState<Open | null>(null);
  useEffect(() => {
    const u = new URL(window.location.href);
    u.searchParams.set("rfrom", range.from);
    u.searchParams.set("rto", range.to);
    if (tc) u.searchParams.set("tc", tc);
    window.history.replaceState(null, "", u.toString());
  }, [range, tc]);
  const { data, error } = useLoad<Data>(`/api/director?part=review&from=${range.from}&to=${range.to}&tc=${encodeURIComponent(tc)}`, 5 * 60 * 1000);
  const quick: [string, Range][] = [["Aaj", ranges.today], ["Kal", ranges.yesterday], ["Is hafte", ranges.week], ["Is mahine", ranges.month]];
  const set = (k: "from" | "to", v: string) => ISO.test(v) && setRange({ ...range, [k]: v });

  return (
    <div className="space-y-3">
      <Card className="flex flex-wrap items-end gap-3 px-4 py-3">
        <div className="flex flex-wrap gap-2">
          {quick.map(([label, r]) => <Chip key={label} on={r.from === range.from && r.to === range.to} onClick={() => setRange(r)}>{label}</Chip>)}
        </div>
        <label className="text-xs text-mute">From<input type="date" className={inputCls + " mt-1 w-40"} value={range.from} max={range.to} onChange={(e) => set("from", e.target.value)} /></label>
        <label className="text-xs text-mute">To<input type="date" className={inputCls + " mt-1 w-40"} value={range.to} min={range.from} max={today} onChange={(e) => set("to", e.target.value)} /></label>
        {view === "tc" && data?.telecallers.length ? (
          <label className="text-xs text-mute">Telecaller
            <select className={inputCls + " mt-1 w-40"} value={data.tc?.name ?? tc} onChange={(e) => setTc(e.target.value)}>
              {data.telecallers.map((n) => <option key={n}>{n}</option>)}
            </select>
          </label>
        ) : null}
        <span className="ml-auto text-xs text-mute">Sirf sheet se padha jata hai, sheet mein kuch nahi likha jata. Har number par click = uski list.</span>
      </Card>
      {!data ? <p className="text-sm text-mute">{error || "Sheets se hisaab ho raha hai..."}</p>
        : view === "tl" ? <TlScreen d={data} open={setOpen} />
        : <TcScreen d={data} open={setOpen} />}
      {open ? <ListOverlay o={open} today={data?.today ?? today} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}

// ---------------- Screen A: TL Review ----------------
function TlScreen({ d, open }: { d: Data; open: (o: Open) => void }) {
  const t = d.tl;
  const fv = (title: string, key: string) => () => open({ title, fv: key === "notClosed" ? notClosedList(t.rows) : sortFv(tlFilter(t.rows, key, d.today)) });
  const list = notClosedList(t.rows);
  return (
    <>
      {d.fvError ? <Card className="p-4 text-sm text-accent">{d.fvError}</Card> : null}
      <Section title="1. Meetings ka hisaab" note={`Field Visits, Visit Date ${dm(t.range.from)} – ${dm(t.range.to)}`}>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Step label="Meeting fix" n={t.fix} onClick={fv("Meeting fix (sab rows)", "fix")} />
          <span className="text-mute">→</span>
          <Step label="Meeting hui" n={t.held} onClick={fv("Meeting hui", "held")} strong />
          <span className="text-mute">→</span>
          <Step label={`Order · close ${pc(t.closePct)}`} n={t.order} onClick={fv("Order", "order")} tone="good" />
          <span className="text-mute">·</span>
          <Step label={`Hui par close nahi (${pc(t.notClosedPct)} of hui)`} n={t.notClosed} onClick={fv("Hui par close nahi", "notClosed")} strong tone="bad" />
          <span className="mx-2 w-px self-stretch bg-line" />
          <Step label="No-show" n={t.noShow} onClick={fv("No-show", "noShow")} small />
          <Step label="Result khaali" n={t.blank} onClick={fv("Result khaali", "blank")} small />
          {t.other ? <Step label="Doosra result" n={t.other} onClick={() => open({ title: "Doosra result", fv: t.rows.filter((r) => r.bucket === "other") })} small /> : null}
        </div>
        {t.notClosed ? (
          <p className="mt-2 text-xs text-mute">Close nahi mein: {Object.entries(t.results).map(([k, v]) => `${k} ${v}`).join(" · ")}. Close % = Order ÷ jo meeting hui. No-show aur Result khaali reason mein nahi gine jaate.</p>
        ) : null}
      </Section>

      {t.flags.some((f) => f.n) ? (
        <Card className="border-red-200 bg-red-50 p-3">
          <div className="flex flex-wrap gap-2 text-sm text-red-800">
            <span className="font-semibold">Sheet mein kami:</span>
            {t.flags.filter((f) => f.n).map((f) => (
              <button key={f.key} onClick={fv(f.label, "flag:" + f.key)} className="rounded-md bg-white/70 px-2 py-0.5 hover:bg-white">{f.label}: <b className="tabular-nums">{f.n}</b></button>
            ))}
          </div>
        </Card>
      ) : null}

      <div className="grid items-start gap-3 xl:grid-cols-2">
      <Section title="2. Source ke hisaab se" note="kW = order ka kW · Quote = jo meeting hui unka quote">
        <Table head={["Source", "Fix", "Hui", "Order", "Close %", "kW", "Quote"]}>
          {t.sources.map((s) => (
            <tr key={s.source} className="border-t border-line">
              <td className="py-2 pr-3 font-medium">{s.source}</td>
              <td className="pr-3"><Num n={s.fix} onClick={fv(`${s.source}: meeting fix`, `src:${s.source}:fix`)} /></td>
              <td className="pr-3"><Num n={s.held} onClick={fv(`${s.source}: meeting hui`, `src:${s.source}:held`)} /></td>
              <td className="pr-3"><Num n={s.order} onClick={fv(`${s.source}: order`, `src:${s.source}:order`)} /></td>
              <td className="pr-3 tabular-nums">{pc(s.closePct)}</td>
              <td className="pr-3 tabular-nums">{s.kw ? +s.kw.toFixed(2) : s.noKw ? "" : "—"}{s.noKw ? <span className="text-accent"> {s.noKw} kW khaali</span> : null}</td>
              <td className="tabular-nums">{s.quote ? inr(s.quote) : "—"}</td>
            </tr>
          ))}
        </Table>
      </Section>

      <Section title={`3. Kyun close nahi hui (${t.notClosed} meetings)`} note="Next Step + Remarks ke shabdon se. Ek lead mein do wajah milein to dono gini.">
        {!t.notClosed ? <p className="text-sm text-mute">Is range mein aisi koi meeting nahi.</p> : (
          <>
            <div className="space-y-1.5">
              {t.groups.filter((g) => g.n || g.group === UNCLEAR).sort((a, b) => b.n - a.n).map((g) => (
                <button key={g.group} onClick={fv(`Wajah: ${g.group}`, "group:" + g.group)} className="flex w-full items-center gap-3 rounded-lg px-2 py-1 text-left text-sm hover:bg-canvas">
                  <span className={`w-48 shrink-0 ${g.group === UNCLEAR ? "font-semibold text-accent" : ""}`}>{g.group}</span>
                  <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-100"><span className={`block h-full ${g.group === UNCLEAR ? "bg-accent" : "bg-brand"}`} style={{ width: `${g.pct ?? 0}%` }} /></span>
                  <span className="w-20 text-right tabular-nums underline decoration-dotted">{g.n} · {pc(g.pct)}</span>
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs text-mute">Shabdon se andaza – asli wajah list mein padho. &quot;Saaf nahi&quot; = Next Step / Remarks mein koi wajah nahi likhi.</p>
          </>
        )}
      </Section>

      </div>

      <Section title={`4. List: meeting hui par close nahi (${list.length})`} note="Bada quote upar. Next Step aur Remarks poore.">
        <FvTable rows={list} today={d.today} />
      </Section>

      <Section title="5. Field person ke hisaab se" note="Column B 'Done By'">
        <Table head={["Kaun", "Meeting hui", "Order", "Order %", "Saaf nahi"]}>
          {t.people.map((p) => (
            <tr key={p.name} className="border-t border-line">
              <td className={`py-2 pr-3 font-medium ${p.name === "(khaali)" ? "text-accent" : ""}`}>{p.name}</td>
              <td className="pr-3"><Num n={p.held} onClick={fv(`${p.name}: meeting hui`, `by:${p.name}:held`)} /></td>
              <td className="pr-3"><Num n={p.order} onClick={fv(`${p.name}: order`, `by:${p.name}:order`)} /></td>
              <td className="pr-3 tabular-nums">{pc(p.orderPct)}</td>
              <td><Num n={p.unclear} onClick={fv(`${p.name}: wajah saaf nahi`, `by:${p.name}:unclear`)} bad={p.unclear > 0} /></td>
            </tr>
          ))}
        </Table>
      </Section>
    </>
  );
}

// ---------------- Screen B: Telecaller Review ----------------
function TcScreen({ d, open }: { d: Data; open: (o: Open) => void }) {
  const t = d.tc;
  if (!t) return <Card className="p-4 text-sm text-mute">Koi telecaller sheet set nahi hai.</Card>;
  const calls = (title: string, key: string) => () => open({ title: `${t.name}: ${title}`, calls: tcFilter(t.calls, key, d.range, d.today) });
  const fv = (title: string, key: string) => () => open({ title: `${t.name}: ${title}`, fv: sortFv(tlFilter(t.fv, `tc:${t.name}:${key}`, d.today)) });
  const q = t.quality;
  return (
    <>
      {t.error ? <Card className="p-4 text-sm text-accent">{t.error}</Card> : null}
      <Section title={`1. ${t.name}: calling`} note={`'Meri Calling', Call Date ${dm(t.range.from)} – ${dm(t.range.to)} · ${t.days} kaam ke din (Ravivaar chhod kar)`}>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          <Big label="Calls" n={t.dials} sub={`Target ${t.target.dials}`} onClick={calls("calls", "calls")} bad={!!t.target.dials && t.dials < t.target.dials * 0.8} />
          <Big label="Connected" n={t.connected} sub={`${pc(t.connectedPct)} of calls`} onClick={calls("connected", "connected")} />
          <Big label="Meetings fix" n={t.meetings} sub={`Target ${t.target.meetings}`} onClick={calls("meetings fix", "meetings")} bad={!!t.target.meetings && t.meetings < t.target.meetings * 0.8} />
          <Big label="Meeting / 100 calls" n={t.per100 ?? "—"} sub="meetings ÷ calls × 100" />
          <Big label="Target ke saamne" n={pc(t.target.meetings ? Math.round((t.meetings / t.target.meetings) * 100) : null)} sub="meetings" />
        </div>
        <p className="mt-2 text-xs text-mute">Call Date sheet mein har dobara call par badal jaati hai, isliye calls aakhri call ki date se gini jaati hain. Meeting usi din gini jaati hai jis din customer ne haan ki (Remarks ka &quot;Meeting fix:&quot;); purani meeting par dobara call nayi meeting nahi hai.</p>
      </Section>

      <div className="grid items-start gap-3 xl:grid-cols-2">
      <Section title={`2. Meetings kis source se (${t.meetings})`}>
        <Table head={["Source", "Meetings", "%"]}>
          {t.sources.filter((s) => s.n || ["Meta", "Google/Website", "Cold calling"].includes(s.source)).map((s) => (
            <tr key={s.source} className="border-t border-line">
              <td className="py-2 pr-3 font-medium">{s.source}{["Meta", "Google/Website", "WhatsApp"].includes(s.source) ? <span className="ml-1 text-xs text-mute">(ad)</span> : null}</td>
              <td className="pr-3"><Num n={s.n} onClick={calls(`meetings: ${s.source}`, "msrc:" + s.source)} /></td>
              <td className="tabular-nums">{pc(s.pct)}</td>
            </tr>
          ))}
        </Table>
      </Section>

      <Section title="3. Meeting ki quality" note={`Field Visits, column Q = ${t.name}, Visit Date range mein`}>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          <Big label="Field Visits mein meetings" n={q.fix} onClick={fv("Field Visits meetings", "all")} />
          <Big label="Meeting hui" n={q.held} sub={pc(q.heldPct)} onClick={fv("meeting hui", "held")} />
          <Big label="No-show" n={q.noShow} sub={pc(q.noShowPct)} onClick={fv("no-show", "noShow")} bad={(q.noShowPct ?? 0) >= 25} />
          <Big label="Order" n={q.order} sub={pc(q.orderPct) + " of meetings"} onClick={fv("order", "order")} />
          <Big label="Wajah: Decision maker" n={q.decision} sub="hui par close nahi" onClick={fv("Decision maker wajah", "decision")} />
        </div>
        <div className="mt-4 text-xs text-mute">Meeting fix karte waqt Q1–Q5 bhare ({t.meetings} meetings mein se):</div>
        <div className="mt-1 flex flex-wrap gap-2 text-sm">
          {t.qFilled.map((x) => (
            <button key={x.q} onClick={calls(`Q${x.q} khaali wali meetings`, "qmiss:" + x.q)} className={`rounded-lg border px-3 py-1.5 tabular-nums hover:bg-canvas ${(x.pct ?? 100) < 70 ? "border-red-200 text-accent" : "border-line"}`}>
              Q{x.q}: {x.filled}/{t.meetings} · {pc(x.pct)}
            </button>
          ))}
        </div>
      </Section>

      </div>

      <div className="grid items-start gap-3 xl:grid-cols-2">
      <Section title={`4. Ad lead par speed (${t.adLeads} ad leads aayi)`} note="Lead aane ki tareekh se call tak">
        <div className="flex flex-wrap gap-2 text-sm">
          {t.speed.map((s) => (
            <button key={s.key} onClick={calls(s.label, "speed:" + s.key)} className={`rounded-lg border px-3 py-1.5 hover:bg-canvas ${s.key === "later" || s.key === "noCall" ? (s.n ? "border-red-200 text-accent" : "border-line") : "border-line"}`}>
              {s.label}: <b className="tabular-nums">{s.n}</b>
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs text-mute">Minute nahi nikal sakte: &apos;Meri Calling&apos; ki Call Date mein time nahi hota aur dobara call par date badal jaati hai. Isliye din ke hisaab se dikhaya hai (sheet mein koi column nahi joda).</p>
      </Section>

      <Section title="5. Latki hui (aaj tak)">
        <div className="flex flex-wrap gap-2 text-sm">
          <button onClick={calls("ad lead, abhi tak call nahi", "adNoCall")} className={`rounded-lg border px-3 py-1.5 hover:bg-canvas ${t.adNoCall ? "border-red-200 text-accent" : "border-line"}`}>Ad lead bina call: <b>{t.adNoCall}</b></button>
          <button onClick={calls("follow-up late", "fuLate")} className={`rounded-lg border px-3 py-1.5 hover:bg-canvas ${t.fuLate ? "border-red-200 text-accent" : "border-line"}`}>Follow-up late: <b>{t.fuLate}</b></button>
        </div>
      </Section>

      </div>

      <Section title={`6. Meetings jo "Decision maker" wajah se nahi hui close (${q.decision})`}>
        <FvTable rows={sortFv(tlFilter(t.fv, `tc:${t.name}:decision`, d.today))} today={d.today} empty="Is range mein koi nahi." />
      </Section>
    </>
  );
}

// ---------------- lists ----------------
// A long list scrolls inside its own box; its header stays visible.
const LONG = "max-h-[70dvh] overflow-auto";
const STICKY = "sticky top-0 z-[1] bg-white text-left text-xs text-mute";
const sortFv = (rows: FvRow[]) => [...rows].sort((a, b) => b.date.localeCompare(a.date) || b.quote - a.quote);

export function ListOverlay({ o, today, onClose }: { o: Open; today: string; onClose: () => void }) {
  const n = o.fv?.length ?? o.calls?.length ?? o.ads?.length ?? 0;
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-3 md:p-8" onClick={onClose}>
      <div className="max-h-full w-full max-w-7xl overflow-auto rounded-2xl bg-white p-4 shadow-xl md:p-5" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center gap-3">
          <h2 className="flex-1 text-base font-semibold">{o.title} {o.loading ? null : <span className="font-normal text-mute">({n})</span>}</h2>
          <button onClick={onClose} className="rounded-md px-2 py-1 text-mute hover:bg-canvas" aria-label="Band karein">✕</button>
        </div>
        {o.note ? <p className="-mt-2 mb-3 text-xs text-mute">{o.note}</p> : null}
        {o.loading ? <p className="text-sm text-mute">{o.loading}</p> : o.ads ? <AdTable rows={o.ads} why={o.why} file={o.title} /> : o.fv ? <FvTable rows={o.fv} today={today} /> : <CallTable rows={o.calls ?? []} />}
      </div>
    </div>
  );
}

function FvTable({ rows, today, empty = "Koi row nahi." }: { rows: FvRow[]; today: string; empty?: string }) {
  if (!rows.length) return <p className="text-sm text-mute">{empty}</p>;
  return (
    <div className={LONG}>
      <table className="w-full min-w-[1100px] text-sm">
        <thead className={STICKY}>
          <tr>{["Visit", "Customer", "Source", "kW", "Quote", "Result", "Next Step", "Remarks", "Wajah", "Din", "Done By", "Telecaller"].map((h) => <th key={h} className={`whitespace-nowrap py-2 pr-3 font-medium ${["kW", "Quote", "Din"].includes(h) ? "text-right" : ""}`}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const flags = flagsOf(r, today);
            return (
              <tr key={r.row} className="border-t border-line align-top">
                <td className="whitespace-nowrap py-2 pr-3 tabular-nums">{dm(r.date)}{r.orderOn && r.orderOn !== r.date ? <div className="text-xs text-mute">order {dm(r.orderOn)}</div> : null}</td>
                <td className="pr-3"><div className="font-medium">{r.customer || "—"}</div><div className="text-xs text-mute">{[r.leadId, r.mobile, r.area].filter(Boolean).join(" · ")}</div></td>
                <td className="whitespace-nowrap pr-3">{r.source}</td>
                <td className="pr-3 text-right tabular-nums">{r.kw || (r.bucket === "order" ? <span className="text-accent">khaali</span> : "—")}</td>
                <td className="whitespace-nowrap pr-3 text-right tabular-nums">{r.quote ? inr(r.quote) : "—"}</td>
                <td className={`whitespace-nowrap pr-3 ${r.bucket === "order" ? "text-emerald-700" : r.bucket === "blank" ? "text-accent" : ""}`}>{r.result || "khaali"}</td>
                <td className="min-w-[200px] max-w-[320px] whitespace-pre-wrap break-words pr-3">{r.nextStep || <span className="text-mute">—</span>}</td>
                <td className="min-w-[220px] max-w-[380px] whitespace-pre-wrap break-words pr-3 text-xs text-slate-600">{r.remarks || "—"}</td>
                <td className="pr-3">{r.groups.map((g) => <span key={g} className={`mb-1 mr-1 inline-block whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] ${g === UNCLEAR ? "bg-red-100 text-red-800" : "bg-blue-50 text-blue-800"}`}>{g}</span>)}</td>
                <td className={`pr-3 text-right tabular-nums ${flags.includes("noFollowUp") ? "font-semibold text-accent" : ""}`} title={flags.includes("noFollowUp") ? FLAGS.noFollowUp : ""}>{r.date ? Math.max(0, daysBetween(r.date, today)) : "—"}</td>
                <td className={`whitespace-nowrap pr-3 ${r.by ? "" : "text-accent"}`}>{byName(r)}</td>
                <td className="whitespace-nowrap">{r.telecaller || "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const CALL_PAGE = 200; // a month of calls is ~3000 rows: drawn in parts
function CallTable({ rows }: { rows: CallRow[] }) {
  const [search, setSearch] = useState("");
  const [max, setMax] = useState(CALL_PAGE);
  if (!rows.length) return <p className="text-sm text-mute">Koi row nahi.</p>;
  const team = rows.some((r) => r.by);
  const s = search.trim().toLowerCase(), digits = s.replace(/\D/g, "").slice(-10);
  const sorted = rows
    .filter((r) => !s || r.customer.toLowerCase().includes(s) || (!!digits && r.mobile.replace(/\D/g, "").includes(digits)))
    .sort((a, b) => (b.callDate ?? b.arrival ?? "").localeCompare(a.callDate ?? a.arrival ?? ""));
  const shown = sorted.slice(0, max);
  return (
    <>
    <div className="mb-2 flex flex-wrap items-center gap-2">
      <input className={inputCls + " max-w-56"} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Naam / mobile" aria-label="Naam ya mobile se dhoondein" />
      {shown.length !== rows.length ? <span className="text-xs text-mute">{shown.length} / {rows.length} dikh rahi hain</span> : null}
    </div>
    <div className={LONG}>
      <table className="w-full min-w-[1000px] text-sm">
        <thead className={STICKY}>
          <tr>{[...(team ? ["Telecaller"] : []), "Call Date", "Customer", "Source", "Lead aayi", "Attempt", "Outcome", "Status", "Meeting fix hui", "Visit ki date", "Next follow-up", "Q1–Q5", "Remarks"].map((h) => <th key={h} className={`whitespace-nowrap py-2 pr-3 font-medium ${h === "Attempt" ? "text-right" : ""}`}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {shown.map((r) => (
            <tr key={`${r.by ?? ""}${r.row}`} className="border-t border-line align-top">
              {team ? <td className="whitespace-nowrap py-2 pr-3">{r.by}</td> : null}
              <td className="whitespace-nowrap py-2 pr-3 tabular-nums">{dm(r.callDate)}</td>
              <td className="pr-3"><div className="font-medium">{r.customer || "—"}</div><div className="text-xs text-mute">{[r.leadId, r.mobile, r.area].filter(Boolean).join(" · ")}</div></td>
              <td className="whitespace-nowrap pr-3">{r.source}</td>
              <td className="whitespace-nowrap pr-3 tabular-nums">{r.arrival ? `${dm(r.arrival)} ${r.arrivalTime}` : "—"}</td>
              <td className="pr-3 text-right tabular-nums">{r.attempt || "—"}</td>
              <td className="whitespace-nowrap pr-3">{r.outcome || "—"}</td>
              <td className="whitespace-nowrap pr-3">{r.status || "—"}</td>
              <td className="whitespace-nowrap pr-3 tabular-nums">{dm(r.fixDate)}</td>
              <td className="whitespace-nowrap pr-3 tabular-nums">{dm(r.visitDate)}</td>
              <td className="whitespace-nowrap pr-3 tabular-nums">{dm(r.next)}{r.fuDone ? " ✓" : ""}</td>
              <td className="whitespace-nowrap pr-3 text-xs">{r.q.map((x, i) => <span key={i} className={x ? "text-emerald-700" : "text-accent"}>{x ? "✓" : "✗"}</span>)}</td>
              <td className="min-w-[260px] max-w-[420px] whitespace-pre-wrap break-words text-xs text-slate-600">{r.remarks || "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    {sorted.length > shown.length ? <button onClick={() => setMax(max + 1000)} className="mt-3 rounded-lg border border-line px-3 py-1.5 text-sm hover:bg-canvas">Aur dikhao ({sorted.length - shown.length} baaki)</button> : null}
    </>
  );
}

type AdCol = { h: string; v: (r: AdLeadRow) => string | number; cell?: (r: AdLeadRow) => ReactNode; cls?: string };
const dmy = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "");
const AD_COLS: AdCol[] = [
  { h: "Lead aayi", v: (r) => `${r.date} ${r.time}`.trim(), cell: (r) => `${dm(r.date)} ${r.time}`, cls: "whitespace-nowrap tabular-nums" },
  { h: "Naam", v: (r) => r.name, cell: (r) => <><div className="font-medium">{r.name || "—"}</div>{r.chat ? <a href={`/inbox?chat=${r.chat}`} target="_blank" rel="noreferrer" className="text-xs text-brand underline">WhatsApp chat</a> : null}</> },
  { h: "Mobile", v: (r) => r.mobile, cell: (r) => <a href={`tel:+91${r.mobile}`} className="text-brand underline">{r.mobile}</a>, cls: "whitespace-nowrap tabular-nums" },
  { h: "Source", v: (r) => r.source },
  { h: "Ad", v: (r) => r.ad, cls: "whitespace-nowrap" },
  { h: "Bill", v: (r) => r.bill },
  { h: "Area", v: (r) => r.area, cls: "min-w-[110px]" },
  { h: "Kiski sheet", v: (r) => r.sheet },
  { h: "Call (kitni try)", v: (r) => (r.called ? r.attempts : 0), cell: (r) => (r.called ? r.attempts : <span className="text-accent">nahi hui</span>), cls: "whitespace-nowrap text-right tabular-nums" },
  { h: "Aakhri call", v: (r) => r.lastCall ?? "", cell: (r) => dm(r.lastCall), cls: "whitespace-nowrap tabular-nums" },
  { h: "Outcome", v: (r) => r.outcome, cls: "min-w-[110px]" },
  { h: "Lead Status", v: (r) => r.status, cls: "min-w-[110px]" },
  { h: "Meeting / visit", v: (r) => r.visitDate ?? "", cell: (r) => dm(r.visitDate), cls: "whitespace-nowrap tabular-nums" },
  { h: "Kaun gaya", v: (r) => r.consultant },
  { h: "Result", v: (r) => r.result, cls: "min-w-[100px]" },
  { h: "kW", v: (r) => r.kw, cell: (r) => r.kw || (r.order ? <span className="text-accent">khaali</span> : "—"), cls: "text-right tabular-nums" },
  { h: "Quote", v: (r) => r.quote, cell: (r) => (r.quote ? inr(r.quote) : "—"), cls: "whitespace-nowrap text-right tabular-nums" },
  { h: "Next Step / Remarks", v: (r) => r.text, cls: "min-w-[320px] max-w-[460px] whitespace-pre-wrap break-words text-xs text-slate-600" },
];
const WHY_COL: AdCol = { h: "Kyun kamzor", v: (r) => r.why.join(", "), cls: "min-w-[140px] text-accent" };

// CSV cell: quoted; text that a spreadsheet would run as a formula gets a ' in front.
const csvCell = (v: string | number) => `"${(typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? "'" + v : String(v)).replace(/"/g, '""')}"`;

function AdTable({ rows, why, file }: { rows: AdLeadRow[]; why?: boolean; file: string }) {
  const [search, setSearch] = useState("");
  const [src, setSrc] = useState("");
  const [sort, setSort] = useState({ h: "Lead aayi", desc: true });
  const cols = why ? [...AD_COLS.slice(0, 5), WHY_COL, ...AD_COLS.slice(5)] : AD_COLS;
  const col = cols.find((c) => c.h === sort.h) ?? cols[0];
  const s = search.trim().toLowerCase(), digits = s.replace(/\D/g, "");
  const shown = rows
    .filter((r) => (!src || r.source === src) && (!s || r.name.toLowerCase().includes(s) || (!!digits && r.mobile.includes(digits.length > 10 ? digits.slice(-10) : digits))))
    .sort((a, b) => {
      const x = col.v(a), y = col.v(b);
      return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))) * (sort.desc ? -1 : 1);
    });
  function download() {
    const val = (c: AdCol, r: AdLeadRow) => (c.h === "Lead aayi" ? `${dmy(r.date)} ${r.time}`.trim() : c.h === "Aakhri call" ? dmy(r.lastCall) : c.h === "Meeting / visit" ? dmy(r.visitDate) : c.v(r));
    const csv = "\uFEFF" + [cols.map((c) => csvCell(c.h)), ...shown.map((r) => cols.map((c) => csvCell(val(c, r))))].map((l) => l.join(",")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = file.replace(/[^\p{L}\p{N}]+/gu, "-") + ".csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  if (!rows.length) return <p className="text-sm text-mute">Koi lead nahi.</p>;
  return (
    <>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <input className={inputCls + " max-w-56"} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Naam / mobile" aria-label="Naam ya mobile se dhoondein" />
        <Chip on={!src} onClick={() => setSrc("")}>Sab</Chip>
        {AD_SOURCES.filter((x) => rows.some((r) => r.source === x)).map((x) => <Chip key={x} on={src === x} onClick={() => setSrc(x)}>{x}</Chip>)}
        {shown.length !== rows.length ? <span className="text-xs text-mute">{shown.length} / {rows.length} dikh rahi hain</span> : null}
        <button onClick={download} className="ml-auto rounded-lg border border-line px-3 py-1.5 text-sm hover:bg-canvas">CSV download</button>
      </div>
      <div className={LONG}>
        <table className="w-full min-w-[1700px] text-sm">
          <thead className={STICKY}>
            <tr>{cols.map((c) => (
              <th key={c.h} className={`whitespace-nowrap py-2 pr-3 font-medium ${c.cls?.includes("text-right") ? "text-right" : ""}`} aria-sort={sort.h === c.h ? (sort.desc ? "descending" : "ascending") : undefined}>
                <button className="hover:text-brand" onClick={() => setSort({ h: c.h, desc: sort.h === c.h ? !sort.desc : false })}>{c.h}{sort.h === c.h ? (sort.desc ? " ↓" : " ↑") : ""}</button>
              </th>
            ))}</tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.mobile} className="border-t border-line align-top">
                {cols.map((c) => <td key={c.h} className={`py-2 pr-3 ${c.cls ?? ""}`}>{c.cell ? c.cell(r) : c.v(r) || "—"}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

// ---------------- small pieces ----------------
function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <Card className="min-w-0 p-4">
      <div className="mb-3 flex flex-wrap items-baseline gap-x-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        {note ? <span className="text-xs text-mute">{note}</span> : null}
      </div>
      {children}
    </Card>
  );
}

function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[480px] text-sm [&_td:not(:first-child)]:text-right [&_th:not(:first-child)]:text-right">
        <thead className="text-left text-xs text-mute"><tr>{head.map((h) => <th key={h} className="py-2 pr-3 font-medium">{h}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function Num({ n, onClick, bad }: { n: number; onClick: () => void; bad?: boolean }) {
  if (!n) return <span className="tabular-nums text-mute">0</span>;
  return <button onClick={onClick} className={`tabular-nums underline decoration-dotted underline-offset-2 hover:text-brand ${bad ? "font-semibold text-accent" : ""}`}>{n}</button>;
}

function Step({ label, n, onClick, strong, small, tone }: { label: string; n: number; onClick: () => void; strong?: boolean; small?: boolean; tone?: "good" | "bad" }) {
  const color = tone === "bad" ? "border-red-200 bg-red-50 text-red-800" : tone === "good" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-line bg-white";
  return (
    <button onClick={onClick} className={`rounded-xl border px-3 text-left hover:shadow-sm ${small ? "py-1.5" : "py-2.5"} ${color}`}>
      <div className={`tabular-nums ${small ? "text-lg" : "text-2xl"} ${strong ? "font-bold" : "font-semibold"}`}>{n}</div>
      <div className="text-xs opacity-80">{label}</div>
    </button>
  );
}

function Big({ label, n, sub, onClick, bad }: { label: string; n: ReactNode; sub?: string; onClick?: () => void; bad?: boolean }) {
  const cls = `rounded-xl border p-3 text-left ${bad ? "border-red-200 bg-red-50" : "border-line bg-white"} ${onClick ? "hover:shadow-sm" : ""}`;
  const body = (
    <>
      <div className="text-xs text-mute">{label}</div>
      <div className={`mt-1 text-2xl font-semibold tabular-nums ${bad ? "text-accent" : ""} ${onClick ? "underline decoration-dotted underline-offset-4" : ""}`}>{n}</div>
      {sub ? <div className="truncate text-xs text-mute">{sub}</div> : null}
    </>
  );
  return onClick ? <button onClick={onClick} className={cls}>{body}</button> : <div className={cls}>{body}</div>;
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return <button onClick={onClick} className={`rounded-full border px-3 py-1 text-xs ${on ? "border-brand bg-brand text-white" : "border-line text-mute hover:bg-canvas"}`}>{children}</button>;
}
