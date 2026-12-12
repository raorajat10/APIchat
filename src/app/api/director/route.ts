import { q } from "@/db";
import { ApiError, route } from "@/lib/api";
import { canSeeDirector, getDirectorConfig, getDirectorReport, sheetId, Targets } from "@/lib/director";
import { logEvent } from "@/lib/messaging";
import { setSetting } from "@/lib/settings";

// Director dashboard. Admin always; a manager only if allowed (settings "director").
export const GET = route(async ({ user, url }) => {
  if (!(await canSeeDirector(user))) throw new ApiError(403, "Aapko iski permission nahi hai.");
  const report = await getDirectorReport(url.searchParams.get("fresh") === "1");
  if (user.role !== "admin") return { report };
  const config = await getDirectorConfig();
  const managers = await q("SELECT id, name, email FROM users WHERE role = 'manager' AND active ORDER BY name");
  return { report, config, managers };
}, "agent", { manager: true });

// Admin: which sheets to read, telecaller targets, who may see the page.
export const PUT = route(async ({ body, user }) => {
  const id = (v: unknown) => (typeof v === "string" ? sheetId(v) : "");
  const n = (v: unknown, d: number) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.round(Number(v)) : d);
  const tcs = Array.isArray(body.telecallers) ? body.telecallers : [];
  const telecallers = tcs
    .map((t: Record<string, unknown>) => {
      const tg = (t.target ?? {}) as Partial<Targets>;
      return { name: String(t.name ?? "").trim().slice(0, 40), id: id(t.id), target: { dials: n(tg.dials, 120), connected: n(tg.connected, 60), qualified: n(tg.qualified, 10), meetings: n(tg.meetings, 5) } };
    })
    .filter((t: { name: string; id: string }) => t.name && t.id.length > 20)
    .slice(0, 12);
  if (!telecallers.length) throw new ApiError(400, "Kam se kam ek telecaller ki sheet chahiye.");
  const config = {
    telecallers,
    salesSheet: id(body.salesSheet),
    loanSheet: id(body.loanSheet),
    complaintSheet: id(body.complaintSheet),
    adsSheet: id(body.adsSheet),
    access: (Array.isArray(body.access) ? body.access : []).map(Number).filter((x: number) => Number.isInteger(x) && x > 0),
  };
  await setSetting("director", config);
  await setSetting("director_cache", null);
  await logEvent(null, "director_config", { telecallers: telecallers.map((t: { name: string }) => t.name), access: config.access }, user.name);
  return { config };
}, "admin");
