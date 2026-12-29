"use client";
import { LineChart } from "@/components/LineChart";
import { Badge } from "@/components/ui";
import type { DirectorReport } from "@/lib/director";
import { Bar, ChartBox, ChartGrid, DataTable, Empty, Fill, List, Row, ScrollCard, cumulative, dd, dmy, inr, kwLabel, lakh, pct } from "./parts";

export function FieldSales({ r, sub }: { r: DirectorReport; sub: string }) {
  const s = r.sales;
  if (!s) return <Empty text="Tushar ki sales sheet abhi nahi padhi ja saki (Overview mein 'Dhyan dein' dekhein)." />;
  if (sub === "chart") return (
    <ChartGrid rows={1}>{(h) => (
      <>
        <ChartBox title="Roz: visits, quotation, order (30 din)"><LineChart height={h} labels={s.daily.map((d) => dd(d.date))} series={[{ name: "Visits", values: s.daily.map((d) => d.visits) }, { name: "Quotation", values: s.daily.map((d) => d.quotes) }, { name: "Order", values: s.daily.map((d) => d.orders) }]} /></ChartBox>
        <ChartBox title="Advance: jud ke kitna aaya (30 din)"><LineChart height={h} labels={s.daily.map((d) => dd(d.date))} format={inr} series={[{ name: "Advance", values: cumulative(s.daily.map((d) => d.advance)) }]} empty="30 din mein advance entry nahi." /></ChartBox>
      </>
    )}</ChartGrid>
  );
  if (sub === "staff") return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {s.people.map((p) => (
        <div key={p.name} className="rounded-xl border border-line bg-white p-3">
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
  );
  return (
    <Fill>
      {sub === "result" ? (
        <ScrollCard title={`Result nahi bhara (${s.resultPending.length})`} note="Field Visits: pichhle 30 din ki visits jinka Result khaali hai. Sabse purani upar.">
          <DataTable empty="Sab visits ka result bhara hai. 👍" cols={[{ h: "Visit" }, { h: "Customer" }, { h: "Area" }, { h: "Source" }, { h: "Kaun" }]}
            rows={s.resultPending.map((v) => [<span key="d" className="whitespace-nowrap tabular-nums">{dmy(v.date)}</span>, <b key="c" className="font-medium">{v.customer}</b>, v.area || "—", v.source || "—", v.by || "?"])} />
        </ScrollCard>
      ) : sub === "orders" ? (
        <ScrollCard title={`Is mahine ke orders (${s.monthOrders.length})`} note="Order date ke hisaab se">
          <DataTable empty="Is mahine abhi order nahi." cols={[{ h: "Order" }, { h: "Customer" }, { h: "Kaun" }, { h: "kW", num: true }, { h: "Quote", num: true }]}
            rows={s.monthOrders.map((v) => [<span key="d" className="whitespace-nowrap tabular-nums">{dmy(v.date)}</span>, <b key="c" className="font-medium">{v.customer}</b>, v.by || "?", v.kw ? v.kw + " kW" : <span key="k" className="text-accent">kW khaali</span>, v.quote ? lakh(v.quote) : "—"])} />
        </ScrollCard>
      ) : sub === "deals" ? (
        <ScrollCard title="Sabse bade open deals" note="Quotation diya, order nahi. Tushar ki sheet ke 'Pipeline' tab se.">
          <DataTable min={680} empty="Pipeline khaali." cols={[{ h: "Customer" }, { h: "Next step" }, { h: "kW", num: true }, { h: "Quote", num: true }, { h: "Follow-up", num: true }]}
            rows={s.pipeline.top.map((d) => [<b key="c" className="font-medium">{d.customer}</b>, d.step || "—", d.kw ? d.kw + " kW" : "—", <b key="q">{d.quote ? lakh(d.quote) : "—"}</b>, <span key="n" className={d.overdue ? "text-accent" : "text-mute"}>{d.next ? (d.overdue ? "late: " : "") + dmy(d.next) : "—"}</span>])} />
        </ScrollCard>
      ) : (
        <ScrollCard title={`Aaj ki site visits (${s.todayVisits.length})`} note="Tushar ki TL sheet ke 'Field Visits' tab se.">
          <List empty="Aaj koi visit nahi." rows={s.todayVisits.map((v) => [v.customer, `${v.area} · ${v.by || "?"} · ${v.source}`, v.result ? <Badge key="b">{v.result}</Badge> : <Badge key="b" tone="bg-amber-100 text-amber-800">Result baaki</Badge>])} />
        </ScrollCard>
      )}
    </Fill>
  );
}
