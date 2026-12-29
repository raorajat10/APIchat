"use client";
import { FlowLine } from "@/components/LineChart";
import { Card } from "@/components/ui";
import type { DirectorReport } from "@/lib/director";
import { checkBad } from "./DataCheck";
import { go } from "./nav";
import { Fill, Part, Show, Tile, kwLabel, lakh, pct, team } from "./parts";

export function Overview({ r, show }: { r: DirectorReport; show: Show }) {
  const { sum } = team(r);
  const s = r.sales;
  const orders = s?.people.reduce((a, p) => a + p.orders, 0) ?? 0;
  const visits = s?.people.reduce((a, p) => a + p.visits, 0) ?? 0;
  const quotes = s?.people.reduce((a, p) => a + p.quotes, 0) ?? 0;
  const orderTarget = s?.people.reduce((a, p) => a + p.orderTarget, 0) ?? 0;
  const kw = s?.people.reduce((a, p) => a + p.kw, 0) ?? 0;
  const kwText = kwLabel(kw, s?.people.reduce((a, p) => a + (p.noKw || 0), 0) ?? 0);
  const bad = checkBad(r);
  return (
    <Fill>
      {bad ? <button onClick={() => go("check")} className="shrink-0 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-left text-xs text-red-700 hover:bg-red-50">● Data ki jaanch: {bad} gadbad mili · <span className="underline">dekho</span></button> : null}
      {r.alerts.length ? (
        <Card className="flex flex-col md:min-h-[120px]">
          <h2 className="shrink-0 px-4 pb-2 pt-3 text-sm font-semibold">⚠ Dhyan dein ({r.alerts.length})</h2>
          <ul className="min-h-0 space-y-1.5 overflow-auto px-4 pb-3">
            {r.alerts.map((a, i) => (
              <li key={i} className={`flex gap-2 rounded-lg px-3 py-1.5 text-sm ${a.level === "red" ? "bg-red-50 text-red-800" : "bg-amber-50 text-amber-900"}`}>
                <span>{a.level === "red" ? "●" : "○"}</span>{a.text.replace("(neeche list)", "(list: Paisa)")}
              </li>
            ))}
          </ul>
        </Card>
      ) : (
        <Card className="shrink-0 bg-emerald-50 p-3 text-sm text-emerald-800">✓ Abhi koi urgent cheez nahi.</Card>
      )}

      <div className="grid shrink-0 grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Tile label="Aaj calls" onClick={show("Aaj ki calls", "calls", sum((t) => t.today.dials))} value={sum((t) => t.today.dials)} sub={`Target ${sum((t) => t.target.dials)} · connect ${sum((t) => t.today.connected)}`} />
        <Tile label="Aaj meetings fix" onClick={show("Aaj fix hui meetings", "meetings", sum((t) => t.today.meetings))} value={sum((t) => t.today.meetings)} sub={`Target ${sum((t) => t.target.meetings)}`} />
        <Tile label="Aaj ki site visits" onClick={show("Aaj ki site visits", "fv:todayVisits", s?.todayVisits.length ?? 0)} value={s?.todayVisits.length ?? "–"} sub={`${s?.todayVisits.filter((v) => !v.result).length ?? 0} ka result baaki`} />
        <Tile label="Orders (is mahine)" onClick={show("Is mahine ke orders", "fv:orders", orders)} value={orders} sub={`Target ${orderTarget} · ${kwText}`} tone={orderTarget && pct(orders, orderTarget) < 30 ? "bad" : undefined} />
        <Tile label="Advance mila (mahina)" value={s ? lakh(s.advanceMonth) : "–"} sub={s ? `Quotes ${lakh(s.quoteMonth)}` : ""} />
        <Tile label="Open pipeline" value={s ? lakh(s.pipeline.value) : "–"} sub={s ? `${s.pipeline.open} deals · ${s.pipeline.overdue} follow-up late` : ""} />
      </div>

      <Part title="Sales flow: is mahine" note="Call se order tak, har kadam par kitne aage badhe (%).">
        <FlowLine steps={[
          { label: "Calls", value: sum((t) => t.month.dials), onClick: show("Is mahine ki calls", "calls", sum((t) => t.month.dials), { when: "month" }) },
          { label: "Connected", value: sum((t) => t.month.connected), onClick: show("Is mahine: connected", "connected", sum((t) => t.month.connected), { when: "month" }) },
          { label: "Qualified", value: sum((t) => t.month.qualified), onClick: show("Is mahine: qualified", "qualified", sum((t) => t.month.qualified), { when: "month" }), sub: "Hot / Warm / Meeting" },
          { label: "Meeting fix", value: sum((t) => t.month.meetings), onClick: show("Is mahine fix hui meetings", "meetings", sum((t) => t.month.meetings), { when: "month" }) },
          { label: "Visit hui", value: visits, onClick: show("Is mahine: visit hui", "fv:visits", visits) },
          { label: "Quotation", value: quotes, onClick: show("Is mahine: quotation", "fv:quotes", quotes) },
          { label: "Order", value: orders, onClick: show("Is mahine ke orders", "fv:orders", orders), sub: kwText },
        ]} />
      </Part>
    </Fill>
  );
}
