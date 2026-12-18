import { q } from "@/db";
import { ApiError, route } from "@/lib/api";
import { ISO_DAY, adRanges, weeklyAds } from "@/lib/ads";
import { canSeeDirector, DirectorReport, getDirectorConfig, getDirectorReport, sheetId, Targets, todayIst } from "@/lib/director";
import { logEvent } from "@/lib/messaging";
import { setSetting } from "@/lib/settings";

// Director dashboard. Admin always; a manager only if allowed (settings "director").
// ?from=YYYY-MM-DD&to=YYYY-MM-DD adds the week-wise ads box (admin only);
// &part=weekly returns only that box (the page reloads it when the range changes).
export const GET = route(async ({ user, url }) => {
  if (!(await canSeeDirector(user))) throw new ApiError(403, "Aapko iski permission nahi hai.");
  const sp = url.searchParams;
  let report = await getDirectorReport(sp.get("fresh") === "1");
  if ((report.ads && !report.ads.check) || (report.ads && report.adsMoney === undefined)) report = await getDirectorReport(true); // cache from before the "Data ki jaanch" strip / "Ads ka Paisa" box
  const admin = user.role === "admin";
  const wantWeekly = admin && (sp.has("from") || sp.has("to") || sp.get("part") === "weekly");
  if (wantWeekly && report.ads && !report.ads.facts) report = await getDirectorReport(true); // cache from before the weekly box
  const weekly = wantWeekly && report.ads ? weeklyFor(report, sp.get("from"), sp.get("to")) : null;
  if (sp.get("part") === "weekly") return { weekly };
  if (!admin) return { report: slim(report, false) };
  const config = await getDirectorConfig();
  const managers = await q("SELECT id, name, email FROM users WHERE role = 'manager' AND active ORDER BY name");
  return { report: slim(report), config, managers, weekly };
}, "agent", { manager: true });

// The per-lead facts stay on the server; a manager does not get "Ads ka Paisa".
function slim(r: DirectorReport, admin = true): DirectorReport {
  if (!admin) r = { ...r, adsMoney: null }; // "Ads ka Paisa" is admin only
  if (!r.ads) return r;
  const { facts: _f, spendFacts: _s, ...ads } = r.ads;
  void _f;
  void _s;
  return { ...r, ads };
}

const MAX_DAYS = 400;
function weeklyFor(r: DirectorReport, from: string | null, to: string | null) {
  const today = r.today || todayIst();
  const d = adRanges(today).default;
  let f = from && ISO_DAY.test(from) ? from : d.from;
  let t = to && ISO_DAY.test(to) ? to : d.to;
  if (t > today) t = today;
  if (f > t) [f, t] = [t, f];
  const min = new Date(Date.parse(t + "T00:00:00Z") - MAX_DAYS * 86400000).toISOString().slice(0, 10);
  if (f < min) f = min;
  return weeklyAds(r.ads?.facts ?? [], r.ads?.spendFacts ?? [], f, t, today);
}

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
