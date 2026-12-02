import { ApiError, route } from "@/lib/api";
import { DEFAULT_FLOW, FlowConfig, getFlowConfig, setSetting } from "@/lib/settings";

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
  const next: FlowConfig = {
    ...cur,
    enabled: "enabled" in body ? !!body.enabled : cur.enabled,
    areas: areas ?? cur.areas,
    slots: slots ?? cur.slots,
    daysAhead: Math.min(10, Math.max(1, Number(body.daysAhead) || cur.daysAhead)),
    closedWeekdays: Array.isArray(body.closedWeekdays) ? (body.closedWeekdays as unknown[]).map(Number).filter((n) => n >= 0 && n <= 6) : cur.closedWeekdays,
    visitOwnerUserId: "visitOwnerUserId" in body ? (body.visitOwnerUserId ? Number(body.visitOwnerUserId) : null) : cur.visitOwnerUserId,
    text,
  };
  await setSetting("flow", next);
  return { flow: next };
}, "manager");
