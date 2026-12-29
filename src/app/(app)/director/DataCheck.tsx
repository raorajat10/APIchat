"use client";
import { ReactNode } from "react";
import { Card } from "@/components/ui";
import type { DirectorReport } from "@/lib/director";
import { dd } from "./parts";

// "Data ki jaanch": a counting mistake shows itself (owner's request 18 Dec 2026).
// Red = something does not add up. The menu badge and the line on Overview count the red ones.
type Item = { bad: boolean; text: ReactNode; more?: ReactNode };
export function checkItems(r: DirectorReport): Item[] {
  const c = r.ads?.check;
  const now = Date.parse(r.at);
  const ago = (at: string | null) => (at ? `${Math.max(0, Math.round((now - Date.parse(at)) / 60000))} min pehle` : "pehle");
  const failed = (r.sheets ?? []).filter((s) => !s.ok);
  const items: Item[] = [];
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
  return items;
}
export const checkBad = (r: DirectorReport) => checkItems(r).filter((i) => i.bad).length;

export function DataCheck({ r }: { r: DirectorReport }) {
  const items = checkItems(r);
  if (!items.length) return <Card className="p-4 text-sm text-mute">Abhi jaanch ke liye koi sheet nahi padhi gayi.</Card>;
  return (
    <div className="grid items-start gap-3 lg:grid-cols-2">
      {items.map((i, k) => (
        <Card key={k} className={`p-4 ${i.bad ? "border-red-200" : ""}`}>
          <div className={`text-sm ${i.bad ? "text-red-700" : ""}`}>{i.bad ? "● " : ""}{i.text}</div>
          {i.more ? <div className="mt-2 max-h-[32dvh] space-y-1 overflow-auto text-xs text-mute">{i.more}</div> : null}
        </Card>
      ))}
    </div>
  );
}
