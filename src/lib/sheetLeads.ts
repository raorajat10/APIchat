import { q } from "@/db";
import { normalizeWaId } from "./messaging";
import { readTabs } from "./sheets";
import { WEBSITE_SHEET_NAME, sheetErrorHint } from "./teamSheets";

// Leads from the telecallers' Google Sheets (one spreadsheet per telecaller,
// tabs "Meri Calling", "Website Leads", "DNC"). The sheets have no "qualified"
// column: whether solar can go on the customer's house is read from the
// other columns (qualify() below). The sheets are only read, never written.

export type SheetRow = {
  mobile: string;
  name: string;
  area: string;
  status: string; // Lead Status (Hot / Warm / Cold / Not interested / DNC / Meeting fixed ...)
  outcome: string; // Call Outcome (Connected / Not answered / Wrong number ...)
  remarks: string;
  own: string; // Q1: Ghar/dukaan apni hai?
  roof: string; // Q4: Chhat/jagah khaali, chhaya nahi?
  whatsapp: string; // WhatsApp OK? (customer ne haan kaha)
  date: string; // dd/mm/yyyy: assigned / received
  website: boolean; // filled our website or Meta ad form
};

export type Verdict = { qualified: boolean; interested: boolean; wrongNumber: boolean; why: string };

const has = (s: string, re: RegExp) => re.test(s.toLowerCase());

// Can solar go on this house, and is the lead worth a WhatsApp poster?
//   never : DNC, wrong number, not interested, already installed, rented /
//           no roof / apartment, customer said no to WhatsApp, meeting already
//           fixed (the team is on it).
//   yes   : own house (Q1 or the ad form's "Apna ghar: Haan"), or a telecaller
//           kept it alive (Hot / Warm / Cold), or the customer filled our
//           website / Meta ad form.
//   else  : cold data nobody has talked to yet (e.g. the JGP consumer lists): no.
export function qualify(r: SheetRow, dnc: Set<string>): Verdict {
  const no = (why: string, wrongNumber = false): Verdict => ({ qualified: false, interested: false, wrongNumber, why });
  const st = r.status.toLowerCase().trim();
  const text = (r.remarks + " ").toLowerCase();
  if (dnc.has(normalizeWaId(r.mobile)) || st === "dnc") return no("DNC");
  if (has(r.outcome, /wrong/) || st === "wrong number") return no("Wrong number", true);
  if (st.includes("not interested") || /(^|\W)ni:/.test(text)) return no("Not interested");
  if (st.includes("already installed") || /already install|pehle se (laga|lag)/.test(text)) return no("Already installed");
  if (st.includes("meeting fixed") || st.includes("visit fixed")) return no("Meeting fixed");
  if (has(r.own, /kiray|rent|nahi|no\b/) || /apna ghar: ?nahi|kiraye|kiraaye|rent par|roof (nhi|nahi)|chhat (nhi|nahi)|apartment|flat me/.test(text)) return no("Ghar apna nahi / chhat nahi");
  if (has(r.roof, /^\s*(nahi|no)\b/)) return no("Chhat khaali nahi");
  if (has(r.whatsapp, /^\s*(nahi|no)\b/)) return no("WhatsApp ke liye mana kiya");
  const interested = st === "hot" || st === "warm";
  if (has(r.own, /apni|own|haan|yes/) || /apna ghar: ?haan/.test(text)) return { qualified: true, interested, wrongNumber: false, why: "Apna ghar" };
  if (interested || st === "cold") return { qualified: true, interested, wrongNumber: false, why: r.status };
  if (r.website) return { qualified: true, interested, wrongNumber: false, why: "Website / ad form" };
  return no("Abhi baat nahi hui");
}

// Header row = the first of the top 15 rows with a "Mobile" cell. Columns are
// found by name, so the telecallers can move columns around.
function table(rows: string[][]): { col: (re: RegExp) => number; data: string[][] } | null {
  const h = rows.slice(0, 15).findIndex((r) => r.some((c) => /^\s*mobile/i.test(c)));
  if (h < 0) return null;
  const head = rows[h].map((c) => c.trim());
  return { col: (re) => head.findIndex((c) => re.test(c)), data: rows.slice(h + 1) };
}
const cell = (r: string[], i: number) => (i >= 0 ? (r[i] ?? "").trim() : "");

export function parseCalling(rows: string[][]): SheetRow[] {
  const t = table(rows);
  if (!t) return [];
  const c = {
    mobile: t.col(/^mobile/i), name: t.col(/name/i), area: t.col(/area|pincode/i), status: t.col(/lead status/i), outcome: t.col(/call outcome/i),
    remarks: t.col(/remark/i), own: t.col(/^q1/i), roof: t.col(/^q4/i), whatsapp: t.col(/whatsapp/i), date: t.col(/assigned date|aaj ki list/i), id: t.col(/lead id/i),
  };
  return t.data
    .filter((r) => cell(r, c.mobile))
    .map((r) => {
      const remarks = cell(r, c.remarks);
      return {
        mobile: cell(r, c.mobile), name: cell(r, c.name), area: cell(r, c.area).replace(/\s*\((meta ad|website)\)\s*$/i, ""), status: cell(r, c.status), outcome: cell(r, c.outcome),
        remarks, own: cell(r, c.own), roof: cell(r, c.roof), whatsapp: cell(r, c.whatsapp), date: cell(r, c.date),
        website: /^(meta|web)/i.test(cell(r, c.id)) || /\[ad |website/i.test(remarks),
      };
    });
}

export function parseWebsite(rows: string[][]): SheetRow[] {
  const t = table(rows);
  if (!t) return [];
  const c = {
    mobile: t.col(/^mobile/i), name: t.col(/name/i), area: t.col(/city|area/i), date: t.col(/received|date/i), msg: t.col(/message/i),
    // Only in the main "Sarvatra – Website Leads" sheet: "Status" (Galat number / Duplicate ...) and "Remarks".
    status: t.col(/^status/i), remarks: t.col(/^remark/i),
  };
  return t.data
    .filter((r) => cell(r, c.mobile) && !/test/i.test(cell(r, c.name)) && !/duplicate/i.test(cell(r, c.status)))
    .map((r) => ({
      mobile: cell(r, c.mobile), name: cell(r, c.name), area: cell(r, c.area), status: "", outcome: /galat|wrong/i.test(cell(r, c.status)) ? "Wrong number" : "",
      remarks: [cell(r, c.msg), cell(r, c.remarks)].filter(Boolean).join(" · "),
      own: "", roof: "", whatsapp: "", date: cell(r, c.date).slice(0, 10), website: true,
    }));
}

export function parseDnc(rows: string[][]): Set<string> {
  const t = table(rows);
  if (!t) return new Set();
  const m = t.col(/^mobile/i);
  return new Set(t.data.map((r) => normalizeWaId(cell(r, m))).filter((w) => w.length >= 11));
}

// "08/12/2026" (or "08/12/2026 21:50") → "2026-12-08"; anything else → null.
export function sheetDate(s: string): string | null {
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export type SheetSource = { name: string; id: string };
export type SyncResult = { sheet: string; ok: boolean; error?: string; rows: number; qualified: number; interested: number; excluded: number };

const failed = (sheet: string, error: string): SyncResult => ({ sheet, ok: false, error, rows: 0, qualified: 0, interested: 0, excluded: 0 });
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

// Numbers seen in the telecallers' sheets during one sync, and their DNC tabs.
export type Seen = { numbers: Set<string>; dnc: Set<string> };

// Reads every sheet and updates the leads. Calling rows win over the website
// tab for the same number (they hold the telecaller's verdict). A wrong number
// becomes stage "Wrong number"; nothing else here touches a lead's stage, and
// an opted-out lead stays opted out.
// Then the main "Sarvatra – Website Leads" sheet (websiteSheet): its leads that
// are in no telecaller sheet are judged as website leads (see importWebsiteSheet).
// A sheet that cannot be read (not shared, wrong link) gives an error row with
// a plain hint and the other sheets still sync; this never throws.
export async function syncSheets(sources: SheetSource[], websiteSheet = ""): Promise<SyncResult[]> {
  const results: SyncResult[] = [];
  const seen: Seen = { numbers: new Set(), dnc: new Set() };
  for (const s of sources) {
    try {
      const res = await readTabs(s.id, ["Meri Calling", "Website Leads", "DNC"]);
      results.push(res.ok ? await importSheetTabs(res.tabs, s.name, seen) : failed(s.name, sheetErrorHint(`${s.name} ki sheet`, res.error)));
    } catch (e) {
      results.push(failed(s.name, `${s.name} ki sheet: ${errText(e)}`));
    }
  }
  if (websiteSheet) {
    try {
      const res = await readTabs(websiteSheet, [WEBSITE_SHEET_NAME]);
      results.push(res.ok ? await importWebsiteSheet(res.tabs[WEBSITE_SHEET_NAME] ?? [], seen) : failed(WEBSITE_SHEET_NAME, sheetErrorHint("Website Leads (main) sheet", res.error)));
    } catch (e) {
      results.push(failed(WEBSITE_SHEET_NAME, `Website Leads (main) sheet: ${errText(e)}`));
    }
  }
  return results;
}

// The main "Website Leads" sheet (Google ad / website form), already read.
// A number that is in any telecaller sheet is skipped: the telecaller's verdict
// (DNC, wrong number, not interested, meeting fixed ...) always wins. The rest
// go through qualify() as website leads, with every telecaller's DNC tab, and
// never overwrite a lead a telecaller sheet brought in earlier.
export async function importWebsiteSheet(rows: string[][], seen: Seen): Promise<SyncResult> {
  const byNumber = new Map<string, SheetRow>();
  for (const r of parseWebsite(rows)) {
    const wa = normalizeWaId(r.mobile);
    if (!seen.numbers.has(wa) && !byNumber.has(wa)) byNumber.set(wa, r);
  }
  return save(byNumber, seen.dnc, WEBSITE_SHEET_NAME, true);
}

// One telecaller's tabs, already read: parse, judge, save.
export async function importSheetTabs(tabs: Record<string, string[][]>, telecaller: string, seen?: Seen): Promise<SyncResult> {
  const t = (name: string) => tabs[name] ?? [];
  const dnc = parseDnc(t("DNC"));
  for (const wa of dnc) seen?.dnc.add(wa);
  const byNumber = new Map<string, SheetRow>();
  for (const r of parseWebsite(t("Website Leads"))) byNumber.set(normalizeWaId(r.mobile), r);
  for (const r of parseCalling(t("Meri Calling"))) {
    const wa = normalizeWaId(r.mobile);
    const web = byNumber.get(wa);
    byNumber.set(wa, web ? { ...r, website: true, date: r.date || web.date, area: r.area || web.area } : r);
  }
  for (const wa of byNumber.keys()) seen?.numbers.add(wa);
  return save(byNumber, dnc, telecaller, false);
}

async function save(byNumber: Map<string, SheetRow>, dnc: Set<string>, telecaller: string, keepOthers: boolean): Promise<SyncResult> {
  const rows: [string, string, string, string, boolean, boolean, boolean, string | null][] = [];
  let qualified = 0, interested = 0;
  for (const [wa, r] of byNumber) {
    if (wa.length < 11 || wa.length > 15) continue;
    const v = qualify(r, dnc);
    if (v.qualified) qualified++;
    if (v.interested) interested++;
    rows.push([wa, r.name.slice(0, 80), r.area.slice(0, 80), (r.status || v.why).slice(0, 40), v.qualified, v.interested, v.wrongNumber, sheetDate(r.date)]);
  }
  await upsert(rows, telecaller, keepOthers);
  return { sheet: telecaller, ok: true, rows: rows.length, qualified, interested, excluded: rows.length - qualified };
}

// keepOthers: update an existing lead only if no telecaller sheet owns it
// (telecaller empty or this same source).
async function upsert(rows: [string, string, string, string, boolean, boolean, boolean, string | null][], telecaller: string, keepOthers = false) {
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500);
    const col = <K extends number>(k: K) => chunk.map((r) => r[k]);
    await q(
      `INSERT INTO contacts (wa_id, name, area, source, stage, sheet_status, sheet_qualified, sheet_interested, lead_date, telecaller)
       SELECT w, n, a, 'Sheet: ' || $9, CASE WHEN wr THEN 'Wrong number' WHEN qu THEN 'Qualified' ELSE 'New' END, st, qu, it, d, $9
       FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::boolean[], $6::boolean[], $7::boolean[], $8::date[]) AS t(w, n, a, st, qu, it, wr, d)
       ON CONFLICT (wa_id) DO UPDATE SET
         name = CASE WHEN contacts.name = '' THEN EXCLUDED.name ELSE contacts.name END,
         area = CASE WHEN contacts.area = '' THEN EXCLUDED.area ELSE contacts.area END,
         sheet_status = EXCLUDED.sheet_status,
         sheet_qualified = EXCLUDED.sheet_qualified,
         sheet_interested = EXCLUDED.sheet_interested,
         lead_date = LEAST(contacts.lead_date, EXCLUDED.lead_date),
         telecaller = EXCLUDED.telecaller,
         stage = CASE WHEN EXCLUDED.stage = 'Wrong number' AND contacts.stage IN ('New', 'Qualified') THEN 'Wrong number'
                      WHEN EXCLUDED.sheet_qualified AND contacts.stage = 'New' THEN 'Qualified' ELSE contacts.stage END
       ${keepOthers ? "WHERE contacts.telecaller IN ('', $9)" : ""}`,
      [col(0), col(1), col(2), col(3), col(4), col(5), col(6), col(7), telecaller],
    );
  }
}
