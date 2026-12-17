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
  // Raw per-lead and per-spend-row facts for the week-wise box (weeklyAds). Kept in
  // the server cache only; the API strips them before sending the report.
  facts?: AdLeadFact[];
  spendFacts?: SpendFact[];
};

// One ad lead with everything that later happened to it (cohort facts).
export type AdLeadFact = {
  date: string; source: AdSource; ad: string; by: string; // telecaller (first caller, tab owner or "Transferred to")
  junk: boolean; called: string | null; connected: boolean; qualified: boolean;
  meeting: boolean; meetingDate: string | null;
  fvEntry: boolean; visit: boolean; noResult: string | null; consultant: string; // Field Visits
  order: boolean; kw: number;
};
export type SpendFact = { date: string; source: AdSource; ad: string; spend: number };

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

type Lead = { mobile: string; date: string; name: string; source: AdSource; ad: string; junk: boolean; owner: string };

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
export function parseAdLeads(rows: string[][], owner = ""): Lead[] {
  const t = table(rows, /^\s*mobile/i);
  if (!t) return [];
  const c = { date: t.col(/^received/i), name: t.col(/name/i), mobile: t.col(/^mobile/i), source: t.col(/^source/i), status: t.col(/status/i), msg: t.col(/message|remark/i), page: t.col(/^page/i), to: t.col(/transferred to|assigned to|telecaller/i) };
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
    out.push({ mobile, date, name: t.get(r, c.name), source, ad, junk, owner: owner || t.get(r, c.to) });
  }
  return out;
}

// Ad leads from a calling-style tab (Tushar's Sales sheet "Website Leads": Call Date | Lead ID |
// Customer Name | Mobile | ... | Remarks | Aaj ki list (Assigned Date) | Source · Kiski sheet mein).
// META-nn = Meta; WEB-nn = Google or Website from the Source column / Remarks.
// Date = Assigned Date, else the "[AD Meta ad 03/12 12:33]" stamp in Remarks.
export function parseCallingLeads(rows: string[][], owner: string, today: string): Lead[] {
  const t = table(rows, /^\s*mobile/i);
  if (!t) return [];
  const c = { id: t.col(/lead id/i), name: t.col(/customer name|^name/i), mobile: t.col(/^mobile/i), remarks: t.col(/remark/i), assigned: t.col(/assigned date|aaj ki list/i), src: t.col(/kiski sheet|^source/i), status: t.col(/lead status/i), outcome: t.col(/call outcome/i) };
  const out: Lead[] = [];
  for (const r of t.data) {
    const mobile = m10(t.get(r, c.mobile));
    const id = t.get(r, c.id), remarks = t.get(r, c.remarks), src = t.get(r, c.src), name = t.get(r, c.name);
    if (mobile.length < 10 || /test/i.test(name + " " + src)) continue;
    const source: AdSource | null = /^META-\d+/i.test(id) ? "Meta" : /^WEB-\d+/i.test(id) ? adSource(src + " " + remarks) ?? "Website" : null;
    if (!source) continue;
    let date = adDate(t.get(r, c.assigned));
    const st = remarks.match(/\[AD[^\]]*?(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?/i);
    if (!date && st) {
      let y = Number(st[3] ?? today.slice(0, 4));
      const md = st[2].padStart(2, "0") + "-" + st[1].padStart(2, "0");
      if (!st[3] && y + "-" + md > today) y--;
      date = y + "-" + md;
    }
    if (!date) continue;
    const tag = (src + " " + remarks).match(/\(([A-Z]\d{1,2})\)/)?.[1];
    const ad = source === "Meta" ? (tag ? "Meta " + tag : "Meta") : source === "Google" ? "Google ad" : "Website /";
    const junk = /galat|wrong|bahar|kamzor|kiraye|fake/i.test(t.get(r, c.status) + " " + t.get(r, c.outcome) + " " + remarks);
    out.push({ mobile, date, name, source, ad, junk, owner });
  }
  return out;
}

type Calling = { called: string | null; connected: boolean; qualified: boolean; meeting: boolean; wrong: boolean; meetingDate: string | null; by: string };
const first = (a: string | null, b: string | null) => [a, b].filter(Boolean).sort()[0] ?? null;
// Best state of each mobile number across all telecallers' "Meri Calling" tabs
// (and Tushar's "Website Leads" tab in the Sales sheet, which has the same columns).
// names[i] = the telecaller whose sheet sheets[i] is (for "who was slow").
export function callingByMobile(sheets: string[][][], names: string[] = []): Map<string, Calling> {
  const map = new Map<string, Calling>();
  sheets.forEach((rows, si) => {
    const t = table(rows, /^\s*mobile/i);
    if (!t) return;
    const c = { call: t.col(/^call date/i), mobile: t.col(/^mobile/i), outcome: t.col(/call outcome/i), status: t.col(/lead status/i), visit: t.col(/visit \/ meeting date|meeting date/i) };
    for (const r of t.data) {
      const mob = m10(t.get(r, c.mobile));
      if (mob.length < 10) continue;
      const st = t.get(r, c.status).toLowerCase();
      const visitDate = adDate(t.get(r, c.visit));
      const meeting = /meeting fixed|visit fixed/.test(st) || !!visitDate; // status says so, or a meeting date is filled
      const called = adDate(t.get(r, c.call));
      const cur: Calling = {
        called, connected: /^connected/i.test(t.get(r, c.outcome)), qualified: meeting || st === "hot" || st === "warm", meeting, wrong: /wrong/i.test(t.get(r, c.outcome) + st),
        meetingDate: meeting ? visitDate ?? called : null, by: names[si] ?? "",
      };
      const old = map.get(mob);
      map.set(mob, old ? {
        called: first(old.called, cur.called), // first call
        connected: old.connected || cur.connected, qualified: old.qualified || cur.qualified, meeting: old.meeting || cur.meeting, wrong: old.wrong || cur.wrong,
        meetingDate: first(old.meetingDate, cur.meetingDate),
        by: cur.by && cur.called && (!old.called || cur.called < old.called) ? cur.by : old.by || cur.by, // whoever called first
      } : cur);
    }
  });
  return map;
}

// entry = the number has any Field Visits row; noResult = earliest visit date whose Result is still empty.
type Field = { visit: boolean; order: boolean; kw: number; entry: boolean; by: string; noResult: string | null };
export function visitsByMobile(fv: string[][]): Map<string, Field> {
  const map = new Map<string, Field>();
  const t = table(fv, /^visit date/i);
  if (!t) return map;
  const c = { mobile: t.col(/^mobile/i), res: t.col(/^result/i), kw: t.col(/system size|kw/i), date: t.col(/^visit date/i), by: t.col(/done by/i) };
  for (const r of t.data) {
    const mob = m10(t.get(r, c.mobile));
    if (mob.length < 10) continue;
    const res = t.get(r, c.res);
    const old = map.get(mob) ?? { visit: false, order: false, kw: 0, entry: true, by: "", noResult: null };
    const order = /order/i.test(res);
    const date = adDate(t.get(r, c.date));
    map.set(mob, {
      visit: old.visit || (!!res && !/no.?show|cancel/i.test(res)), order: old.order || order, kw: old.kw + (order ? num(t.get(r, c.kw)) : 0),
      entry: true, by: t.get(r, c.by) || old.by, noResult: !res && date ? first(old.noResult, date) : old.noResult,
    });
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

// leadOwners[i] = telecaller whose "Website Leads" tab leadTabs[i] is ("" = main sheet);
// callingNames[i] = telecaller whose "Meri Calling" calling[i] is.
// callingLeadTabs = calling-style tabs that are also an ad-lead source (Tushar's "Website Leads");
// their leads only count when the number is in no other lead tab (each lead once).
export function adsReport(input: { leadTabs: string[][][]; calling: string[][][]; fieldVisits: string[][]; spend: string[][] | null; leadOwners?: string[]; callingNames?: string[]; callingLeadTabs?: { rows: string[][]; owner: string }[] }, today: string): AdsReport {
  // One lead per mobile number: the earliest one wins (first touch).
  const byMobile = new Map<string, Lead>();
  input.leadTabs.forEach((tab, ti) => {
    for (const l of parseAdLeads(tab, input.leadOwners?.[ti] ?? "")) {
      const old = byMobile.get(l.mobile);
      if (!old || l.date < old.date) byMobile.set(l.mobile, old ? { ...l, junk: l.junk || old.junk, owner: l.owner || old.owner } : l);
      else if (!old.owner && l.owner) old.owner = l.owner;
    }
  });
  for (const tab of input.callingLeadTabs ?? []) for (const l of parseCallingLeads(tab.rows, tab.owner, today)) {
    const old = byMobile.get(l.mobile);
    if (!old) byMobile.set(l.mobile, l);
    else if (!old.owner) old.owner = l.owner;
  }
  const calls = callingByMobile(input.calling, input.callingNames);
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
  const facts: AdLeadFact[] = [];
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
    facts.push({
      date: l.date, source: l.source, ad: l.ad, by: cl?.by || l.owner, junk: l.junk || !!cl?.wrong, called: cl?.called ?? null, connected: !!cl?.connected, qualified: !!cl?.qualified,
      meeting: !!(cl?.meeting || fv?.visit), meetingDate: cl?.meetingDate ?? null, fvEntry: !!fv?.entry, visit: !!fv?.visit, noResult: fv?.noResult ?? null, consultant: fv?.by ?? "",
      order: !!fv?.order, kw: fv?.order ? fv.kw : 0,
    });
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
    facts: facts.sort((a, b) => a.date.localeCompare(b.date)),
    spendFacts: spend.map((s) => ({ date: s.date, source: s.source, ad: spendKey(s.source, s.campaign), spend: s.spend })),
  };
}

// ======================= Week-wise ads box ("Ads ka hisaab: hafta-vaar") =======================
// Owner's request 17 Dec 2026. Pure: works on the facts adsReport() collected.
// Counting rule (cohort): a lead counts in the week it ARRIVED, and its meeting,
// visit and order count in that same week, however late they happened. Spend
// counts in the week it was spent. Weeks run Monday to Sunday (IST dates).

// Every threshold of the box in one place.
export const ADS_RULES = {
  worsePct: 25, // cost per lead / meeting / order this much higher than last week = red arrow / weakness
  junkPct: 30, // kamzor / galat leads above this % of an ad's leads = weakness
  junkMinLeads: 3, // ...checked only once an ad has this many leads
  meetingPct: 10, // meetings below this % of leads = weakness
  meetingMinLeads: 5, // ...checked only once an ad has this many leads
  calledPct: 80, // ad leads that got a call: below this % = team slow
  callWithinDays: 1, // a lead should get its first call within this many days
  visitEntryDays: 3, // meeting fixed this many days ago but no Field Visits row = team slow
  ripeningDays: 21, // weeks with leads newer than this are still "pak raha hai" (orders still coming)
  platformRatio: 2, // Meta vs Google cost per meeting: this many times the other = weakness
};

export type WeekRow = AdFunnel & {
  start: string; end: string; // inside the chosen range (first / last week may be partial)
  spend: number; cpl: number | null; cpm: number | null; cpo: number | null;
  ripening: boolean;
  trend: { cpl: Trend; cpm: Trend; cpo: Trend }; // vs the week before (older)
};
export type Trend = "better" | "worse" | null;
export type WeeklyView = { weeks: WeekRow[]; total: WeekRow }; // weeks: newest first
export type AdsWeekly = { from: string; to: string; views: { all: WeeklyView; Meta: WeeklyView; Google: WeeklyView }; weak: string[]; slow: string[] };

const dow = (iso: string) => new Date(iso + "T00:00:00Z").getUTCDay(); // 0 = Sunday
export const weekStart = (iso: string) => addDays(iso, -((dow(iso) + 6) % 7)); // Monday
export const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

// The quick ranges of the date picker; `default` = last 4 full weeks + this week.
export function adRanges(today: string) {
  const ws = weekStart(today);
  return {
    default: { from: addDays(ws, -28), to: today },
    thisWeek: { from: ws, to: today },
    lastWeek: { from: addDays(ws, -7), to: addDays(ws, -1) },
    last4: { from: addDays(ws, -28), to: addDays(ws, -1) },
    thisMonth: { from: today.slice(0, 8) + "01", to: today },
  };
}

// Cost per unit; null (shown "—") when nothing to divide by or nothing spent. Never 0 or Infinity.
export const costPer = (spend: number, n: number): number | null => (spend > 0 && n > 0 ? Math.round(spend / n) : null);

export function trend(cur: number | null, prev: number | null): Trend {
  if (cur === null || prev === null || prev <= 0) return null;
  if (cur < prev) return "better";
  return cur >= prev * (1 + ADS_RULES.worsePct / 100) ? "worse" : null;
}

const zeroFunnel = (): AdFunnel => ({ leads: 0, junk: 0, called: 0, connected: 0, qualified: 0, meetings: 0, visits: 0, orders: 0, kw: 0 });
function addFact(f: AdFunnel, x: AdLeadFact) {
  f.leads++;
  if (x.junk) f.junk++;
  if (x.called) f.called++;
  if (x.connected) f.connected++;
  if (x.qualified) f.qualified++;
  if (x.meeting) f.meetings++;
  if (x.visit) f.visits++;
  if (x.order) {
    f.orders++;
    f.kw += x.kw;
  }
}
const finish = (f: AdFunnel, start: string, end: string, spend: number, today: string): WeekRow => ({
  ...f, kw: Math.round(f.kw * 10) / 10, start, end, spend: Math.round(spend),
  cpl: costPer(spend, f.leads), cpm: costPer(spend, f.meetings), cpo: costPer(spend, f.orders),
  ripening: daysBetween(end, today) < ADS_RULES.ripeningDays, trend: { cpl: null, cpm: null, cpo: null },
});

function view(facts: AdLeadFact[], spend: SpendFact[], from: string, to: string, today: string): WeeklyView {
  const weeks: WeekRow[] = [];
  for (let ws = weekStart(from); ws <= to; ws = addDays(ws, 7)) {
    const start = ws < from ? from : ws, end = addDays(ws, 6) > to ? to : addDays(ws, 6);
    const f = zeroFunnel();
    for (const x of facts) if (x.date >= start && x.date <= end) addFact(f, x);
    const sp = spend.filter((s) => s.date >= start && s.date <= end).reduce((a, s) => a + s.spend, 0);
    weeks.push(finish(f, start, end, sp, today));
  }
  for (let i = 1; i < weeks.length; i++) {
    const w = weeks[i], p = weeks[i - 1];
    w.trend = { cpl: trend(w.cpl, p.cpl), cpm: trend(w.cpm, p.cpm), cpo: trend(w.cpo, p.cpo) };
  }
  const tf = zeroFunnel();
  for (const x of facts) if (x.date >= from && x.date <= to) addFact(tf, x);
  const tsp = spend.filter((s) => s.date >= from && s.date <= to).reduce((a, s) => a + s.spend, 0);
  return { weeks: weeks.reverse(), total: finish(tf, from, to, tsp, today) };
}

const inr = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dm = (iso: string) => `${iso.slice(8, 10)} ${MON[Number(iso.slice(5, 7)) - 1]}`;
const wk = (w: { start: string; end: string }) => `${dm(w.start)} – ${dm(w.end)}`;
const pc = (a: number, b: number) => Math.round((a / b) * 100);
// "Charu 3, Bhoomika 2, naam nahi 1" (most first)
function byName(names: string[]): string {
  const m = new Map<string, number>();
  for (const n of names) m.set(n || "naam nahi", (m.get(n || "naam nahi") ?? 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1]).map(([n, c]) => `${n} ${c}`).join(", ");
}
const median = (a: number[]) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : null);

export function weeklyAds(allFacts: AdLeadFact[], allSpend: SpendFact[], from: string, to: string, today: string): AdsWeekly {
  const R = ADS_RULES;
  const facts = allFacts.filter((x) => x.date >= from && x.date <= to);
  const spend = allSpend.filter((s) => s.date >= from && s.date <= to);
  const views = {
    all: view(facts, spend, from, to, today),
    Meta: view(facts.filter((x) => x.source === "Meta"), spend.filter((s) => s.source === "Meta"), from, to, today),
    Google: view(facts.filter((x) => x.source === "Google"), spend.filter((s) => s.source === "Google"), from, to, today),
  };

  // ---------- ad weaknesses ----------
  const weak: string[] = [];
  const ads = new Map<string, AdFunnel & { ad: string; spend: number }>();
  const adRow = (ad: string) => ads.get(ad) ?? ads.set(ad, { ...zeroFunnel(), ad, spend: 0 }).get(ad)!;
  for (const x of facts) addFact(adRow(x.ad), x);
  for (const s of spend) adRow(s.ad).spend += s.spend;
  for (const a of ads.values()) if (a.spend > 0 && a.leads === 0) weak.push(`${a.ad}: ${inr(a.spend)} kharcha, 0 lead`);
  for (const src of ["Meta", "Google"] as const) {
    const ws = [...views[src].weeks].reverse(); // oldest first
    for (let i = 1; i < ws.length; i++) {
      const w = ws[i], p = ws[i - 1];
      if (w.cpl !== null && p.cpl !== null && w.cpl >= p.cpl * (1 + R.worsePct / 100)) weak.push(`${src} ₹/lead ${wk(w)}: ${inr(w.cpl)}, pichhle hafte ${inr(p.cpl)} se ${pc(w.cpl - p.cpl, p.cpl)}% zyada`);
    }
  }
  for (const a of ads.values()) if (a.leads >= R.junkMinLeads && a.junk * 100 > a.leads * R.junkPct) weak.push(`${a.ad}: ${a.leads} mein se ${a.junk} leads kamzor / galat (${pc(a.junk, a.leads)}%)`);
  for (const a of ads.values()) if (a.leads >= R.meetingMinLeads && a.meetings * 100 < a.leads * R.meetingPct) weak.push(`${a.ad}: ${a.leads} leads, sirf ${a.meetings} meeting (${pc(a.meetings, a.leads)}%)`);
  for (const src of ["Meta", "Google"] as const)
    for (const w of [...views[src].weeks].reverse()) if (w.spend > 0 && w.meetings === 0) weak.push(`${src} ${wk(w)}: ${inr(w.spend)} kharcha, ek bhi meeting nahi${w.ripening ? " (hafta abhi pak raha hai)" : ""}`);
  const m = views.Meta.total.cpm, g = views.Google.total.cpm;
  if (m !== null && g !== null) {
    if (m >= g * R.platformRatio) weak.push(`Meta ka ₹/meeting ${inr(m)}, Google (${inr(g)}) se ${(m / g).toFixed(1)} guna`);
    else if (g >= m * R.platformRatio) weak.push(`Google ka ₹/meeting ${inr(g)}, Meta (${inr(m)}) se ${(g / m).toFixed(1)} guna`);
  }

  // ---------- team slowness ----------
  const slow: string[] = [];
  const real = facts.filter((x) => !x.junk);
  const due = real.filter((x) => daysBetween(x.date, today) > R.callWithinDays); // old enough to have been called
  const late = due.filter((x) => !x.called || daysBetween(x.date, x.called) > R.callWithinDays);
  if (late.length) slow.push(`${late.length} ad leads ko ${R.callWithinDays} din ke andar call nahi hui (${byName(late.map((x) => x.by))})`);
  if (due.length) {
    const called = due.filter((x) => x.called).length;
    if (called * 100 < due.length * R.calledPct) slow.push(`Sirf ${pc(called, due.length)}% ad leads ko call hui (${called} / ${due.length}), kam se kam ${R.calledPct}% chahiye`);
    const people = new Map<string, AdLeadFact[]>();
    for (const x of due) if (x.by) people.set(x.by, [...(people.get(x.by) ?? []), x]);
    for (const [n, xs] of people) {
      const c = xs.filter((x) => x.called).length;
      if (xs.length >= 2 && c * 100 < xs.length * R.calledPct) slow.push(`${n}: ${xs.length} ad leads mein se ${c} ko call (${pc(c, xs.length)}%)`);
    }
  }
  const speed = (xs: AdLeadFact[]) => median(xs.filter((x) => x.called).map((x) => Math.max(0, daysBetween(x.date, x.called!))));
  const all = speed(real);
  if (all !== null && all > R.callWithinDays) slow.push(`Lead aane se pehli call tak median ${all} din (${R.callWithinDays} din se kam hona chahiye)`);
  const named = new Map<string, AdLeadFact[]>();
  for (const x of real) if (x.by) named.set(x.by, [...(named.get(x.by) ?? []), x]);
  for (const [n, xs] of named) {
    const sp = speed(xs);
    if (sp !== null && sp > R.callWithinDays && xs.length >= 2) slow.push(`${n}: lead se pehli call ka median ${sp} din`);
  }
  const noEntry = facts.filter((x) => x.meeting && !x.fvEntry && !x.visit && daysBetween(x.meetingDate ?? x.called ?? x.date, today) > R.visitEntryDays);
  if (noEntry.length) slow.push(`${noEntry.length} meeting fix hain (${R.visitEntryDays}+ din purani) par Field Visits mein entry nahi (${byName(noEntry.map((x) => x.by))})`);
  const noResult = facts.filter((x) => x.noResult && x.noResult < today);
  if (noResult.length) slow.push(`${noResult.length} Field Visit ka Result khaali hai (${byName(noResult.map((x) => x.consultant))})`);

  return { from, to, views, weak, slow };
}
