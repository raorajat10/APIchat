import { one, q } from "@/db";
import { ELIGIBLE } from "./campaigns";
import { FAIL_CTES, markNoWhatsapp } from "./failRules";
import { logEvent } from "./messaging";
import { appUrl, getSetting, setSetting } from "./settings";
import { SheetSource, SyncResult, syncSheets } from "./sheetLeads";
import { TELECALLER_SHEETS, WEBSITE_LEADS_SHEET } from "./teamSheets";
import { sheetReaderConfigured } from "./sheets";

// The daily auto campaign, run by the app itself:
//   morning (09:30 IST): read the telecallers' sheets, pick up to `perDay`
//                        qualified leads, send them template A;
//   evening (19:00 IST): the same leads get template B (another poster).
// Each day takes the next pair of templates, so a lead picked again a week
// later sees new posters. The normal campaign rules still apply to every
// message (quiet hours, daily cap, weekly limit, opted out / wrong number).
//
// Who is picked, best first:
//   1. new qualified leads that were never sent a campaign (interested first);
//   2. retargeting: leads whose last delivered campaign was `retargetDays` ago
//      or more (`engagedRetargetDays` for a lead who wrote or pressed a button
//      in the last 30 days), oldest try first; a lead whose last try failed
//      comes after the others and waits as failRules.ts says (131026 twice =
//      60 days + "WhatsApp nahi", 131049 = 7 / 30 days, others 3 days).
// Never: a booked visit, quote sent, converted, paused ("अभी नहीं"), opted out,
// wrong number, or a sheet verdict of not qualified. A lead older than
// `oldLeadDays` is picked only if it is interested (Hot / Warm in the sheet,
// stage Interested / Hot here, or it engaged on WhatsApp).

export type AutoTemplate = { name: string; image: string };
export type AutoSettings = {
  enabled: boolean;
  perDay: number;
  morning: string; // "HH:MM" IST
  evening: string;
  retargetDays: number;
  engagedRetargetDays: number;
  oldLeadDays: number;
  language: string;
  sheets: SheetSource[];
  templates: AutoTemplate[]; // in pairs: [0,1] day 1, [2,3] day 2, ...
  // Written only by /api/rcs: RCS is on in "evening" mode with "shaam ka
  // WhatsApp band" ticked. Then the evening run sends no WhatsApp (RCS only).
  // Missing / false = the evening WhatsApp goes exactly as before.
  rcsEveningOnly?: boolean;
};

export const DEFAULT_AUTO: AutoSettings = {
  enabled: false,
  perDay: 100,
  morning: "09:30",
  evening: "19:00",
  retargetDays: 7,
  engagedRetargetDays: 3,
  oldLeadDays: 30,
  language: "hi",
  sheets: TELECALLER_SHEETS,
  // Image empty = the poster file in /public with the same theme.
  templates: [
    { name: "sarvatra_zero_paisa_solar", image: "/wa_poster_zero_investment.jpg" },
    { name: "sarvatra_bill_bachat", image: "/wa_poster_bill_bachat.jpg" },
    { name: "sarvatra_subsidy_mauka", image: "/wa_poster_subsidy_deadline.jpg" },
    { name: "sarvatra_padosi", image: "/wa_poster_padosi.jpg" },
    { name: "sarvatra_bharosa_1500", image: "/wa_poster_trust_1500.jpg" },
    { name: "sarvatra_visit_kya_hoga", image: "/wa_poster_visit_kya_hoga.jpg" },
    { name: "sarvatra_ek_contact", image: "/wa_poster_one_contact.jpg" },
    { name: "sarvatra_visit_zero_investment", image: "/wa_header_zero_investment.jpg" },
  ],
};

// The shared telecaller list (teamSheets.ts) is always included, so a
// telecaller added there is read even when /auto has its own saved list;
// /auto can add more sheets on top.
export async function getAutoSettings(): Promise<AutoSettings> {
  const saved = await getSetting<Partial<AutoSettings>>("auto_campaign", {});
  const own = saved.sheets ?? [];
  const sheets = [...TELECALLER_SHEETS.filter((t) => !own.some((s) => s.id === t.id)), ...own];
  return { ...DEFAULT_AUTO, ...saved, sheets, templates: saved.templates?.length ? saved.templates : DEFAULT_AUTO.templates };
}

// The main "Sarvatra – Website Leads" sheet: the one the Director dashboard's
// ads section reads (settings `director`.adsSheet), so it is set in one place.
export async function websiteLeadsSheet(): Promise<string> {
  const d = await getSetting<{ adsSheet?: string }>("director", {});
  return d.adsSheet ?? WEBSITE_LEADS_SHEET;
}

export type SheetSyncLog = { at: string; results: SyncResult[] };

// Reads all sheets (telecallers + main Website Leads) and keeps the outcome in
// settings `auto_sheet_sync` for /auto. Never throws: a sheet that is not
// shared shows up as an error there and the campaign goes on with the leads
// already in the app.
export async function syncAllSheets(s: AutoSettings): Promise<SyncResult[]> {
  let results: SyncResult[];
  try {
    results = await syncSheets(s.sheets, await websiteLeadsSheet());
  } catch (e) {
    results = [{ sheet: "Sheets", ok: false, error: (e instanceof Error ? e.message : String(e)).slice(0, 300), rows: 0, qualified: 0, interested: 0, excluded: 0 }];
  }
  await setSetting("auto_sheet_sync", { at: new Date().toISOString(), results } satisfies SheetSyncLog).catch(() => null);
  return results;
}

const imageUrl = (img: string) => (img.startsWith("/") ? appUrl() + img : img);
const IST = 19800000;
const istDay = (now: Date) => new Date(now.getTime() + IST).toISOString().slice(0, 10);
const istMinutes = (now: Date) => {
  const d = new Date(now.getTime() + IST);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
};
const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + (m || 0);
};

// The pair of templates for a day: day 0 → [0,1], day 1 → [2,3], ...
export function pairFor(day: string, templates: AutoTemplate[], offset = 0): [AutoTemplate, AutoTemplate] {
  const pairs = Math.max(1, Math.floor(templates.length / 2));
  const n = (Math.floor(Date.parse(day + "T00:00:00Z") / 86400000) + offset) % pairs;
  return [templates[2 * n], templates[2 * n + 1] ?? templates[2 * n]];
}

// The pair today's leads have seen least (retargeted leads get new posters);
// on a tie, the day's turn in the rotation.
async function freshPair(day: string, templates: AutoTemplate[], ids: number[]): Promise<[AutoTemplate, AutoTemplate]> {
  const seen = new Map<string, number>();
  if (ids.length) {
    const rows = await q<{ name: string; n: number }>(
      `SELECT ca.template_name AS name, count(DISTINCT m.contact_id)::int AS n FROM messages m JOIN campaigns ca ON ca.id = m.campaign_id
       WHERE m.contact_id = ANY($1::int[]) AND m.direction = 'out' GROUP BY 1`,
      [ids],
    );
    for (const r of rows) seen.set(r.name, r.n);
  }
  const pairs = Math.max(1, Math.floor(templates.length / 2));
  let best = pairFor(day, templates);
  let bestScore = Infinity;
  for (let k = 0; k < pairs; k++) {
    const p = pairFor(day, templates, k);
    const score = (seen.get(p[0].name) ?? 0) + (seen.get(p[1].name) ?? 0);
    if (score < bestScore) [best, bestScore] = [p, score];
  }
  return best;
}

// A lead "engaged" if it wrote or pressed a button in the last 30 days.
export const ENGAGED = `EXISTS (SELECT 1 FROM messages mi WHERE mi.contact_id = c.id AND mi.direction = 'in' AND mi.created_at > now() - interval '30 days')`;

// What a morning run picks and why. fresh = never tried; retarget = tried
// before (retry = of those, the last try failed); held = would be picked but
// a recent failure holds it back (failRules.ts), by reason.
export type AutoPlanStats = { fresh: number; retarget: number; retry: number; held: { undeliverable: number; ecosystem: number; retry: number } };
export type AutoPlan = { ids: number[]; stats: AutoPlanStats };

// Leads for today's morning run, best first (see the top of this file).
// A failed campaign message counts as a try: the lead waits as failRules.ts
// says, and leads never tried always come before leads that were.
export async function planLeads(s: AutoSettings, limit = s.perDay): Promise<AutoPlan> {
  const rows = await q<{ id: number; tried: boolean; failed_last: boolean; held: string | null }>(
    `WITH ${FAIL_CTES}
     SELECT c.id, fb.contact_id IS NOT NULL AS tried,
       COALESCE(fb.fail_at > COALESCE(fb.ok_at, '-infinity'::timestamptz), FALSE) AS failed_last,
       CASE WHEN fb.blocked_until > now() THEN fb.block_kind END AS held
     FROM contacts c LEFT JOIN fb ON fb.contact_id = c.id
     CROSS JOIN LATERAL (SELECT ${ENGAGED} AS engaged) e
     WHERE ${ELIGIBLE}
       AND (c.sheet_qualified OR (c.sheet_status = '' AND c.stage IN ('Qualified', 'Interested', 'Hot')))
       AND c.stage NOT IN ('Visit booked', 'Quote sent', 'Converted', 'Not now')
       AND NOT EXISTS (SELECT 1 FROM visits v WHERE v.contact_id = c.id AND v.status IN ('booked', 'confirmed') AND v.visit_date >= (now() AT TIME ZONE 'Asia/Kolkata')::date)
       AND (fb.ok_at IS NULL OR fb.ok_at < now() - (CASE WHEN e.engaged THEN $1 ELSE $2 END || ' days')::interval)
       AND (COALESCE(c.lead_date, c.created_at::date) >= (now() AT TIME ZONE 'Asia/Kolkata')::date - $3::int
            OR c.sheet_interested OR c.stage IN ('Interested', 'Hot') OR e.engaged)
     ORDER BY (fb.contact_id IS NULL) DESC, e.engaged DESC, (c.sheet_interested OR c.stage IN ('Interested', 'Hot')) DESC,
       COALESCE(fb.fail_at > COALESCE(fb.ok_at, '-infinity'::timestamptz), FALSE) ASC,
       GREATEST(fb.ok_at, fb.fail_at) ASC NULLS FIRST, COALESCE(c.lead_date, c.created_at::date) DESC, c.id`,
    [String(s.engagedRetargetDays), String(s.retargetDays), s.oldLeadDays],
  );
  const stats: AutoPlanStats = { fresh: 0, retarget: 0, retry: 0, held: { undeliverable: 0, ecosystem: 0, retry: 0 } };
  const ids: number[] = [];
  for (const r of rows) {
    if (r.held) {
      stats.held[r.held as keyof AutoPlanStats["held"]]++;
      continue;
    }
    if (ids.length >= Math.max(0, limit)) continue;
    ids.push(r.id);
    if (!r.tried) stats.fresh++;
    else {
      stats.retarget++;
      if (r.failed_last) stats.retry++;
    }
  }
  return { ids, stats };
}

export async function pickLeads(s: AutoSettings, limit = s.perDay): Promise<number[]> {
  return (await planLeads(s, limit)).ids;
}

async function makeCampaign(name: string, t: AutoTemplate, language: string, ids: number[], whatsappOff = false): Promise<number> {
  if (whatsappOff) return makeRcsOnlyCampaign(name, t, language, ids);
  const c = await one<{ id: number }>(
    "INSERT INTO campaigns (name, template_name, template_language, header_image_url, status) VALUES ($1, $2, $3, $4, 'running') RETURNING id",
    [name, t.name, language, imageUrl(t.image)],
  );
  await q("INSERT INTO campaign_recipients (campaign_id, contact_id) SELECT $1, unnest($2::int[]) ON CONFLICT DO NOTHING", [c!.id, ids]);
  return c!.id;
}

// Evening WhatsApp switched off for RCS: the campaign is created already
// 'done' and every lead 'skipped' with EVENING_OFF, so campaignTick never
// sends it; the RCS tick picks these rows up.
async function makeRcsOnlyCampaign(name: string, t: AutoTemplate, language: string, ids: number[]): Promise<number> {
  const { EVENING_OFF } = await import("./rcs");
  const c = await one<{ id: number }>(
    "INSERT INTO campaigns (name, template_name, template_language, header_image_url, status) VALUES ($1, $2, $3, $4, 'done') RETURNING id",
    [name + " (sirf RCS)", t.name, language, imageUrl(t.image)],
  );
  await q("INSERT INTO campaign_recipients (campaign_id, contact_id, status, error) SELECT $1, unnest($2::int[]), 'skipped', $3 ON CONFLICT DO NOTHING", [c!.id, ids, EVENING_OFF]);
  return c!.id;
}

export type AutoTickResult = { ran?: "morning" | "evening"; picked?: number; note?: string; sync?: SyncResult[]; stats?: AutoPlanStats };

// Called often (every app tick); does something at most twice a day. The
// auto_runs row (day, slot) is claimed first, so two servers never both run.
export async function autoTick(now: Date = new Date(), opts: { sync?: boolean } = {}): Promise<AutoTickResult> {
  const s = await getAutoSettings();
  if (!s.enabled) return { note: "off" };
  const day = istDay(now);
  const t = istMinutes(now);
  const morningEnd = minutes(s.evening) - 60; // a late morning run must leave a gap before the evening
  const label = new Date(day + "T00:00:00Z").toLocaleDateString("en-IN", { day: "2-digit", month: "short", timeZone: "UTC" });

  if (t >= minutes(s.morning) && t < morningEnd) {
    const claimed = await one("INSERT INTO auto_runs (day, slot) VALUES ($1, 'morning') ON CONFLICT DO NOTHING RETURNING day", [day]);
    if (!claimed) return {};
    let sync: SyncResult[] | undefined;
    if (opts.sync !== false && sheetReaderConfigured()) sync = await syncAllSheets(s);
    await markNoWhatsapp().catch((e) => console.error("no-whatsapp mark failed", e));
    const { ids, stats } = await planLeads(s);
    const [a] = await freshPair(day, s.templates, ids);
    const note = sync?.filter((r) => !r.ok).map((r) => `${r.sheet}: ${r.error}`).join("; ") ?? (sheetReaderConfigured() ? "" : "Sheet nahi padhi (service account set nahi)");
    const cid = ids.length ? await makeCampaign(`Auto ${label} subah · ${a.name}`, a, s.language, ids) : null;
    await q("UPDATE auto_runs SET campaign_id = $3, contact_ids = $4, note = $5, stats = $6::jsonb WHERE day = $1 AND slot = $2", [day, "morning", cid, ids, ids.length ? note : "Koi qualified lead nahi mila. " + note, JSON.stringify(stats)]);
    await logEvent(null, "auto_campaign", { day, slot: "morning", picked: ids.length, template: a.name, ...stats });
    return { ran: "morning", picked: ids.length, note, sync, stats };
  }

  // Not after 20:30: the quiet hours start at 21:00, and a run left for the
  // next morning would land on top of that day's own morning run.
  if (t >= minutes(s.evening) && t < 20 * 60 + 30) {
    const am = await one<{ contact_ids: number[] }>("SELECT contact_ids FROM auto_runs WHERE day = $1 AND slot = 'morning'", [day]);
    if (!am?.contact_ids?.length) return {};
    const claimed = await one("INSERT INTO auto_runs (day, slot) VALUES ($1, 'evening') ON CONFLICT DO NOTHING RETURNING day", [day]);
    if (!claimed) return {};
    // The morning's leads, minus anyone who booked or said "अभी नहीं" since.
    const rows = await q<{ id: number }>(
      `SELECT c.id FROM contacts c WHERE c.id = ANY($1::int[]) AND ${ELIGIBLE}
         AND c.stage NOT IN ('Visit booked', 'Quote sent', 'Converted', 'Not now')
         AND NOT EXISTS (SELECT 1 FROM visits v WHERE v.contact_id = c.id AND v.status IN ('booked', 'confirmed') AND v.visit_date >= (now() AT TIME ZONE 'Asia/Kolkata')::date)`,
      [am.contact_ids],
    );
    const ids = rows.map((r) => r.id);
    // The partner of the morning's template.
    const amTemplate = (await one<{ name: string }>("SELECT c.template_name AS name FROM auto_runs r JOIN campaigns c ON c.id = r.campaign_id WHERE r.day = $1 AND r.slot = 'morning'", [day]))?.name;
    const i = s.templates.findIndex((t) => t.name === amTemplate);
    const b = s.templates[i >= 0 ? (i % 2 === 0 ? i + 1 : i - 1) : 1] ?? s.templates[0];
    const cid = ids.length ? await makeCampaign(`Auto ${label} shaam · ${b.name}`, b, s.language, ids, s.rcsEveningOnly === true) : null;
    await q("UPDATE auto_runs SET campaign_id = $3, contact_ids = $4, note = $5 WHERE day = $1 AND slot = $2", [day, "evening", cid, ids, ids.length ? "" : "Subah ke sab leads ne book / mana kar diya"]);
    await logEvent(null, "auto_campaign", { day, slot: "evening", picked: ids.length, template: b.name });
    return { ran: "evening", picked: ids.length };
  }
  return {};
}
