"use client";
import { useCallback, useState } from "react";
import { FlowLine, LineChart } from "@/components/LineChart";
import { AdBucket, AdPick, AdSource, adsFilter } from "@/lib/ads";
import type { DirectorReport } from "@/lib/director";
import { ListOverlay, Num } from "./Review";
import { ChartBox, ChartGrid, DataTable, Empty, Fill, Part, Row, ScrollCard, SubLink, dd, dmy, inr, kwLabel, mon, money, pct } from "./parts";

const SRC_COLOR: Record<string, string> = { Meta: "#257de0", Google: "#f47230", Website: "#00b894" };

const PICK_LABEL: Record<AdBucket, string> = {
  leads: "Ad leads", junk: "Kamzor / galat", called: "Call hui", connected: "Connected", qualified: "Qualified", meetings: "Meeting / visit", visits: "Visit hui", orders: "Order", noKw: "Order, kW khaali",
  notCalled: "Call NAHI hui", notConnected: "Phone nahi utha", notQualified: "Baat hui par qualified nahi", noMeeting: "Qualified par meeting nahi", noOrder: "Meeting hui par order nahi",
  qualifiedNotConnected: "Qualified, par Connected nahi likha", uncalled: "Ad leads jinhe call nahi hui",
};

export const uncalledCount = (r: DirectorReport) => adsFilter(r.ads?.leads ?? [], { bucket: "uncalled" }, r.today).length;

// Every number opens the leads behind it: counted and listed by the same rule (adsFilter in
// lib/ads.ts) on rows that came in the same answer, shown in TL Review's list (ListOverlay).
export function Ads({ a, today, sub }: { a: NonNullable<DirectorReport["ads"]>; today: string; sub: string }) {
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
    <>
      {pick ? (
        <ListOverlay today={today} onClose={close} o={{
          title: [pick.ad && pick.ad === pick.source ? `${pick.ad} (ad ka naam nahi likha)` : pick.ad ?? pick.source, PICK_LABEL[pick.bucket]].filter(Boolean).join(": "), ads: list(pick), why: pick.bucket === "junk",
          note: <>{pick.bucket === "uncalled" ? "Pichhle 14 din" : `1 ${mon(today.slice(0, 7))} se aaj tak`} mein aayi leads · ek lead = ek insaan (mobile se){pick.bucket === "notQualified" && skipped ? <> · {t.connected} − {t.qualified} = {t.connected - t.qualified} se zyada isliye hai ki <SubLink onClick={show("qualifiedNotConnected")}>{skipped} leads</SubLink> Qualified hain par unka Call Outcome &quot;Connected&quot; nahi likha</> : null}</>,
        }} />
      ) : null}
      {sub === "chart" ? (
        <ChartGrid rows={1}>{(h) => (
          <>
            <ChartBox title="Roz ki ad leads (30 din)"><LineChart height={h} labels={labels} series={(["Meta", "Google", "Website"] as const).map((k) => ({ name: k, values: a.daily.map((d) => d[k]), color: SRC_COLOR[k] }))} /></ChartBox>
            <ChartBox title="Roz ka ads kharcha (30 din)">
              {hasSpend ? (
                <LineChart height={h} labels={labels} format={inr} series={(["Meta", "Google"] as const).map((k) => ({ name: k, values: a.spendDaily.map((d) => d[k]), color: SRC_COLOR[k] }))} />
              ) : (
                <Empty text={a.spendTab ? "'Ad Spend' tab khaali hai. Zapier roz subah 9:15 baje kal ka Meta + Google kharcha yahan bhar deta hai; bharte hi line chart aur cost per lead / meeting dikhega." : "Website Leads sheet mein 'Ad Spend' tab nahi mila."} />
              )}
            </ChartBox>
          </>
        )}</ChartGrid>
      ) : sub === "adwise" ? (
        <Fill>
          <ScrollCard title="Ad / campaign wise: is mahine" note="Ad ke naam par click = uski leads">
            <DataTable min={760} empty="Is mahine abhi koi ad lead nahi."
              cols={[{ h: "Ad" }, { h: "Kharcha", num: true }, { h: "Leads", num: true }, { h: "Call", num: true }, { h: "Meeting", num: true }, { h: "₹ / meeting", num: true }, { h: "Order", num: true }]}
              rows={a.ads.map((x) => [
                <span key="a" className="font-medium">{x.leads ? <SubLink onClick={show("leads", x.source, x.ad)}>{x.ad}</SubLink> : x.ad}</span>,
                x.spend ? inr(x.spend) : "—",
                x.spend && !x.leads ? <span key="l" className="font-semibold text-accent">0 lead</span> : x.leads,
                x.called, x.meetings, x.costPerMeeting ? inr(x.costPerMeeting) : "—",
                <span key="o" className={x.orders ? "font-semibold text-emerald-700" : "text-mute"}>{x.orders}</span>,
              ])} />
          </ScrollCard>
        </Fill>
      ) : sub === "uncalled" ? (
        <Fill>
          <ScrollCard title={<>Ad leads jinhe call nahi hui: <Num n={uncalled} onClick={show("uncalled")} /></>} note="Pichhle 14 din, kamzor leads chhod kar">
            <DataTable empty="Saari ad leads ko call ho chuki hai. 👍" cols={[{ h: "Naam" }, { h: "Ad" }, { h: "Lead aayi", num: true }, { h: "Kab se", num: true }]}
              rows={a.uncalled.map((u) => [<b key="n" className="font-medium">{u.name || "—"}</b>, u.ad, dmy(u.date), <span key="d" className={u.days >= 1 ? "font-semibold text-accent" : "text-mute"}>{u.days ? u.days + " din se" : "aaj"}</span>])} />
          </ScrollCard>
        </Fill>
      ) : (
        <div className="space-y-3">
          <Part title="Ads: Meta + Google, is mahine" note="Ad leads ko mobile number se calling aur Field Visits se milaya. Kharcha 'Ad Spend' tab se.">
            <FlowLine steps={[
              { label: "Ad leads", value: t.leads, onClick: show("leads"), sub: t.junk ? <SubLink onClick={show("junk")}>{t.junk} kamzor/galat</SubLink> : undefined },
              { label: "Call hui", value: t.called, onClick: show("called"), gap: gap("notCalled") },
              { label: "Connected", value: t.connected, onClick: show("connected"), gap: gap("notConnected") },
              { label: "Qualified", value: t.qualified, onClick: show("qualified"), gap: gap("notQualified") },
              { label: "Meeting / visit", value: t.meetings, onClick: show("meetings"), gap: gap("noMeeting") },
              { label: "Order", value: t.orders, onClick: show("orders"), gap: gap("noOrder"), sub: <>{kwLabel(t.kw)}{t.noKw ? <> · <SubLink onClick={show("noKw")}>{t.noKw} kW khaali</SubLink></> : null}</> },
            ]} />
          </Part>
          <div className="grid gap-3 md:grid-cols-3">
            {a.month.map((m) => (
              <div key={m.source} className="rounded-xl border border-line bg-white p-3">
                <div className="mb-1 flex items-center gap-2 font-semibold"><span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: SRC_COLOR[m.source] }} />{m.source === "Website" ? "Website (bina ad)" : m.source + " ads"}<span className="ml-auto text-xs font-normal text-mute">is mahine</span></div>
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
        </div>
      )}
    </>
  );
}
