import { one, q } from "@/db";
import { ApiError, route, str } from "@/lib/api";
import { AutoSettings, DEFAULT_AUTO, SheetSyncLog, getAutoSettings, planLeads, syncAllSheets } from "@/lib/autoCampaign";
import { markNoWhatsapp } from "@/lib/failRules";
import { getSetting, setSetting } from "@/lib/settings";
import { sheetReaderConfigured } from "@/lib/sheets";

// Daily auto campaign: settings, recent runs, and a sheet sync on demand.
export const GET = route(async () => {
  const settings = await getAutoSettings();
  const runs = await q(
    `SELECT r.day::text AS day, r.slot, r.note, r.stats, cardinality(r.contact_ids) AS picked, c.id AS campaign_id, c.template_name, c.status,
       (SELECT count(*)::int FROM campaign_recipients x WHERE x.campaign_id = c.id AND x.status IN ('sent', 'delivered', 'read')) AS sent
     FROM auto_runs r LEFT JOIN campaigns c ON c.id = r.campaign_id ORDER BY r.day DESC, r.slot DESC LIMIT 20`,
  );
  await markNoWhatsapp().catch(() => 0);
  const plan = await planLeads(settings, 100000);
  const noWhatsapp = (await one<{ n: number }>("SELECT count(*)::int AS n FROM contacts WHERE no_whatsapp_at IS NOT NULL"))?.n ?? 0;
  const counts = await q<{ telecaller: string; qualified: number; interested: number; total: number }>(
    `SELECT telecaller, count(*) FILTER (WHERE sheet_qualified)::int AS qualified, count(*) FILTER (WHERE sheet_interested)::int AS interested, count(*)::int AS total
     FROM contacts WHERE telecaller <> '' GROUP BY 1 ORDER BY 1`,
  );
  const lastSync = await getSetting<SheetSyncLog | null>("auto_sheet_sync", null);
  return { settings, runs, ready: plan.ids.length, plan: plan.stats, noWhatsapp, counts, lastSync, sheetReader: sheetReaderConfigured(), serviceAccount: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL ?? "" };
}, "admin");

const num = (v: unknown, lo: number, hi: number, d: number) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Math.round(Number(v)))) : d);
const hhmm = (v: unknown, d: string) => (typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v.trim()) ? v.trim() : d);

export const PUT = route(async ({ body }) => {
  const cur = await getAutoSettings();
  const sheets = Array.isArray(body.sheets)
    ? (body.sheets as Record<string, unknown>[]).map((s) => ({ name: str(s.name, 40), id: (str(s.id, 300).match(/[-\w]{25,}/) ?? [""])[0] })).filter((s) => s.id).slice(0, 20)
    : cur.sheets;
  const templates = Array.isArray(body.templates)
    ? (body.templates as Record<string, unknown>[]).map((t) => ({ name: str(t.name, 120).toLowerCase(), image: str(t.image, 500) })).filter((t) => t.name).slice(0, 20)
    : cur.templates;
  for (const t of templates) {
    if (!/^[a-z0-9_]+$/.test(t.name)) throw new ApiError(400, `Template ka naam galat hai: ${t.name}`);
    if (!/^(https:\/\/\S+|\/\S+)$/.test(t.image)) throw new ApiError(400, `${t.name}: poster ka link https:// ya /file.jpg hona chahiye.`);
  }
  if (templates.length < 2) throw new ApiError(400, "Kam se kam 2 template chahiye (subah + shaam).");
  const next: AutoSettings = {
    ...cur,
    enabled: "enabled" in body ? !!body.enabled : cur.enabled,
    perDay: num(body.perDay, 0, 250, cur.perDay),
    morning: hhmm(body.morning, cur.morning),
    evening: hhmm(body.evening, cur.evening),
    retargetDays: num(body.retargetDays, 3, 90, cur.retargetDays),
    engagedRetargetDays: num(body.engagedRetargetDays, 2, 90, cur.engagedRetargetDays),
    oldLeadDays: num(body.oldLeadDays, 7, 365, cur.oldLeadDays),
    language: str(body.language, 10) || cur.language || DEFAULT_AUTO.language,
    sheets,
    templates,
  };
  const [mh, mm] = next.morning.split(":").map(Number);
  const [eh, em] = next.evening.split(":").map(Number);
  if (mh < 9) throw new ApiError(400, "Subah ka time 09:00 ke baad rakhein (raat 9 se subah 9 tak campaign nahi jaata).");
  if (eh * 60 + em > 20 * 60 + 30) throw new ApiError(400, "Shaam ka time 20:30 se pehle rakhein (9 baje ke baad campaign nahi jaata).");
  if (eh * 60 + em - 60 <= mh * 60 + mm) throw new ApiError(400, "Shaam ka time subah se kam se kam 1 ghanta baad rakhein.");
  await setSetting("auto_campaign", next);
  return { settings: next };
}, "admin");

// "Sheet abhi padho": reads the sheets now and updates the leads (sends nothing).
export const POST = route(async () => {
  const s = await getAutoSettings();
  if (!sheetReaderConfigured()) throw new ApiError(400, "Google service account set nahi hai. GOOGLE_SERVICE_ACCOUNT_EMAIL aur GOOGLE_PRIVATE_KEY Vercel mein bharein.");
  return { sync: await syncAllSheets(s) };
}, "admin");
