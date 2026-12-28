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

export type AdFunnel = { leads: number; junk: number; called: number; connected: number; qualified: number; meetings: number; visits: number; orders: number; kw: number; noKw: number };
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
  check: AdsCheck; // "Data ki jaanch" strip (owner's request 18 Dec 2026)
  // Raw per-lead and per-spend-row facts for the week-wise box (weeklyAds). Kept in
  // the server cache only; the API strips them before sending the report.
  facts?: AdLeadRow[];
  leads?: AdLeadRow[]; // the rows behind every number of section 5 (added by the API from `facts`, see screenLeads)
  spendFacts?: SpendFact[];
};

// Rows of the lead tabs that were not counted as a lead, by reason.
export type SkipCounts = { test: number; duplicate: number; noMobile: number; noDate: number };
// What the "Data ki jaanch" strip shows, so a counting mistake is visible on the page.
export type AdsCheck = {
  leads: {
    total: number; // unique ad leads, all dates
    tushar: number | null; // data rows (with a mobile) in Tushar's "Website Leads" tab; null = tab not read
    tusharCounted: number; // of those, counted as leads (the rest are in `skipped`)
    notInTushar: { tab: string; names: string[] }[]; // leads found only in other tabs
    merged: number; // rows that were the same lead as a row in another tab (counted once)
    idClash: string[]; // same Lead ID, different person ("META-046: Mahesh (Bhoomika) / Bhanwar (Priyanshi)")
    assignedDate: number; // leads whose only date is the Assigned Date (arrival unknown)
  };
  skipped: SkipCounts;
  spend: { source: "Meta" | "Google"; first: string; last: string; missing: string[] }[] | null; // null = no "Ad Spend" tab
  spendUpto: string; // spend should be filled up to this day (yesterday)
  field: { noResult: number; noResultNames: string[]; ordersNoKw: string[]; ordersNoDate: string[] };
};

// One ad lead with everything that later happened to it (cohort facts).
export type AdLeadFact = {
  date: string; source: AdSource; ad: string; by: string; // telecaller (first caller, tab owner or "Transferred to")
  junk: boolean; called: string | null; connected: boolean; qualified: boolean;
  meeting: boolean; meetingDate: string | null;
  fvEntry: boolean; visit: boolean; noResult: string | null; consultant: string; // Field Visits
  order: boolean; kw: number;
};
// The same lead with everything the click-lists of section 5 show (owner's request 28 Dec 2026).
export type AdLeadRow = AdLeadFact & {
  mobile: string; id: string; name: string; time: string; // time of arrival "HH:MM", "" = not known
  bill: string; area: string; sheet: string; // sheet = whose calling sheet(s) the number is in
  attempts: number; lastCall: string | null; outcome: string; status: string;
  visitDate: string | null; result: string; quote: number; text: string; // text = Next Step + Remarks, full
  why: string[]; // why it counts as kamzor / galat
  chat?: number; // contact id when the number has a WhatsApp Desk chat
};
export type SpendFact = { date: string; source: AdSource; ad: string; spend: number };

const m10 = (s: string) => (s ?? "").replace(/\D/g, "").slice(-10);
// A lead's mobile: a real Indian mobile (10 digits from 6-9, optional 0 / 91 in front), else "".
// "17877702555" (11 digits, not 0...) is a wrong number, not 7877702555.
export function leadMobile(s: string): string {
  let d = (s ?? "").replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  else if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : "";
}
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
// Day + month without a year: the year that does not put it in the future.
function dayMonth(d: number, mo: number, today: string, year?: number): string | null {
  if (!(d >= 1 && d <= 31 && mo >= 1 && mo <= 12)) return null;
  const md = String(mo).padStart(2, "0") + "-" + String(d).padStart(2, "0");
  let y = year ?? Number(today.slice(0, 4));
  if (!year && y + "-" + md > today) y--;
  return y + "-" + md;
}
// The day a lead ARRIVED, from the notes in Remarks: "[AD Meta ad 03/12 12:33]",
// "[AD Google ad 28/11/2026]", "Meta ad lead 21/11 (Facebook)", "Meta form 28 Nov 9:55 AM".
// Call notes like "26/11: Not interested" are not an arrival date and are ignored.
export function arrivalFromRemarks(remarks: string, today: string): string | null {
  const t = remarks ?? "";
  let m = t.match(/\[AD[^\]]*?(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?/i) ?? t.match(/\b(?:meta|google|website)\s+(?:ad\s+)?(?:lead|form)\s+(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?/i);
  if (m) return dayMonth(Number(m[1]), Number(m[2]), today, m[3] ? Number(m[3]) : undefined);
  m = t.match(/\b(?:meta|google|website)\s+(?:ad\s+)?(?:lead|form)\s+(\d{1,2})\s+([a-z]{3})[a-z]*\b(?:\s+(\d{4}))?/i);
  if (m && MONTHS.includes(m[2].toLowerCase())) return dayMonth(Number(m[1]), MONTHS.indexOf(m[2].toLowerCase()) + 1, today, m[3] ? Number(m[3]) : undefined);
  return null;
}
// One order row's kW: ONLY the "System Size (kW)" column (owner's rule 26 Dec 2026).
// Empty = 0 and shown as "kW khaali"; never taken from Pipeline or from "5 kw" in the text.
export function orderKw(sizeCell: string): number {
  return num((sizeCell ?? "").replace(/k\.?\s*w\.?\s*$/i, ""));
}
// The day an order counts on: "Order date: dd/mm/yyyy" in Field Visits Remarks (the last
// one if written twice), else the Visit Date. null = neither, so the order is in no month.
export function orderDate(remarks: string, visitDate: string | null): string | null {
  const all = [...(remarks ?? "").matchAll(/order\s*date\s*[:\-–]?\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/gi)];
  const m = all[all.length - 1];
  return (m && dayMonth(Number(m[1]), Number(m[2]), "", Number(m[3]))) || visitDate;
}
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
// The clock time in a cell or note: "12/12/2026 2:36 am" -> "02:36", "[AD Meta ad 16/12 07:08]" -> "07:08".
export function clockTime(s: string): string {
  const m = (s ?? "").match(/\b(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm)?/i);
  if (!m) return "";
  const h = m[3] ? (Number(m[1]) % 12) + (/pm/i.test(m[3]) ? 12 : 0) : Number(m[1]);
  return h < 24 ? String(h).padStart(2, "0") + ":" + m[2] : "";
}
// The clock time written next to the arrival date in Remarks (same notes as arrivalFromRemarks).
const noteTime = (t: string) => clockTime(t.match(/\[AD[^\]]*\]/i)?.[0] ?? t.match(/\b(?:meta|google|website)\s+(?:ad\s+)?(?:lead|form)\s+\d{1,2}(?:\/\d{1,2}(?:\/\d{4})?|\s+[a-z]{3,9})(?:\s+\d{4})?\s+\d{1,2}:\d{2}\s*(?:am|pm)?/i)?.[0] ?? "");

// Why a lead is kamzor / galat, from the same text the junk check reads.
const JUNK = /galat|wrong|bahar|kamzor|kiraye|fake/i;
export function junkWhy(text: string): string[] {
  if (!JUNK.test(text)) return [];
  const out: string[] = [];
  if (/galat|wrong/i.test(text)) out.push("Galat number");
  if (/bahar/i.test(text)) out.push("Jaipur ke bahar");
  if (/kiraye/i.test(text)) out.push("Kiraye ka ghar");
  if (/bill kam/i.test(text)) out.push("Bill kam");
  if (/fake/i.test(text)) out.push("Naam fake lagta hai");
  if (/kamzor[^·|]*(service area|doori)/i.test(text)) out.push("Kamzor: service area / doori confirm karni hai");
  return out.length ? out : ["Kamzor"];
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

// dateKind: how sure the date is. 0 = "Received" time of the form, 1 = arrival note in
// Remarks, 2 = only the Assigned Date (the day a telecaller got it, maybe days later).
type Lead = { mobile: string; id: string; date: string; dateKind: 0 | 1 | 2; name: string; source: AdSource; ad: string; junk: boolean; owner: string; tab: string; time: string; bill: string; area: string; note: string; why: string[] };
// Collects what the parsers drop. dupDates = "Received" of rows marked Duplicate: not a
// new lead, but they tell when that number first wrote to us.
export type LeadParseLog = { skip: SkipCounts; dupDates: Map<string, string>; dupTimes: Map<string, string> };
export const newParseLog = (): LeadParseLog => ({ skip: { test: 0, duplicate: 0, noMobile: 0, noDate: 0 }, dupDates: new Map(), dupTimes: new Map() });
const LEAD_ID = /\b((?:META|WEB)-\d+)\b/i;

// The ad / campaign key a spend row belongs to, matching parseAdLeads' `ad`:
// Meta ad names start with the tag the lead form carries ("A1 – Reel ..." -> "Meta A1").
export function spendKey(source: AdSource, campaign: string): string {
  if (source === "Meta") {
    const tag = campaign.trim().match(/^([A-Z]\d{1,2})\b/)?.[1];
    return tag ? "Meta " + tag : "Meta";
  }
  return source === "Google" ? "Google ad" : "Website";
}

// Leads from one "Website Leads"-style tab ("Received" = when the form came in).
// Dropped (and counted in log.skip): test rows, rows marked Duplicate, no / wrong
// mobile, no date. A repeated Lead ID is left to mergeLeads (same ID can be two people).
export function parseAdLeads(rows: string[][], owner = "", log: LeadParseLog = newParseLog(), tab = owner): Lead[] {
  const t = table(rows, /^\s*mobile/i);
  if (!t) return [];
  const c = { date: t.col(/^received/i), id: t.col(/lead id/i), name: t.col(/name/i), mobile: t.col(/^mobile/i), source: t.col(/^source/i), status: t.col(/status/i), msg: t.col(/message|remark/i), page: t.col(/^page/i), to: t.col(/transferred to|assigned to|telecaller/i), bill: t.col(/bill/i), area: t.col(/^area|^city/i), remarks: t.col(/^remark/i) };
  const out: Lead[] = [];
  for (const r of t.data) {
    if (!r.some((x) => (x ?? "").trim())) continue; // empty row
    const mobile = leadMobile(t.get(r, c.mobile));
    const date = adDate(t.get(r, c.date));
    const raw = t.get(r, c.source);
    const source = adSource(raw + " " + t.get(r, c.msg));
    const status = t.get(r, c.status) + " " + t.get(r, c.msg);
    const id = (t.get(r, c.id).match(LEAD_ID)?.[1] ?? status.match(/dialer mein:\s*((?:META|WEB)-\d+)/i)?.[1] ?? "").toUpperCase();
    const why: keyof SkipCounts | null = /test/i.test(t.get(r, c.name) + " " + raw + " " + status) ? "test"
      : /duplicate/i.test(status) ? "duplicate" : !mobile ? "noMobile" : !date ? "noDate" : null;
    if (why) {
      log.skip[why]++;
      if (why === "duplicate" && mobile && date && (!log.dupDates.has(mobile) || date < log.dupDates.get(mobile)!)) {
        log.dupDates.set(mobile, date);
        log.dupTimes.set(mobile, clockTime(t.get(r, c.date)));
      }
      continue;
    }
    if (!source || !date) continue; // not an ad / website row
    const tag = raw.match(/\(([^)]+)\)/)?.[1];
    const ad = source === "Meta" ? (tag ? "Meta " + tag : "Meta") : source === "Google" ? "Google ad" : "Website " + (t.get(r, c.page) || "/");
    const junk = JUNK.test(status);
    out.push({ mobile, id, date, dateKind: 0, name: t.get(r, c.name), source, ad, junk, owner: owner || t.get(r, c.to), tab,
      time: clockTime(t.get(r, c.date)), bill: t.get(r, c.bill), area: t.get(r, c.area), note: [t.get(r, c.msg), c.remarks === c.msg ? "" : t.get(r, c.remarks)].filter(Boolean).join(" | "), why: junkWhy(status) });
  }
  return out;
}

// Ad leads from a calling-style tab (Tushar's Sales sheet "Website Leads": Call Date | Lead ID |
// Customer Name | Mobile | ... | Remarks | Aaj ki list (Assigned Date) | Source · Kiski sheet mein).
// META-nn = Meta; WEB-nn = Google or Website from the Source column / Remarks.
// Date = the day the lead ARRIVED (note in Remarks, see arrivalFromRemarks); the
// Assigned Date only when there is no such note. Owner = "· Priyanshi ki sheet" in column Z.
export function parseCallingLeads(rows: string[][], owner: string, today: string, log: LeadParseLog = newParseLog(), tab = owner): Lead[] {
  const t = table(rows, /^\s*mobile/i);
  if (!t) return [];
  const c = { id: t.col(/lead id/i), name: t.col(/customer name|^name/i), mobile: t.col(/^mobile/i), remarks: t.col(/remark/i), assigned: t.col(/assigned date|aaj ki list/i), src: t.col(/kiski sheet|^source/i), status: t.col(/lead status/i), outcome: t.col(/call outcome/i), bill: t.col(/bill/i), area: t.col(/^area/i) };
  const out: Lead[] = [];
  for (const r of t.data) {
    const id = (t.get(r, c.id).match(LEAD_ID)?.[1] ?? "").toUpperCase();
    if (!id) continue; // not an ad lead (referral, old data ...)
    const rawMobile = t.get(r, c.mobile), remarks = t.get(r, c.remarks), src = t.get(r, c.src), name = t.get(r, c.name);
    const mobile = leadMobile(rawMobile);
    const source: AdSource = id.startsWith("META") ? "Meta" : adSource(src + " " + remarks) ?? "Website";
    const arrived = arrivalFromRemarks(remarks, today);
    const date = arrived ?? adDate(t.get(r, c.assigned));
    if (/test/i.test(name + " " + src)) { log.skip.test++; continue; }
    if (/duplicate/i.test(t.get(r, c.status))) { log.skip.duplicate++; continue; }
    if (!mobile) { log.skip.noMobile++; continue; }
    if (!date) { log.skip.noDate++; continue; }
    const tag = (src + " " + remarks).match(/\(([A-Z]\d{1,2})\)/)?.[1];
    const ad = source === "Meta" ? (tag ? "Meta " + tag : "Meta") : source === "Google" ? "Google ad" : "Website /";
    const junkText = t.get(r, c.status) + " " + t.get(r, c.outcome) + " " + remarks;
    const junk = JUNK.test(junkText);
    const who = src.match(/·\s*([^·]+?)\s+ki sheet/i)?.[1]?.trim() || owner;
    out.push({ mobile, id, date, dateKind: arrived ? 1 : 2, name, source, ad, junk, owner: who, tab, time: arrived ? noteTime(remarks) : "", bill: t.get(r, c.bill), area: t.get(r, c.area), note: "", why: junkWhy(junkText) });
  }
  return out;
}

// All ad leads, one per person. Same person = same mobile, or the same Lead ID with the
// same first name (a typo in the mobile). The same Lead ID on a DIFFERENT person is a
// clash (two sheets numbered leads on their own) and both stay. Kept per lead: the best
// date (Received > Remarks note > Assigned; earliest of equals) with its source / ad,
// junk if any row says so, the first owner found.
const firstName = (s: string) => (s ?? "").toLowerCase().normalize("NFKC").match(/[\p{L}]+/u)?.[0] ?? "";
export function mergeLeads(all: Lead[], dupDates: Map<string, string> = new Map(), dupTimes: Map<string, string> = new Map()) {
  const leads: (Lead & { tabs: Set<string> })[] = [];
  const byMobile = new Map<string, Lead & { tabs: Set<string> }>(), byId = new Map<string, Lead & { tabs: Set<string> }>();
  const clash: string[] = [];
  let merged = 0;
  for (const l of all) {
    let hit = byMobile.get(l.mobile);
    const other = l.id ? byId.get(l.id) : undefined;
    if (!hit && other && other.mobile !== l.mobile) {
      if (firstName(other.name) && firstName(other.name) === firstName(l.name)) hit = other;
      else clash.push(`${l.id}: ${other.name || "?"} (${other.tab}) / ${l.name || "?"} (${l.tab})`);
    }
    if (!hit) {
      const n = { ...l, tabs: new Set([l.tab]) };
      leads.push(n);
      byMobile.set(l.mobile, n);
      if (l.id && !byId.has(l.id)) byId.set(l.id, n);
      continue;
    }
    merged++;
    hit.tabs.add(l.tab);
    byMobile.set(l.mobile, hit);
    if (l.date === hit.date) hit.time ||= l.time;
    if (l.dateKind < hit.dateKind || (l.dateKind === hit.dateKind && l.date < hit.date)) Object.assign(hit, { date: l.date, time: l.time || (l.date === hit.date ? hit.time : ""), dateKind: l.dateKind, source: l.source, ad: l.ad, name: hit.name || l.name });
    hit.junk ||= l.junk;
    hit.owner ||= l.owner;
    hit.id ||= l.id;
    hit.bill ||= l.bill;
    hit.area ||= l.area;
    if (!hit.note.includes(l.note)) hit.note = [hit.note, l.note].filter(Boolean).join(" | ");
    hit.why = [...new Set([...hit.why, ...l.why])];
  }
  // A "Duplicate" row's Received time is a real arrival of that number.
  for (const l of leads) {
    const d = dupDates.get(l.mobile);
    if (d && (l.dateKind > 0 || d < l.date)) Object.assign(l, { date: d, dateKind: 0, time: dupTimes.get(l.mobile) ?? "" });
  }
  return { leads, merged, clash };
}

type Calling = { called: string | null; connected: boolean; qualified: boolean; meeting: boolean; wrong: boolean; meetingDate: string | null; by: string; rows: CallDetail[] };
type CallDetail = { by: string; date: string | null; attempt: number; outcome: string; status: string; remarks: string; bill: string; area: string };
const first = (a: string | null, b: string | null) => [a, b].filter(Boolean).sort()[0] ?? null;
// Best state of each mobile number across all telecallers' "Meri Calling" tabs
// (and Tushar's "Website Leads" tab in the Sales sheet, which has the same columns).
// names[i] = the telecaller whose sheet sheets[i] is (for "who was slow").
export function callingByMobile(sheets: string[][][], names: string[] = []): Map<string, Calling> {
  const map = new Map<string, Calling>();
  sheets.forEach((rows, si) => {
    const t = table(rows, /^\s*mobile/i);
    if (!t) return;
    const c = { call: t.col(/^call date/i), mobile: t.col(/^mobile/i), outcome: t.col(/call outcome/i), status: t.col(/lead status/i), visit: t.col(/visit \/ meeting date|meeting date/i), attempt: t.col(/attempt/i), remarks: t.col(/^remark/i), bill: t.col(/bill/i), area: t.col(/^area/i) };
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
        rows: [{ by: names[si] ?? "", date: called, attempt: num(t.get(r, c.attempt)), outcome: t.get(r, c.outcome), status: t.get(r, c.status), remarks: t.get(r, c.remarks), bill: t.get(r, c.bill), area: t.get(r, c.area) }],
      };
      const old = map.get(mob);
      map.set(mob, old ? {
        called: first(old.called, cur.called), // first call
        connected: old.connected || cur.connected, qualified: old.qualified || cur.qualified, meeting: old.meeting || cur.meeting, wrong: old.wrong || cur.wrong,
        meetingDate: first(old.meetingDate, cur.meetingDate),
        by: cur.by && cur.called && (!old.called || cur.called < old.called) ? cur.by : old.by || cur.by, // whoever called first
        rows: [...old.rows, ...cur.rows],
      } : cur);
    }
  });
  return map;
}

// entry = the number has any Field Visits row; noResult = earliest visit date whose Result is still empty.
type Field = { visit: boolean; order: boolean; kw: number; entry: boolean; by: string; noResult: string | null; rows: VisitDetail[] };
type VisitDetail = { date: string | null; by: string; result: string; quote: number; next: string; remarks: string; area: string };
// Columns of "Field Visits" by header name (header row = the one starting "Visit Date").
function fieldTable(fv: string[][]) {
  const t = table(fv, /^visit date/i);
  if (!t) return null;
  const c = { mobile: t.col(/^mobile/i), res: t.col(/^result/i), kw: t.col(/system size|^kw\b|\(kw\)/i), date: t.col(/^visit date/i), by: t.col(/done by/i), cust: t.col(/customer/i), remarks: t.col(/^remarks?/i), quote: t.col(/quote/i), next: t.col(/next step/i), area: t.col(/^area/i) };
  const kwOf = (r: string[]) => orderKw(t.get(r, c.kw));
  return { ...t, c, kwOf };
}

export function visitsByMobile(fv: string[][]): Map<string, Field> {
  const map = new Map<string, Field>();
  const t = fieldTable(fv);
  if (!t) return map;
  const { c } = t;
  for (const r of t.data) {
    const mob = m10(t.get(r, c.mobile));
    if (mob.length < 10) continue;
    const res = t.get(r, c.res);
    const old = map.get(mob) ?? { visit: false, order: false, kw: 0, entry: true, by: "", noResult: null, rows: [] };
    const order = /order/i.test(res);
    const date = adDate(t.get(r, c.date));
    map.set(mob, {
      visit: old.visit || (!!res && !/no.?show|cancel/i.test(res)), order: old.order || order, kw: old.kw + (order ? t.kwOf(r) : 0),
      entry: true, by: t.get(r, c.by) || old.by, noResult: !res && date ? first(old.noResult, date) : old.noResult,
      rows: [...old.rows, { date, by: t.get(r, c.by), result: res, quote: num(t.get(r, c.quote)), next: t.get(r, c.next), remarks: t.get(r, c.remarks), area: t.get(r, c.area) }],
    });
  }
  return map;
}

// Field Visits health: past visits without a Result, orders whose
// "System Size (kW)" is empty, orders with no date at all (counted in no month).
export function fieldCheck(fv: string[][], today: string): AdsCheck["field"] {
  const out: AdsCheck["field"] = { noResult: 0, noResultNames: [], ordersNoKw: [], ordersNoDate: [] };
  const t = fieldTable(fv);
  if (!t) return out;
  const { c } = t;
  for (const r of t.data) {
    const date = adDate(t.get(r, c.date)), cust = t.get(r, c.cust), res = t.get(r, c.res);
    if (!cust) continue;
    const isOrder = /order/i.test(res), on = isOrder ? orderDate(t.get(r, c.remarks), date) : date;
    const label = on ? `${cust} (${on.slice(8, 10)}/${on.slice(5, 7)})` : cust;
    if (isOrder && !t.kwOf(r)) out.ordersNoKw.push(label);
    if (isOrder && !on) out.ordersNoDate.push(cust);
    if (!date) continue;
    if (!res && date < today) {
      out.noResult++;
      out.noResultNames.push(label);
    }
  }
  out.noResultNames = out.noResultNames.slice(-5); // newest few
  return out;
}

// Spend rows per platform: last day filled, and days missing up to `upto` (yesterday).
export function spendCheck(spend: { date: string; source: AdSource }[], upto: string): NonNullable<AdsCheck["spend"]> {
  const out: NonNullable<AdsCheck["spend"]> = [];
  for (const source of ["Meta", "Google"] as const) {
    const days = new Set(spend.filter((s) => s.source === source).map((s) => s.date));
    if (!days.size) continue;
    const sorted = [...days].sort();
    const missing: string[] = [];
    for (let d = sorted[0]; d <= upto; d = addDays(d, 1)) if (!days.has(d)) missing.push(d);
    out.push({ source, first: sorted[0], last: sorted[sorted.length - 1], missing });
  }
  return out;
}

export function parseSpend(rows: string[][]): { date: string; source: AdSource; campaign: string; spend: number }[] {
  const t = table(rows, /^spend/i);
  if (!t) return [];
  const c = { date: t.col(/^date/i), plat: t.col(/platform|source/i), camp: t.col(/campaign|ad/i), spend: t.col(/^spend/i) };
  return t.data
    .map((r) => ({ date: adDate(t.get(r, c.date)) ?? "", source: adSource(t.get(r, c.plat)), campaign: t.get(r, c.camp), spend: num(t.get(r, c.spend)) }))
    .filter((x): x is { date: string; source: AdSource; campaign: string; spend: number } => !!x.date && !!x.source && x.spend > 0);
}

// ---------- the click-lists of section 5 (owner's request 28 Dec 2026) ----------
// One rule per number. addFact() counts with these and adsFilter() lists with these,
// so a tile and the list behind it can never disagree.
const IS = {
  leads: () => true,
  junk: (x: AdLeadFact) => x.junk,
  called: (x: AdLeadFact) => !!x.called,
  connected: (x: AdLeadFact) => x.connected,
  qualified: (x: AdLeadFact) => x.qualified,
  meetings: (x: AdLeadFact) => x.meeting,
  visits: (x: AdLeadFact) => x.visit,
  orders: (x: AdLeadFact) => x.order,
  noKw: (x: AdLeadFact) => x.order && !x.kw,
  // between two tiles: reached the first, not the second
  notCalled: (x: AdLeadFact) => !x.called,
  notConnected: (x: AdLeadFact) => !!x.called && !x.connected,
  notQualified: (x: AdLeadFact) => x.connected && !x.qualified,
  noMeeting: (x: AdLeadFact) => x.qualified && !x.meeting,
  noOrder: (x: AdLeadFact) => x.meeting && !x.order,
  // reached the second without the first (why a gap can be more than the plain subtraction)
  qualifiedNotConnected: (x: AdLeadFact) => x.qualified && !x.connected,
  // "Ad leads jinhe call nahi hui": last 14 days (not only this month), kamzor / galat left out
  uncalled: (x: AdLeadFact) => !x.called && !x.junk,
};
export type AdBucket = keyof typeof IS;
export type AdPick = { bucket: AdBucket; source?: AdSource; ad?: string };
export function inPick(x: AdLeadFact, p: AdPick, today: string): boolean {
  const when = p.bucket === "uncalled" ? x.date >= addDays(today, -14) : x.date.slice(0, 7) === today.slice(0, 7);
  return when && (!p.source || x.source === p.source) && (!p.ad || x.ad === p.ad) && IS[p.bucket](x);
}
export const adsFilter = <T extends AdLeadFact>(rows: T[], p: AdPick, today: string): T[] => rows.filter((x) => inPick(x, p, today));
// The rows section 5 can list: this month's leads + the uncalled ones of the last 14 days.
export const screenLeads = (facts: AdLeadRow[], today: string) => facts.filter((x) => inPick(x, { bucket: "leads" }, today) || inPick(x, { bucket: "uncalled" }, today));

// "Connected", or "Connected (Priyanshi), Not answered (Tushar)" when the sheets differ.
function perSheet(rows: { by: string; v: string }[]): string {
  const has = rows.filter((r) => r.v);
  const vals = [...new Set(has.map((r) => r.v))];
  return vals.length < 2 ? vals[0] ?? "" : vals.map((v) => `${v} (${[...new Set(has.filter((r) => r.v === v).map((r) => r.by || "?"))].join(", ")})`).join(", ");
}
function leadDetail(l: Lead, cl: Calling | undefined, fv: Field | undefined) {
  const calls = [...(cl?.rows ?? [])].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "")); // newest call first
  const visits = [...(fv?.rows ?? [])].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
  const pick = (v: string[]) => v.find(Boolean) ?? "";
  const lines: string[] = [];
  for (const v of visits) {
    if (v.next) lines.push("Next Step: " + v.next);
    if (v.remarks) lines.push("Field Visits: " + v.remarks);
  }
  for (const r of calls) if (r.remarks && !lines.some((x) => x.endsWith(": " + r.remarks))) lines.push(`${r.by || "Calling"}: ${r.remarks}`);
  if (l.note) lines.push("Form: " + l.note);
  const outside = (l.junk || !!cl?.wrong) && [l.area, ...calls.map((r) => r.area)].some((a) => /bahar/i.test(a));
  return {
    mobile: l.mobile, id: l.id, name: l.name, time: l.time,
    bill: pick([l.bill, ...calls.map((r) => r.bill)]), area: pick([l.area, ...calls.map((r) => r.area), ...visits.map((v) => v.area)].map((a) => (/^\([^)]*\)$/.test(a) ? "" : a))), // "(Google ad)" is not an area
    sheet: [...new Set(calls.map((r) => r.by).filter(Boolean))].join(", ") || l.owner || l.tab,
    attempts: Math.max(0, ...calls.map((r) => r.attempt || (r.date ? 1 : 0))), lastCall: calls[0]?.date ?? null,
    outcome: perSheet(calls.map((r) => ({ by: r.by, v: r.outcome }))), status: perSheet(calls.map((r) => ({ by: r.by, v: r.status }))),
    visitDate: visits[0]?.date ?? cl?.meetingDate ?? null, result: [...new Set(visits.map((v) => v.result).filter(Boolean))].join(", "), quote: visits.find((v) => v.quote)?.quote ?? 0,
    text: lines.join("\n"), why: [...new Set([...l.why, ...(outside ? ["Jaipur ke bahar"] : []), ...(cl?.wrong ? ["Galat number"] : [])])],
  };
}

// leadOwners[i] = telecaller whose "Website Leads" tab leadTabs[i] is ("" = main sheet);
// callingNames[i] = telecaller whose "Meri Calling" calling[i] is.
// callingLeadTabs = calling-style tabs that are also an ad-lead source (Tushar's "Website Leads").
// Every lead tab is read the same way and mergeLeads() keeps one lead per person.
export function adsReport(input: { leadTabs: string[][][]; calling: string[][][]; fieldVisits: string[][]; spend: string[][] | null; leadOwners?: string[]; callingNames?: string[]; callingLeadTabs?: { rows: string[][]; owner: string }[] }, today: string): AdsReport {
  const log = newParseLog();
  const all: Lead[] = [];
  input.leadTabs.forEach((tab, ti) => {
    const owner = input.leadOwners?.[ti] ?? "";
    all.push(...parseAdLeads(tab, owner, log, owner ? `${owner} ki Website Leads` : "main Website Leads sheet"));
  });
  const tusharTab = input.callingLeadTabs?.[0];
  for (const tab of input.callingLeadTabs ?? []) all.push(...parseCallingLeads(tab.rows, tab.owner, today, log, `${tab.owner} ki tab`));
  const { leads: unique, merged, clash } = mergeLeads(all, log.dupDates, log.dupTimes);
  const byMobile = new Map(unique.map((l) => [l.mobile, l]));
  const calls = callingByMobile(input.calling, input.callingNames);
  const visits = visitsByMobile(input.fieldVisits);
  const spend = input.spend ? parseSpend(input.spend) : [];

  // ---------- "Data ki jaanch" ----------
  let tushar: number | null = null;
  if (tusharTab) {
    const t = table(tusharTab.rows, /^\s*mobile/i);
    tushar = t ? t.data.filter((r) => t.get(r, t.col(/^mobile/i))).length : 0;
  }
  const tusharLabel = tusharTab ? `${tusharTab.owner} ki tab` : "";
  const notIn = new Map<string, string[]>();
  for (const l of unique) {
    if (!tusharTab || l.tabs.has(tusharLabel)) continue;
    const tb = [...l.tabs][0];
    notIn.set(tb, [...(notIn.get(tb) ?? []), l.name || "…" + l.mobile.slice(-4)]);
  }
  const check: AdsCheck = {
    leads: {
      total: unique.length, tushar, tusharCounted: unique.filter((l) => l.tabs.has(tusharLabel)).length,
      notInTushar: [...notIn].map(([tab, names]) => ({ tab, names })), merged, idClash: clash,
      assignedDate: unique.filter((l) => l.dateKind === 2).length,
    },
    skipped: log.skip,
    spend: input.spend ? spendCheck(spend, addDays(today, -1)) : null,
    spendUpto: addDays(today, -1),
    field: fieldCheck(input.fieldVisits, today),
  };
  const month = today.slice(0, 7);

  const zero = (): AdFunnel => ({ leads: 0, junk: 0, called: 0, connected: 0, qualified: 0, meetings: 0, visits: 0, orders: 0, kw: 0, noKw: 0 });
  const bySource = new Map<AdSource, AdFunnel & { speed: number[] }>(AD_SOURCES.map((s) => [s, { ...zero(), speed: [] }]));
  const byAd = new Map<string, AdRow>();
  const daily = new Map<string, { date: string; Meta: number; Google: number; Website: number }>();
  for (let i = 29; i >= 0; i--) {
    const d = addDays(today, -i);
    daily.set(d, { date: d, Meta: 0, Google: 0, Website: 0 });
  }
  const uncalled: AdsReport["uncalled"] = [];
  const facts: AdLeadRow[] = [];
  for (const l of byMobile.values()) {
    const cl = calls.get(l.mobile), fv = visits.get(l.mobile);
    const x: AdLeadRow = {
      date: l.date, source: l.source, ad: l.ad, by: cl?.by || l.owner, junk: l.junk || !!cl?.wrong, called: cl?.called ?? null, connected: !!cl?.connected, qualified: !!cl?.qualified,
      meeting: !!(cl?.meeting || fv?.visit), meetingDate: cl?.meetingDate ?? null, fvEntry: !!fv?.entry, visit: !!fv?.visit, noResult: fv?.noResult ?? null, consultant: fv?.by ?? "",
      order: !!fv?.order, kw: fv?.order ? fv.kw : 0,
      ...leadDetail(l, cl, fv),
    };
    facts.push(x);
    const d = daily.get(l.date);
    if (d) d[l.source]++;
    if (inPick(x, { bucket: "uncalled" }, today)) uncalled.push({ date: l.date, name: l.name, source: l.source, ad: l.ad, days: daysBetween(l.date, today) });
    if (l.date.slice(0, 7) !== month) continue;
    const s = bySource.get(l.source)!;
    addFact(s, x);
    if (cl?.called) s.speed.push(Math.max(0, daysBetween(l.date, cl.called)));
    const key = l.source + "|" + l.ad;
    if (!byAd.has(key)) byAd.set(key, { ...zero(), source: l.source, ad: l.ad, spend: 0, costPerMeeting: null });
    addFact(byAd.get(key)!, x);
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
    check,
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

const zeroFunnel = (): AdFunnel => ({ leads: 0, junk: 0, called: 0, connected: 0, qualified: 0, meetings: 0, visits: 0, orders: 0, kw: 0, noKw: 0 });
function addFact(f: AdFunnel, x: AdLeadFact) {
  for (const k of ["leads", "junk", "called", "connected", "qualified", "meetings", "visits", "orders", "noKw"] as const) if (IS[k](x)) f[k]++;
  if (x.order) f.kw += x.kw;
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
