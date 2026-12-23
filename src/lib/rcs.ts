import { one, q } from "@/db";
import { logEvent, normalizeWaId } from "./messaging";
import { appUrl, getSetting } from "./settings";

// RCS: a second channel next to WhatsApp. Every provider sits behind
// RcsProvider: Authkey (real) and the dry-run one (logs, sends nothing).
//
// WhatsApp must never notice RCS (owner's rule, 11 Dec 2026):
// - RCS is OFF by default. campaignTick() and autoTick() do not read or call
//   anything RCS. rcsTick() runs AFTER the WhatsApp tick, from the cron route,
//   inside rcsTickSafe(), which never throws.
// - RCS state lives only in new columns (campaigns.rcs, campaign_recipients.rcs_*).
//   No row in `messages`, so the WhatsApp daily cap, weekly limit, bot limits
//   and sent / delivered / failed counts never include RCS.
// - One tick: at most 5 seconds and 20 messages; 4 seconds per provider call.
// - Secrets (RCS_API_KEY, RCS_AGENT_ID, RCS_WEBHOOK_SECRET) come from env only,
//   never into the database, the UI, a log line or an API response.

export type RcsButton = { label: string; type: "url" | "call"; value: string };
// params: template variables (Authkey: poster, text and buttons live in the
// template on the provider's panel; only the template name and variables go).
export type RcsMessage = { templateId: string; imageUrl: string; text: string; buttons: RcsButton[]; params: Record<string, string> };
// raw: the provider's answer with secrets removed (for the "Test bhejein" button).
export type RcsSendResult = { ok: true; id: string; raw?: string } | { ok: false; error: string; raw?: string };
export interface RcsProvider {
  send(to: string, msg: RcsMessage): Promise<RcsSendResult>;
  capability?(to: string): Promise<boolean>;
}

export type RcsMode = "fallback" | "evening" | "both";
export type RcsProviderName = "none" | "authkey";
// rcsTemplateId: the default RCS template (Authkey: the template's name in its panel).
// Buttons are part of the template there, so the button rules use other templates:
// templateNoWhatsApp (WhatsApp said 131026: no WhatsApp button) and
// templateWebsiteFirst (A/B group B). Empty = the default one.
// name: our own label. whatsappTemplate empty = only for "Test bhejo".
// approved: ticked by the admin once Authkey approved it; campaigns never use
// a template without the tick.
export type RcsTemplate = { name?: string; approved?: boolean; whatsappTemplate: string; rcsTemplateId: string; templateNoWhatsApp?: string; templateWebsiteFirst?: string; wideImageUrl: string; text: string };
export type RcsSettings = {
  enabled: boolean;
  provider: RcsProviderName;
  // Template variable that carries the campaign code "R<id>" (e.g. for a link
  // in the template). Empty = not sent; the lead is then known by the template.
  trackingVar: string;
  // fallback: only recipients whose WhatsApp message failed;
  // evening: also every lead of the auto campaign's evening slot;
  // both: every recipient WhatsApp was tried for.
  mode: RcsMode;
  // Evening mode only: the auto campaign's evening WhatsApp is not sent (RCS only).
  // Mirrored into the auto_campaign settings as `rcsEveningOnly` (see /api/rcs).
  eveningWhatsappOff: boolean;
  // RCS for the daily auto campaign too (the tick on the Auto campaign page).
  auto: boolean;
  whatsappLink: string;
  callNumber: string;
  websiteUrl: string;
  abTest: boolean;
  templates: RcsTemplate[];
  // Most campaign RCS per IST day (saves the Authkey balance).
  dailyLimit: number;
  // When RCS was switched on or its mode changed (ISO time). Only WhatsApp
  // messages after this get RCS, so a change never mails earlier campaigns.
  since?: string;
};

export const DEFAULT_RCS: RcsSettings = {
  enabled: false,
  provider: "none",
  trackingVar: "",
  mode: "fallback",
  eveningWhatsappOff: false,
  auto: false,
  whatsappLink: "https://wa.me/918233555060?text=Namaste%2C%20mujhe%20solar%20ke%20baare%20mein%20jaankari%20chahiye",
  callNumber: "",
  websiteUrl: "https://sarvatraenergy.com/",
  abTest: false,
  templates: [],
  dailyLimit: 50,
};
// Authkey's price of one rich message, for the estimate on /rcs.
export const RCS_RATE_RS = 0.35;

export const RCS_LIMITS = { perTick: 20, tickMs: 5000, callMs: 4000, quietStartHour: 21, quietEndHour: 9, maxAgeHours: 48 };
// Marks the evening auto campaign's recipients whose WhatsApp was switched off for RCS.
export const EVENING_OFF = "Shaam ka WhatsApp band (sirf RCS)";

export async function getRcsSettings(): Promise<RcsSettings> {
  const saved = await getSetting<Partial<RcsSettings>>("rcs", {});
  return { ...DEFAULT_RCS, ...saved, provider: saved.provider === "authkey" ? "authkey" : "none", templates: Array.isArray(saved.templates) ? saved.templates : [] };
}

export const rcsConfigured = () => !!(process.env.RCS_API_KEY && process.env.RCS_AGENT_ID);
// Names (never values) of the RCS env variables that are not set.
export const rcsMissingEnv = () => ["RCS_API_KEY", "RCS_AGENT_ID", "RCS_WEBHOOK_SECRET"].filter((k) => !process.env[k]);

// Removes any secret from text that may end up in the database or a log.
export function scrub(text: string, max = 300): string {
  let s = String(text).slice(0, max);
  for (const k of ["RCS_API_KEY", "RCS_AGENT_ID", "RCS_WEBHOOK_SECRET"]) {
    const v = process.env[k];
    if (v && v.length >= 4) s = s.split(v).join("***");
  }
  return s;
}

const mask = (to: string) => to.slice(0, 5) + "*****" + to.slice(-2);

// Sends nothing; logs the masked number and the buttons, returns a fake id.
export const dryRunProvider: RcsProvider = {
  async send(to, msg) {
    console.log(`[rcs dry-run] ${mask(to)} ${msg.templateId}: ${msg.buttons.map((b) => b.label).join(" | ")}`);
    return { ok: true, id: "rcs-dryrun." + crypto.randomUUID(), raw: "dry-run: kuch nahi bheja" };
  },
};

let testProvider: RcsProvider | null = null;
// Tests only: put a fake provider in place (null = back to normal).
export function setRcsProviderForTests(p: RcsProvider | null) {
  testProvider = p;
}
export function providerFor(s: Pick<RcsSettings, "provider">): RcsProvider {
  if (testProvider) return testProvider;
  if (s.provider === "authkey") return authkeyProvider;
  return dryRunProvider;
}

// ---- Authkey (console.authkey.io) -------------------------------------------
// POST bulkrcs_json.php. authkey = RCS_API_KEY, sender (Bot ID) = RCS_AGENT_ID,
// dest = 10-digit Indian number without 91. No SMS / WhatsApp fallback.
// The success shape is not fully documented: the first answers are logged
// (secrets removed) so the id field can be confirmed; the id is looked up
// under the likely names.
export const AUTHKEY_URL = "https://console.authkey.io/restapi/bulkrcs_json.php";
let authkeyLogged = 0;

export function authkeyBody(to: string, msg: RcsMessage): Record<string, unknown> {
  const digits = to.replace(/\D/g, "");
  const dest = digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits;
  return {
    version: "1.0",
    authkey: process.env.RCS_API_KEY ?? "",
    encrpt: "0",
    template_id: msg.templateId,
    country_code: "91",
    is_unicode: 0,
    sender: process.env.RCS_AGENT_ID ?? "",
    messages: [{ dest: [dest], param: msg.params }],
  };
}

// The body as it may be logged: authkey hidden.
export const authkeyBodyForLog = (b: Record<string, unknown>) => JSON.stringify({ ...b, authkey: "***" });

function findId(v: unknown, depth = 0): string | null {
  if (!v || typeof v !== "object" || depth > 4) return null;
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    if (/^(log_?id|logid|message_?id|msg_?id|id|request_?id)$/i.test(k.replace(/\s/g, "")) && (typeof x === "string" || typeof x === "number") && String(x)) return String(x);
  }
  for (const x of Object.values(v as Record<string, unknown>)) {
    const id = findId(x, depth + 1);
    if (id) return id;
  }
  return null;
}

export const authkeyProvider: RcsProvider = {
  async send(to, msg) {
    if (!rcsConfigured()) return { ok: false, error: "RCS_API_KEY / RCS_AGENT_ID Vercel mein set nahi hain" };
    const body = authkeyBody(to, msg);
    let text = "";
    let httpStatus = 0;
    try {
      const res = await fetch(AUTHKEY_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(RCS_LIMITS.callMs) });
      httpStatus = res.status;
      text = await res.text();
    } catch (e) {
      return { ok: false, error: scrub(e instanceof Error ? e.message : String(e)) };
    }
    const raw = scrub(text, 2000);
    if (authkeyLogged < 5) {
      authkeyLogged++;
      console.log(`[rcs authkey] request ${scrub(authkeyBodyForLog(body), 1000).replace(/"dest":\["\d+"\]/g, '"dest":["**********"]')} -> HTTP ${httpStatus} ${raw}`);
    }
    let data: Record<string, unknown> | null = null;
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      data = null;
    }
    const status = String(data?.status ?? data?.Status ?? "").toLowerCase();
    if (!data || httpStatus >= 400 || status === "failure" || status === "error") {
      const code = data?.code ?? data?.Code ?? httpStatus;
      const why = data?.desc ?? data?.Message ?? data?.message ?? (data ? "failure" : "jawab JSON nahi hai");
      return { ok: false, error: scrub(`${code}: ${String(why)}`), raw };
    }
    return { ok: true, id: findId(data) ?? "authkey." + crypto.randomUUID(), raw };
  },
};

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const t = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`RCS provider timeout (${ms} ms)`)), ms);
  });
  return Promise.race([p, t]).finally(() => clearTimeout(timer));
}

// ---- Buttons ----------------------------------------------------------------

export const LABELS = { visit: "फ्री साइट विज़िट बुक करें", call: "कॉल करें", web: "वेबसाइट देखें" };

// wa.me link whose prefilled text ends in " (R<campaignId>)", so the reply tells
// us which RCS campaign brought the customer.
export function trackedWhatsappLink(link: string, campaignId: number): string {
  const u = new URL(link);
  const text = u.searchParams.get("text") ?? "";
  u.searchParams.delete("text");
  const base = u.toString();
  return base + (base.includes("?") ? "&" : "?") + "text=" + encodeURIComponent(`${text} (R${campaignId})`.trim());
}

export function trackedWebsite(link: string, campaignId: number): string {
  const u = new URL(link);
  u.searchParams.set("utm_source", "rcs");
  u.searchParams.set("utm_campaign", "r" + campaignId);
  return u.toString();
}

// The buttons for one recipient. noWhatsapp: WhatsApp said the number is not
// on WhatsApp (131026), so no WhatsApp button. Group B of the A/B test gets
// buttons 1 and 3 swapped (website first).
export function rcsButtons(s: Pick<RcsSettings, "whatsappLink" | "callNumber" | "websiteUrl">, campaignId: number, opts: { noWhatsapp?: boolean; group?: string | null } = {}): RcsButton[] {
  const safe = (f: () => string) => {
    try {
      return f();
    } catch {
      return "";
    }
  };
  const wa = opts.noWhatsapp || !s.whatsappLink ? "" : safe(() => trackedWhatsappLink(s.whatsappLink, campaignId));
  const web = s.websiteUrl ? safe(() => trackedWebsite(s.websiteUrl, campaignId)) : "";
  const digits = s.callNumber.replace(/[^\d+]/g, "");
  const visitBtn: RcsButton | null = wa ? { label: LABELS.visit, type: "url", value: wa } : null;
  const callBtn: RcsButton | null = digits ? { label: LABELS.call, type: "call", value: "tel:" + digits } : null;
  const webBtn: RcsButton | null = web ? { label: LABELS.web, type: "url", value: web } : null;
  let list: (RcsButton | null)[] = opts.noWhatsapp ? [callBtn, webBtn] : [visitBtn, callBtn, webBtn];
  if (!opts.noWhatsapp && opts.group === "B") list = [webBtn, callBtn, visitBtn];
  return list.filter((b): b is RcsButton => !!b);
}

// Which RCS template carries the right buttons for this recipient.
export function pickTemplate(t: RcsTemplate, o: { noWhatsapp?: boolean; group?: string | null }): string {
  if (o.noWhatsapp) return t.templateNoWhatsApp?.trim() || t.rcsTemplateId;
  if (o.group === "B") return t.templateWebsiteFirst?.trim() || t.rcsTemplateId;
  return t.rcsTemplateId;
}

// ---- Tick ---------------------------------------------------------------------

export type RcsTickResult = { sent: number; failed: number; skipped: number; note?: string };

const istHour = (now: Date) => new Date(now.getTime() + 19800000).getUTCHours();
const quietHours = (now: Date) => istHour(now) >= RCS_LIMITS.quietStartHour || istHour(now) < RCS_LIMITS.quietEndHour;
const IST_TODAY = "((now() AT TIME ZONE 'Asia/Kolkata')::date::timestamp AT TIME ZONE 'Asia/Kolkata')";
const IST_MONTH = "(date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata')";

// Who never gets an RCS: STOP, wrong number, "अभी नहीं", and leads the
// telecallers' sheets ruled out (DNC, not interested ...). null = may get one.
export function rcsBlocked(c: { stage: string; sheet_status?: string; sheet_qualified?: boolean }): string | null {
  if (["Opted out", "Wrong number", "Not now"].includes(c.stage)) return c.stage;
  if (c.sheet_status && !c.sheet_qualified) return `Telecaller sheet: ${c.sheet_status}`;
  return null;
}

// ---- Log, test message, status page -------------------------------------------

type LogRow = { kind: "test" | "campaign"; provider: string; waId: string; templateId: string; recipientId?: number; res: RcsSendResult; by?: string };
async function logRcs(r: LogRow): Promise<void> {
  await q(
    `INSERT INTO rcs_messages (kind, provider, wa_id, template_id, recipient_id, message_id, accepted, status, error, created_by, failed_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7::boolean, $8, $9, $10, CASE WHEN $7::boolean THEN NULL ELSE now() END)`,
    [r.kind, r.provider, r.waId, r.templateId, r.recipientId ?? null, r.res.ok ? r.res.id : null, r.res.ok, r.res.ok ? "sent" : "failed", r.res.ok ? "" : scrub(r.res.error), r.by ?? ""],
  );
}

export type RcsTestResult = { provider: string; ok: boolean; id: string | null; error: string; raw: string; ms: number };

// "Test bhejo": one message to one number. Goes through Authkey whenever its
// keys are set, whatever provider is saved for campaigns, so campaigns can stay
// off. A rule that forbids the message throws an Error with the reason.
export async function sendRcsTest(o: { to: string; template: string; name?: string; by?: string }, now: Date = new Date()): Promise<RcsTestResult> {
  const waId = normalizeWaId(o.to);
  if (!/^91[6-9]\d{9}$/.test(waId)) throw new Error("10 ank ka Indian mobile number daalein.");
  if (!o.template) throw new Error("Template ID daalein.");
  if (quietHours(now)) throw new Error("Raat 9 se subah 9 tak RCS nahi jata. Subah 9 ke baad test karein.");
  const c = await one<{ stage: string; sheet_status: string; sheet_qualified: boolean }>("SELECT stage, sheet_status, sheet_qualified FROM contacts WHERE wa_id = $1", [waId]);
  const why = c && rcsBlocked(c);
  if (why) throw new Error(`Is number ko RCS nahi ja sakta (${why}).`);
  const s = await getRcsSettings();
  const real = rcsConfigured();
  const provider = testProvider ?? (real ? authkeyProvider : dryRunProvider);
  const params: Record<string, string> = { name: o.name || "जी" };
  if (s.trackingVar) params[s.trackingVar] = "R0";
  const started = Date.now();
  let res: RcsSendResult;
  try {
    res = await provider.send("+" + waId, { templateId: o.template, imageUrl: "", text: "", buttons: [], params });
  } catch (e) {
    res = { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  const ms = Date.now() - started;
  const name = real ? "authkey" : "test mode";
  // The message may already be out: a logging problem must not hide the answer.
  await logRcs({ kind: "test", provider: name, waId, templateId: o.template, res, by: o.by }).catch((e) => console.error("rcs log failed:", scrub(String(e))));
  await logEvent(null, "rcs_test", { provider: name, template: o.template, ok: res.ok, to: mask(waId) }, o.by).catch(() => null);
  return { provider: name, ok: res.ok, id: res.ok ? res.id : null, error: res.ok ? "" : scrub(res.error, 2000), raw: scrub(res.raw ?? "", 2000), ms };
}

// Authkey's balance API answer is not documented: a field called balance /
// credit is used, else the short raw text is shown. The key is in the URL, so
// neither the URL nor an unscrubbed error may be logged or returned.
let balanceCache: { at: number; value: string } | null = null;
export async function authkeyBalance(fresh = false): Promise<string | null> {
  if (!process.env.RCS_API_KEY) return null;
  if (!fresh && balanceCache && Date.now() - balanceCache.at < 5 * 60000) return balanceCache.value;
  try {
    const res = await fetch(`https://console.authkey.io/restapi/getbalance.php?authkey=${encodeURIComponent(process.env.RCS_API_KEY)}`, { signal: AbortSignal.timeout(RCS_LIMITS.callMs) });
    const text = (await res.text()).trim();
    if (!res.ok || !text || /^\s*</.test(text)) return null;
    let value = scrub(text, 120);
    try {
      value = scrub(findBalance(JSON.parse(text)) ?? text, 120);
    } catch {
      // not JSON: the plain text is the answer
    }
    balanceCache = { at: Date.now(), value };
    return value;
  } catch {
    return null;
  }
}
function findBalance(v: unknown, depth = 0): string | null {
  if (typeof v === "number" && depth === 0) return String(v);
  if (!v || typeof v !== "object" || depth > 4) return null;
  for (const [k, x] of Object.entries(v)) if (/balance|credit/i.test(k) && (typeof x === "string" || typeof x === "number")) return String(x);
  for (const x of Object.values(v)) {
    const b = findBalance(x, depth + 1);
    if (b) return b;
  }
  return null;
}

// What /rcs shows about the channel itself.
export async function rcsStatus(fresh = false) {
  const [balance, counts, lastHook, messages, replies, hooks] = await Promise.all([
    authkeyBalance(fresh),
    one<{ today: number; month: number }>(
      `SELECT count(*) FILTER (WHERE created_at >= ${IST_TODAY})::int AS today, count(*)::int AS month
       FROM rcs_messages WHERE accepted AND provider = 'authkey' AND created_at >= ${IST_MONTH}`,
    ),
    one<{ at: string }>("SELECT max(created_at) AS at FROM rcs_webhook_calls"),
    q("SELECT id, kind, provider, wa_id, template_id, message_id, status, error, created_at, delivered_at, read_at, failed_at FROM rcs_messages ORDER BY id DESC LIMIT 20"),
    q("SELECT id, wa_id, body, created_at FROM rcs_replies ORDER BY id DESC LIMIT 20"),
    q("SELECT id, method, raw, result, created_at FROM rcs_webhook_calls ORDER BY id DESC LIMIT 10"),
  ]);
  return { configured: rcsConfigured(), missing: rcsMissingEnv(), balance, today: counts?.today ?? 0, month: counts?.month ?? 0, rate: RCS_RATE_RS, lastWebhook: lastHook?.at ?? null, messages, replies, hooks };
}

const isNotOnWhatsapp = (...errs: (string | null | undefined)[]) => errs.some((e) => /^\s*131026\b/.test(e ?? ""));

// Never throws: an RCS problem must not fail the cron route or WhatsApp.
export async function rcsTickSafe(now: Date = new Date()): Promise<RcsTickResult> {
  try {
    return await rcsTick(now);
  } catch (e) {
    console.error("rcs tick failed:", scrub(e instanceof Error ? e.message : String(e)));
    return { sent: 0, failed: 0, skipped: 0, note: "error" };
  }
}

export async function rcsTick(now: Date = new Date()): Promise<RcsTickResult> {
  const out: RcsTickResult = { sent: 0, failed: 0, skipped: 0 };
  const s = await getRcsSettings();
  if (!s.enabled) return { ...out, note: "off" };
  if (quietHours(now)) return { ...out, note: "quiet hours" };
  const started = Date.now();
  const left = () => RCS_LIMITS.tickMs - (Date.now() - started);

  // A tick that died half-way leaves rows 'queued'; free them after 10 minutes.
  await q("UPDATE campaign_recipients SET rcs_status = NULL, rcs_claimed_at = NULL WHERE rcs_status = 'queued' AND rcs_claimed_at < now() - interval '10 minutes'");

  // Counted from rcs_messages, so deleting a campaign does not reset it.
  const used = await one<{ n: number }>(`SELECT count(*)::int AS n FROM rcs_messages WHERE kind = 'campaign' AND accepted AND created_at >= ${IST_TODAY}`);
  const budget = Math.min(RCS_LIMITS.perTick, s.dailyLimit - (used?.n ?? 0));
  if (budget <= 0) return { ...out, note: "daily limit" };

  // Which recipients get RCS. Only campaigns with RCS ticked (or the auto
  // campaign when its tick is on), only after WhatsApp was tried, and only
  // for the last 48 hours, so switching RCS on never mails old campaigns.
  const since = s.since && !Number.isNaN(Date.parse(s.since)) ? s.since : "1970-01-01T00:00:00Z";
  const params: unknown[] = [s.auto, String(RCS_LIMITS.maxAgeHours), since];
  const rcsCampaign = `(ca.rcs OR ($1::boolean AND EXISTS (SELECT 1 FROM auto_runs ar WHERE ar.campaign_id = ca.id)))`;
  const eveningAuto = `($1::boolean AND EXISTS (SELECT 1 FROM auto_runs ar WHERE ar.campaign_id = ca.id AND ar.slot = 'evening'))`;
  const tried = `r.status IN ('sent', 'delivered', 'read', 'failed')`;
  const who =
    s.mode === "both" ? `${rcsCampaign} AND ${tried}`
    : s.mode === "evening" ? `((${rcsCampaign} AND r.status = 'failed') OR (${eveningAuto} AND (${tried} OR r.error = $${params.push(EVENING_OFF)})))`
    : `${rcsCampaign} AND r.status = 'failed'`;
  const batch = await q<{ id: number; campaign_id: number; contact_id: number }>(
    `UPDATE campaign_recipients SET rcs_status = 'queued', rcs_claimed_at = now() WHERE id IN (
       SELECT r.id FROM campaign_recipients r JOIN campaigns ca ON ca.id = r.campaign_id
       WHERE r.rcs_status IS NULL AND ${who}
         AND COALESCE(r.sent_at, ca.created_at) > GREATEST(now() - ($2 || ' hours')::interval, $3::timestamptz)
       ORDER BY r.id LIMIT ${budget} FOR UPDATE OF r SKIP LOCKED
     ) RETURNING id, campaign_id, contact_id`,
    params,
  );
  if (!batch.length) return out;
  batch.sort((a, b) => a.id - b.id);

  const provider = providerFor(s);
  const templates = new Map(s.templates.map((t) => [t.whatsappTemplate, t]));
  const release = (ids: number[]) => (ids.length ? q("UPDATE campaign_recipients SET rcs_status = NULL, rcs_claimed_at = NULL WHERE id = ANY($1::int[]) AND rcs_status = 'queued'", [ids]) : null);
  const finish = (id: number, status: string, error: string, extra: { sent?: boolean; messageId?: string; group?: string | null } = {}) =>
    q(
      `UPDATE campaign_recipients SET rcs_status = $2, rcs_error = $3, rcs_claimed_at = NULL, rcs_group = $4, rcs_message_id = $5,
         rcs_sent_at = CASE WHEN $6::boolean THEN now() ELSE rcs_sent_at END WHERE id = $1`,
      [id, status, scrub(error), extra.group ?? null, extra.messageId ?? null, !!extra.sent],
    );

  for (let i = 0; i < batch.length; i++) {
    const r = batch[i];
    // Keep inside the 5 seconds: what is left goes in the next tick.
    if (left() < 500) {
      await release(batch.slice(i).map((x) => x.id));
      out.note = "time budget";
      break;
    }
    try {
      const d = await one<{ wa_id: string; name: string; profile_name: string; stage: string; sheet_status: string; sheet_qualified: boolean; template_name: string; error: string; wa_error: string | null; today: number }>(
        `SELECT c.wa_id, c.name, c.profile_name, c.stage, c.sheet_status, c.sheet_qualified, ca.template_name, r.error, m.error AS wa_error,
           (SELECT count(*)::int FROM campaign_recipients x WHERE x.contact_id = c.id AND x.rcs_sent_at IS NOT NULL
              AND x.rcs_sent_at >= ((now() AT TIME ZONE 'Asia/Kolkata')::date::timestamp AT TIME ZONE 'Asia/Kolkata')) AS today
         FROM campaign_recipients r JOIN contacts c ON c.id = r.contact_id JOIN campaigns ca ON ca.id = r.campaign_id
         LEFT JOIN messages m ON m.wa_message_id = r.wa_message_id
         WHERE r.id = $1`,
        [r.id],
      );
      if (!d) {
        await release([r.id]);
        continue;
      }
      const skip = async (why: string) => {
        await finish(r.id, "skipped", why);
        out.skipped++;
      };
      const blocked = rcsBlocked(d);
      if (blocked) {
        await skip(blocked);
        continue;
      }
      const tpl = templates.get(d.template_name);
      if (!tpl || !tpl.rcsTemplateId) {
        await skip("Is WhatsApp template ki RCS jodi nahi bani");
        continue;
      }
      if (!tpl.approved) {
        await skip("RCS template abhi approved nahi (RCS page par tick nahi)");
        continue;
      }
      if (d.today >= 1) {
        await skip("Aaj is lead ko RCS ja chuka hai");
        continue;
      }
      const group = s.abTest ? (r.contact_id % 2 === 0 ? "A" : "B") : null;
      const first = (d.name || d.profile_name || "").split(" ")[0] || "जी";
      const noWhatsapp = isNotOnWhatsapp(d.error, d.wa_error);
      const params: Record<string, string> = { name: first };
      if (s.trackingVar) params[s.trackingVar] = "R" + r.campaign_id;
      const msg: RcsMessage = {
        templateId: pickTemplate(tpl, { noWhatsapp, group }),
        imageUrl: (tpl.wideImageUrl ?? "").startsWith("/") ? appUrl() + tpl.wideImageUrl : tpl.wideImageUrl ?? "",
        text: (tpl.text ?? "").replace(/\{name\}/g, first),
        buttons: rcsButtons(s, r.campaign_id, { noWhatsapp, group }),
        params,
      };
      const to = "+" + d.wa_id;
      let res: RcsSendResult;
      try {
        if (provider.capability && !(await withTimeout(provider.capability(to), Math.min(RCS_LIMITS.callMs, Math.max(100, left()))))) {
          await finish(r.id, "skipped", "Is number par RCS nahi chalta", { group });
          out.skipped++;
          continue;
        }
        res = await withTimeout(provider.send(to, msg), Math.min(RCS_LIMITS.callMs, Math.max(100, left())));
      } catch (e) {
        res = { ok: false, error: e instanceof Error ? e.message : String(e) };
      }
      if (res.ok) {
        await finish(r.id, "sent", "", { sent: true, messageId: res.id, group });
        await logRcs({ kind: "campaign", provider: s.provider === "authkey" ? "authkey" : "test mode", waId: d.wa_id, templateId: msg.templateId, recipientId: r.id, res }).catch((e) => console.error("rcs log failed:", scrub(String(e))));
        out.sent++;
      } else {
        await finish(r.id, "failed", res.error || "RCS send failed", { group });
        out.failed++;
      }
    } catch (e) {
      // A database error on one row: write "failed" if we still can, go on.
      out.failed++;
      await finish(r.id, "failed", e instanceof Error ? e.message : String(e)).catch(() => null);
    }
  }
  return out;
}

// ---- Inbound: a reply that came from an RCS button --------------------------

// The prefilled WhatsApp text ends in " (R<campaignId>)".
export function rcsRef(text: string): number | null {
  const m = /\(R(\d{1,9})\)\s*$/.exec(text || "");
  return m ? Number(m[1]) : null;
}

// Lead source "RCS", an event with the campaign, recipient "clicked". Never throws.
export async function noteRcsReply(contactId: number, campaignId: number): Promise<void> {
  try {
    await q("UPDATE contacts SET source = 'RCS' WHERE id = $1", [contactId]);
    await q("INSERT INTO events (contact_id, type, data) VALUES ($1, 'rcs_click', $2::jsonb)", [contactId, JSON.stringify({ campaign_id: campaignId })]);
    await q("UPDATE campaign_recipients SET rcs_status = 'clicked' WHERE campaign_id = $1 AND contact_id = $2 AND rcs_status IN ('sent', 'delivered')", [campaignId, contactId]);
  } catch (e) {
    console.error("rcs reply note failed:", e instanceof Error ? e.message : String(e));
  }
}
