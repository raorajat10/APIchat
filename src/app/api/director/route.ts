import { q } from "@/db";
import { ApiError, route } from "@/lib/api";
import { ISO_DAY, adRanges, screenLeads, weeklyAds } from "@/lib/ads";
import { canSeeDirector, dashList, DirectorReport, getDirectorConfig, getDirectorReport, getReviewData, sheetId, Targets, todayIst } from "@/lib/director";
import { ISO, Range, inRange, reviewRanges, tcFilter, tcReview, tlReview } from "@/lib/review";
import type { AdLeadRow } from "@/lib/ads";
import { logEvent } from "@/lib/messaging";
import { setSetting } from "@/lib/settings";

// Director dashboard. Admin always; a manager only if allowed (settings "director").
// ?from=YYYY-MM-DD&to=YYYY-MM-DD adds the week-wise ads box (admin only);
// &part=weekly returns only that box (the page reloads it when the range changes).
export const GET = route(async ({ user, url }) => {
  if (!(await canSeeDirector(user))) throw new ApiError(403, "Aapko iski permission nahi hai.");
  const sp = url.searchParams;
  if (sp.get("part") === "review") return reviewPart(sp);
  if (sp.get("part") === "list") {
    const list = await dashList(sp.get("key") ?? "", sp.get("when") === "month" ? "month" : "today", sp.get("tc") ?? "", sp.get("at") ?? "");
    if (!list) throw new ApiError(400, "Ye list nahi mili.");
    return list;
  }
  let report = await getDirectorReport(sp.get("fresh") === "1");
  if ((report.ads && !report.ads.check) || (report.ads && report.adsMoney === undefined)) report = await getDirectorReport(true); // cache from before the "Data ki jaanch" strip / "Ads ka Paisa" box
  if (report.ads && report.ads.facts?.[0]?.mobile === undefined && (report.ads.facts?.length || !report.ads.facts)) report = await getDirectorReport(true); // cache from before the click-lists
  const admin = user.role === "admin";
  const wantWeekly = admin && (sp.has("from") || sp.has("to") || sp.get("part") === "weekly");
  const weekly = wantWeekly && report.ads ? weeklyFor(report, sp.get("from"), sp.get("to")) : null;
  if (sp.get("part") === "weekly") return { weekly };
  if (!admin) return { report: await slim(report, false) };
  const config = await getDirectorConfig();
  const managers = await q("SELECT id, name, email FROM users WHERE role = 'manager' AND active ORDER BY name");
  return { report: await slim(report), config, managers, weekly };
}, "agent", { manager: true });

// The leads behind the numbers of "5. Ads" go in the SAME answer as the numbers, so a tile
// and its list are always one snapshot. `chat` = contact id when WhatsApp Desk has a chat.
async function withChats(facts: AdLeadRow[], today: string): Promise<AdLeadRow[]> {
  const rows = screenLeads(facts, today);
  if (!rows.length) return [];
  const chats = await q<{ id: number; wa_id: string }>("SELECT id, wa_id FROM contacts WHERE last_message_at IS NOT NULL AND wa_id = ANY($1)", [rows.map((r) => "91" + r.mobile)]);
  const byMobile = new Map(chats.map((c) => [c.wa_id.slice(-10), c.id]));
  return rows.map((r) => (byMobile.has(r.mobile) ? { ...r, chat: byMobile.get(r.mobile) } : r));
}

// The facts of other months stay on the server; a manager does not get "Ads ka Paisa".
async function slim(r: DirectorReport, admin = true): Promise<DirectorReport> {
  if (!admin) r = { ...r, adsMoney: null }; // "Ads ka Paisa" is admin only
  if (!r.ads) return r;
  const { facts, spendFacts: _s, ...ads } = r.ads;
  void _s;
  return { ...r, ads: { ...ads, leads: await withChats(facts ?? [], r.today) } };
}

// "TL Review" + "Telecaller Review" (?part=review&from=&to=&tc=Priyanshi). Admin + allowed managers.
// Only the rows some count or list needs are sent (the lists are filtered in the page
// with the same functions that count, so a number and its list always agree).
async function reviewPart(sp: URLSearchParams) {
  const d = await getReviewData();
  const today = d.today;
  const def = reviewRanges(today).month;
  let from = sp.get("from") ?? "", to = sp.get("to") ?? "";
  if (!ISO.test(from) || !ISO.test(to)) ({ from, to } = def);
  if (from > to) [from, to] = [to, from];
  const range: Range = { from, to };
  const tl = tlReview(d.fv, range, today);
  const names = d.calling.map((c) => c.name);
  const pick = d.calling.find((c) => c.name.toLowerCase() === (sp.get("tc") ?? "").toLowerCase()) ?? d.calling.find((c) => c.name === "Priyanshi") ?? d.calling[0];
  let tc = null;
  if (pick) {
    const t = tcReview(pick.name, pick.rows, d.fv, range, today, pick.target);
    const need = new Set([...["calls", "meetings", "adLeads", "adNoCall", "fuLate"].flatMap((k) => tcFilter(pick.rows, k, range, today))]);
    tc = { ...t, calls: pick.rows.filter((r) => need.has(r) || inRange(r.arrival, range)), error: pick.error };
  }
  return { today, range, tl, tc, telecallers: names, fvError: d.fvError ?? null };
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
