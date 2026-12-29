"use client";
import { ReactNode, useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { FlowLine, LineChart } from "@/components/LineChart";
import { Badge, Button, Card, Field, Modal, Page, api, inputCls, useLoad } from "@/components/ui";
import type { DirectorConfig, DirectorReport, TelecallerReport } from "@/lib/director";
import { AdBucket, AdPick, AdSource, adsFilter } from "@/lib/ads";
import { CallRow, FvRow, nowIst } from "@/lib/review";
import { AdsMoneyBox } from "./AdsMoney";
import { ListOverlay, Num, Review } from "./Review";
import { WeeklyAds } from "./WeeklyAds";

type Data = { report: DirectorReport; config?: DirectorConfig; managers?: { id: number; name: string; email: string }[] };

const inr = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");
const lakh = (n: number) => (n >= 100000 ? "₹" + (n / 100000).toFixed(n >= 1e7 ? 0 : 1) + " L" : inr(n));
const dmy = (iso: string) => (iso ? new Date(iso + "T00:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short" }) : "");
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const dd = (iso: string) => iso.slice(8, 10) + "/" + iso.slice(5, 7);
const mon = (ym: string) => new Date(ym + "-01T00:00:00").toLocaleDateString("en-IN", { month: "short" });

const VIEW_EVENT = "director-view";
function subscribeView(cb: () => void) {
  window.addEventListener("popstate", cb);
  window.addEventListener(VIEW_EVENT, cb);
  return () => {
    window.removeEventListener("popstate", cb);
    window.removeEventListener(VIEW_EVENT, cb);
  };
}
function readView(): "dash" | "tl" | "tc" {
  const v = new URLSearchParams(window.location.search).get("view");
  return v === "tl" || v === "tc" ? v : "dash";
}

export default function Director() {
  const [fresh, setFresh] = useState(0);
  const { data, error, reload } = useLoad<Data>(fresh ? `/api/director?fresh=1&n=${fresh}` : "/api/director", 5 * 60 * 1000);
  const [busy, setBusy] = useState(false);
  const [settings, setSettings] = useState(false);
  const r = data?.report;
  // "TL Review" / "Telecaller Review" (spec v3, 19 Dec 2026): kept in the URL (?view=tl|tc)
  const view = useSyncExternalStore(subscribeView, readView, () => "dash" as const);
  function go(v: "dash" | "tl" | "tc") {
    const u = new URL(window.location.href);
    if (v === "dash") u.searchParams.delete("view");
    else u.searchParams.set("view", v);
    window.history.replaceState(null, "", u.toString());
    window.dispatchEvent(new Event(VIEW_EVENT));
  }

  // A list found newer sheet data: rebuild the report, then reload it in place (the list stays open).
  const catchUp = () => void api("/api/director?fresh=1").then(reload).catch(() => undefined);

  async function refresh() {
    setBusy(true);
    setFresh(Date.now());
    setTimeout(() => setBusy(false), 1500);
  }

  return (
    <Page
      title="Director Dashboard"
      sub={r ? `Sarvatra Energy · ${new Date(r.at).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })} ka data · har 5 min mein apne aap update${r.cache ? ` · ${r.cache.read} sheet nayi padhi, ${r.cache.fromCache} bina badlav (cache se)` : ""}` : "Data aa raha hai..."}
      actions={
        <div className="flex gap-2">
          <Button kind="ghost" onClick={refresh} disabled={busy}>{busy ? "Update ho raha..." : "↻ Abhi update"}</Button>
          {data?.config ? <Button kind="ghost" onClick={() => setSettings(true)}>⚙ Settings</Button> : null}
        </div>
      }
    >
      <div className="mx-auto mb-4 flex max-w-7xl flex-wrap gap-2">
        {([["dash", "Dashboard"], ["tl", "TL Review (Tushar)"], ["tc", "Telecaller Review"]] as const).map(([k, label]) => (
          <button key={k} onClick={() => go(k)} className={`rounded-lg border px-4 py-2 text-sm font-medium ${view === k ? "border-brand bg-brand text-white" : "border-line bg-white hover:bg-canvas"}`}>{label}</button>
        ))}
      </div>
      {view !== "dash" ? <Review key={view} view={view} today={r?.today ?? nowIst()} /> : (
        <>
          {error && !r ? <Card className="p-4 text-sm text-accent">{error}</Card> : null}
          {!r ? <div className="text-sm text-mute">Sheets se data padh rahe hain (10–20 second)...</div> : <Report r={r} admin={!!data?.config} onStale={catchUp} />}
        </>
      )}
      {settings && data?.config ? <Settings config={data.config} managers={data.managers ?? []} onClose={() => setSettings(false)} onDone={() => { setSettings(false); setFresh(Date.now()); reload(); }} /> : null}
    </Page>
  );
}

// The list behind a Dashboard number: read from the sheet on click with the filter that counts
// (dashList in lib/director.ts). If the sheet changed since the report, say so and update it.
type DashPick = { title: string; key: string; when?: "month"; tc?: string; n: number };
function DashList({ pick, today, at, onClose, onStale }: { pick: DashPick; today: string; at: string; onClose: () => void; onStale: () => void }) {
  // The rows the number was counted from (no new Google read). Frozen: a page refresh must not reload an open list.
  const [reportAt] = useState(at);
  const { data, error } = useLoad<{ calls?: CallRow[]; fv?: FvRow[]; error?: string }>(`/api/director?part=list&key=${encodeURIComponent(pick.key)}&when=${pick.when ?? "today"}&tc=${encodeURIComponent(pick.tc ?? "")}&at=${encodeURIComponent(reportAt)}`);
  const n = data ? (data.fv ?? data.calls ?? []).length : null;
  const stale = n !== null && n !== pick.n && !data?.error;
  useEffect(() => {
    if (stale) onStale();
    // once per opened list
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stale]);
  const failed = !n && data?.error; // nothing could be read: say why, not "(0)"
  const note = data?.error ? data.error : stale ? `Sheet abhi badli hai: ${pick.n} se ${n} ho gaya. Dashboard bhi update ho raha hai.` : pick.key === "meetings" ? "Jis din customer ne haan ki, usi din gini. Purani meeting par dobara call isme nahi." : undefined;
  return <ListOverlay today={today} onClose={onClose} o={{ title: pick.title, note: failed ? undefined : note, fv: data?.fv, calls: data?.calls, loading: failed ? failed : data ? undefined : error || "Sheet se list aa rahi hai..." }} />;
}

function Report({ r, admin, onStale }: { r: DirectorReport; admin: boolean; onStale: () => void }) {
  const [pick, setPick] = useState<DashPick | null>(null);
  const close = useCallback(() => setPick(null), []);
  const show = (title: string, key: string, n: number, o: { when?: "month"; tc?: string } = {}) => (n ? () => setPick({ title, key, n, ...o }) : undefined);
  const tc = r.presales.filter((t) => t.ok);
  const sum = (f: (t: TelecallerReport) => number) => tc.reduce((a, t) => a + f(t), 0);
  const s = r.sales;
  const orders = s?.people.reduce((a, p) => a + p.orders, 0) ?? 0;
  const visits = s?.people.reduce((a, p) => a + p.visits, 0) ?? 0;
  const quotes = s?.people.reduce((a, p) => a + p.quotes, 0) ?? 0;
  const orderTarget = s?.people.reduce((a, p) => a + p.orderTarget, 0) ?? 0;
  const kw = s?.people.reduce((a, p) => a + p.kw, 0) ?? 0;
  const kwText = kwLabel(kw, s?.people.reduce((a, p) => a + (p.noKw || 0), 0) ?? 0);
  return (
    <div className="mx-auto max-w-7xl space-y-5">
      {pick ? <DashList key={JSON.stringify(pick)} pick={pick} today={r.today} at={r.at} onClose={close} onStale={onStale} /> : null}
      <DataCheck r={r} />
      {r.alerts.length ? (
        <Card className="p-4">
          <h2 className="mb-2 text-sm font-semibold">⚠ Dhyan dein ({r.alerts.length})</h2>
          <ul className="space-y-1.5">
            {r.alerts.map((a, i) => (
              <li key={i} className={`flex gap-2 rounded-lg px-3 py-2 text-sm ${a.level === "red" ? "bg-red-50 text-red-800" : "bg-amber-50 text-amber-900"}`}>
                <span>{a.level === "red" ? "●" : "○"}</span>{a.text}
              </li>
            ))}
          </ul>
        </Card>
      ) : (
        <Card className="bg-emerald-50 p-3 text-sm text-emerald-800">✓ Abhi koi urgent cheez nahi.</Card>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
        <Tile label="Aaj calls" onClick={show("Aaj ki calls", "calls", sum((t) => t.today.dials))} value={sum((t) => t.today.dials)} sub={`Target ${sum((t) => t.target.dials)} · connect ${sum((t) => t.today.connected)}`} />
        <Tile label="Aaj meetings fix" onClick={show("Aaj fix hui meetings", "meetings", sum((t) => t.today.meetings))} value={sum((t) => t.today.meetings)} sub={`Target ${sum((t) => t.target.meetings)}`} />
        <Tile label="Aaj ki site visits" onClick={show("Aaj ki site visits", "fv:todayVisits", s?.todayVisits.length ?? 0)} value={s?.todayVisits.length ?? "–"} sub={`${s?.todayVisits.filter((v) => !v.result).length ?? 0} ka result baaki`} />
        <Tile label="Orders (is mahine)" onClick={show("Is mahine ke orders", "fv:orders", orders)} value={orders} sub={`Target ${orderTarget} · ${kwText}`} tone={orderTarget && pct(orders, orderTarget) < 30 ? "bad" : undefined} />
        <Tile label="Advance mila (mahina)" value={s ? lakh(s.advanceMonth) : "–"} sub={s ? `Quotes ${lakh(s.quoteMonth)}` : ""} />
        <Tile label="Open pipeline" value={s ? lakh(s.pipeline.value) : "–"} sub={s ? `${s.pipeline.open} deals · ${s.pipeline.overdue} follow-up late` : ""} />
      </div>

      <Section title="Sales flow: is mahine" note="Call se order tak, har kadam par kitne aage badhe (%).">
        <FlowLine steps={[
          { label: "Calls", value: sum((t) => t.month.dials), onClick: show("Is mahine ki calls", "calls", sum((t) => t.month.dials), { when: "month" }) },
          { label: "Connected", value: sum((t) => t.month.connected), onClick: show("Is mahine: connected", "connected", sum((t) => t.month.connected), { when: "month" }) },
          { label: "Qualified", value: sum((t) => t.month.qualified), onClick: show("Is mahine: qualified", "qualified", sum((t) => t.month.qualified), { when: "month" }), sub: "Hot / Warm / Meeting" },
          { label: "Meeting fix", value: sum((t) => t.month.meetings), onClick: show("Is mahine fix hui meetings", "meetings", sum((t) => t.month.meetings), { when: "month" }) },
          { label: "Visit hui", value: visits, onClick: show("Is mahine: visit hui", "fv:visits", visits) },
          { label: "Quotation", value: quotes, onClick: show("Is mahine: quotation", "fv:quotes", quotes) },
          { label: "Order", value: orders, onClick: show("Is mahine ke orders", "fv:orders", orders), sub: kwText },
        ]} />
      </Section>

      <Section title="1. Pre-sales & telecalling" note="Telecallers ki apni 'Meri Calling' sheet se. Calls = Call Date aaj. Meeting fix = jis din customer ne haan ki (purani meeting par dobara call nahi gini jaati).">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="text-left text-xs text-mute">
              <tr><th className="py-2 pr-3">Telecaller</th><th className="pr-3">Calls aaj</th><th className="pr-3">Connected</th><th className="pr-3">Qualified</th><th className="pr-3">Meeting fix</th><th className="pr-3">Follow-up baaki</th><th className="pr-3">Ad leads (aaj / bina call)</th><th className="pr-3">Mahina: calls · meetings</th><th>Aakhri call</th></tr>
            </thead>
            <tbody>
              {r.presales.map((t) => (
                <tr key={t.name} className="border-t border-line align-top">
                  <td className="py-2.5 pr-3 font-medium">{t.name}{!t.ok ? <div className="text-xs font-normal text-accent">Sheet nahi padhi</div> : null}</td>
                  <td className="pr-3"><Bar v={t.today.dials} of={t.target.dials} onClick={show(`${t.name}: aaj ki calls`, "calls", t.today.dials, { tc: t.name })} /></td>
                  <td className="pr-3"><Bar v={t.today.connected} of={t.target.connected} onClick={show(`${t.name}: aaj connected`, "connected", t.today.connected, { tc: t.name })} /></td>
                  <td className="pr-3"><Bar v={t.today.qualified} of={t.target.qualified} onClick={show(`${t.name}: aaj qualified`, "qualified", t.today.qualified, { tc: t.name })} /></td>
                  <td className="pr-3"><Bar v={t.today.meetings} of={t.target.meetings} onClick={show(`${t.name}: aaj fix hui meetings`, "meetings", t.today.meetings, { tc: t.name })} /></td>
                  <td className={`pr-3 tabular-nums ${t.followupsDue >= 15 ? "font-semibold text-accent" : ""}`}><Num n={t.followupsDue} onClick={() => show(`${t.name}: follow-up baaki`, "fuDue", t.followupsDue, { tc: t.name })?.()} /></td>
                  <td className="pr-3 tabular-nums"><Num n={t.adToday} onClick={() => show(`${t.name}: aaj ki ad leads`, "adToday", t.adToday, { tc: t.name })?.()} /> / <Num n={t.adPending} bad={t.adPending > 0} onClick={() => show(`${t.name}: ad leads bina call`, "adPending", t.adPending, { tc: t.name })?.()} /></td>
                  <td className="pr-3 tabular-nums"><Num n={t.month.dials} onClick={() => show(`${t.name}: is mahine ki calls`, "calls", t.month.dials, { tc: t.name, when: "month" })?.()} /> · <Num n={t.month.meetings} onClick={() => show(`${t.name}: is mahine fix hui meetings`, "meetings", t.month.meetings, { tc: t.name, when: "month" })?.()} /></td>
                  <td className="text-xs text-mute">{t.lastCall ? dmy(t.lastCall) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {(() => {
          const days = r.presales[0]?.days ?? [];
          const labels = days.map((d) => dd(d.date));
          const tot = (k: "dials" | "connected" | "meetings") => days.map((_, i) => tc.reduce((a, t) => a + (t.days[i]?.[k] ?? 0), 0));
          return (
            <div className="mt-5 grid gap-5 lg:grid-cols-2">
              <ChartBox title="Roz ki calls: team (30 din)"><LineChart labels={labels} series={[{ name: "Calls", values: tot("dials") }, { name: "Connected", values: tot("connected") }]} /></ChartBox>
              <ChartBox title="Roz ki calls: telecaller wise"><LineChart labels={labels} series={r.presales.slice(0, 4).map((t) => ({ name: t.name, values: t.days.map((d) => d.dials) }))} /></ChartBox>
              <ChartBox title="Roz meetings fix (30 din)"><LineChart labels={labels} series={r.presales.slice(0, 4).map((t) => ({ name: t.name, values: t.days.map((d) => d.meetings) }))} /></ChartBox>
              <ChartBox title="Meetings fix: team total vs roz ka target"><LineChart labels={labels} series={[{ name: "Meetings", values: tot("meetings") }, { name: "Target", values: days.map(() => tc.reduce((a, t) => a + t.target.meetings, 0)), color: "#98a2b3", dashed: true }]} /></ChartBox>
            </div>
          );
        })()}
      </Section>

      <Section title="2. Field sales & closing" note="Tushar ki TL sheet ke 'Field Visits' aur 'Pipeline' tab se.">
        {!s ? <Empty text="Tushar ki sales sheet abhi nahi padhi ja saki (upar 'Dhyan dein' dekhein)." /> : (
          <div className="space-y-5">
            <div className="grid gap-5 lg:grid-cols-2">
              <ChartBox title="Roz: visits, quotation, order (30 din)"><LineChart labels={s.daily.map((d) => dd(d.date))} series={[{ name: "Visits", values: s.daily.map((d) => d.visits) }, { name: "Quotation", values: s.daily.map((d) => d.quotes) }, { name: "Order", values: s.daily.map((d) => d.orders) }]} /></ChartBox>
              <ChartBox title="Advance: jud ke kitna aaya (30 din)"><LineChart labels={s.daily.map((d) => dd(d.date))} format={inr} series={[{ name: "Advance", values: cumulative(s.daily.map((d) => d.advance)) }]} empty="30 din mein advance entry nahi." /></ChartBox>
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              {s.people.map((p) => (
                <div key={p.name} className="rounded-xl border border-line p-3">
                  <div className="mb-2 font-semibold">{p.name}</div>
                  <Row label="Visits (mahina)"><Bar v={p.visits} of={p.visitTarget} /></Row>
                  <Row label="Orders"><Bar v={p.orders} of={p.orderTarget} /></Row>
                  <Row label="kW bika">{kwLabel(p.kw, p.noKw)}</Row>
                  <Row label="Quotation diye">{p.quotes}</Row>
                  <Row label="Visit → order">{p.visits ? pct(p.orders, p.visits) + "%" : "—"}</Row>
                  <Row label="Advance">{inr(p.advance)}</Row>
                </div>
              ))}
            </div>
            <div className="grid gap-5 lg:grid-cols-2">
              <div>
                <h3 className="mb-2 text-xs font-semibold text-mute">AAJ KI SITE VISITS ({s.todayVisits.length})</h3>
                <List empty="Aaj koi visit nahi." rows={s.todayVisits.map((v) => [v.customer, `${v.area} · ${v.by || "?"} · ${v.source}`, v.result ? <Badge key="b">{v.result}</Badge> : <Badge key="b" tone="bg-amber-100 text-amber-800">Result baaki</Badge>])} />
                <h3 className="mb-2 mt-4 text-xs font-semibold text-mute">RESULT NAHI BHARA ({s.resultPending.length})</h3>
                <List empty="Sab visits ka result bhara hai. 👍" rows={s.resultPending.slice(0, 8).map((v) => [v.customer, `${dmy(v.date)} · ${v.by || "?"}`, ""])} />
                <h3 className="mb-2 mt-4 text-xs font-semibold text-mute">IS MAHINE KE ORDERS ({s.monthOrders.length})</h3>
                <List empty="Is mahine abhi order nahi." rows={s.monthOrders.map((v) => [v.customer, `${dmy(v.date)} · ${v.by || "?"} · ${v.kw ? v.kw + " kW" : "kW khaali"}`, v.quote ? lakh(v.quote) : ""])} />
              </div>
              <div>
                <h3 className="mb-2 text-xs font-semibold text-mute">SABSE BADE OPEN DEALS (quotation diya, order nahi)</h3>
                <List empty="Pipeline khaali." rows={s.pipeline.top.map((d) => [d.customer, `${d.kw ? d.kw + " kW · " : ""}${d.step}`, <span key="q" className="text-right"><b>{d.quote ? lakh(d.quote) : "—"}</b><div className={`text-xs ${d.overdue ? "text-accent" : "text-mute"}`}>{d.next ? (d.overdue ? "late: " : "") + dmy(d.next) : ""}</div></span>])} />
              </div>
            </div>
          </div>
        )}
      </Section>

      <Section title="3. Paisa: advance, EMI, WhatsApp kharcha" note="EMIs 'Sarvatra Loan Manager' sheet se. Advance Field Visits se.">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Tile label="Advance (mahina)" value={s ? lakh(s.advanceMonth) : "–"} sub="Field Visits mein bhara" />
          <Tile label="EMI is mahine" value={r.money ? lakh(r.money.dueThisMonth) : "–"} sub={r.money ? `Bhara ${lakh(r.money.paidThisMonth)}` : ""} />
          <Tile label="EMI overdue" value={r.money ? r.money.overdue.length : "–"} sub={r.money ? inr(r.money.overdue.reduce((a, e) => a + e.amount, 0)) : ""} tone={r.money?.overdue.length ? "bad" : undefined} />
          <Tile label="WhatsApp kharcha (mahina)" value={r.whatsapp.spendMonth !== null ? inr(r.whatsapp.spendMonth) : "–"} sub="Meta ke hisaab se" />
        </div>
        {r.money ? (
          <div className="mt-4">
            <ChartBox title="EMI: due vs bhari (mahine wise, agle 2 mahine bhi)"><LineChart labels={r.money.months.map((m) => mon(m.month))} format={inr} series={[{ name: "Due", values: r.money.months.map((m) => m.due) }, { name: "Bhari", values: r.money.months.map((m) => (m.month > r.today.slice(0, 7) ? null : m.paid)) }]} /></ChartBox>
          </div>
        ) : null}
        {r.money ? (
          <div className="mt-4">
            <h3 className="mb-2 text-xs font-semibold text-mute">AGLE 10 DIN KI EMI + OVERDUE</h3>
            <List empty="Agle 10 din koi EMI nahi." rows={[...r.money.overdue, ...r.money.dueSoon].map((e) => [e.name, `${e.company} · ${dmy(e.due)}`, <span key="a" className={e.status === "overdue" ? "font-semibold text-accent" : ""}>{inr(e.amount)}{e.status === "overdue" ? " (late)" : ""}</span>])} />
          </div>
        ) : null}
      </Section>

      <Section title="4. WhatsApp & RCS" note="Is app ke database se (live).">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
          <Tile label="Aaj bheje" value={r.whatsapp.sentToday} sub={`${r.whatsapp.readToday} padhe · ${r.whatsapp.failedToday} fail`} />
          <Tile label="Aaj jawab aaye" value={r.whatsapp.repliesToday} sub="customers" />
          <Tile label="Jawab baaki" value={r.whatsapp.needsReply} sub="team ko reply karna hai" tone={r.whatsapp.needsReply >= 5 ? "bad" : undefined} />
          <Tile label="Bot se visits" value={r.whatsapp.visitsToday} sub={`7 din: ${r.whatsapp.visits7d} · aane wali ${r.whatsapp.upcomingVisits}`} />
          <Tile label="Hot leads" value={r.whatsapp.hot} sub="'Call karein' dabaya" />
          <Tile label="Auto campaign" value={r.whatsapp.autoOn ? "ON" : "OFF"} sub={r.whatsapp.autoToday.join(" · ") || `Chal rahe campaigns: ${r.whatsapp.runningCampaigns}`} />
        </div>
        <div className="mt-4 grid gap-5 lg:grid-cols-2">
          <ChartBox title="Roz WhatsApp bheje / padhe (30 din)"><LineChart labels={r.whatsapp.daily.map((d) => dd(d.date))} series={[{ name: "Bheje", values: r.whatsapp.daily.map((d) => d.sent) }, { name: "Padhe", values: r.whatsapp.daily.map((d) => d.read) }]} /></ChartBox>
          <ChartBox title="Roz customer jawab / bot visits (30 din)"><LineChart labels={r.whatsapp.daily.map((d) => dd(d.date))} series={[{ name: "Jawab", values: r.whatsapp.daily.map((d) => d.replies) }, { name: "Visit book", values: r.whatsapp.daily.map((d) => d.visits) }]} /></ChartBox>
        </div>
        {r.whatsapp.rcsToday ? <p className="mt-2 text-xs text-mute">RCS aaj: {r.whatsapp.rcsToday} messages</p> : null}
        {!r.whatsapp.live ? <p className="mt-2 text-xs text-amber-700">Test mode: WhatsApp live nahi hai.</p> : null}
      </Section>

      {admin && r.adsMoney !== undefined ? (
        <Section title="Ads ka Paisa: Meta + Google" note="Website Leads sheet ke 'Ads Ledger' aur 'Ads Changes Log' tab se (sirf padha jaata hai). Sirf admin ko dikhta hai.">
          {r.adsMoney ? <AdsMoneyBox m={r.adsMoney} /> : <Empty text="Website Leads sheet abhi nahi padhi ja saki (upar 'Dhyan dein' dekhein)." />}
        </Section>
      ) : null}

      <Section title="5. Ads: Meta + Google" note="Ad leads (Website Leads sheet + telecaller sheets) ko mobile number se calling aur Field Visits se milaya. Kharcha 'Ad Spend' tab se.">
        {!r.ads ? <Empty text="Website Leads sheet abhi nahi padhi ja saki (upar 'Dhyan dein' dekhein)." /> : <Ads a={r.ads} today={r.today} />}
        {r.ads && admin ? <WeeklyAds today={r.today} /> : null}
      </Section>

      <Section title="6. Complaints" note="Complaint Desk sheet se.">
        {!r.complaints.configured ? (
          <Empty text="Complaint Desk abhi bana nahi hai. Banne ke baad Settings mein uski sheet ka link daalte hi yahan open / late complaints dikhengi." />
        ) : !r.complaints.ok ? <Empty text="Complaint sheet nahi padhi ja saki." /> : (
          <>
            <div className="grid grid-cols-3 gap-3">
              <Tile label="Open" value={r.complaints.open} sub={`Kul ${r.complaints.total}`} />
              <Tile label="3 din se zyada" value={r.complaints.overdue} sub="late" tone={r.complaints.overdue ? "bad" : undefined} />
              <Tile label="Band hui (mahina)" value={r.complaints.closedMonth} sub="" />
            </div>
            <div className="mt-4"><List empty="Koi open complaint nahi." rows={r.complaints.list.map((c) => [c.customer || "—", `${c.issue} · ${c.owner || "kisi ko nahi di"}`, <span key="s" className={c.age > 3 ? "text-accent" : ""}>{c.status} · {c.age} din</span>])} /></div>
          </>
        )}
      </Section>
    </div>
  );
}

const SRC_COLOR: Record<string, string> = { Meta: "#257de0", Google: "#f47230", Website: "#00b894" };
const money = (n: number | null) => (n === null ? "—" : inr(n));

const PICK_LABEL: Record<AdBucket, string> = {
  leads: "Ad leads", junk: "Kamzor / galat", called: "Call hui", connected: "Connected", qualified: "Qualified", meetings: "Meeting / visit", visits: "Visit hui", orders: "Order", noKw: "Order, kW khaali",
  notCalled: "Call NAHI hui", notConnected: "Phone nahi utha", notQualified: "Baat hui par qualified nahi", noMeeting: "Qualified par meeting nahi", noOrder: "Meeting hui par order nahi",
  qualifiedNotConnected: "Qualified, par Connected nahi likha", uncalled: "Ad leads jinhe call nahi hui",
};

// Every number opens the leads behind it: counted and listed by the same rule (adsFilter in
// lib/ads.ts) on rows that came in the same answer, shown in TL Review's list (ListOverlay).
function Ads({ a, today }: { a: NonNullable<DirectorReport["ads"]>; today: string }) {
  const [pick, setPick] = useState<AdPick | null>(null);
  const close = useCallback(() => setPick(null), []);
  const list = (p: AdPick) => adsFilter(a.leads ?? [], p, today);
  const show = (bucket: AdBucket, source?: AdSource, ad?: string) => () => setPick({ bucket, source, ad });
  const gap = (bucket: AdBucket) => ({ n: list({ bucket }).length, label: PICK_LABEL[bucket], onClick: show(bucket) });
  const skipped = list({ bucket: "qualifiedNotConnected" }).length;
  const uncalled = list({ bucket: "uncalled" }).length;
  const t = a.total;
  const labels = a.daily.map((d) => dd(d.date));
  const hasSpend = a.spendDaily.some((d) => d.Meta || d.Google);
  return (
    <div className="space-y-5">
      <FlowLine steps={[
        { label: "Ad leads", value: t.leads, onClick: show("leads"), sub: t.junk ? <SubLink onClick={show("junk")}>{t.junk} kamzor/galat</SubLink> : undefined },
        { label: "Call hui", value: t.called, onClick: show("called"), gap: gap("notCalled") },
        { label: "Connected", value: t.connected, onClick: show("connected"), gap: gap("notConnected") },
        { label: "Qualified", value: t.qualified, onClick: show("qualified"), gap: gap("notQualified") },
        { label: "Meeting / visit", value: t.meetings, onClick: show("meetings"), gap: gap("noMeeting") },
        { label: "Order", value: t.orders, onClick: show("orders"), gap: gap("noOrder"), sub: <>{kwLabel(t.kw)}{t.noKw ? <> · <SubLink onClick={show("noKw")}>{t.noKw} kW khaali</SubLink></> : null}</> },
      ]} />
      {pick ? (
        <ListOverlay today={today} onClose={close} o={{
          title: [pick.ad && pick.ad === pick.source ? `${pick.ad} (ad ka naam nahi likha)` : pick.ad ?? pick.source, PICK_LABEL[pick.bucket]].filter(Boolean).join(": "), ads: list(pick), why: pick.bucket === "junk",
          note: <>{pick.bucket === "uncalled" ? "Pichhle 14 din" : `1 ${mon(today.slice(0, 7))} se aaj tak`} mein aayi leads · ek lead = ek insaan (mobile se){pick.bucket === "notQualified" && skipped ? <> · {t.connected} − {t.qualified} = {t.connected - t.qualified} se zyada isliye hai ki <SubLink onClick={show("qualifiedNotConnected")}>{skipped} leads</SubLink> Qualified hain par unka Call Outcome &quot;Connected&quot; nahi likha</> : null}</>,
        }} />
      ) : null}
      <div className="grid gap-3 md:grid-cols-3">
        {a.month.map((m) => (
          <div key={m.source} className="rounded-xl border border-line p-3">
            <div className="mb-2 flex items-center gap-2 font-semibold"><span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: SRC_COLOR[m.source] }} />{m.source === "Website" ? "Website (bina ad)" : m.source + " ads"}<span className="ml-auto text-xs font-normal text-mute">is mahine</span></div>
            <Row label="Leads"><Num n={m.leads} onClick={show("leads", m.source)} />{m.junk ? <span className="text-xs text-mute"> (<SubLink onClick={show("junk", m.source)}>{m.junk} kamzor</SubLink>)</span> : null}</Row>
            <Row label="Call hui"><Num n={m.called} onClick={show("called", m.source)} />{m.leads ? <span className="text-xs text-mute"> ({pct(m.called, m.leads)}%)</span> : null}</Row>
            <Row label="Meeting / visit"><Num n={m.meetings} onClick={show("meetings", m.source)} /></Row>
            <Row label="Order"><Num n={m.orders} onClick={show("orders", m.source)} /></Row>
            {m.source !== "Website" ? (
              <>
                <Row label="Kharcha">{m.spend ? inr(m.spend) : <span className="text-xs text-accent">bhara nahi</span>}</Row>
                <Row label="Cost / lead">{money(m.cpl)}</Row>
                <Row label="Cost / meeting">{money(m.costPerMeeting)}</Row>
                <Row label="Cost / order">{money(m.costPerOrder)}</Row>
              </>
            ) : null}
            <Row label="Lead se call (din)">{m.speedDays === null ? "—" : m.speedDays === 0 ? "usi din" : m.speedDays + " din"}</Row>
          </div>
        ))}
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <ChartBox title="Roz ki ad leads (30 din)"><LineChart labels={labels} series={(["Meta", "Google", "Website"] as const).map((k) => ({ name: k, values: a.daily.map((d) => d[k]), color: SRC_COLOR[k] }))} /></ChartBox>
        <ChartBox title="Roz ka ads kharcha (30 din)">
          {hasSpend ? (
            <LineChart labels={labels} format={inr} series={(["Meta", "Google"] as const).map((k) => ({ name: k, values: a.spendDaily.map((d) => d[k]), color: SRC_COLOR[k] }))} />
          ) : (
            <Empty text={a.spendTab ? "'Ad Spend' tab khaali hai. Zapier roz subah 9:15 baje kal ka Meta + Google kharcha yahan bhar deta hai; bharte hi line chart aur cost per lead / meeting dikhega." : "Website Leads sheet mein 'Ad Spend' tab nahi mila."} />
          )}
        </ChartBox>
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <div>
          <h3 className="mb-2 text-xs font-semibold text-mute">AD / CAMPAIGN WISE (is mahine)</h3>
          <List empty="Is mahine abhi koi ad lead nahi." rows={a.ads.map((x) => [x.leads ? <SubLink key="a" onClick={show("leads", x.source, x.ad)}>{x.ad}</SubLink> : x.ad, `${x.spend ? inr(x.spend) + " · " : ""}${x.leads} leads · ${x.called} call · ${x.meetings} meeting${x.costPerMeeting ? " · " + inr(x.costPerMeeting) + "/meeting" : ""}`, <span key="o" className={x.orders ? "font-semibold text-emerald-700" : x.spend && !x.leads ? "font-semibold text-accent" : "text-mute"}>{x.spend && !x.leads ? "0 lead" : x.orders + " order"}</span>])} />
        </div>
        <div>
          <h3 className="mb-2 text-xs font-semibold text-mute">AD LEADS JINHE CALL NAHI HUI (14 din): <Num n={uncalled} onClick={show("uncalled")} /></h3>
          <List empty="Saari ad leads ko call ho chuki hai. 👍" rows={a.uncalled.map((u) => [u.name || "—", `${u.ad} · ${dmy(u.date)}`, <span key="d" className={u.days >= 1 ? "font-semibold text-accent" : "text-mute"}>{u.days ? u.days + " din se" : "aaj"}</span>])} />
        </div>
      </div>
    </div>
  );
}

const SubLink = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => <button onClick={onClick} className="cursor-pointer underline decoration-dotted underline-offset-2 hover:text-brand">{children}</button>;

const cumulative = (v: number[]) => v.reduce<number[]>((a, x) => [...a, (a[a.length - 1] ?? 0) + x], []);

// "Data ki jaanch": a small strip on top so a counting mistake shows itself
// (owner's request 18 Dec 2026). Red = something does not add up.
// "78.0 kW · 5 kW khaali": orders whose "System Size (kW)" is empty count as 0.
const kwLabel = (kw: number, noKw?: number) => `${kw.toFixed(1)} kW${noKw ? ` · ${noKw} kW khaali` : ""}`;

function DataCheck({ r }: { r: DirectorReport }) {
  const [open, setOpen] = useState(false);
  const c = r.ads?.check;
  const now = Date.parse(r.at);
  const ago = (at: string | null) => (at ? `${Math.max(0, Math.round((now - Date.parse(at)) / 60000))} min pehle` : "pehle");
  const failed = (r.sheets ?? []).filter((s) => !s.ok);
  const items: { bad: boolean; text: ReactNode; more?: ReactNode }[] = [];
  if (c) {
    const L = c.leads;
    const diff = L.tushar !== null && L.total !== L.tushar;
    items.push({
      bad: diff || L.idClash.length > 0,
      text: L.tushar === null ? <>Kul ad leads <b>{L.total}</b> (Tushar ki tab nahi padhi gayi)</> : <>Kul ad leads: dashboard <b>{L.total}</b> · Tushar ki tab <b>{L.tushar}</b> rows{diff ? ` · fark ${L.total - L.tushar}` : " ✓"}</>,
      more: (
        <>
          {L.notInTushar.map((x) => <div key={x.tab}>Tushar ki tab mein nahi, sirf {x.tab} mein ({x.names.length}): {x.names.join(", ")}</div>)}
          {L.tushar !== null && L.tusharCounted < L.tushar ? <div>Tushar ki tab ki {L.tushar - L.tusharCounted} rows lead nahi gini gayi (neeche chhodi gayi rows dekhein)</div> : null}
          {L.idClash.map((x) => <div key={x} className="text-red-700">Ek Lead ID, do alag log: {x}</div>)}
          {L.merged ? <div>{L.merged} rows doosri sheet ki row jaisi hi lead thi (ek hi baar gini)</div> : null}
          {L.assignedDate ? <div>{L.assignedDate} leads ki aane ki tareekh kahin nahi likhi, isliye Assigned Date li gayi</div> : null}
        </>
      ),
    });
    const sk = c.skipped;
    const skN = sk.test + sk.duplicate + sk.noMobile + sk.noDate;
    items.push({ bad: false, text: <>Chhodi gayi rows: <b>{skN}</b>{skN ? ` (test ${sk.test}, duplicate ${sk.duplicate}, bina / galat mobile ${sk.noMobile}, bina tareekh ${sk.noDate})` : ""}</> });
    if (c.spend) {
      const miss = c.spend.filter((s) => s.missing.length);
      items.push({
        bad: miss.length > 0 || !c.spend.length,
        text: !c.spend.length ? <>Kharcha: &quot;Ad Spend&quot; tab mein koi row nahi</> : <>Kharcha: {c.spend.map((s) => `${s.source} ${dd(s.last)} tak`).join(" · ")}{miss.length ? ` · gayab din: ${miss.map((s) => `${s.source} ${s.missing.length}`).join(", ")}` : " ✓"}</>,
        more: miss.length ? miss.map((s) => <div key={s.source}>{s.source} ke din bina kharcha: {s.missing.map((d) => dd(d) + (new Date(d + "T00:00:00Z").getUTCDay() === 0 ? " (Ravivar)" : "")).join(", ")}</div>) : null,
      });
    }
    const f = c.field;
    items.push({
      bad: f.ordersNoKw.length > 0 || f.noResult > 0 || !!f.ordersNoDate?.length,
      text: <>Field Visits: <b>{f.noResult}</b> visit bina Result · <b>{f.ordersNoKw.length}</b> order: kW khaali{f.ordersNoDate?.length ? <> · <b>{f.ordersNoDate.length}</b> order bina date (kisi mahine mein nahi gine)</> : null}</>,
      more: <>{f.noResultNames.length ? <div>Bina Result (naye): {f.noResultNames.join(", ")}</div> : null}{f.ordersNoKw.length ? <div>Order, kW khaali: {f.ordersNoKw.join(", ")}</div> : null}{f.ordersNoDate?.length ? <div>Order bina date (Visit Date ya Remarks mein &quot;Order date: dd/mm/yyyy&quot; bharein): {f.ordersNoDate.join(", ")}</div> : null}</>,
    });
  }
  if (r.sheets?.length) items.push({
    bad: failed.length > 0,
    text: failed.length ? <>Sheet fail: {failed.map((s) => s.name).join(", ")}</> : <>{r.sheets.length} sheets padhi ✓</>,
    more: r.sheets.map((s) => <div key={s.name} className={s.ok ? "" : "text-red-700"}>{s.name}: {s.ok ? `${s.cached ? "badli nahi, " : ""}padhi ${ago(s.at)}` : `FAIL – ${s.error ?? ""}`}</div>),
  });
  if (!items.length) return null;
  const bad = items.filter((i) => i.bad).length;
  return (
    <Card className={`p-3 text-xs ${bad ? "border-red-200" : ""}`}>
      <button className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 text-left" onClick={() => setOpen(!open)}>
        <span className="font-semibold">🔍 Data ki jaanch {bad ? <span className="text-red-700">({bad} gadbad)</span> : <span className="text-emerald-700">✓</span>}</span>
        {items.map((i, k) => <span key={k} className={i.bad ? "text-red-700" : "text-mute"}>{i.bad ? "● " : ""}{i.text}</span>)}
        <span className="ml-auto text-brand underline">{open ? "band karein" : "vistaar"}</span>
      </button>
      {open ? <div className="mt-2 space-y-1 border-t border-line pt-2 text-mute">{items.map((i, k) => (i.more ? <div key={k}>{i.more}</div> : null))}</div> : null}
    </Card>
  );
}

function ChartBox({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-w-0 rounded-xl border border-line p-3">
      <h3 className="mb-2 text-xs font-semibold text-mute">{title}</h3>
      {children}
    </div>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <Card className="p-4 md:p-5">
      <div className="mb-3 flex flex-wrap items-baseline gap-x-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        {note ? <span className="text-xs text-mute">{note}</span> : null}
      </div>
      {children}
    </Card>
  );
}

function Tile({ label, value, sub, tone, onClick }: { label: string; value: ReactNode; sub?: string; tone?: "bad"; onClick?: () => void }) {
  const Box = onClick ? "button" : "div";
  return (
    <Box onClick={onClick} title={onClick ? "List dekho" : undefined} className={`rounded-xl border p-3 text-left ${onClick ? "cursor-pointer hover:border-brand hover:shadow-sm" : ""} ${tone === "bad" ? "border-red-200 bg-red-50" : "border-line bg-white"}`}>
      <div className="text-xs text-mute">{label}</div>
      <div className={`mt-1 text-2xl font-semibold tabular-nums ${tone === "bad" ? "text-accent" : ""}`}>{value}</div>
      {sub ? <div className="truncate text-xs text-mute" title={sub}>{sub}</div> : null}
      {onClick ? <div className="text-[10px] text-brand">list dekho</div> : null}
    </Box>
  );
}

function Bar({ v, of, onClick }: { v: number; of: number; onClick?: () => void }) {
  const p = of ? Math.min(100, pct(v, of)) : 0;
  const color = !of ? "bg-slate-300" : p >= 80 ? "bg-emerald-500" : p >= 50 ? "bg-amber-400" : "bg-accent";
  return (
    <div className="min-w-[84px]">
      <div className="tabular-nums">{onClick ? <button onClick={onClick} title="List dekho" className="font-bold underline decoration-dotted underline-offset-2 hover:text-brand">{v}</button> : <b>{v}</b>}{of ? <span className="text-xs text-mute"> / {of}</span> : null}</div>
      <div className="mt-1 h-1.5 rounded-full bg-canvas"><div className={`h-1.5 rounded-full ${color}`} style={{ width: `${p}%` }} /></div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return <div className="flex items-center justify-between gap-3 border-t border-line py-1.5 text-sm first:border-t-0"><span className="text-mute">{label}</span><span className="text-right">{children}</span></div>;
}

function List({ rows, empty }: { rows: [ReactNode, ReactNode, ReactNode][]; empty: string }) {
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

const Empty = ({ text }: { text: string }) => <p className="rounded-lg bg-canvas px-3 py-3 text-sm text-mute">{text}</p>;

function Settings({ config, managers, onClose, onDone }: { config: DirectorConfig; managers: { id: number; name: string; email: string }[]; onClose: () => void; onDone: () => void }) {
  const [c, setC] = useState<DirectorConfig>(config);
  const [msg, setMsg] = useState("");
  const setTc = (i: number, patch: Partial<DirectorConfig["telecallers"][number]>) => setC({ ...c, telecallers: c.telecallers.map((t, j) => (j === i ? { ...t, ...patch } : t)) });
  async function save() {
    try {
      await api("/api/director", { method: "PUT", body: c });
      onDone();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    }
  }
  return (
    <Modal title="Director dashboard: settings" onClose={onClose}>
      <div className="space-y-4">
        <p className="text-xs text-mute">Har sheet ko service account ke saath <b>Viewer</b> share karna zaroori hai. Sheet ka poora link ya ID, dono chalega.</p>
        <div>
          <div className="mb-1 text-xs font-medium text-mute">Telecallers (naam, sheet, roz ka target: calls / connected / qualified / meetings)</div>
          <div className="space-y-2">
            {c.telecallers.map((t, i) => (
              <div key={i} className="space-y-1.5 rounded-lg border border-line p-2">
                <div className="flex gap-2">
                  <input className={inputCls + " w-28"} value={t.name} onChange={(e) => setTc(i, { name: e.target.value })} placeholder="Naam" />
                  <input className={inputCls} value={t.id} onChange={(e) => setTc(i, { id: e.target.value })} placeholder="Sheet link" />
                  <button className="px-2 text-mute" onClick={() => setC({ ...c, telecallers: c.telecallers.filter((_, j) => j !== i) })} aria-label="Hatayein">✕</button>
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {(["dials", "connected", "qualified", "meetings"] as const).map((k) => (
                    <input key={k} type="number" min={0} title={k} className={inputCls} value={t.target[k]} onChange={(e) => setTc(i, { target: { ...t.target, [k]: Number(e.target.value) } })} />
                  ))}
                </div>
              </div>
            ))}
          </div>
          <button className="mt-2 text-sm text-brand" onClick={() => setC({ ...c, telecallers: [...c.telecallers, { name: "", id: "", target: { dials: 120, connected: 60, qualified: 10, meetings: 5 } }] })}>+ Telecaller jodein</button>
        </div>
        <Field label="Tushar ki TL sales sheet"><input className={inputCls} value={c.salesSheet} onChange={(e) => setC({ ...c, salesSheet: e.target.value })} /></Field>
        <Field label="Loan Manager sheet"><input className={inputCls} value={c.loanSheet} onChange={(e) => setC({ ...c, loanSheet: e.target.value })} /></Field>
        <Field label="Website Leads sheet (ads; tab 'Ad Spend' mein kharcha)"><input className={inputCls} value={c.adsSheet ?? ""} onChange={(e) => setC({ ...c, adsSheet: e.target.value })} /></Field>
        <Field label="Complaint Desk sheet (banne ke baad)"><input className={inputCls} value={c.complaintSheet} onChange={(e) => setC({ ...c, complaintSheet: e.target.value })} placeholder="Khaali = abhi nahi" /></Field>
        <div>
          <div className="mb-1 text-xs font-medium text-mute">Kaun dekh sakta hai (admin hamesha). Koi tick nahi = har manager.</div>
          {managers.length ? managers.map((m) => (
            <label key={m.id} className="flex items-center gap-2 py-1 text-sm">
              <input type="checkbox" checked={c.access.includes(m.id)} onChange={(e) => setC({ ...c, access: e.target.checked ? [...c.access, m.id] : c.access.filter((x) => x !== m.id) })} />
              {m.name} <span className="text-xs text-mute">{m.email}</span>
            </label>
          )) : <p className="text-sm text-mute">Koi manager user nahi hai. Team page par Deepak ji ka user (role: manager) banayein.</p>}
        </div>
        <div className="flex items-center gap-3"><Button onClick={save}>Save</Button><span className="text-sm text-accent">{msg}</span></div>
      </div>
    </Modal>
  );
}
