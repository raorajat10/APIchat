import { ApiError, route, str } from "@/lib/api";
import { logEvent, normalizeWaId } from "@/lib/messaging";
import { RCS_LIMITS, getRcsSettings, providerFor, scrub } from "@/lib/rcs";

// "Test bejein": one RCS message to one number with one template, through the
// chosen provider (works while RCS is off). The answer is shown without secrets.
export const POST = route(async ({ body, user }) => {
  const to = normalizeWaId(str(body.to, 20));
  if (!/^91\d{10}$/.test(to)) throw new ApiError(400, "10 ank ka Indian mobile number daalein.");
  const template = str(body.template, 120);
  if (!template) throw new ApiError(400, "Template ka naam chunein.");
  const s = await getRcsSettings();
  const params: Record<string, string> = { name: str(body.name, 40) || "जी" };
  if (s.trackingVar) params[s.trackingVar] = "R0";
  const started = Date.now();
  let res;
  try {
    res = await providerFor(s).send("+" + to, { templateId: template, imageUrl: "", text: "", buttons: [], params });
  } catch (e) {
    res = { ok: false as const, error: e instanceof Error ? e.message : String(e) };
  }
  await logEvent(null, "rcs_test", { provider: s.provider, template, ok: res.ok, to: to.slice(0, 4) + "******" + to.slice(-2) }, user.name);
  return {
    provider: s.provider,
    ok: res.ok,
    id: res.ok ? res.id : null,
    error: res.ok ? "" : scrub(res.error),
    raw: scrub(res.raw ?? "", 2000),
    ms: Math.min(Date.now() - started, RCS_LIMITS.callMs + 1000),
  };
}, "admin", { manager: true });
