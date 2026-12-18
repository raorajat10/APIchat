// "Ads ka Paisa" box on /director (owner's request 18 Dec 2026). Pure functions.
// Source, read-only: the "Sarvatra – Website Leads" sheet's tabs
//   "Ads Ledger":      Date | Platform | Ad set / Campaign | Ad | Spend (Rs) | Impressions | Clicks | Leads | Cost per lead (Rs) | Updated (IST)
//   "Ads Changes Log": Date | Time | Platform | Kya badla | Kyun | Kisne (approval) | Budget asar (Rs/din) | Result check kab
// Leads here are what Meta / Google report (form leads / conversions), not the sheet leads of section 5.
// Today is still running: it never shows as 0 in a chart (null when the ledger has no row for it yet)
// and never counts in the 7-day / before-after numbers, which use full days only.
import { adDate } from "./ads";

export type Platform = "Meta" | "Google";
export const PLATFORMS: Platform[] = ["Meta", "Google"];

export type LedgerRow = { date: string; platform: Platform; adSet: string; ad: string; spend: number; impressions: number; clicks: number; leads: number; updated: string };
export type Money = { spend: number; leads: number; cpl: number | null; meta: number; google: number };
export type MoneyDay = { date: string; Meta: number | null; Google: number | null; MetaLeads: number | null; GoogleLeads: number | null; partial: boolean };
export type MoneyAd = { platform: Platform; adSet: string; ad: string; spend: number; leads: number; cpl: number | null; clicks: number; today: number; flag: "waste" | "best" | null };
export type MoneyWindow = { days: number; spend: number; perDay: number; leads: number; cpl: number | null };
export type MoneyChange = {
  date: string; time: string; platform: string; what: string; why: string; who: string; budget: number | null; checkOn: string | null;
  due: boolean; // the result check date has come
  on: Platform[]; // ledger platforms this change is about (empty = not in the ledger, e.g. Google RBH, Zapier)
  before: MoneyWindow | null; after: MoneyWindow | null;
};
export type AdsMoney = {
  ok: boolean;
  ledgerTab: boolean; changesTab: boolean;
  rows: number; skipped: number;
  first: string | null; last: string | null; updated: string | null;
  today: Money | null; // so far today (partial)
  yesterday: Money;
  last7: Money; prev7: Money;
  month: Money; // this month incl. today so far
  all: Money;
  days: MoneyDay[]; // last 30 days, oldest first, today last
  ads: MoneyAd[]; // last 7 full days, by spend
  changes: MoneyChange[]; // newest first
};

export const MONEY_RULES = {
  chartDays: 30,
  adDays: 7, // ad-wise table window (full days)
  wasteSpend: 300, // ₹ in the window with 0 leads = "waste"
  bestMinLeads: 3, // "best" = lowest cost per lead with at least this many leads
  windowDays: 3, // before / after a change
};

const num = (s: string) => {
  const n = Number(String(s ?? "").replace(/rs\.?|₹|,|\s/gi, ""));
  return Number.isFinite(n) ? n : 0;
};
const addDays = (iso: string, n: number) => new Date(Date.parse(iso + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const cpl = (spend: number, leads: number) => (leads > 0 && spend > 0 ? Math.round((spend / leads) * 100) / 100 : null);
const r2 = (n: number) => Math.round(n * 100) / 100;

export function ledgerPlatform(s: string): Platform | null {
  const t = (s ?? "").toLowerCase();
  if (/meta|facebook|instagram/.test(t)) return "Meta";
  if (/google/.test(t)) return "Google";
  return null;
}

// Changes Log "Platform": "Meta", "Google Sarvatra", "Meta + Google" are in the ledger;
// "Google RBH" (Rajasthan Battery House) and "Zapier" are not.
export function changePlatforms(s: string): Platform[] {
  const t = (s ?? "").toLowerCase();
  const out: Platform[] = [];
  if (/meta|facebook|instagram/.test(t)) out.push("Meta");
  if (/google/.test(t) && !/rbh|battery/.test(t)) out.push("Google");
  return out;
}

const headerAt = (rows: string[][], re: RegExp) => rows.findIndex((r) => r.some((c) => re.test(c ?? "")));
function cols(head: string[], spec: Record<string, RegExp>) {
  const out: Record<string, number> = {};
  for (const [k, re] of Object.entries(spec)) out[k] = head.findIndex((h) => re.test((h ?? "").trim()));
  return out;
}

export function parseLedger(rows: string[][]): { rows: LedgerRow[]; skipped: number } {
  const h = headerAt(rows, /^\s*spend/i);
  if (h < 0) return { rows: [], skipped: 0 };
  const c = cols(rows[h], { date: /^date/i, platform: /^platform/i, adSet: /ad ?set|campaign/i, ad: /^ad$/i, spend: /^spend/i, impressions: /^impression/i, clicks: /^clicks?/i, leads: /^leads?$/i, updated: /^updated/i });
  const out: LedgerRow[] = [];
  let skipped = 0;
  for (const r of rows.slice(h + 1)) {
    if (!r.some((x) => (x ?? "").trim())) continue;
    const date = adDate(r[c.date] ?? "");
    const platform = ledgerPlatform(r[c.platform] ?? "");
    if (!date || !platform) { skipped++; continue; }
    out.push({
      date, platform, adSet: (r[c.adSet] ?? "").trim(), ad: (c.ad >= 0 ? r[c.ad] ?? "" : "").trim(),
      spend: num(r[c.spend]), impressions: num(r[c.impressions]), clicks: num(r[c.clicks]), leads: c.leads >= 0 ? num(r[c.leads]) : 0,
      updated: (c.updated >= 0 ? r[c.updated] ?? "" : "").trim(),
    });
  }
  return { rows: out, skipped };
}

function sum(rows: LedgerRow[]): Money {
  let spend = 0, leads = 0, meta = 0, google = 0;
  for (const x of rows) {
    spend += x.spend;
    leads += x.leads;
    if (x.platform === "Meta") meta += x.spend; else google += x.spend;
  }
  return { spend: r2(spend), leads, cpl: cpl(spend, leads), meta: r2(meta), google: r2(google) };
}

function span(rows: LedgerRow[], on: Platform[], from: string, to: string): MoneyWindow | null {
  if (!on.length || from > to) return null;
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
  const sel = rows.filter((x) => on.includes(x.platform) && x.date >= from && x.date <= to);
  if (!sel.length) return null;
  const s = sum(sel);
  return { days, spend: s.spend, perDay: Math.round(s.spend / days), leads: s.leads, cpl: s.cpl };
}

export function adsMoney(ledgerRows: string[][] | null, changeRows: string[][] | null, today: string): AdsMoney {
  const { rows, skipped } = parseLedger(ledgerRows ?? []);
  const yest = addDays(today, -1);
  const full = rows.filter((x) => x.date < today);
  const dates = rows.map((x) => x.date).sort();
  const between = (a: string, b: string) => full.filter((x) => x.date >= a && x.date <= b);
  const todayRows = rows.filter((x) => x.date === today);

  // Daily chart: null before a platform's first ledger day (no data yet) and for
  // today until the ledger has a row for it — never a fake 0.
  const firstOf = new Map<Platform, string>();
  for (const x of rows) if (!firstOf.has(x.platform) || x.date < firstOf.get(x.platform)!) firstOf.set(x.platform, x.date);
  const days: MoneyDay[] = [];
  for (let i = MONEY_RULES.chartDays - 1; i >= 0; i--) {
    const date = addDays(today, -i);
    const isToday = date === today;
    const day: MoneyDay = { date, Meta: null, Google: null, MetaLeads: null, GoogleLeads: null, partial: isToday };
    for (const p of PLATFORMS) {
      const sel = rows.filter((x) => x.date === date && x.platform === p);
      const started = firstOf.has(p) && date >= firstOf.get(p)!;
      if (!started || (isToday && !sel.length)) continue;
      day[p] = r2(sel.reduce((a, x) => a + x.spend, 0));
      const leads = sel.reduce((a, x) => a + x.leads, 0);
      if (p === "Meta") day.MetaLeads = leads; else day.GoogleLeads = leads;
    }
    days.push(day);
  }

  // Ad-wise, last N full days.
  const from = addDays(today, -MONEY_RULES.adDays);
  const by = new Map<string, MoneyAd>();
  for (const x of between(from, yest).concat(todayRows)) {
    const k = `${x.platform}|${x.adSet}|${x.ad}`;
    const a = by.get(k) ?? { platform: x.platform, adSet: x.adSet, ad: x.ad, spend: 0, leads: 0, cpl: null, clicks: 0, today: 0, flag: null };
    if (x.date === today) a.today = r2(a.today + x.spend);
    else { a.spend = r2(a.spend + x.spend); a.leads += x.leads; a.clicks += x.clicks; }
    by.set(k, a);
  }
  const ads = [...by.values()].filter((a) => a.spend > 0 || a.today > 0).map((a) => ({ ...a, cpl: cpl(a.spend, a.leads) }));
  for (const a of ads) if (a.spend >= MONEY_RULES.wasteSpend && a.leads === 0) a.flag = "waste";
  const best = ads.filter((a) => a.leads >= MONEY_RULES.bestMinLeads && a.cpl !== null).sort((a, b) => a.cpl! - b.cpl!)[0];
  if (best) best.flag = "best";
  ads.sort((a, b) => b.spend - a.spend || b.today - a.today);

  const changes = parseChanges(changeRows ?? [], today).map((c) => {
    const w = MONEY_RULES.windowDays;
    const after0 = addDays(c.date, 1);
    return {
      ...c,
      before: span(full, c.on, addDays(c.date, -w), addDays(c.date, -1)),
      after: after0 > yest ? null : span(full, c.on, after0, [addDays(c.date, w), yest].sort()[0]),
    };
  });

  const updated = rows.map((x) => x.updated).filter(Boolean).sort().pop() ?? null;
  return {
    ok: rows.length > 0,
    ledgerTab: (ledgerRows ?? []).length > 0, changesTab: (changeRows ?? []).length > 0,
    rows: rows.length, skipped,
    first: dates[0] ?? null, last: dates[dates.length - 1] ?? null, updated,
    today: todayRows.length ? sum(todayRows) : null,
    yesterday: sum(between(yest, yest)),
    last7: sum(between(addDays(today, -7), yest)),
    prev7: sum(between(addDays(today, -14), addDays(today, -8))),
    month: sum(rows.filter((x) => x.date.slice(0, 7) === today.slice(0, 7) && x.date <= today)),
    all: sum(rows.filter((x) => x.date <= today)),
    days, ads, changes,
  };
}

export function parseChanges(rows: string[][], today: string): Omit<MoneyChange, "before" | "after">[] {
  const h = headerAt(rows, /kya badla/i);
  if (h < 0) return [];
  const c = cols(rows[h], { date: /^date/i, time: /^time/i, platform: /^platform/i, what: /kya badla/i, why: /^kyun/i, who: /^kisne/i, budget: /budget/i, check: /result check/i });
  const out: Omit<MoneyChange, "before" | "after">[] = [];
  for (const r of rows.slice(h + 1)) {
    const date = adDate(r[c.date] ?? "");
    const what = (r[c.what] ?? "").trim();
    if (!date || !what) continue;
    const b = (r[c.budget] ?? "").trim();
    const checkOn = adDate(r[c.check] ?? "");
    const platform = (r[c.platform] ?? "").trim();
    out.push({
      date, time: (c.time >= 0 ? r[c.time] ?? "" : "").trim(), platform, what, why: (r[c.why] ?? "").trim(), who: (r[c.who] ?? "").trim(),
      budget: /\d/.test(b) ? num(b) : null, checkOn, due: !!checkOn && checkOn <= today, on: changePlatforms(platform),
    });
  }
  return out.sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
}
