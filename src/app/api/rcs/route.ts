import { q } from "@/db";
import { ApiError, route, str } from "@/lib/api";
import { getAutoSettings } from "@/lib/autoCampaign";
import { logEvent } from "@/lib/messaging";
import { RcsMode, RcsSettings, getRcsSettings, rcsConfigured } from "@/lib/rcs";
import { appUrl, getSetting, setSetting } from "@/lib/settings";

// RCS settings: manager and admin may look, only the admin changes them (they cost money). Secrets are never here: only whether the
// env has them (configured: true / false).
export const GET = route(async ({ user }) => {
  const settings = await getRcsSettings();
  // WhatsApp templates that may need an RCS partner: the auto campaign's and recent campaigns'.
  const auto = await getAutoSettings();
  const recent = await q<{ name: string }>("SELECT DISTINCT template_name AS name FROM campaigns WHERE created_at > now() - interval '60 days' ORDER BY 1");
  const whatsappTemplates = [...new Set([...auto.templates.map((t) => t.name), ...recent.map((r) => r.name)])].filter(Boolean);
  return { settings, whatsappTemplates, configured: rcsConfigured(), appUrl: appUrl(), admin: user.role === "admin" };
}, "admin", { manager: true });

const https = (v: string) => /^https:\/\/\S+$/.test(v);

export const PUT = route(async ({ body, user }) => {
  const cur = await getRcsSettings();
  const next: RcsSettings = { ...cur };
  if ("enabled" in body) next.enabled = !!body.enabled;
  if ("abTest" in body) next.abTest = !!body.abTest;
  if ("auto" in body) next.auto = !!body.auto;
  if ("eveningWhatsappOff" in body) next.eveningWhatsappOff = !!body.eveningWhatsappOff;
  if ("provider" in body) {
    const p = String(body.provider);
    if (!["none", "authkey"].includes(p)) throw new ApiError(400, "Provider galat hai.");
    next.provider = p as RcsSettings["provider"];
  }
  if ("trackingVar" in body) {
    const v = str(body.trackingVar, 40);
    if (v && !/^[A-Za-z0-9_]+$/.test(v)) throw new ApiError(400, "Tracking variable ka naam sirf a-z, 0-9, _ ho sakta hai.");
    next.trackingVar = v;
  }
  if ("mode" in body) {
    const m = String(body.mode);
    if (!["fallback", "evening", "both"].includes(m)) throw new ApiError(400, "Mode galat hai.");
    next.mode = m as RcsMode;
  }
  if ("whatsappLink" in body) {
    const v = str(body.whatsappLink, 500);
    if (v && !https(v)) throw new ApiError(400, "WhatsApp link https:// se shuru hona chahiye (jaise https://wa.me/91...).");
    next.whatsappLink = v;
  }
  if ("websiteUrl" in body) {
    const v = str(body.websiteUrl, 500);
    if (v && !https(v)) throw new ApiError(400, "Website ka link https:// se shuru hona chahiye.");
    next.websiteUrl = v;
  }
  if ("callNumber" in body) {
    const v = str(body.callNumber, 20).replace(/[\s-]/g, "");
    if (v && !/^\+?\d{10,15}$/.test(v)) throw new ApiError(400, "Call number sahi nahi hai (jaise +918233555060).");
    next.callNumber = v;
  }
  if ("dailyLimit" in body) {
    const n = Number(body.dailyLimit);
    if (!Number.isInteger(n) || n < 0 || n > 5000) throw new ApiError(400, "Roz ki seema 0 se 5000 ke beech honi chahiye.");
    next.dailyLimit = n;
  }
  if ("templates" in body) {
    const list = Array.isArray(body.templates) ? (body.templates as Record<string, unknown>[]) : [];
    next.templates = list
      .map((t) => ({
        name: str(t.name, 80),
        approved: t.approved === true,
        whatsappTemplate: str(t.whatsappTemplate, 120).toLowerCase(),
        rcsTemplateId: str(t.rcsTemplateId, 120),
        templateNoWhatsApp: str(t.templateNoWhatsApp, 120),
        templateWebsiteFirst: str(t.templateWebsiteFirst, 120),
        wideImageUrl: str(t.wideImageUrl, 500),
        text: str(t.text, 1000),
      }))
      .filter((t) => t.rcsTemplateId)
      .slice(0, 50);
    const paired = next.templates.map((t) => t.whatsappTemplate).filter(Boolean);
    const twice = paired.find((n, i) => paired.indexOf(n) !== i);
    if (twice) throw new ApiError(400, `WhatsApp template ${twice} ki do jodi hain. Ek hi rakhein.`);
    for (const t of next.templates) {
      if (t.whatsappTemplate && !/^[a-z0-9_]+$/.test(t.whatsappTemplate)) throw new ApiError(400, `WhatsApp template ka naam galat hai: ${t.whatsappTemplate}`);
      if (t.wideImageUrl && !https(t.wideImageUrl) && !/^\/\S+$/.test(t.wideImageUrl)) throw new ApiError(400, `${t.whatsappTemplate}: image ka link https:// ya /file.jpg hona chahiye.`);
    }
  }
  if ((next.enabled && !cur.enabled) || next.mode !== cur.mode || (next.auto && !cur.auto)) next.since = new Date().toISOString();
  await setSetting("rcs", next);
  // The auto campaign reads only its own settings: tell it whether the evening
  // WhatsApp is off (RCS on, evening mode, auto tick and "shaam ka WhatsApp band").
  const eveningOnly = next.enabled && next.auto && next.mode === "evening" && next.eveningWhatsappOff;
  const autoSaved = await getSetting<Record<string, unknown>>("auto_campaign", {});
  if (!!autoSaved.rcsEveningOnly !== eveningOnly) await setSetting("auto_campaign", { ...autoSaved, rcsEveningOnly: eveningOnly });
  await logEvent(null, "rcs_settings", { enabled: next.enabled, mode: next.mode, auto: next.auto, eveningWhatsappOff: next.eveningWhatsappOff, abTest: next.abTest }, user.name);
  return { settings: next };
}, "admin");
