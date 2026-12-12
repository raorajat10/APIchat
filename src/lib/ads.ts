// Ads analysis for the Director dashboard (owner's request 12 Dec 2026).
// Ad leads come from two places: the "Sarvatra – Website Leads" sheet (Google
// ad / website form) and each telecaller sheet's "Website Leads" tab (Meta lead
// forms, tagged "Meta ad (A1)" etc.). Every lead is matched by mobile number to
// the telecallers' "Meri Calling" rows (called / connected / qualified / meeting)
// and to Tushar's "Field Visits" (visit / order / kW). Spend comes from the
// "Ad Spend" tab of the Website Leads sheet (Date | Platform | Campaign | Spend),
// filled by hand or by an automation. Everything here is pure (no I/O).

export type AdSource = "Meta" | "Google" | "Website";
export const AD_SOURCES: AdSource[] = ["Meta", "Google", "Website"];

export type AdFunnel = { leads: number; junk: number; called: number; connected: number; qualified: number; meetings: number; visits: number; orders: number; kw: number };
export type AdSourceRow = AdFunnel & { source: AdSource; spend: number; cpl: number | null; costPerMeeting: number | null; costPerOrder: number | null; speedDays: number | null };
export type AdRow = AdFunnel & { source: AdSource; ad: string; spend: number; costPerMeeting: number | null };
export type AdsReport = {
  ok: boolean;
  spendTab: boolean; // the "Ad Spend" tab exists
  spendRows: number; // rows filled this month
  month: AdSourceRow[];
  total: AdFunnel & { spend: number };
  ads: AdRow[]; // by ad / campaign tag, this month
  daily: { date: string; Meta: number; Google: number; Website: number }[]; // leads, last 30 days
  spendDaily: { date: string; Meta: number; Google: number }[]; // last 30 days
  uncalled: { date: string; name: string; source: AdSource; ad: string; days: number }[];
};

const m10 = (s: string) => (s ?? "").replace(/\D/g, "").slice(-10);
const num = (s: string) => {
  const n = Number(String(s ?? "").replace(/rs\.?|₹|,|\s/gi, ""));
  return Number.isFinite(n) ? n : 0;
};
// "12/12/2026 2:36 am", "03/12/2026 08:52", "2026-12-03" → "2026-12-03"
export function adDate(s: string): string | null {
  const t = (s ?? "").trim();
  let m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}
const addDays = (iso: string, n: number) => new Date(Date.parse(iso + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

export function adSource(s: string): AdSource | null {
  const t = (s ?? "").toLowerCase();
  if (/meta|facebook|instagram|\(ig\)|\(fb\)/.test(t)) return "Meta";
  if (/google/.test(t)) return "Google";
  if (/website|web form|site/.test(t)) return "Website";
  return null;
}

function table(rows: string[][], mark: RegExp) {
  const h = rows.slice(0, 15).findIndex((r) => r.some((c) => mark.test(c ?? "")));
  if (h < 0) return null;
  const head = rows[h].map((c) => (c ?? "").trim());
  return { col: (re: RegExp) => head.findIndex((c) => re.test(c)), data: rows.slice(h + 1), get: (r: string[], i: number) => (i >= 0 ? (r[i] ?? "").trim() : "") };
}

type Lead = { mobile: string; date: string; name: string; source: AdSource; ad: string; junk: boolean };

// The ad / campaign key a spend row belongs to, matching parseAdLeads' `ad`:
// Meta ad names start with the tag the lead form carries ("A1 – Reel ..." -> "Meta A1").
export function spendKey(source: AdSource, campaign: string): string {
  if (source === "Meta") {
    const tag = campaign.trim().match(/^([A-Z]\d{1,2})\b/)?.[1];
    return tag ? "Meta " + tag : "Meta";
  }
  return source === "Google" ? "Google ad" : "Website";
}

// Leads from one "Website Leads"-style tab. Test rows and marked duplicates are dropped.
export function parseAdLeads(rows: string[][]): Lead[] {
  const t = table(rows, /^\s*mobile/i);
  if (!t) return [];
  const c = { date: t.col(/^received/i), name: t.col(/name/i), mobile: t.col(/^mobile/i), source: t.col(/^source/i), status: t.col(/status/i), msg: t.col(/message|remark/i), page: t.col(/^page/i) };
  const out: Lead[] = [];
  for (const r of t.data) {
    const mobile = m10(t.get(r, c.mobile));
    const date = adDate(t.get(r, c.date));
    const raw = t.get(r, c.source);
    const source = adSource(raw + " " + t.get(r, c.msg));
    const status = t.get(r, c.status) + " " + t.get(r, c.msg);
    if (mobile.length < 10 || !date || !source || /test/i.test(t.get(r, c.name) + " " + raw + " " + status) || /duplicate/i.test(status)) continue;
    const tag = raw.match(/\(([^)]+)\)/)?.[1];
    const ad = source === "Meta" ? (tag ? "Meta " + tag : "Meta") : source === "Google" ? "Google ad" : "Website " + (t.get(r, c.page) || "/");
    const junk = /galat|wrong|bahar|kamzor|kiraye|fake/i.test(status);
    out.push({ mobile, date, name: t.get(r, c.name), source, ad, junk });
  }
  return out;
}

type Calling = { called: string | null; connected: boolean; qualified: boolean; meeting: boolean; wrong: boolean };
// Best state of each mobile number across all telecallers' "Meri Calling" tabs.
export function callingByMobile(sheets: string[][][]): Map<string, Calling> {
  const map = new Map<string, Calling>();
  for (const rows of sheets) {
    const t = table(rows, /^\s*mobile/i);
    if (!t) continue;
    const c = { call: t.col(/^call date/i), mobile: t.col(/^mobile/i), outcome: t.col(/call outcome/i), status: t.col(/lead status/i) };
    for (const r of t.data) {
      const mob = m10(t.get(r, c.mobile));
      if (mob.length < 10) continue;
      const st = t.get(r, c.status).toLowerCase();
      const meeting = /meeting fixed|visit fixed/.test(st);
      const cur: Calling = { called: adDate(t.get(r, c.call)), connected: /^connected/i.test(t.get(r, c.outcome)), qualified: meeting || st === "hot" || st === "warm", meeting, wrong: /wrong/i.test(t.get(r, c.outcome) + st) };
      const old = map.get(mob);
      map.set(mob, old ? {
        called: [old.called, cur.called].filter(Boolean).sort()[0] ?? null, // first call
        connected: old.connected || cur.connected, qualified: old.qualified || cur.qualified, meeting: old.meeting || cur.meeting, wrong: old.wrong || cur.wrong,
      } : cur);
    }
  }
  return map;
}

type Field = { visit: boolean; order: boolean; kw: number };
export function visitsByMobile(fv: string[][]): Map<string, Field> {
  const map = new Map<string, Field>();
  const t = table(fv, /^visit date/i);
  if (!t) return map;
  const c = { mobile: t.col(/^mobile/i), res: t.col(/^result/i), kw: t.col(/system size|kw/i) };
  for (const r of t.data) {
    const mob = m10(t.get(r, c.mobile));
    if (mob.length < 10) continue;
    const res = t.get(r, c.res);
    const old = map.get(mob) ?? { visit: false, order: false, kw: 0 };
    const order = /order/i.test(res);
    map.set(mob, { visit: old.visit || (!!res && !/no.?show|cancel/i.test(res)), order: old.order || order, kw: old.kw + (order ? num(t.get(r, c.kw)) : 0) });
  }
  return map;
}

export function parseSpend(rows: string[][]): { date: string; source: AdSource; campaign: string; spend: number }[] {
  const t = table(rows, /^spend/i);
  if (!t) return [];
  const c = { date: t.col(/^date/i), plat: t.col(/platform|source/i), camp: t.col(/campaign|ad/i), spend: t.col(/^spend/i) };
  return t.data
    .map((r) => ({ date: adDate(t.get(r, c.date)) ?? "", source: adSource(t.get(r, c.plat)), campaign: t.get(r, c.camp), spend: num(t.get(r, c.spend)) }))
    .filter((x): x is { date: string; source: AdSource; campaign: string; spend: number } => !!x.date && !!x.source && x.spend > 0);
}

export function adsReport(input: { leadTabs: string[][][]; calling: string[][][]; fieldVisits: string[][]; spend: string[][] | null }, today: string): AdsReport {
  // One lead per mobile number: the earliest one wins (first touch).
  const byMobile = new Map<string, Lead>();
  for (const tab of input.leadTabs) for (const l of parseAdLeads(tab)) {
    const old = byMobile.get(l.mobile);
    if (!old || l.date < old.date) byMobile.set(l.mobile, old ? { ...l, junk: l.junk || old.junk } : l);
  }
  const calls = callingByMobile(input.calling);
  const visits = visitsByMobile(input.fieldVisits);
  const spend = input.spend ? parseSpend(input.spend) : [];
  const month = today.slice(0, 7);

  const zero = (): AdFunnel => ({ leads: 0, junk: 0, called: 0, connected: 0, qualified: 0, meetings: 0, visits: 0, orders: 0, kw: 0 });
  const bySource = new Map<AdSource, AdFunnel & { speed: number[] }>(AD_SOURCES.map((s) => [s, { ...zero(), speed: [] }]));
  const byAd = new Map<string, AdRow>();
  const daily = new Map<string, { date: string; Meta: number; Google: number; Website: number }>();
  for (let i = 29; i >= 0; i--) {
    const d = addDays(today, -i);
    daily.set(d, { date: d, Meta: 0, Google: 0, Website: 0 });
  }
  const uncalled: AdsReport["uncalled"] = [];
  const add = (f: AdFunnel, l: Lead, cl: Calling | undefined, fv: Field | undefined) => {
    f.leads++;
    if (l.junk || cl?.wrong) f.junk++;
    if (cl?.called) f.called++;
    if (cl?.connected) f.connected++;
    if (cl?.qualified) f.qualified++;
    if (cl?.meeting || fv?.visit) f.meetings++;
    if (fv?.visit) f.visits++;
    if (fv?.order) {
      f.orders++;
      f.kw += fv.kw;
    }
  };
  for (const l of byMobile.values()) {
    const cl = calls.get(l.mobile), fv = visits.get(l.mobile);
    const d = daily.get(l.date);
    if (d) d[l.source]++;
    if (!cl?.called && !l.junk && l.date >= addDays(today, -14)) uncalled.push({ date: l.date, name: l.name, source: l.source, ad: l.ad, days: daysBetween(l.date, today) });
    if (l.date.slice(0, 7) !== month) continue;
    const s = bySource.get(l.source)!;
    add(s, l, cl, fv);
    if (cl?.called) s.speed.push(Math.max(0, daysBetween(l.date, cl.called)));
    const key = l.source + "|" + l.ad;
    if (!byAd.has(key)) byAd.set(key, { ...zero(), source: l.source, ad: l.ad, spend: 0, costPerMeeting: null });
    add(byAd.get(key)!, l, cl, fv);
  }

  const spendMonth = new Map<AdSource, number>();
  const spendDaily = new Map<string, { date: string; Meta: number; Google: number }>();
  for (const d of daily.keys()) spendDaily.set(d, { date: d, Meta: 0, Google: 0 });
  for (const s of spend) {
    if (s.date.slice(0, 7) === month) {
      spendMonth.set(s.source, (spendMonth.get(s.source) ?? 0) + s.spend);
      const ad = spendKey(s.source, s.campaign);
      const key = s.source + "|" + ad;
      if (!byAd.has(key)) byAd.set(key, { ...zero(), source: s.source, ad, spend: 0, costPerMeeting: null });
      byAd.get(key)!.spend += s.spend;
    }
    const d = spendDaily.get(s.date);
    if (d && s.source !== "Website") d[s.source] += s.spend;
  }
  const per = (spent: number, n: number) => (spent > 0 && n > 0 ? Math.round(spent / n) : null);
  const median = (a: number[]) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : null);
  const rows: AdSourceRow[] = AD_SOURCES.map((source) => {
    const f = bySource.get(source)!;
    const sp = spendMonth.get(source) ?? 0;
    const { speed, ...rest } = f;
    return { ...rest, source, spend: sp, cpl: per(sp, f.leads), costPerMeeting: per(sp, f.meetings), costPerOrder: per(sp, f.orders), speedDays: median(speed) };
  });
  const total = rows.reduce((a, r) => {
    for (const k of Object.keys(zero()) as (keyof AdFunnel)[]) a[k] += r[k];
    a.spend += r.spend;
    return a;
  }, { ...zero(), spend: 0 });
  return {
    ok: true,
    spendTab: input.spend !== null,
    spendRows: spend.filter((s) => s.date.slice(0, 7) === month).length,
    month: rows,
    total,
    ads: [...byAd.values()]
      .map((x) => ({ ...x, spend: Math.round(x.spend), costPerMeeting: per(x.spend, x.meetings) }))
      .sort((a, b) => b.leads - a.leads || b.spend - a.spend),
    daily: [...daily.values()],
    spendDaily: [...spendDaily.values()],
    uncalled: uncalled.sort((a, b) => b.days - a.days).slice(0, 15),
  };
}
