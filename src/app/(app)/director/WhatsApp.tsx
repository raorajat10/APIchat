"use client";
import { LineChart } from "@/components/LineChart";
import type { DirectorReport } from "@/lib/director";
import { ChartBox, ChartGrid, Tile, dd } from "./parts";

export function WhatsApp({ w, sub }: { w: DirectorReport["whatsapp"]; sub: string }) {
  if (sub === "chart") return (
    <ChartGrid rows={1}>{(h) => (
      <>
        <ChartBox title="Roz WhatsApp bheje / padhe (30 din)"><LineChart height={h} labels={w.daily.map((d) => dd(d.date))} series={[{ name: "Bheje", values: w.daily.map((d) => d.sent) }, { name: "Padhe", values: w.daily.map((d) => d.read) }]} /></ChartBox>
        <ChartBox title="Roz customer jawab / bot visits (30 din)"><LineChart height={h} labels={w.daily.map((d) => dd(d.date))} series={[{ name: "Jawab", values: w.daily.map((d) => d.replies) }, { name: "Visit book", values: w.daily.map((d) => d.visits) }]} /></ChartBox>
      </>
    )}</ChartGrid>
  );
  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <Tile label="Aaj bheje" value={w.sentToday} sub={`${w.readToday} padhe · ${w.failedToday} fail`} />
        <Tile label="Aaj jawab aaye" value={w.repliesToday} sub="customers" />
        <Tile label="Jawab baaki" value={w.needsReply} sub="team ko reply karna hai" tone={w.needsReply >= 5 ? "bad" : undefined} />
        <Tile label="Bot se visits" value={w.visitsToday} sub={`7 din: ${w.visits7d} · aane wali ${w.upcomingVisits}`} />
        <Tile label="Hot leads" value={w.hot} sub="'Call karein' dabaya" />
        <Tile label="Auto campaign" value={w.autoOn ? "ON" : "OFF"} sub={w.autoToday.join(" · ") || `Chal rahe campaigns: ${w.runningCampaigns}`} />
      </div>
      {w.rcsToday ? <p className="mt-2 text-xs text-mute">RCS aaj: {w.rcsToday} messages</p> : null}
      {!w.live ? <p className="mt-2 text-xs text-amber-700">Test mode: WhatsApp live nahi hai.</p> : null}
      <p className="mt-2 text-xs text-mute">Is app ke database se (live).</p>
    </>
  );
}
