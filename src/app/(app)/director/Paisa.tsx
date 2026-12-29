"use client";
import { LineChart } from "@/components/LineChart";
import type { DirectorReport } from "@/lib/director";
import { ChartBox, ChartGrid, DataTable, Empty, Fill, ScrollCard, Tile, dmy, inr, lakh, mon } from "./parts";

export function Paisa({ r, sub }: { r: DirectorReport; sub: string }) {
  const s = r.sales, m = r.money;
  const none = <Empty text="Loan Manager sheet abhi nahi padhi ja saki (Overview mein 'Dhyan dein' dekhein)." />;
  if (sub === "chart") return !m ? none : (
    <ChartGrid rows={1}>{(h) => (
      <div className="min-w-0 lg:col-span-2"><ChartBox title="EMI: due vs bhari (mahine wise, agle 2 mahine bhi)"><LineChart height={h} labels={m.months.map((x) => mon(x.month))} format={inr} series={[{ name: "Due", values: m.months.map((x) => x.due) }, { name: "Bhari", values: m.months.map((x) => (x.month > r.today.slice(0, 7) ? null : x.paid)) }]} /></ChartBox></div>
    )}</ChartGrid>
  );
  return (
    <Fill>
      <div className="grid shrink-0 grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label="Advance (mahina)" value={s ? lakh(s.advanceMonth) : "–"} sub="Field Visits mein bhara" />
        <Tile label="EMI is mahine" value={m ? lakh(m.dueThisMonth) : "–"} sub={m ? `Bhara ${lakh(m.paidThisMonth)}` : ""} />
        <Tile label="EMI overdue" value={m ? m.overdue.length : "–"} sub={m ? inr(m.overdue.reduce((a, e) => a + e.amount, 0)) : ""} tone={m?.overdue.length ? "bad" : undefined} />
        <Tile label="WhatsApp kharcha (mahina)" value={r.whatsapp.spendMonth !== null ? inr(r.whatsapp.spendMonth) : "–"} sub="Meta ke hisaab se" />
      </div>
      {!m ? none : (
        <ScrollCard title="Agle 10 din ki EMI + overdue" note="'Sarvatra Loan Manager' sheet se">
          {m.error ? <p className="mb-2 text-sm text-accent">{m.error}</p> : null}
          <DataTable empty="Agle 10 din koi EMI nahi." cols={[{ h: "Loan" }, { h: "Company" }, { h: "Due", num: true }, { h: "EMI", num: true }]}
            rows={[...m.overdue, ...m.dueSoon].map((e) => [<b key="n" className="font-medium">{e.name}</b>, e.company, dmy(e.due), <span key="a" className={e.status === "overdue" ? "font-semibold text-accent" : ""}>{inr(e.amount)}{e.status === "overdue" ? " (late)" : ""}</span>])} />
        </ScrollCard>
      )}
    </Fill>
  );
}
