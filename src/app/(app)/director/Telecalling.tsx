"use client";
import { LineChart } from "@/components/LineChart";
import type { DirectorReport } from "@/lib/director";
import { Num } from "./Review";
import { Bar, ChartBox, ChartGrid, DataTable, Fill, ScrollCard, Show, dd, dmy, team } from "./parts";

export function CallingToday({ r, show }: { r: DirectorReport; show: Show }) {
  const n = (c: string) => ({ h: c, num: true });
  return (
    <Fill>
      <ScrollCard title="Pre-sales & telecalling: aaj" note="Telecallers ki apni 'Meri Calling' sheet se. Calls = Call Date aaj. Meeting fix = jis din customer ne haan ki (purani meeting par dobara call nahi gini jaati).">
        <DataTable min={900} empty="Koi telecaller sheet set nahi hai."
          cols={[{ h: "Telecaller" }, n("Calls aaj"), n("Connected"), n("Qualified"), n("Meeting fix"), n("Follow-up baaki"), n("Ad leads (aaj / bina call)"), n("Mahina: calls · meetings"), n("Aakhri call")]}
          rows={r.presales.map((t) => [
            <div key="n" className="font-medium">{t.name}{!t.ok ? <div className="text-xs font-normal text-accent">Sheet nahi padhi</div> : null}</div>,
            <Bar key="c" right v={t.today.dials} of={t.target.dials} onClick={show(`${t.name}: aaj ki calls`, "calls", t.today.dials, { tc: t.name })} />,
            <Bar key="o" right v={t.today.connected} of={t.target.connected} onClick={show(`${t.name}: aaj connected`, "connected", t.today.connected, { tc: t.name })} />,
            <Bar key="q" right v={t.today.qualified} of={t.target.qualified} onClick={show(`${t.name}: aaj qualified`, "qualified", t.today.qualified, { tc: t.name })} />,
            <Bar key="m" right v={t.today.meetings} of={t.target.meetings} onClick={show(`${t.name}: aaj fix hui meetings`, "meetings", t.today.meetings, { tc: t.name })} />,
            <span key="f" className={t.followupsDue >= 15 ? "font-semibold text-accent" : ""}><Num n={t.followupsDue} onClick={() => show(`${t.name}: follow-up baaki`, "fuDue", t.followupsDue, { tc: t.name })?.()} /></span>,
            <span key="a"><Num n={t.adToday} onClick={() => show(`${t.name}: aaj ki ad leads`, "adToday", t.adToday, { tc: t.name })?.()} /> / <Num n={t.adPending} bad={t.adPending > 0} onClick={() => show(`${t.name}: ad leads bina call`, "adPending", t.adPending, { tc: t.name })?.()} /></span>,
            <span key="h"><Num n={t.month.dials} onClick={() => show(`${t.name}: is mahine ki calls`, "calls", t.month.dials, { tc: t.name, when: "month" })?.()} /> · <Num n={t.month.meetings} onClick={() => show(`${t.name}: is mahine fix hui meetings`, "meetings", t.month.meetings, { tc: t.name, when: "month" })?.()} /></span>,
            <span key="l" className="text-xs text-mute">{t.lastCall ? dmy(t.lastCall) : "—"}</span>,
          ])} />
      </ScrollCard>
    </Fill>
  );
}

export function CallingCharts({ r }: { r: DirectorReport }) {
  const { tc } = team(r);
  const days = r.presales[0]?.days ?? [];
  const labels = days.map((d) => dd(d.date));
  const tot = (k: "dials" | "connected" | "meetings") => days.map((_, i) => tc.reduce((a, t) => a + (t.days[i]?.[k] ?? 0), 0));
  return (
    <ChartGrid rows={2}>{(h) => (
      <>
        <ChartBox title="Roz ki calls: team (30 din)"><LineChart height={h} labels={labels} series={[{ name: "Calls", values: tot("dials") }, { name: "Connected", values: tot("connected") }]} /></ChartBox>
        <ChartBox title="Roz ki calls: telecaller wise"><LineChart height={h} labels={labels} series={r.presales.slice(0, 4).map((t) => ({ name: t.name, values: t.days.map((d) => d.dials) }))} /></ChartBox>
        <ChartBox title="Roz meetings fix (30 din)"><LineChart height={h} labels={labels} series={r.presales.slice(0, 4).map((t) => ({ name: t.name, values: t.days.map((d) => d.meetings) }))} /></ChartBox>
        <ChartBox title="Meetings fix: team total vs roz ka target"><LineChart height={h} labels={labels} series={[{ name: "Meetings", values: tot("meetings") }, { name: "Target", values: days.map(() => tc.reduce((a, t) => a + t.target.meetings, 0)), color: "#98a2b3", dashed: true }]} /></ChartBox>
      </>
    )}</ChartGrid>
  );
}
