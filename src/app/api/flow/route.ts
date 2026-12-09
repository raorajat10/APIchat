import { ApiError, route } from "@/lib/api";
import { BotLimits, DEFAULT_FLOW, FlowConfig, getFlowConfig, getSetting, setSetting } from "@/lib/settings";

// Allowed range for every limit; out-of-range values are clamped.
const LIMIT_RANGE: Record<keyof BotLimits, [number, number]> = {
  infoTopicPer7d: [0, 10], visitStartsPer7d: [1, 20], bookingReminderPer7d: [0, 10],
  reschedulesPerBooking: [0, 10], callbackPer24h: [0, 10], handoverPer24h: [0, 10], welcomePer7d: [0, 10], doubleTapSeconds: [0, 600],
  autoPer24h: [2, 100], autoPer7d: [2, 300], capPauseHours: [1, 168],
};

export const GET = route(async () => ({ flow: await getFlowConfig() }));

export const PUT = route(async ({ body }) => {
  const cur = await getFlowConfig();
  const clean = (a: unknown, max: number, len: number) =>
    Array.isArray(a) ? a.map((x) => String(x).trim().slice(0, len)).filter(Boolean).slice(0, max) : null;
  const areas = clean(body.areas, 9, 24);
  const slots = clean(body.slots, 10, 20);
  if (areas && !areas.length) throw new ApiError(400, "Kam se kam ek area rakhein.");
  if (slots && !slots.length) throw new ApiError(400, "Kam se kam ek time slot rakhein.");
  const text = { ...cur.text };
  if (body.text && typeof body.text === "object") {
    for (const k of Object.keys(DEFAULT_FLOW.text) as (keyof FlowConfig["text"])[]) {
      const v = (body.text as Record<string, unknown>)[k];
      if (typeof v === "string" && v.trim()) text[k] = v.trim().slice(0, 1000);
    }
  }
  const limits = { ...cur.limits };
  if (body.limits && typeof body.limits === "object") {
    for (const k of Object.keys(LIMIT_RANGE) as (keyof BotLimits)[]) {
      const v = Number((body.limits as Record<string, unknown>)[k]);
      if (Number.isFinite(v)) limits[k] = Math.min(LIMIT_RANGE[k][1], Math.max(LIMIT_RANGE[k][0], Math.round(v)));
    }
  }
  // Brochure link: empty means the PDF in this app (public/sarvatra-brochure-hindi.pdf).
  const saved = await getSetting<Partial<FlowConfig>>("flow", {});
  let brochureUrl = saved.brochureUrl ?? "";
  if (typeof body.brochureUrl === "string") {
    brochureUrl = body.brochureUrl.trim();
    if (brochureUrl && !/^https:\/\/\S+$/.test(brochureUrl)) throw new ApiError(400, "Brochure ka link https:// se shuru hona chahiye.");
    if (brochureUrl === cur.brochureUrl && !saved.brochureUrl) brochureUrl = "";
  }
  // Poster for the "Hi" welcome: empty means public/wa_poster_zero_investment.jpg.
  let welcomeImageUrl = saved.welcomeImageUrl ?? "";
  if (typeof body.welcomeImageUrl === "string") {
    welcomeImageUrl = body.welcomeImageUrl.trim();
    if (welcomeImageUrl && !/^https:\/\/\S+$/.test(welcomeImageUrl)) throw new ApiError(400, "Poster ka link https:// se shuru hona chahiye.");
    if (welcomeImageUrl === cur.welcomeImageUrl && !saved.welcomeImageUrl) welcomeImageUrl = "";
  }
  let welcomeTemplate = cur.welcomeTemplate;
  if (typeof body.welcomeTemplate === "string") {
    welcomeTemplate = body.welcomeTemplate.trim().toLowerCase();
    if (welcomeTemplate && !/^[a-z0-9_]{1,512}$/.test(welcomeTemplate)) throw new ApiError(400, "Template ka naam sirf a-z, 0-9 aur _ ho sakta hai.");
  }
  if (limits.autoPer7d < limits.autoPer24h) throw new ApiError(400, "7 din ki auto-message limit, 24 ghante wali se kam nahi ho sakti.");
  const next: FlowConfig = {
    ...cur,
    enabled: "enabled" in body ? !!body.enabled : cur.enabled,
    areas: areas ?? cur.areas,
    slots: slots ?? cur.slots,
    daysAhead: Math.min(10, Math.max(1, Number(body.daysAhead) || cur.daysAhead)),
    closedWeekdays: Array.isArray(body.closedWeekdays) ? (body.closedWeekdays as unknown[]).map(Number).filter((n) => n >= 0 && n <= 6) : cur.closedWeekdays,
    visitOwnerUserId: "visitOwnerUserId" in body ? (body.visitOwnerUserId ? Number(body.visitOwnerUserId) : null) : cur.visitOwnerUserId,
    brochureUrl,
    welcomeImageUrl,
    welcomeTemplate,
    limits,
    text,
  };
  await setSetting("flow", next);
  return { flow: await getFlowConfig() };
}, "manager");
