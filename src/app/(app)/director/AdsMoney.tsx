"use client";
import { ReactNode } from "react";
import { LineChart } from "@/components/LineChart";
import { MONEY_RULES, type AdsMoney, type GoodLeads, type Money, type MoneyChange, type MoneyWindow } from "@/lib/adsMoney";

// "Ads ka Paisa" (owner's request 18 Dec 2026). Admin only. Data: "Ads Ledger" +
// "Ads Changes Log" tabs of the Website Leads sheet, read-only.

const inr = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");
const money = (n: number | null) => (n === null ? "—" : inr(n));
const dd = (iso: string) => iso.slice(8, 10) + "/" + iso.slice(5, 7);
const dm = (iso: string) => new Date(iso + "T00:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
const COLOR = { Meta: "#257de0", Google: "#f47230" };

export function AdsMoneyBox({ m }: { m: AdsMoney }) {
  if (!m.ok) {
    return <p className="text-sm text-mute">{m.ledgerTab ? "'Ads Ledger' tab mein abhi koi sahi row nahi mili (Date, Platform, Spend columns chahiye)." : "Website Leads sheet mein 'Ads Ledger' tab nahi mila, ya khaali hai."}</p>;
  }
  const labels = m.days.map((d) => (d.partial ? dd(d.date) + " (aaj)" : dd(d.date)));
  const ch = m.last7.cpl !== null && m.prev7.cpl !== null ? Math.round(((m.last7.cpl - m.prev7.cpl) / m.prev7.cpl) * 100) : null;
  return (
    <div className="space-y-3">
      <p className="text-xs text-mute">
        Ledger: {m.first ? dm(m.first) : "—"} se {m.last ? dm(m.last) : "—"} · {m.rows} rows{m.updated ? ` · aakhri update ${m.updated}` : ""}
        {m.skipped ? <span className="text-accent"> · {m.skipped} row chhodi (date / platform samajh nahi aaya)</span> : null}
        {" · "}Leads = Meta / Google ke hisaab se (form leads), sheet wali leads Ads → Overview mein.
      </p>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <Tile label="Aaj ab tak" m={m.today} sub={m.today ? `${m.updated?.slice(11) ?? ""} tak · din abhi chal raha` : "Aaj ki row abhi ledger mein nahi"} />
        <Tile label="Kal" m={m.yesterday} />
        <Tile label="Pichhle 7 din" m={m.last7} sub={`${inr(m.last7.spend / 7)}/din${ch === null ? "" : ` · ₹/lead ${ch > 0 ? "▲" : "▼"} ${Math.abs(ch)}% vs pehle 7 din`}`} bad={ch !== null && ch >= 25} />
        <Tile label="Is mahine (aaj tak)" m={m.month} />
        <Tile label="Shuru se kul" m={m.all} />
      </div>
      <div className="rounded-xl border border-line bg-white p-4"><GoodTable m={m} /></div>
      <div className="grid gap-3 lg:grid-cols-2">
        <Box title="Roz ka kharcha: Meta vs Google (30 din)">
          <LineChart labels={labels} format={inr} series={(["Meta", "Google"] as const).map((p) => ({ name: p, values: m.days.map((d) => d[p]), color: COLOR[p] }))} />
        </Box>
        <Box title="Roz leads (Meta / Google ke hisaab se, 30 din)">
          <LineChart labels={labels} series={(["Meta", "Google"] as const).map((p) => ({ name: p, values: m.days.map((d) => d[`${p}Leads`]), color: COLOR[p] }))} />
        </Box>
      </div>
      <p className="text-[11px] text-mute">Aaj ka din abhi chal raha hai: aaj ka point sirf tab dikhta hai jab ledger mein aaj ki row ho (us waqt tak ka kharcha), warna khaali, 0 nahi.</p>

      <div className="grid items-start gap-3 xl:grid-cols-2">
      <div className="min-w-0 rounded-xl border border-line bg-white p-4">
        <h3 className="mb-2 text-xs font-semibold text-mute">AD WISE: PICHHLE {MONEY_RULES.adDays} DIN (aaj ke bina)</h3>
        <div className="max-h-[60dvh] overflow-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="sticky top-0 z-[1] bg-white"><tr className="text-right text-xs text-mute"><th className="py-1.5 pr-3 text-left font-medium">Ad</th><th className="pr-3 font-medium">Kharcha</th><th className="pr-3 font-medium">Leads</th><th className="pr-3 font-medium">₹ / lead</th><th className="pr-3 font-medium">Clicks</th><th className="font-medium">Aaj ab tak</th></tr></thead>
            <tbody>
              {m.ads.map((a) => (
                <tr key={a.platform + a.adSet + a.ad} className={`border-t border-line ${a.flag === "waste" ? "bg-red-50" : a.flag === "best" ? "bg-emerald-50" : ""}`}>
                  <td className="py-1.5 pr-3">
                    <div className="flex items-center gap-1.5"><span className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: COLOR[a.platform] }} /><span className="font-medium">{a.ad && a.ad !== "(campaign)" ? a.ad : a.adSet}</span>
                      {a.flag === "waste" ? <span className="text-xs font-semibold text-accent">· paisa ja raha, lead nahi</span> : a.flag === "best" ? <span className="text-xs font-semibold text-emerald-700">· sabse sasti lead</span> : null}</div>
                    {a.ad && a.ad !== "(campaign)" ? <div className="truncate pl-3.5 text-xs text-mute" title={a.adSet}>{a.adSet}</div> : null}
                  </td>
                  <td className="pr-3 text-right tabular-nums">{inr(a.spend)}</td>
                  <td className="pr-3 text-right tabular-nums">{a.leads}</td>
                  <td className="pr-3 text-right tabular-nums">{money(a.cpl)}</td>
                  <td className="pr-3 text-right tabular-nums">{a.clicks}</td>
                  <td className="text-right tabular-nums text-mute">{a.today ? inr(a.today) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!m.ads.length ? <p className="py-2 text-sm text-mute">Pichhle {MONEY_RULES.adDays} din mein koi kharcha nahi.</p> : null}
        </div>
      </div>

      <div className="min-w-0 rounded-xl border border-line bg-white p-4">
        <h3 className="mb-2 text-xs font-semibold text-mute">ADS MEIN BADLAV (Ads Changes Log) · pehle {MONEY_RULES.windowDays} din vs baad ke {MONEY_RULES.windowDays} din</h3>
        {!m.changes.length ? <p className="text-sm text-mute">{m.changesTab ? "Changes Log mein abhi koi badlav nahi." : "'Ads Changes Log' tab nahi mila."}</p> : (
          <ul className="max-h-[60dvh] space-y-2 overflow-auto">{m.changes.map((c, i) => <Change key={i} c={c} />)}</ul>
        )}
      </div>
      </div>
    </div>
  );
}

function Tile({ label, m, sub, bad }: { label: string; m: Money | null; sub?: string; bad?: boolean }) {
  return (
    <div className={`rounded-xl border p-3 ${bad ? "border-red-200 bg-red-50" : "border-line bg-white"}`}>
      <div className="text-xs text-mute">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{m ? inr(m.spend) : "—"}</div>
      {m ? <div className="text-xs text-mute">{m.leads} leads · {money(m.cpl)}/lead</div> : null}
      {m && (m.meta || m.google) ? <div className="text-xs text-mute">Meta {inr(m.meta)} · Google {inr(m.google)}</div> : null}
      {sub ? <div className={`text-xs ${bad ? "font-semibold text-accent" : "text-mute"}`}>{sub}</div> : null}
    </div>
  );
}

const TONE = { green: "bg-emerald-100 text-emerald-800", yellow: "bg-amber-100 text-amber-800", red: "bg-red-100 text-red-800" };
const GoodCost = ({ g }: { g: GoodLeads }) => <span className={`inline-block whitespace-nowrap rounded-md px-1.5 py-0.5 font-semibold tabular-nums ${g.tone ? TONE[g.tone] : ""}`}>{money(g.cost)}</span>;

// "Kaam ki leads" (owner's rule 29 Dec 2026): Jaipur + own house + bill Rs 1,500 or more.
function GoodTable({ m }: { m: AdsMoney }) {
  const g = m.good;
  const rows: [string, GoodLeads | null | undefined, string][] = [["Aaj ab tak", g?.today, m.today ? `kharcha ${m.updated?.slice(11) ?? ""} tak ka` : "aaj ka kharcha abhi ledger mein nahi"], ["Pichhle 7 din", g?.last7, "aaj ke bina"]];
  return (
    <div>
      <h3 className="mb-2 text-xs font-semibold text-mute">KAAM KI LEADS (sirf Meta)</h3>
      {!g?.ok ? <p className="text-sm text-mute">Priyanshi ki sheet ka &apos;Website Leads&apos; tab abhi nahi padha ja saka.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm tabular-nums">
            <thead className="text-right text-xs text-mute"><tr><th className="py-1.5 pr-3 text-left font-medium">Kab</th><th className="pr-3 font-medium">Leads</th><th className="pr-3 font-medium">Kaam ki leads</th><th className="pr-3 font-medium">Kaam ki %</th><th className="pr-3 font-medium">Meta kharcha</th><th className="font-medium">₹ / kaam ki lead</th></tr></thead>
            <tbody>
              {rows.map(([label, x, note]) => (
                <tr key={label} className="border-t border-line text-right">
                  <td className="py-2 pr-3 text-left"><span className="font-medium">{label}</span> <span className="text-xs text-mute">· {note}</span></td>
                  {x ? <><td className="pr-3">{x.leads}</td><td className="pr-3 font-semibold">{x.good}</td><td className="pr-3">{x.pct === null ? "—" : x.pct + "%"}</td><td className="pr-3">{x.spend ? inr(x.spend) : "—"}</td><td><GoodCost g={x} /></td></>
                    : <td colSpan={5} className="text-mute">in dinon ki leads us tab mein poori nahi hain</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-1.5 text-[11px] text-mute">Kaam ki lead = Jaipur + apna ghar + bill ₹1,500 ya zyada (Priyanshi ki sheet mein &quot;Quality: Achhi&quot;). ₹{MONEY_RULES.goodCheap} se kam <span className="text-emerald-700">hara</span>, ₹{MONEY_RULES.goodCheap}–{MONEY_RULES.goodDear} <span className="text-amber-700">peela</span>, usse zyada <span className="text-accent">laal</span>.</p>
    </div>
  );
}

function Good({ g }: { g?: GoodLeads | null }) {
  return <div className="mt-0.5"><span className="text-mute">Kaam ki (Meta): </span>{g ? <>{g.good} leads · <GoodCost g={g} />/kaam ki lead</> : <span className="text-mute">data nahi</span>}</div>;
}

function Change({ c }: { c: MoneyChange }) {
  const w = (x: MoneyWindow | null) => (x ? `${inr(x.perDay)}/din · ${x.leads} leads · ${money(x.cpl)}/lead` : "—");
  const better = c.before?.cpl != null && c.after?.cpl != null ? c.after.cpl < c.before.cpl : null;
  return (
    <li className="rounded-lg border border-line p-3 text-sm">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-semibold">{dm(c.date)}{c.time ? " " + c.time : ""}</span>
        <span className="text-xs text-mute">{c.platform}{c.who ? " · " + c.who : ""}</span>
        {c.budget ? <span className={`text-xs font-semibold ${c.budget > 0 ? "text-amber-700" : "text-emerald-700"}`}>{c.budget > 0 ? "+" : "−"}{inr(Math.abs(c.budget))}/din</span> : null}
        {c.checkOn ? <span className={`ml-auto text-xs ${c.due ? "font-semibold text-accent" : "text-mute"}`}>{c.due ? "● Result check ka din aa gaya" : "Result check"} {dm(c.checkOn)}</span> : null}
      </div>
      <div className="mt-1">{c.what}</div>
      {c.why ? <div className="text-xs text-mute">Kyun: {c.why}</div> : null}
      {c.on.length ? (
        <div className="mt-1.5 grid gap-1 text-xs sm:grid-cols-2">
          <div><span className="text-mute">Pehle: </span>{w(c.before)}{c.before && c.on.includes("Meta") ? <Good g={c.beforeGood} /> : null}</div>
          <div><span className="text-mute">Baad: </span>{c.after ? <span className={better === null ? "" : better ? "font-semibold text-emerald-700" : "font-semibold text-accent"}>{w(c.after)}{c.after.days < MONEY_RULES.windowDays ? ` (${c.after.days} din)` : ""}</span> : <span className="text-mute">abhi poora din nahi guzra</span>}{c.after && c.on.includes("Meta") ? <Good g={c.afterGood} /> : null}</div>
        </div>
      ) : <div className="mt-1 text-xs text-mute">Is badlav ka kharcha ledger mein nahi (jaise RBH / Zapier).</div>}
    </li>
  );
}

function Box({ title, children }: { title: string; children: ReactNode }) {
  return <div className="min-w-0 rounded-xl border border-line bg-white p-3"><h3 className="mb-2 text-xs font-semibold text-mute">{title.toUpperCase()}</h3>{children}</div>;
}
