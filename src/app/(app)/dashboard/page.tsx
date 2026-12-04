"use client";
import Link from "next/link";
import { Badge, Card, Page, useLoad } from "@/components/ui";

type Stats = { stats: Record<string, number>; stages: { stage: string; n: number }[] };
export default function Dashboard() {
  const { data } = useLoad<Stats>("/api/stats", 30000);
  const s = data?.stats ?? {};
  const tiles: [string, number | undefined, string, string][] = [
    ["Jawab baaki", s.needs_reply, "/inbox", "Customer intezaar kar raha hai"],
    ["Aane wali visits", s.visits_upcoming, "/visits", "Booked ya confirmed"],
    ["Visits (7 din)", s.visits_7d, "/visits", "Bot se book hui"],
    ["Total leads", s.leads, "/leads", `${s.opted_in ?? 0} opt-in`],
    ["Bheje (7 din)", s.sent_7d, "/campaigns", "Sab outgoing message"],
    ["Aaye (7 din)", s.received_7d, "/inbox", "Customer ke message"],
    ["Aaj ke auto messages", s.auto_today, "/flow", "Bot ne bheje (har ek ka charge)"],
    ["Is hafte ke auto messages", s.auto_week, "/flow", `Somvar se. Limit ne ${s.limited_week ?? 0} roke`],
  ];
  const max = Math.max(1, ...(data?.stages ?? []).map((x) => x.n));
  return (
    <Page title="Dashboard" sub="Aaj ki tasveer ek nazar mein">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        {tiles.map(([label, n, href, sub]) => (
          <Link key={label} href={href}>
            <Card className="p-4 transition hover:border-brand">
              <div className="text-xs text-mute">{label}</div>
              <div className="mt-1 text-2xl font-semibold tabular-nums">{n ?? "–"}</div>
              <div className="text-xs text-mute">{sub}</div>
            </Card>
          </Link>
        ))}
      </div>
      <Card className="mt-4 p-4">
        <h2 className="mb-3 text-sm font-semibold">Leads stage ke hisaab se</h2>
        <div className="space-y-2">
          {(data?.stages ?? []).map((x) => (
            <div key={x.stage} className="flex items-center gap-3">
              <div className="w-28 shrink-0"><Badge>{x.stage}</Badge></div>
              <div className="h-2.5 flex-1 rounded-full bg-canvas"><div className="h-2.5 rounded-full bg-brand" style={{ width: `${(x.n / max) * 100}%` }} /></div>
              <div className="w-10 text-right text-sm tabular-nums">{x.n}</div>
            </div>
          ))}
          {data && !data.stages.length ? <p className="text-sm text-mute">Abhi koi lead nahi hai. Leads page se import karein.</p> : null}
        </div>
      </Card>
    </Page>
  );
}
