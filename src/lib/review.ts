// "TL Review" and "Telecaller Review" on /director (spec claude/director-review-screens-spec.md v3, 19 Dec 2026).
// PURE (no server imports): the page uses the same filters to count and to list, so a
// number and the list behind it can never disagree. READ-ONLY: nothing is written to a sheet.
//
// Field Visits (Tushar-TL_SalesSheet), header row "Visit Date ...":
//   meeting fix  = every row whose Visit Date is in the range
//   meeting hui  = Result Order / Quotation given / Thinking / Not interested
//   hui par close nahi = Quotation given / Thinking / Not interested
//   no-show = "No-show", result khaali = blank. Close % = Order / meeting hui.
// The reason for "close nahi" is never a column: it is guessed from the words of
// Next Step + Remarks (REASON_GROUPS). No-show / blank never enter the reason %.

import { leadMobile, orderDate, orderKw } from "./ads";

// "12/12/2026" → "2026-12-12" (same rule as sheetLeads.sheetDate; copied so this file stays client-safe)
function sheetDate(s: string): string | null {
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

// ---------- small helpers ----------
const IST = 19800000;
const addDays = (iso: string, n: number) => new Date(Date.parse(iso + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);
const num = (s: string) => {
  const n = Number(String(s ?? "").replace(/rs\.?|₹|,|\s/gi, ""));
  return Number.isFinite(n) ? n : 0;
};
const day = (s: string) => sheetDate(s ?? "") ?? (/^\d{4}-\d{2}-\d{2}/.test(s ?? "") ? s.slice(0, 10) : null);
const yes = (s: string) => /^(true|yes|haan|done|✓|✔)/i.test((s ?? "").trim());
export const pctOf = (a: number, b: number): number | null => (b ? Math.round((a / b) * 100) : null);

function table(rows: string[][], mark: RegExp) {
  const h = rows.slice(0, 15).findIndex((r) => r.some((c) => mark.test((c ?? "").trim())));
  if (h < 0) return null;
  const head = rows[h].map((c) => (c ?? "").trim());
  const col = (re: RegExp) => head.findIndex((c) => re.test(c));
  return { col, start: h + 1, data: rows.slice(h + 1), get: (r: string[], i: number) => (i >= 0 ? (r[i] ?? "").trim() : "") };
}

// ---------- date range ----------
export type Range = { from: string; to: string };
export const ISO = /^\d{4}-\d{2}-\d{2}$/;
export function reviewRanges(today: string) {
  const dow = new Date(today + "T00:00:00Z").getUTCDay();
  return {
    today: { from: today, to: today },
    yesterday: { from: addDays(today, -1), to: addDays(today, -1) },
    week: { from: addDays(today, -((dow + 6) % 7)), to: today }, // Monday → today
    month: { from: today.slice(0, 8) + "01", to: today },
  };
}
export const inRange = (d: string | null, r: Range) => !!d && d >= r.from && d <= r.to;
export const nowIst = () => new Date(Date.now() + IST).toISOString().slice(0, 10);

// ---------- source ----------
export const SOURCES = ["Meta", "Google/Website", "WhatsApp", "Cold calling", "Referral", "Retail store", "Relative", "Dealer", "Walk-in", "Inbound", "Other"] as const;
export type Source = (typeof SOURCES)[number];
export const AD_SOURCES: Source[] = ["Meta", "Google/Website", "WhatsApp"];

// Lead ID prefix first, then column H "Lead Source", then (calling sheet) the "[AD Meta/Google ...]" note.
export function sourceOf(leadId: string, leadSource = "", remarks = ""): Source {
  const id = (leadId ?? "").trim().toUpperCase();
  if (/^(META|FB)-/.test(id)) return "Meta";
  if (/^WEB-/.test(id)) return "Google/Website";
  if (/^WA-/.test(id)) return "WhatsApp";
  if (/^JGP-/.test(id)) return "Cold calling";
  if (/^RBH-/.test(id)) return "Retail store";
  if (/^REL-/.test(id)) return "Relative";
  if (/^REF-/.test(id)) return "Referral";
  const h = (leadSource ?? "").trim().toLowerCase();
  if (/referral/.test(h)) return "Referral";
  if (/dealer/.test(h)) return "Dealer";
  if (/walk.?in/.test(h)) return "Walk-in";
  if (/inbound/.test(h)) return "Inbound";
  if (/own contact|relative/.test(h)) return "Relative";
  const ad = (remarks ?? "").match(/\[AD (Meta|Google|Website|WhatsApp)/i)?.[1]?.toLowerCase();
  if (ad === "meta") return "Meta";
  if (ad === "google" || ad === "website") return "Google/Website";
  if (ad === "whatsapp") return "WhatsApp";
  if (/telecalling|cold/.test(h)) return "Cold calling";
  return "Other";
}

// ---------- reason groups (from the words of Next Step + Remarks) ----------
export const REASON_GROUPS: { group: string; words: string[] }[] = [
  { group: "Rate / price", words: ["rate", "price", "mehnga", "mahanga", "costly", "discount", "kam chahiye", "kam chaiye", "budget"] },
  { group: "Paisa / loan", words: ["financial", "finance", "loan", "emi", "paisa", "paise", "cash", "advance"] },
  { group: "Decision maker", words: ["father", "papa", "husband", "wife", "beta", "bhai", "family", "ghar wale", "decision", "puch kar", "pooch kar"] },
  { group: "Sochne ka time", words: ["soch", "think", "baad mein", "bad me", "later", "days later", "call me", "monday", "next week", "mahine"] },
  { group: "Doosri company", words: ["solar square", "solarsquare", "tata", "adani", "waaree", "loom", "doosri company", "dusri company", "already lag"] },
  { group: "Chhat / site / document", words: ["roof", "chhat", "area nahi", "area nhi", "shadow", "chhaya", "construction", "document", "meter"] },
  { group: "Product", words: ["dcr", "non dcr", "ndcr", "brand", "panel", "inverter", "extension", "extent"] },
  { group: "Hamari taraf baaki", words: ["re visit", "revisit", "quotation bhej", "quotation send", "question sand", "bhejna hai", "share karna"] },
];
export const UNCLEAR = "Saaf nahi";
export const DECISION = "Decision maker";

// Remarks carry lead info that is not a reason: "Telecaller: X", "Time: 11:00 AM",
// "Sheet ID: ...", and the "[AD Meta ad 19/12 15:56] Bill ... · Apna ghar ..." ad note.
export function reasonText(nextStep: string, remarks: string): string {
  const r = (remarks ?? "")
    .split(/\s*\|\s*/)
    .filter((s) => !/^\s*(telecaller|time|sheet id)\s*:/i.test(s) && !/^\s*\[ad\b/i.test(s))
    .join(" | ")
    .replace(/\[ad [^\]]*\]/gi, " ");
  return `${nextStep ?? ""} ${r}`.toLowerCase().replace(/\s+/g, " ").trim();
}

const esc = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const WORD_RE = REASON_GROUPS.map((g) => ({ group: g.group, re: new RegExp(`(^|[^a-z])(${g.words.map(esc).join("|")})`) }));

// Every group whose word appears (a word must start at a word boundary: "rate" not in "separate").
export function reasonGroups(nextStep: string, remarks: string): string[] {
  const t = reasonText(nextStep, remarks);
  const hit = WORD_RE.filter((g) => g.re.test(t)).map((g) => g.group);
  return hit.length ? hit : [UNCLEAR];
}

// ---------- Field Visits ----------
export type Bucket = "order" | "notClosed" | "noShow" | "blank" | "other";
export type FvRow = {
  row: number; // sheet row number
  date: string; by: string; leadId: string; customer: string; mobile: string; area: string; type: string; leadSource: string;
  result: string; kw: number; quote: number; advance: number; nextStep: string; followUp: string; fuDone: boolean; remarks: string; telecaller: string;
  source: Source; bucket: Bucket; groups: string[]; // groups only for "notClosed"
  orderOn: string | null; // Result Order: "Order date:" in Remarks, else the Visit Date
};
export const held = (r: FvRow) => r.bucket === "order" || r.bucket === "notClosed";

export function bucketOf(result: string): Bucket {
  const s = (result ?? "").trim().toLowerCase();
  if (!s) return "blank";
  if (/^order/.test(s)) return "order";
  if (/^(quotation|thinking|not interested)/.test(s)) return "notClosed";
  if (/no.?show/.test(s)) return "noShow";
  return "other";
}

// Dashboard rules for one Result (director.ts salesReport counts with these, dashFv lists with them).
export const isOrder = (result: string) => /order/i.test(result);
export const isVisit = (result: string) => !!result && !/no.?show|cancel/i.test(result);
export const isQuote = (result: string) => /quotation|thinking|order/i.test(result);

// The Field Visits rows behind a Dashboard number.
export type FvPick = "todayVisits" | "visits" | "quotes" | "orders";
export function dashFv(rows: FvRow[], key: FvPick, today: string): FvRow[] {
  const month = today.slice(0, 7);
  const inMonth = rows.filter((r) => r.customer && r.date.slice(0, 7) === month);
  switch (key) {
    case "todayVisits": return rows.filter((r) => r.customer && r.date === today);
    case "visits": return inMonth.filter((r) => isVisit(r.result));
    case "quotes": return inMonth.filter((r) => isQuote(r.result));
    case "orders": return rows.filter((r) => r.customer && r.orderOn?.slice(0, 7) === month);
  }
}

// kW: the "System Size (kW)" column only; empty = 0, shown as "kW khaali" (ads.orderKw).
export function parseFieldVisits(rows: string[][]): FvRow[] {
  const t = table(rows, /^visit date/i);
  if (!t) return [];
  const c = {
    date: t.col(/^visit date/i), by: t.col(/done by/i), id: t.col(/lead id/i), cust: t.col(/customer/i), mobile: t.col(/^mobile/i), area: t.col(/^area/i), type: t.col(/^type/i),
    src: t.col(/lead source/i), res: t.col(/^result/i), kw: t.col(/system size|^kw\b|\(kw\)/i), quote: t.col(/quote/i), adv: t.col(/advance/i), next: t.col(/next step/i),
    fu: t.col(/next follow/i), fuDone: t.col(/follow-up done/i), remarks: t.col(/^remarks?/i), tc: t.col(/^telecaller/i),
  };
  const out: FvRow[] = [];
  t.data.forEach((r, i) => {
    const customer = t.get(r, c.cust), leadId = t.get(r, c.id);
    if (!customer && !leadId) return; // empty row
    const visit = day(t.get(r, c.date));
    const orderOn = isOrder(t.get(r, c.res)) ? orderDate(t.get(r, c.remarks), visit) : null;
    if (!visit && !orderOn) return;
    const date = visit ?? ""; // "" = an order with only an order date: in no Visit Date range
    const result = t.get(r, c.res), nextStep = t.get(r, c.next), remarks = t.get(r, c.remarks);
    const bucket = bucketOf(result);
    out.push({
      row: t.start + i + 1, date, by: t.get(r, c.by), leadId, customer, mobile: t.get(r, c.mobile), area: t.get(r, c.area), type: t.get(r, c.type), leadSource: t.get(r, c.src),
      result, kw: orderKw(t.get(r, c.kw)), quote: num(t.get(r, c.quote)), advance: num(t.get(r, c.adv)), nextStep, followUp: day(t.get(r, c.fu)) ?? "", fuDone: yes(t.get(r, c.fuDone)),
      remarks, telecaller: t.get(r, c.tc), source: sourceOf(leadId, t.get(r, c.src)), bucket, groups: bucket === "notClosed" ? reasonGroups(nextStep, remarks) : [], orderOn,
    });
  });
  return out;
}

// ---------- TL Review: one filter language for counts AND lists ----------
// key: "fix" | "held" | "order" | "notClosed" | "noShow" | "blank" | "flag:<x>" | "src:<Source>:<fix|held|order>" | "group:<g>" | "by:<name>:<held|order|unclear>"
export const FLAGS = { blank: "Result khaali", noBy: "Done By khaali", noText: "Next Step + Remarks dono khaali", noFollowUp: "Visit ko 3+ din, Follow-up Done nahi" } as const;
export type FlagKey = keyof typeof FLAGS;

export function flagsOf(r: FvRow, today: string): FlagKey[] {
  const f: FlagKey[] = [];
  const past = r.date <= today;
  if (past && r.bucket === "blank") f.push("blank");
  if (past && !r.by) f.push("noBy");
  if (past && r.bucket !== "noShow" && !r.nextStep && !r.remarks.replace(/(telecaller|time|sheet id)\s*:[^|]*/gi, "").replace(/[|\s]/g, "")) f.push("noText");
  // open deals only (Quotation / Thinking): a "Not interested" or an order needs no follow-up
  if (r.bucket === "notClosed" && !/^not interested/i.test(r.result) && daysBetween(r.date, today) >= 3 && !r.fuDone) f.push("noFollowUp");
  return f;
}

export const byName = (r: FvRow) => r.by || "(khaali)";

export function tlFilter(rows: FvRow[], key: string, today: string): FvRow[] {
  const [k, a, b] = key.split(":");
  switch (k) {
    case "fix": return rows;
    case "held": return rows.filter(held);
    case "order": return rows.filter((r) => r.bucket === "order");
    case "notClosed": return rows.filter((r) => r.bucket === "notClosed");
    case "noShow": return rows.filter((r) => r.bucket === "noShow");
    case "blank": return rows.filter((r) => r.bucket === "blank");
    case "flag": return rows.filter((r) => flagsOf(r, today).includes(a as FlagKey));
    case "src": {
      const s = rows.filter((r) => r.source === a);
      return b === "held" ? s.filter(held) : b === "order" ? s.filter((r) => r.bucket === "order") : s;
    }
    case "group": return rows.filter((r) => r.bucket === "notClosed" && r.groups.includes(a));
    case "by": {
      const s = rows.filter((r) => byName(r) === a);
      return b === "order" ? s.filter((r) => r.bucket === "order") : b === "unclear" ? s.filter((r) => r.bucket === "notClosed" && r.groups.includes(UNCLEAR)) : s.filter(held);
    }
    case "tc": { // telecaller's field-visit rows (column Q)
      const s = rows.filter((r) => r.telecaller.toLowerCase() === (a ?? "").toLowerCase());
      if (b === "held") return s.filter(held);
      if (b === "order") return s.filter((r) => r.bucket === "order");
      if (b === "noShow") return s.filter((r) => r.bucket === "noShow");
      if (b === "decision") return s.filter((r) => r.bucket === "notClosed" && r.groups.includes(DECISION));
      return s;
    }
  }
  return [];
}

export type TlReview = {
  range: Range; rows: FvRow[]; // rows with Visit Date in range (the lists are made from these)
  fix: number; held: number; order: number; notClosed: number; noShow: number; blank: number; other: number; closePct: number | null; notClosedPct: number | null;
  flags: { key: FlagKey; label: string; n: number }[];
  sources: { source: Source; fix: number; held: number; order: number; closePct: number | null; kw: number; noKw: number; quote: number }[];
  groups: { group: string; n: number; pct: number | null }[];
  people: { name: string; held: number; order: number; orderPct: number | null; unclear: number }[];
  results: Record<string, number>; // "Not interested" 13 ...
};

export function tlReview(all: FvRow[], range: Range, today: string): TlReview {
  const rows = all.filter((r) => inRange(r.date, range));
  const f = (k: string) => tlFilter(rows, k, today);
  const n = (k: string) => f(k).length;
  const fix = rows.length, h = n("held"), order = n("order"), notClosed = n("notClosed");
  const sources = SOURCES.map((source) => {
    const s = f(`src:${source}`), sh = s.filter(held), so = sh.filter((r) => r.bucket === "order");
    return { source, fix: s.length, held: sh.length, order: so.length, closePct: pctOf(so.length, sh.length), kw: so.reduce((a, r) => a + r.kw, 0), noKw: so.filter((r) => !r.kw).length, quote: sh.reduce((a, r) => a + r.quote, 0) };
  }).filter((s) => s.fix || ["Meta", "Google/Website", "WhatsApp", "Cold calling", "Referral", "Retail store", "Relative"].includes(s.source));
  const groups = [...REASON_GROUPS.map((g) => g.group), UNCLEAR].map((group) => {
    const g = n(`group:${group}`);
    return { group, n: g, pct: pctOf(g, notClosed) };
  });
  const names = [...new Set(rows.map(byName))].sort((a, b) => (a === "(khaali)" ? 1 : b === "(khaali)" ? -1 : a.localeCompare(b)));
  const people = names.map((name) => {
    const hh = n(`by:${name}:held`), o = n(`by:${name}:order`);
    return { name, held: hh, order: o, orderPct: pctOf(o, hh), unclear: n(`by:${name}:unclear`) };
  });
  const results: Record<string, number> = {};
  for (const r of rows) if (r.bucket === "notClosed") results[r.result] = (results[r.result] ?? 0) + 1;
  return {
    range, rows, fix, held: h, order, notClosed, noShow: n("noShow"), blank: n("blank"), other: rows.filter((r) => r.bucket === "other").length,
    closePct: pctOf(order, h), notClosedPct: pctOf(notClosed, h),
    flags: (Object.keys(FLAGS) as FlagKey[]).map((key) => ({ key, label: FLAGS[key], n: n(`flag:${key}`) })),
    sources, groups, people, results,
  };
}

// The "close nahi" list: biggest quote first.
export const notClosedList = (rows: FvRow[]) => rows.filter((r) => r.bucket === "notClosed").sort((a, b) => b.quote - a.quote);

// ---------- Telecaller Review: "Meri Calling" ----------
export type CallRow = {
  row: number; callDate: string | null; leadId: string; customer: string; mobile: string; area: string; attempt: number; outcome: string; status: string;
  next: string | null; visitDate: string | null; remarks: string; fuDone: boolean; assigned: string | null; q: string[]; // Q1..Q5
  source: Source; ad: boolean; arrival: string | null; arrivalTime: string; // ad lead: "[AD Meta ad 19/12 15:56]"
  meeting: boolean; connected: boolean; closed: boolean;
  fixDate: string | null; // the day the customer said yes (fixDay); null = not a counted meeting
  by?: string; // telecaller, in lists that mix several sheets
};

// Owner's rule 27 Dec 2026: a meeting counts on the day the customer said yes, never on a
// re-call (No-show leads are called again and that overwrites Call Date). The dialer keeps the
// real day in Remarks "Meeting fix: dd/mm/yyyy"; without it the Call Date counts, but not
// when that call did not reach the customer.
export function fixDay(status: string, outcome: string, callDate: string | null, remarks: string): string | null {
  if (!/meeting fixed|visit fixed/i.test(status ?? "")) return null;
  const m = (remarks ?? "").match(/meeting\s*fix\s*:\s*(\d{1,2}\/\d{1,2}\/\d{4})/i);
  const noted = m ? sheetDate(m[1]) : null;
  if (noted) return noted;
  return /^\s*(not answered|busy|switched off|wrong number)/i.test(outcome ?? "") ? null : callDate;
}

// "[AD Meta ad 19/12 15:56]" → 2026-12-19 + "15:56" (year: the one that puts it on or before today)
export function adArrival(remarks: string, today: string): { date: string; time: string } | null {
  const m = (remarks ?? "").match(/\[AD [^\]]*?(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?(?:\s+(\d{1,2}:\d{2}))?[^\]]*\]/i);
  if (!m) return null;
  let y = m[3] ? Number(m[3].length === 2 ? "20" + m[3] : m[3]) : Number(today.slice(0, 4));
  const mk = (yy: number) => `${yy}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  if (!m[3] && mk(y) > today) y--;
  return { date: mk(y), time: m[4] ?? "" };
}

export function parseCalling(rows: string[][], today: string): CallRow[] {
  const t = table(rows, /^mobile/i);
  if (!t) return [];
  const c = {
    call: t.col(/^call date/i), id: t.col(/lead id/i), cust: t.col(/customer/i), mobile: t.col(/^mobile/i), area: t.col(/^area/i), attempt: t.col(/attempt/i), outcome: t.col(/call outcome/i),
    status: t.col(/lead status/i), next: t.col(/next follow/i), visit: t.col(/visit \/ meeting date|meeting date/i), remarks: t.col(/^remark/i), fuDone: t.col(/follow-up done/i),
    assigned: t.col(/assigned date|aaj ki list/i), q: [1, 2, 3, 4, 5].map((i) => t.col(new RegExp(`^q${i}\\b`, "i"))),
  };
  const out: CallRow[] = [];
  t.data.forEach((r, i) => {
    const mobile = t.get(r, c.mobile), leadId = t.get(r, c.id);
    if (!mobile && !leadId) return;
    const remarks = t.get(r, c.remarks), status = t.get(r, c.status);
    const source = sourceOf(leadId, "", remarks);
    const arr = adArrival(remarks, today);
    const ad = AD_SOURCES.includes(source);
    out.push({
      row: t.start + i + 1, callDate: day(t.get(r, c.call)), leadId, customer: t.get(r, c.cust), mobile, area: t.get(r, c.area), attempt: num(t.get(r, c.attempt)),
      outcome: t.get(r, c.outcome), status, next: day(t.get(r, c.next)), visitDate: day(t.get(r, c.visit)), remarks, fuDone: yes(t.get(r, c.fuDone)), assigned: day(t.get(r, c.assigned)),
      q: c.q.map((qi) => t.get(r, qi)), source, ad, arrival: ad ? arr?.date ?? day(t.get(r, c.assigned)) : null, arrivalTime: ad ? arr?.time ?? "" : "",
      meeting: /meeting fixed|visit fixed/i.test(status), connected: /^connected/i.test(t.get(r, c.outcome)), closed: /not interested|dnc|already installed|wrong/i.test(status) || /wrong number/i.test(t.get(r, c.outcome)),
      fixDate: fixDay(status, t.get(r, c.outcome), day(t.get(r, c.call)), remarks),
    });
  });
  // One customer once: the same mobile fixed in two rows counts on its first yes only.
  const first = new Map<string, CallRow>();
  for (const r of out) {
    const m = r.fixDate ? leadMobile(r.mobile) : "";
    if (!m) continue;
    const had = first.get(m);
    if (!had) first.set(m, r);
    else if (r.fixDate! < had.fixDate!) {
      had.fixDate = null;
      first.set(m, r);
    } else r.fixDate = null;
  }
  return out;
}

// Call Date has no time and is overwritten on every re-call ("usi row ko update karo"),
// so minutes to the first call cannot be measured: the speed is in days, and a row
// with Attempt > 1 only gives an upper bound (its own bucket).
export type SpeedKey = "sameDay" | "nextDay" | "later" | "recalled" | "noCall";
export const SPEED: Record<SpeedKey, string> = { sameDay: "Usi din call", nextDay: "Agle din", later: "2+ din baad", recalled: "Dobara call hui (pehli call ki date mit gayi)", noCall: "Abhi tak call nahi" };
export function speedOf(r: CallRow): SpeedKey {
  if (!r.callDate) return "noCall";
  if (r.attempt > 1) return "recalled";
  const d = r.arrival ? daysBetween(r.arrival, r.callDate) : 0;
  return d <= 0 ? "sameDay" : d === 1 ? "nextDay" : "later";
}

// Calls / connected count on the Call Date, meetings on the day the customer said yes (fixDay).
// key: "calls" | "connected" | "qualified" | "meetings" | "msrc:<Source>" | "qmiss:<1-5>" | "speed:<SpeedKey>" | "adNoCall" | "fuLate"
// Dashboard table: "adToday" | "adPending" | "fuDue"
export function tcFilter(rows: CallRow[], key: string, range: Range, today: string): CallRow[] {
  const [k, a] = key.split(":");
  const called = rows.filter((r) => inRange(r.callDate, range));
  const fixed = () => rows.filter((r) => inRange(r.fixDate, range));
  switch (k) {
    case "calls": return called;
    case "connected": return called.filter((r) => r.connected);
    case "qualified": return rows.filter((r) => inRange(r.fixDate, range) || (inRange(r.callDate, range) && /^(hot|warm)$/i.test(r.status)));
    case "meetings": return fixed();
    case "msrc": return fixed().filter((r) => meetingSource(r) === a);
    case "qmiss": return fixed().filter((r) => !r.q[Number(a) - 1]);
    case "adLeads": return rows.filter((r) => r.ad && inRange(r.arrival, range));
    case "speed": return rows.filter((r) => r.ad && inRange(r.arrival, range) && speedOf(r) === a);
    case "adNoCall": return rows.filter((r) => r.ad && !r.callDate && !r.closed && (r.arrival ?? "") <= today);
    case "fuLate": return rows.filter((r) => !!r.next && r.next < today && !r.fuDone && !r.closed && !r.meeting);
    case "adToday": return rows.filter((r) => dashAd(r) && r.assigned === today);
    case "adPending": return rows.filter((r) => dashAd(r) && !r.callDate && !/dnc|not interested/i.test(r.status));
    case "fuDue": return rows.filter((r) => !!r.next && r.next <= today && !r.fuDone && !/not interested|dnc|meeting fixed|visit fixed/i.test(r.status));
  }
  return [];
}

const dashAd = (r: CallRow) => /^(web|meta|gad|ad)-?/i.test(r.leadId) || /\[ad /i.test(r.remarks);

// Telecaller meeting sources (spec B2): ads split Meta / Google-Website / WhatsApp, rest as-is.
export const MEETING_SOURCES: Source[] = ["Meta", "Google/Website", "WhatsApp", "Cold calling", "Referral", "Relative", "Retail store", "Other"];
export const meetingSource = (r: CallRow): Source => (MEETING_SOURCES.includes(r.source) ? r.source : "Other");

// Working days in the range up to today (Sundays off) – for "target ke saamne".
export function workDays(range: Range, today: string): number {
  let n = 0;
  for (let d = range.from; d <= range.to && d <= today; d = addDays(d, 1)) if (new Date(d + "T00:00:00Z").getUTCDay() !== 0) n++;
  return n;
}

export type TcTarget = { dials: number; connected: number; meetings: number };
export type TcReview = {
  name: string; range: Range; calls: CallRow[]; fv: FvRow[]; // calls = this telecaller's whole sheet (lists filter it); fv = her Field Visits rows in range
  dials: number; connected: number; connectedPct: number | null; meetings: number; per100: number | null;
  days: number; target: { dials: number; meetings: number };
  sources: { source: Source; n: number; pct: number | null }[];
  quality: { fix: number; held: number; heldPct: number | null; noShow: number; noShowPct: number | null; order: number; orderPct: number | null; decision: number };
  qFilled: { q: number; filled: number; pct: number | null }[];
  speed: { key: SpeedKey; label: string; n: number }[]; adLeads: number;
  adNoCall: number; fuLate: number;
};

export function tcReview(name: string, calls: CallRow[], fvAll: FvRow[], range: Range, today: string, target: TcTarget): TcReview {
  const n = (k: string) => tcFilter(calls, k, range, today).length;
  const fv = fvAll.filter((r) => inRange(r.date, range) && r.telecaller.toLowerCase() === name.toLowerCase());
  const dials = n("calls"), connected = n("connected"), meetings = n("meetings");
  const days = workDays(range, today);
  const fn = (k: string) => tlFilter(fv, `tc:${name}:${k}`, today).length;
  const h = fn("held"), ns = fn("noShow"), o = fn("order");
  return {
    name, range, calls, fv, dials, connected, connectedPct: pctOf(connected, dials), meetings, per100: dials ? Math.round((meetings / dials) * 1000) / 10 : null,
    days, target: { dials: target.dials * days, meetings: target.meetings * days },
    sources: MEETING_SOURCES.map((source) => ({ source, n: n(`msrc:${source}`), pct: pctOf(n(`msrc:${source}`), meetings) })),
    quality: { fix: fv.length, held: h, heldPct: pctOf(h, fv.length), noShow: ns, noShowPct: pctOf(ns, fv.length), order: o, orderPct: pctOf(o, fv.length), decision: fn("decision") },
    qFilled: [1, 2, 3, 4, 5].map((q) => ({ q, filled: meetings - n(`qmiss:${q}`), pct: pctOf(meetings - n(`qmiss:${q}`), meetings) })),
    speed: (Object.keys(SPEED) as SpeedKey[]).map((key) => ({ key, label: SPEED[key], n: n(`speed:${key}`) })), adLeads: n("adLeads"),
    adNoCall: n("adNoCall"), fuLate: n("fuLate"),
  };
}
