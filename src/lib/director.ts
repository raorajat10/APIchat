import { one, q } from "@/db";
import { AdsReport, adsReport, orderDate, orderKw } from "./ads";
import { AdsMoney, adsMoney } from "./adsMoney";
import { CallRow, dashFv, FvPick, FvRow, isOrder, isQuote, isVisit, parseCalling, parseFieldVisits, Range, tcFilter } from "./review";
import { istMidnight, metaSpend } from "./billing";
import { getSetting, setSetting } from "./settings";
import { sheetDate } from "./sheetLeads";
import { readTabs, sheetModifiedTime, sheetReaderConfigured } from "./sheets";
import { QUALITY_SHEET, TELECALLER_SHEETS, WEBSITE_LEADS_SHEET, sheetErrorHint } from "./teamSheets";
import { isDryRun } from "./whatsapp";

// Director dashboard (owner's request 12 Dec 2026): one live page for Deepak
// ji with pre-sales, field sales, money (advance, pipeline, EMIs), WhatsApp and
// complaints. Everything is READ-ONLY: Google Sheets through the service
// account (each sheet shared as Viewer with its email) plus this app's own DB.
// The whole report is cached in settings "director_cache" for 4 minutes so a
// page left open (5 min refresh) never hits the Sheets quota.

export type Targets = { dials: number; connected: number; qualified: number; meetings: number };
export type DirectorConfig = {
  telecallers: { name: string; id: string; target: Targets }[];
  salesSheet: string; // Tushar-TL_SalesSheet (tabs "Field Visits", "Pipeline", "Website Leads" = Tushar's ad-lead calling)
  loanSheet: string; // Sarvatra Loan Manager (DB) (tabs "Loans", "Payments")
  complaintSheet: string; // Complaint Desk sheet (tab with a "Status" column); empty = not built yet
  adsSheet: string; // "Sarvatra – Website Leads" (tabs "Website Leads" = Google/website leads, "Ad Spend" = daily spend)
  access: number[]; // manager user ids who may open the page; empty = every manager. Admin always.
};

const T: Targets = { dials: 120, connected: 60, qualified: 10, meetings: 5 };
export const DEFAULT_DIRECTOR: DirectorConfig = {
  telecallers: TELECALLER_SHEETS.map((s) => ({ ...s, target: T })),
  salesSheet: "1afewWxhvl5o48Ug-Chph59WmPxiBDeycdDk-nXeAzyk",
  loanSheet: "1hvqDx9Uc83cigXUls-cb8Q9Qozy36pl2PieMN-17mF8",
  complaintSheet: "",
  adsSheet: WEBSITE_LEADS_SHEET,
  access: [],
};

export async function getDirectorConfig(): Promise<DirectorConfig> {
  const s = await getSetting<Partial<DirectorConfig>>("director", {});
  return { ...DEFAULT_DIRECTOR, ...s, telecallers: s.telecallers?.length ? s.telecallers : DEFAULT_DIRECTOR.telecallers };
}

export async function canSeeDirector(user: { id: number; role: string }): Promise<boolean> {
  if (user.role === "admin") return true;
  if (user.role !== "manager") return false;
  const c = await getDirectorConfig();
  return !c.access.length || c.access.includes(user.id);
}

// A pasted Google Sheets link or a bare id → the id.
export const sheetId = (v: string) => (v.match(/\/d\/([a-zA-Z0-9_-]{20,})/)?.[1] ?? v).trim();

// ---------- small helpers ----------
export const DAYS = 30; // length of every daily line chart
const IST = 19800000;
export const todayIst = () => new Date(Date.now() + IST).toISOString().slice(0, 10);
const addDays = (iso: string, n: number) => new Date(Date.parse(iso + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const num = (s: string) => {
  const n = Number(String(s ?? "").replace(/rs\.?|₹|,|\s/gi, ""));
  return Number.isFinite(n) ? n : 0;
};
// "12/12/2026" or "2026-12-12" → "2026-12-12"
const day = (s: string) => sheetDate(s ?? "") ?? (/^\d{4}-\d{2}-\d{2}/.test(s ?? "") ? s.slice(0, 10) : null);

// The header row is the first of the top 15 rows that has a cell matching `mark`.
function table(rows: string[][], mark: RegExp) {
  const h = rows.slice(0, 15).findIndex((r) => r.some((c) => mark.test(c ?? "")));
  if (h < 0) return null;
  const head = rows[h].map((c) => (c ?? "").trim());
  const col = (re: RegExp) => head.findIndex((c) => re.test(c));
  return { col, data: rows.slice(h + 1), get: (r: string[], i: number) => (i >= 0 ? (r[i] ?? "").trim() : "") };
}

// ---------- report shape ----------
export type Counts = { dials: number; connected: number; qualified: number; meetings: number };
export type TelecallerReport = {
  name: string; ok: boolean; error?: string; target: Targets;
  today: Counts; week: Counts; month: Counts;
  followupsDue: number; adToday: number; adPending: number; meetingsToday: number; lastCall: string;
  days: { date: string; dials: number; connected: number; meetings: number }[]; // last 30 days, oldest first
};
export type SalesPerson = { name: string; visits: number; visitTarget: number; orders: number; orderTarget: number; kw: number; noKw: number; quotes: number; advance: number };
export type SalesDay = { date: string; visits: number; quotes: number; orders: number; advance: number };
export type Visit = { date: string; by: string; customer: string; area: string; source: string; result: string; kw: number; quote: number };
export type Deal = { next: string; by: string; customer: string; area: string; kw: number; quote: number; step: string; overdue: boolean };
export type Emi = { name: string; company: string; due: string; amount: number; status: "overdue" | "due" | "paid" };
export type DirectorReport = {
  at: string;
  today: string;
  setup: string[]; // problems the owner must fix (sheet not shared etc.)
  presales: TelecallerReport[];
  sales: { ok: boolean; error?: string; people: SalesPerson[]; todayVisits: Visit[]; resultPending: Visit[]; monthOrders: Visit[]; advanceMonth: number; quoteMonth: number; daily: SalesDay[];
    pipeline: { open: number; value: number; overdue: number; top: Deal[] } } | null;
  money: { ok: boolean; error?: string; monthlyEmi: number; dueSoon: Emi[]; overdue: Emi[]; paidThisMonth: number; dueThisMonth: number; months: { month: string; due: number; paid: number }[] } | null;
  whatsapp: { live: boolean; sentToday: number; readToday: number; failedToday: number; repliesToday: number; needsReply: number; visitsToday: number; visits7d: number;
    upcomingVisits: number; hot: number; runningCampaigns: number; autoOn: boolean; autoToday: string[]; spendMonth: number | null; rcsToday: number;
    daily: { date: string; sent: number; read: number; replies: number; visits: number }[] };
  ads: AdsReport | null;
  adsMoney?: AdsMoney | null; // "Ads ka Paisa" box (Ads Ledger + Ads Changes Log), admin only
  complaints: { ok: boolean; error?: string; configured: boolean; open: number; overdue: number; closedMonth: number; total: number; list: { date: string; customer: string; issue: string; owner: string; status: string; age: number }[] };
  alerts: { level: "red" | "amber"; text: string }[];
  cache?: CacheStats; // how many sheets came from the cache vs were read again
  sheets?: SheetRead[]; // every sheet read for this report: when, and did it fail ("Data ki jaanch")
};
export type SheetRead = { name: string; ok: boolean; at: string | null; cached: boolean; error?: string };

// ---------- pre-sales: one telecaller's "Meri Calling" ----------
export function telecallerReport(name: string, target: Targets, rows: string[][], today: string): TelecallerReport {
  const zero = (): Counts => ({ dials: 0, connected: 0, qualified: 0, meetings: 0 });
  const r: TelecallerReport = { name, ok: true, target, today: zero(), week: zero(), month: zero(), followupsDue: 0, adToday: 0, adPending: 0, meetingsToday: 0, lastCall: "", days: [] };
  if (!table(rows, /^\s*mobile/i)) return { ...r, ok: false, error: "'Meri Calling' tab mein header nahi mila" };
  const calls = dashCalls(rows, today);
  // Counted with tcFilter (review.ts), the same function that makes the list behind each number.
  const n = (key: string, range: Range = { from: today, to: today }) => tcFilter(calls, key, range, today).length;
  const counts = (range: Range): Counts => ({ dials: n("calls", range), connected: n("connected", range), qualified: n("qualified", range), meetings: n("meetings", range) });
  r.today = counts({ from: today, to: today });
  r.week = counts({ from: addDays(today, -6), to: today });
  r.month = counts(monthRange(today));
  r.adToday = n("adToday");
  r.adPending = n("adPending");
  r.followupsDue = n("fuDue");
  r.meetingsToday = calls.filter((c) => c.meeting && c.visitDate === today).length;
  r.lastCall = calls.reduce((a, c) => (c.callDate && c.callDate > a ? c.callDate : a), "");
  const byDay = new Map<string, { dials: number; connected: number; meetings: number }>();
  for (let i = DAYS - 1; i >= 0; i--) byDay.set(addDays(today, -i), { dials: 0, connected: 0, meetings: 0 });
  for (const c of calls) {
    const d = c.callDate ? byDay.get(c.callDate) : null;
    if (d) {
      d.dials++;
      if (c.connected) d.connected++;
    }
    const f = c.fixDate ? byDay.get(c.fixDate) : null;
    if (f) f.meetings++;
  }
  r.days = [...byDay].map(([date, v]) => ({ date, ...v }));
  return r;
}

// The Dashboard's calling rows: every "Meri Calling" row that has a mobile.
const dashCalls = (rows: string[][], today: string) => parseCalling(rows, today).filter((c) => c.mobile);
const monthRange = (today: string): Range => ({ from: today.slice(0, 8) + "01", to: today.slice(0, 8) + "31" });

// ---------- field sales: Tushar's "Field Visits" + "Pipeline" ----------
export function salesReport(fv: string[][], pl: string[][], today: string): NonNullable<DirectorReport["sales"]> {
  const month = today.slice(0, 7);
  // Targets from the summary block at the top ("Name | Visits done | Visit target | Orders | Order target ...").
  const targets = new Map<string, { visit: number; order: number }>();
  const th = fv.slice(0, 10).findIndex((r) => r.some((c) => /visit target/i.test(c ?? "")));
  if (th >= 0) {
    const h = fv[th];
    const vi = h.findIndex((c) => /visit target/i.test(c)), oi = h.findIndex((c) => /order target/i.test(c));
    for (const r of fv.slice(th + 1, th + 8)) {
      const n = (r[0] ?? "").trim();
      if (!n || /total/i.test(n) || r.length < 3) break;
      targets.set(n.toLowerCase(), { visit: num(r[vi]), order: num(r[oi]) });
    }
  }
  const t = table(fv, /^visit date/i);
  const people = new Map<string, SalesPerson>();
  const person = (n: string) => {
    const k = n || "—";
    if (!people.has(k.toLowerCase())) {
      const tg = targets.get(k.toLowerCase());
      people.set(k.toLowerCase(), { name: k, visits: 0, visitTarget: tg?.visit ?? 0, orders: 0, orderTarget: tg?.order ?? 0, kw: 0, noKw: 0, quotes: 0, advance: 0 });
    }
    return people.get(k.toLowerCase())!;
  };
  for (const [k] of targets) person(k.charAt(0).toUpperCase() + k.slice(1));
  const todayVisits: Visit[] = [], resultPending: Visit[] = [], monthOrders: Visit[] = [];
  let advanceMonth = 0, quoteMonth = 0;
  const daily = new Map<string, SalesDay>();
  for (let i = DAYS - 1; i >= 0; i--) {
    const d = addDays(today, -i);
    daily.set(d, { date: d, visits: 0, quotes: 0, orders: 0, advance: 0 });
  }
  if (t) {
    const c = { date: t.col(/^visit date/i), by: t.col(/done by/i), cust: t.col(/customer/i), area: t.col(/^area/i), src: t.col(/lead source/i), res: t.col(/^result/i), kw: t.col(/system size|^kw\b|\(kw\)/i), quote: t.col(/quote value/i), adv: t.col(/advance/i), remarks: t.col(/^remarks?/i) };
    for (const row of t.data) {
      const date = day(t.get(row, c.date));
      const cust = t.get(row, c.cust);
      if (!cust) continue;
      const v: Visit = { date: date ?? "", by: t.get(row, c.by), customer: cust, area: t.get(row, c.area), source: t.get(row, c.src), result: t.get(row, c.res), kw: orderKw(t.get(row, c.kw)), quote: num(t.get(row, c.quote)) };
      // Orders count on their order date (Remarks), everything else on the Visit Date.
      const on = isOrder(v.result) ? orderDate(t.get(row, c.remarks), date) : null;
      if (on) {
        const od = daily.get(on);
        if (od) od.orders++;
        if (on.slice(0, 7) === month) {
          const p = person(v.by);
          p.orders++;
          p.kw += v.kw;
          if (!v.kw) p.noKw++;
          monthOrders.push({ ...v, date: on });
        }
      }
      if (!date) continue;
      const dd = daily.get(date);
      if (dd) {
        if (isVisit(v.result)) dd.visits++;
        if (isQuote(v.result)) dd.quotes++;
        dd.advance += num(t.get(row, c.adv));
      }
      if (date === today) todayVisits.push(v);
      else if (date < today && !v.result && date >= addDays(today, -30)) resultPending.push(v);
      if (date.slice(0, 7) !== month) continue;
      const p = person(v.by);
      if (isVisit(v.result)) p.visits++;
      if (isQuote(v.result)) p.quotes++;
      const adv = num(t.get(row, c.adv));
      p.advance += adv;
      advanceMonth += adv;
      if (v.quote && isQuote(v.result)) quoteMonth += v.quote;
    }
  }
  // Pipeline: summary in row 2 ("Open deals | 38 | Total quote value | Rs 81,19,000 | Follow-up aaj ya pehle ka | 27"), list below.
  const s = pl[1] ?? [];
  const pipeline = { open: num(s[1]), value: num(s[3]), overdue: num(s[5]), top: [] as Deal[] };
  const p = table(pl, /^customer$/i);
  if (p) {
    const c = { next: p.col(/next follow/i), by: p.col(/done by/i), cust: p.col(/^customer/i), area: p.col(/^area/i), kw: p.col(/^kw/i), quote: p.col(/quote/i), step: p.col(/next step/i) };
    const deals: Deal[] = [];
    for (const row of p.data) {
      const cust = p.get(row, c.cust);
      if (!cust) continue;
      const next = day(p.get(row, c.next)) ?? "";
      deals.push({ next, by: p.get(row, c.by), customer: cust, area: p.get(row, c.area), kw: num(p.get(row, c.kw)), quote: num(p.get(row, c.quote)), step: p.get(row, c.step), overdue: !!next && next < today });
    }
    pipeline.top = deals.sort((a, b) => b.quote - a.quote).slice(0, 10);
    if (!pipeline.open) pipeline.open = deals.length;
    if (!pipeline.value) pipeline.value = deals.reduce((a, d) => a + d.quote, 0);
  }
  return { ok: true, people: [...people.values()].filter((x) => x.name !== "—" || x.visits || x.orders), todayVisits, resultPending: resultPending.sort((a, b) => a.date.localeCompare(b.date)), monthOrders: monthOrders.sort((a, b) => a.date.localeCompare(b.date)), advanceMonth, quoteMonth, daily: [...daily.values()], pipeline };
}

// ---------- money: Loan Manager EMIs ----------
export function moneyReport(loans: string[][], pays: string[][], today: string): NonNullable<DirectorReport["money"]> {
  const L = table(loans, /^loan id$/i), P = table(pays, /^payment id$/i);
  const out = { ok: true, monthlyEmi: 0, dueSoon: [] as Emi[], overdue: [] as Emi[], paidThisMonth: 0, dueThisMonth: 0, months: [] as { month: string; due: number; paid: number }[] };
  // Last 5 months, this month and the next 2: EMI due (active loans) vs paid (Payments by due month).
  const chartMonths: string[] = [];
  for (let i = -5; i <= 2; i++) {
    const d = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 + i, 1));
    chartMonths.push(d.toISOString().slice(0, 7));
  }
  const due = new Map(chartMonths.map((m) => [m, 0])), paidBy = new Map(chartMonths.map((m) => [m, 0]));
  if (!L) return { ...out, ok: false, error: "'Loans' tab mein header nahi mila" };
  // Paid amount per loan per due month.
  const paid = new Map<string, number>();
  if (P) {
    const c = { loan: P.col(/^loan id/i), due: P.col(/^due date/i), amt: P.col(/^paid amount/i) };
    for (const r of P.data) {
      const d = day(P.get(r, c.due));
      if (!d) continue;
      const k = P.get(r, c.loan) + "|" + d.slice(0, 7);
      paid.set(k, (paid.get(k) ?? 0) + num(P.get(r, c.amt)));
      if (paidBy.has(d.slice(0, 7))) paidBy.set(d.slice(0, 7), paidBy.get(d.slice(0, 7))! + num(P.get(r, c.amt)));
    }
  }
  const c = { id: L.col(/^loan id/i), name: L.col(/loan name/i), co: L.col(/^company/i), start: L.col(/start date/i), end: L.col(/end date/i), dueDay: L.col(/due day/i), emi: L.col(/^emi/i), status: L.col(/^status/i) };
  const month = today.slice(0, 7);
  const prevMonth = addDays(month + "-01", -1).slice(0, 7);
  const soon = addDays(today, 10);
  for (const r of L.data) {
    const id = L.get(r, c.id);
    if (!id || !/active/i.test(L.get(r, c.status))) continue;
    const emi = num(L.get(r, c.emi));
    const dd = Math.min(31, Math.max(1, num(L.get(r, c.dueDay)) || 1));
    const start = day(L.get(r, c.start)) ?? "0000-00-00", end = day(L.get(r, c.end)) ?? "9999-12-31";
    out.monthlyEmi += emi;
    for (const m of chartMonths) if (m + "-28" > start && m + "-01" <= end) due.set(m, due.get(m)! + emi);
    const base = { name: L.get(r, c.name), company: L.get(r, c.co) };
    // Last month (catch a missed EMI), this month and next month.
    for (const m of [prevMonth, month, addDays(month + "-28", 7).slice(0, 7)]) {
      const last = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate();
      const due = `${m}-${String(Math.min(dd, last)).padStart(2, "0")}`;
      if (due <= start || due > end) continue;
      const got = paid.get(id + "|" + m) ?? 0;
      const done = emi > 0 && got >= emi * 0.98;
      if (m === month) {
        out.dueThisMonth += emi;
        out.paidThisMonth += Math.min(got, emi);
      }
      if (done) continue;
      if (due < today) out.overdue.push({ ...base, due, amount: emi - got, status: "overdue" });
      else if (due <= soon) out.dueSoon.push({ ...base, due, amount: emi - got, status: "due" });
    }
  }
  out.months = chartMonths.map((m) => ({ month: m, due: due.get(m)!, paid: m > month ? 0 : paidBy.get(m)! }));
  out.dueSoon.sort((a, b) => a.due.localeCompare(b.due));
  out.overdue.sort((a, b) => a.due.localeCompare(b.due));
  return out;
}

// ---------- complaints (Complaint Desk sheet, any tab with a "Status" column) ----------
export function complaintReport(tabs: string[][][], today: string): DirectorReport["complaints"] {
  const res: DirectorReport["complaints"] = { ok: true, configured: true, open: 0, overdue: 0, closedMonth: 0, total: 0, list: [] };
  for (const rows of tabs) {
    const t = table(rows, /^status$/i);
    if (!t) continue;
    const c = { date: t.col(/date|created|logged/i), cust: t.col(/customer|name/i), issue: t.col(/issue|complaint|problem/i), owner: t.col(/assign|owner|solver|kaun/i), status: t.col(/^status$/i), closed: t.col(/closed|resolved/i) };
    for (const r of t.data) {
      const status = t.get(r, c.status);
      if (!status && !t.get(r, c.cust)) continue;
      res.total++;
      const date = day(t.get(r, c.date)) ?? today;
      const isClosed = /closed|resolved|done|band|solved/i.test(status);
      if (isClosed) {
        if ((day(t.get(r, c.closed)) ?? date).slice(0, 7) === today.slice(0, 7)) res.closedMonth++;
        continue;
      }
      res.open++;
      const age = Math.round((Date.parse(today) - Date.parse(date)) / 86400000);
      if (age > 3) res.overdue++;
      res.list.push({ date, customer: t.get(r, c.cust), issue: t.get(r, c.issue), owner: t.get(r, c.owner), status: status || "Open", age });
    }
    break;
  }
  res.list.sort((a, b) => b.age - a.age).splice(15);
  return res;
}

// ---------- WhatsApp (this app's DB) ----------
async function whatsappReport(): Promise<DirectorReport["whatsapp"]> {
  const istDay = "date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'";
  const s = await one<Record<string, number>>(
    `SELECT
       (SELECT count(*)::int FROM messages WHERE direction = 'out' AND status <> 'failed' AND created_at >= ${istDay}) AS sent_today,
       (SELECT count(*)::int FROM messages WHERE direction = 'out' AND status = 'read' AND created_at >= ${istDay}) AS read_today,
       (SELECT count(*)::int FROM messages WHERE direction = 'out' AND status = 'failed' AND created_at >= ${istDay}) AS failed_today,
       (SELECT count(DISTINCT contact_id)::int FROM messages WHERE direction = 'in' AND created_at >= ${istDay}) AS replies_today,
       (SELECT count(*)::int FROM contacts WHERE needs_human AND chat_status = 'open') AS needs_reply,
       (SELECT count(*)::int FROM visits WHERE created_at >= ${istDay}) AS visits_today,
       (SELECT count(*)::int FROM visits WHERE created_at > now() - interval '7 days') AS visits_7d,
       (SELECT count(*)::int FROM visits WHERE status IN ('booked','confirmed') AND visit_date >= (now() AT TIME ZONE 'Asia/Kolkata')::date) AS upcoming,
       (SELECT count(*)::int FROM contacts WHERE stage = 'Hot') AS hot,
       (SELECT count(*)::int FROM campaigns WHERE status IN ('running','scheduled')) AS running,
       (SELECT count(*)::int FROM campaign_recipients WHERE rcs_sent_at >= ${istDay}) AS rcs_today`,
  );
  const auto = await getSetting<{ enabled?: boolean }>("auto_campaign", {});
  const runs = await q<{ slot: string; n: number }>(
    "SELECT slot, coalesce(array_length(contact_ids, 1), 0)::int AS n FROM auto_runs WHERE day = (now() AT TIME ZONE 'Asia/Kolkata')::date ORDER BY created_at",
  );
  const daily = await q<{ date: string; sent: number; read: number; replies: number; visits: number }>(
    `WITH d AS (SELECT generate_series((now() AT TIME ZONE 'Asia/Kolkata')::date - ${DAYS - 1}, (now() AT TIME ZONE 'Asia/Kolkata')::date, interval '1 day')::date AS day)
     SELECT to_char(d.day, 'YYYY-MM-DD') AS date,
       (SELECT count(*)::int FROM messages m WHERE m.direction = 'out' AND m.status <> 'failed' AND (m.created_at AT TIME ZONE 'Asia/Kolkata')::date = d.day) AS sent,
       (SELECT count(*)::int FROM messages m WHERE m.direction = 'out' AND m.status = 'read' AND (m.created_at AT TIME ZONE 'Asia/Kolkata')::date = d.day) AS read,
       (SELECT count(DISTINCT m.contact_id)::int FROM messages m WHERE m.direction = 'in' AND (m.created_at AT TIME ZONE 'Asia/Kolkata')::date = d.day) AS replies,
       (SELECT count(*)::int FROM visits v WHERE (v.created_at AT TIME ZONE 'Asia/Kolkata')::date = d.day) AS visits
     FROM d ORDER BY d.day`,
  );
  let spendMonth: number | null = null;
  if (!isDryRun()) {
    const m = await metaSpend(istMidnight(todayIst().slice(0, 8) + "01"));
    if (m.ok) spendMonth = m.total;
  }
  const n = (k: string) => Number(s?.[k] ?? 0);
  return {
    live: !isDryRun(), sentToday: n("sent_today"), readToday: n("read_today"), failedToday: n("failed_today"), repliesToday: n("replies_today"), needsReply: n("needs_reply"),
    visitsToday: n("visits_today"), visits7d: n("visits_7d"), upcomingVisits: n("upcoming"), hot: n("hot"), runningCampaigns: n("running"), autoOn: !!auto.enabled,
    autoToday: runs.map((r) => `${r.slot}: ${r.n} leads`), spendMonth, rcsToday: n("rcs_today"),
    daily: daily.map((d) => ({ date: d.date, sent: Number(d.sent), read: Number(d.read), replies: Number(d.replies), visits: Number(d.visits) })),
  };
}

// ---------- alerts: what Deepak ji should act on ----------
export function buildAlerts(r: DirectorReport, hourIst: number): DirectorReport["alerts"] {
  const a: DirectorReport["alerts"] = [];
  const sunday = new Date(r.today + "T00:00:00Z").getUTCDay() === 0;
  if (!sunday && hourIst >= 12) {
    for (const t of r.presales.filter((x) => x.ok)) {
      // Expected share of the daily target by now (10 AM–7 PM working day).
      const share = Math.min(1, Math.max(0, (hourIst - 10) / 9));
      const want = Math.round(t.target.dials * share);
      if (t.today.dials < want * 0.6 && t.lastCall >= addDays(r.today, -7)) a.push({ level: t.today.dials === 0 ? "red" : "amber", text: `${t.name}: aaj sirf ${t.today.dials} calls (ab tak ~${want} honi chahiye thi)` });
    }
  }
  for (const t of r.presales) {
    if (t.adPending >= 3) a.push({ level: "red", text: `${t.name} ki sheet mein ${t.adPending} ad / website leads ko abhi tak call nahi hua` });
    if (t.followupsDue >= 15) a.push({ level: "amber", text: `${t.name}: ${t.followupsDue} follow-ups pending (aaj tak ke)` });
  }
  if (r.sales?.resultPending.length) a.push({ level: "amber", text: `${r.sales.resultPending.length} site visits ka result Field Visits mein nahi bhara` });
  if (r.sales && r.sales.pipeline.overdue >= 10) a.push({ level: "amber", text: `Pipeline: ${r.sales.pipeline.overdue} deals ka follow-up date nikal gaya` });
  const od = r.money?.overdue ?? [];
  if (od.length === 1) a.push({ level: "red", text: `EMI overdue: ${od[0].name} ₹${od[0].amount.toLocaleString("en-IN")} (${od[0].due}). Bhar di ho to Loan Manager mein entry karein` });
  else if (od.length) a.push({ level: "red", text: `${od.length} EMIs overdue, kul ₹${od.reduce((x, e) => x + e.amount, 0).toLocaleString("en-IN")} (neeche list). Jo bhar di hain unki Loan Manager mein entry karein` });
  for (const e of (r.money?.dueSoon ?? []).filter((e) => e.due <= addDays(r.today, 3))) a.push({ level: "amber", text: `EMI ${e.due === r.today ? "aaj" : e.due} due: ${e.name} ₹${e.amount.toLocaleString("en-IN")}` });
  if (r.whatsapp.needsReply >= 5) a.push({ level: "amber", text: `WhatsApp: ${r.whatsapp.needsReply} customers jawab ka intezaar kar rahe hain` });
  if (r.ads) {
    const late = r.ads.uncalled.filter((u) => u.days >= 1);
    if (late.length) a.push({ level: "red", text: `${late.length} ad leads ko 1 din se zyada ho gaya, abhi tak call nahi hui (paisa dekar aayi leads)` });
    for (const s of r.ads.month) if (s.spend >= 2000 && s.meetings === 0) a.push({ level: "amber", text: `${s.source} ads: is mahine ₹${Math.round(s.spend).toLocaleString("en-IN")} kharch, ek bhi meeting nahi` });
    if (!r.ads.spendRows) a.push({ level: "amber", text: "Ads ka kharcha is mahine 'Ad Spend' tab mein nahi bhara, isliye cost per lead / meeting nahi dikh raha" });
  }
  if (r.complaints.overdue) a.push({ level: "red", text: `${r.complaints.overdue} complaints 3 din se zyada se open` });
  for (const s of r.setup) a.push({ level: "amber", text: s });
  return a.sort((x, y) => (x.level === y.level ? 0 : x.level === "red" ? -1 : 1));
}

// ---------- sheet cache: read a sheet again only when it changed ----------
// Key = sheet id + tabs. Valid while Drive's modifiedTime is unchanged AND it is
// still the same IST day (formulas like TODAY() change without an edit).
// Memory first (same server instance), then the settings table (survives cold
// starts). If Drive does not answer, the sheet is simply read again.
type SheetCacheEntry = { modified: string; day: string; tabs: Record<string, string[][]>; at?: string };
const gc = globalThis as typeof globalThis & { __sheetCache?: Map<string, SheetCacheEntry>; __lastRead?: Map<string, { at: string; tabs: Record<string, string[][]> }> };
export type CacheStats = { fromCache: number; read: number };

type CacheDeps = { modified: typeof sheetModifiedTime; read: typeof readTabs; today: () => string };
const realDeps: CacheDeps = { modified: sheetModifiedTime, read: readTabs, today: () => todayIst() };

// `since`: data known good at that time or later is reused from memory with no Google call (a click-list
// uses exactly the rows its number was counted from, and many clicks cannot hit the Sheets quota).
// `at` = when the data was actually read from Google (an older time when it came from the cache).
export async function readTabsCached(id: string, tabs: string[], stats?: CacheStats, deps: CacheDeps = realDeps, since?: string): Promise<(Awaited<ReturnType<typeof readTabs>>) & { at?: string | null; cached?: boolean }> {
  const key = "sheetcache:" + id + ":" + tabs.join("|");
  const today = deps.today();
  const lastRead = (gc.__lastRead ??= new Map<string, { at: string; tabs: Record<string, string[][]> }>());
  const last = lastRead.get(key);
  if (since && last && last.at >= since) return { ok: true, tabs: last.tabs, at: last.at, cached: true };
  const modified = await deps.modified(id);
  if (modified) {
    const mem = (gc.__sheetCache ??= new Map());
    let hit = mem.get(key) ?? null;
    if (!hit || hit.modified !== modified || hit.day !== today) hit = await getSetting<SheetCacheEntry | null>(key, null);
    if (hit && hit.modified === modified && hit.day === today) {
      mem.set(key, hit);
      lastRead.set(key, { at: new Date().toISOString(), tabs: hit.tabs });
      if (stats) stats.fromCache++;
      return { ok: true, tabs: hit.tabs, at: hit.at ?? null, cached: true };
    }
  }
  const res = await deps.read(id, tabs);
  const at = new Date().toISOString();
  if (stats) stats.read++;
  if (res.ok) lastRead.set(key, { at, tabs: res.tabs });
  if (res.ok && modified) {
    const entry = { modified, day: today, tabs: res.tabs, at };
    (gc.__sheetCache ??= new Map()).set(key, entry);
    await setSetting(key, entry).catch(() => undefined);
  }
  return { ...res, at, cached: false };
}

// ---------- build + cache ----------
const CACHE_MS = 4 * 60 * 1000;
const g = globalThis as typeof globalThis & { __directorBuild?: Promise<DirectorReport> };

export async function getDirectorReport(fresh = false): Promise<DirectorReport> {
  if (!fresh) {
    const c = await getSetting<{ at: number; report: DirectorReport } | null>("director_cache", null);
    if (c && Date.now() - c.at < CACHE_MS) return c.report;
  }
  g.__directorBuild ??= build().finally(() => (g.__directorBuild = undefined));
  return g.__directorBuild;
}

const shareHint = sheetErrorHint;
const SALES_TL = "Tushar"; // owner of the Sales sheet's "Website Leads" tab

async function build(): Promise<DirectorReport> {
  const cfg = await getDirectorConfig();
  const today = todayIst();
  const setup: string[] = [];
  const cache: CacheStats = { fromCache: 0, read: 0 };
  const canRead = sheetReaderConfigured();
  const sheets: SheetRead[] = [];
  const read = async (name: string, id: string, tabs: string[]) => {
    const res = await readTabsCached(id, tabs, cache);
    sheets.push({ name, ok: res.ok, at: res.at ?? null, cached: !!res.cached, ...(res.ok ? {} : { error: res.error }) });
    return res;
  };
  if (!canRead) setup.push("Google service account set nahi hai (Vercel: GOOGLE_SERVICE_ACCOUNT_EMAIL, GOOGLE_PRIVATE_KEY)");

  let qualityTab: string[][] | null = null; // "Kaam ki leads" of "Ads ka Paisa"
  const callingTabs: string[][][] = [], adLeadTabs: string[][][] = [], tabNames: string[] = [];
  const presales = await Promise.all(
    cfg.telecallers.map(async (tc): Promise<TelecallerReport> => {
      const res = canRead ? await read(`${tc.name} ki calling sheet`, tc.id, ["Meri Calling", "Website Leads"]) : { ok: false as const, error: "service account nahi" };
      if (!res.ok) {
        if (canRead) setup.push(shareHint(`${tc.name} ki calling sheet`, res.error));
        return { ...telecallerReport(tc.name, tc.target, [], today), ok: false, error: res.error };
      }
      if (tc.id === QUALITY_SHEET) qualityTab = res.tabs["Website Leads"];
      callingTabs.push(res.tabs["Meri Calling"]);
      adLeadTabs.push(res.tabs["Website Leads"]);
      tabNames.push(tc.name); // same order as callingTabs / adLeadTabs
      return telecallerReport(tc.name, tc.target, res.tabs["Meri Calling"], today);
    }),
  );

  let sales: DirectorReport["sales"] = null;
  let fieldVisits: string[][] = [], tusharLeads: string[][] = [];
  if (cfg.salesSheet && canRead) {
    const res = await read("Tushar ki Sales sheet", cfg.salesSheet, ["Field Visits", "Pipeline", "Website Leads"]);
    if (res.ok) {
      fieldVisits = res.tabs["Field Visits"];
      tusharLeads = res.tabs["Website Leads"] ?? [];
      sales = salesReport(fieldVisits, res.tabs["Pipeline"], today);
    }
    else setup.push(shareHint("Tushar ki TL sales sheet", res.error));
  }

  let money: DirectorReport["money"] = null;
  if (cfg.loanSheet && canRead) {
    const res = await read("Loan Manager", cfg.loanSheet, ["Loans", "Payments"]);
    if (res.ok) money = moneyReport(res.tabs["Loans"], res.tabs["Payments"], today);
    else setup.push(shareHint("Loan Manager sheet", res.error));
  }

  let ads: AdsReport | null = null;
  let adsMoneyR: AdsMoney | null = null;
  if (cfg.adsSheet && canRead) {
    const res = await read("Website Leads (ads) sheet", cfg.adsSheet, ["Website Leads", "Ad Spend", "Ads Ledger", "Ads Changes Log"]);
    if (res.ok) {
      const spend = res.tabs["Ad Spend"];
      adsMoneyR = adsMoney(res.tabs["Ads Ledger"] ?? [], res.tabs["Ads Changes Log"] ?? [], today, qualityTab);
      ads = adsReport({ leadTabs: [res.tabs["Website Leads"], ...adLeadTabs], leadOwners: ["", ...tabNames], calling: [...callingTabs, tusharLeads], callingNames: [...tabNames, SALES_TL],
        callingLeadTabs: tusharLeads.length ? [{ rows: tusharLeads, owner: SALES_TL }] : [], fieldVisits, spend: spend.length ? spend : null }, today);
    } else setup.push(shareHint("Website Leads (ads) sheet", res.error));
  }

  let complaints: DirectorReport["complaints"] = { ok: true, configured: false, open: 0, overdue: 0, closedMonth: 0, total: 0, list: [] };
  if (cfg.complaintSheet && canRead) {
    const res = await read("Complaint sheet", cfg.complaintSheet, ["Complaints", "Sheet1", "Tickets"]);
    if (res.ok) complaints = complaintReport(Object.values(res.tabs), today);
    else {
      setup.push(shareHint("Complaint sheet", res.error));
      complaints = { ...complaints, configured: true, ok: false, error: res.error };
    }
  }

  const report: DirectorReport = { at: new Date().toISOString(), today, setup, presales, sales, money, whatsapp: await whatsappReport(), ads, adsMoney: adsMoneyR, complaints, alerts: [], cache, sheets };
  report.alerts = buildAlerts(report, new Date(Date.now() + IST).getUTCHours());
  await setSetting("director_cache", { at: Date.now(), report });
  return report;
}

// ---------- "TL Review" + "Telecaller Review" (spec claude/director-review-screens-spec.md v3) ----------
// Same sheets and the SAME tab lists as build(), so readTabsCached reuses the cache
// (a sheet is read again only when it changed). READ-ONLY.
export type ReviewData = { today: string; fv: FvRow[]; fvError?: string; calling: { name: string; target: Targets; rows: CallRow[]; error?: string }[] };

export async function getReviewData(): Promise<ReviewData> {
  const cfg = await getDirectorConfig();
  const today = todayIst();
  if (!sheetReaderConfigured()) return { today, fv: [], fvError: "Google service account set nahi hai", calling: [] };
  const [sales, ...tcs] = await Promise.all([
    cfg.salesSheet ? readTabsCached(cfg.salesSheet, ["Field Visits", "Pipeline", "Website Leads"]) : Promise.resolve({ ok: false as const, error: "Sales sheet set nahi" }),
    ...cfg.telecallers.map((tc) => readTabsCached(tc.id, ["Meri Calling", "Website Leads"])),
  ]);
  const fv = sales.ok ? parseFieldVisits(sales.tabs["Field Visits"] ?? []) : [];
  return {
    today, fv, ...(sales.ok ? {} : { fvError: sheetErrorHint("Tushar ki TL sales sheet", sales.error) }),
    calling: cfg.telecallers.map((tc, i) => {
      const r = tcs[i];
      return r.ok ? { name: tc.name, target: tc.target, rows: parseCalling(r.tabs["Meri Calling"] ?? [], today) } : { name: tc.name, target: tc.target, rows: [], error: sheetErrorHint(`${tc.name} ki calling sheet`, r.error) };
    }),
  };
}

// ---------- the list behind a Dashboard number (?part=list) ----------
// Made when the number is clicked (the month's calls are ~3000 rows, too many for the 5-minute
// report), with the same filters that count. key: "calls" | "connected" | "qualified" |
// "meetings" | "adToday" | "adPending" | "fuDue" (when = today / month, tc = one telecaller or
// empty = team) or "fv:<FvPick>" (Field Visits). reportAt = `at` of the report on the screen:
// the rows it was built from are reused (its sheets were read shortly before `at`).
const TC_LISTS = ["calls", "connected", "qualified", "meetings", "adToday", "adPending", "fuDue"];
const FV_LISTS = ["todayVisits", "visits", "quotes", "orders"];
const READ_MS = 90 * 1000;
export async function dashList(key: string, when: "today" | "month", tc: string, reportAt = ""): Promise<{ calls?: CallRow[]; fv?: FvRow[]; error?: string } | null> {
  const fvKey = key.startsWith("fv:") ? key.slice(3) : "";
  if (fvKey ? !FV_LISTS.includes(fvKey) : !TC_LISTS.includes(key)) return null;
  if (!sheetReaderConfigured()) return { error: "Google service account set nahi hai" };
  const cfg = await getDirectorConfig();
  const today = todayIst();
  const t = Date.parse(reportAt);
  const since = Number.isFinite(t) ? new Date(t - READ_MS).toISOString() : undefined;
  const hint = (name: string, e = "") => (/quota/i.test(e) ? "Google ne sheet padhna thodi der roka hai (1 minute mein bahut baar padhi gayi). 1 minute baad dobara click karein." : sheetErrorHint(name, e));
  if (fvKey) {
    const r = await readTabsCached(cfg.salesSheet, ["Field Visits", "Pipeline", "Website Leads"], undefined, realDeps, since);
    return r.ok ? { fv: dashFv(parseFieldVisits(r.tabs["Field Visits"] ?? []), fvKey as FvPick, today) } : { error: hint("Tushar ki TL sales sheet", r.error) };
  }
  const range = when === "month" ? monthRange(today) : { from: today, to: today };
  const errors = new Set<string>();
  const lists = await Promise.all(cfg.telecallers.filter((c) => !tc || c.name.toLowerCase() === tc.toLowerCase()).map(async (c) => {
    const r = await readTabsCached(c.id, ["Meri Calling", "Website Leads"], undefined, realDeps, since);
    if (r.ok) return tcFilter(dashCalls(r.tabs["Meri Calling"] ?? [], today), key, range, today).map((x) => ({ ...x, by: c.name }));
    errors.add(hint(`${c.name} ki calling sheet`, r.error));
    return [];
  }));
  return { calls: lists.flat(), error: [...errors].join(" · ") || undefined };
}
