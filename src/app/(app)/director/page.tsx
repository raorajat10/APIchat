"use client";
import { ReactNode, useCallback, useState, useSyncExternalStore } from "react";
import { Button, Card, Page, api, useLoad } from "@/components/ui";
import type { DirectorConfig, DirectorReport } from "@/lib/director";
import { nowIst } from "@/lib/review";
import { Ads, uncalledCount } from "./Ads";
import { AdsMoneyBox } from "./AdsMoney";
import { Complaints } from "./Complaints";
import { DashList } from "./DashList";
import { DataCheck, checkBad } from "./DataCheck";
import { FieldSales } from "./FieldSales";
import { Menu, Tab, Tabs, readView, subscribeView, subsOf } from "./nav";
import { Overview } from "./Overview";
import { Paisa } from "./Paisa";
import { DashPick, Empty, Show } from "./parts";
import { Review } from "./Review";
import { Settings } from "./Settings";
import { CallingCharts, CallingToday } from "./Telecalling";
import { WeeklyAds } from "./WeeklyAds";
import { WhatsApp } from "./WhatsApp";

// Director dashboard: menu on the left, tabs inside each part (nav.tsx). One report
// (/api/director) feeds every tab; only the Reviews and "Hafta-vaar" load on their own when opened.
type Data = { report: DirectorReport; config?: DirectorConfig; managers?: { id: number; name: string; email: string }[] };

export default function Director() {
  const [fresh, setFresh] = useState(0);
  const { data: loaded, error, reload } = useLoad<Data>(fresh ? `/api/director?fresh=1&n=${fresh}` : "/api/director", 5 * 60 * 1000);
  // "Abhi update" loads a new address: keep the last report on screen until the new one is here.
  const [last, setLast] = useState<Data | null>(null);
  if (loaded && loaded !== last) setLast(loaded);
  const data = loaded ?? last;
  const busy = !!fresh && !loaded && !error;
  const [settings, setSettings] = useState(false);
  const [pick, setPick] = useState<DashPick | null>(null);
  const close = useCallback(() => setPick(null), []);
  const show: Show = (title, key, n, o = {}) => (n ? () => setPick({ title, key, n, ...o }) : undefined);

  const r = data?.report;
  const admin = !!data?.config;
  const view = useSyncExternalStore(subscribeView, readView, () => "overview/");
  const [tab, want] = view.split("/") as [Tab, string];
  // A manager with an admin-only link gets the first tab (once we know who it is).
  const sub = !data || subsOf(tab, admin).some((s) => s.key === want) ? want : subsOf(tab, admin)[0]?.key ?? "";

  const badges: Record<string, number> = {};
  if (r) {
    badges.field = badges["field/result"] = r.sales?.resultPending.length ?? 0;
    badges.ads = badges["ads/uncalled"] = uncalledCount(r);
    badges.paisa = badges["paisa/emi"] = r.money?.overdue.length ?? 0;
    badges.check = checkBad(r);
  }

  // A list found newer sheet data: rebuild the report, then reload it in place (the list stays open).
  const catchUp = () => void api("/api/director?fresh=1").then(reload).catch(() => undefined);

  function body(): ReactNode {
    if (sub === "review") return <Review key={tab} view={tab === "field" ? "tl" : "tc"} today={r?.today ?? nowIst()} />;
    if (!r) return error ? <Card className="p-4 text-sm text-accent">{error}</Card> : <div className="text-sm text-mute">Sheets se data padh rahe hain (10–20 second)...</div>;
    const noAds = <Empty text="Website Leads sheet abhi nahi padhi ja saki (Overview mein 'Dhyan dein' dekhein)." />;
    switch (tab) {
      case "telecalling": return sub === "chart" ? <CallingCharts r={r} /> : <CallingToday r={r} show={show} />;
      case "field": return <FieldSales r={r} sub={sub} />;
      case "ads":
        if (sub === "paisa") return r.adsMoney ? <AdsMoneyBox m={r.adsMoney} /> : noAds;
        if (!r.ads) return noAds;
        return sub === "weekly" ? <WeeklyAds today={r.today} /> : <Ads a={r.ads} today={r.today} sub={sub} />;
      case "paisa": return <Paisa r={r} sub={sub} />;
      case "whatsapp": return <WhatsApp w={r.whatsapp} sub={sub} />;
      case "complaints": return <Complaints c={r.complaints} />;
      case "check": return <DataCheck r={r} />;
      default: return <Overview r={r} show={show} />;
    }
  }

  return (
    <Page
      fill
      title="Director Dashboard"
      sub={r ? `Sarvatra Energy · ${new Date(r.at).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })} ka data · har 5 min mein apne aap update${r.cache ? ` · ${r.cache.read} sheet nayi padhi, ${r.cache.fromCache} bina badlav (cache se)` : ""}` : "Data aa raha hai..."}
      actions={
        <div className="flex gap-2">
          <Button kind="ghost" onClick={() => setFresh(Date.now())} disabled={busy}>{busy ? "Update ho raha..." : "↻ Abhi update"}</Button>
          {data?.config ? <Button kind="ghost" onClick={() => setSettings(true)}>⚙ Settings</Button> : null}
        </div>
      }
    >
      <div className="flex h-full min-h-0 flex-col md:flex-row">
        <Menu tab={tab} badges={badges} />
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <Tabs tab={tab} sub={sub} admin={admin} badges={badges} />
          {/* key: a new tab starts at the top; a data refresh keeps the scroll */}
          <div key={`${tab}/${sub}`} className="min-h-0 flex-1 overflow-y-auto p-3 md:p-4">
            {error && r ? <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-accent">Naya data nahi aaya: {error}</p> : null}
            {body()}
          </div>
        </div>
      </div>
      {pick && r ? <DashList key={JSON.stringify(pick)} pick={pick} today={r.today} at={r.at} onClose={close} onStale={catchUp} /> : null}
      {settings && data?.config ? <Settings config={data.config} managers={data.managers ?? []} onClose={() => setSettings(false)} onDone={() => { setSettings(false); setFresh(Date.now()); }} /> : null}
    </Page>
  );
}
