import { one, q } from "@/db";
import { ApiError, route, str } from "@/lib/api";
import { importLeads } from "@/lib/leads";

export const GET = route(async ({ url }) => {
  const stage = str(url.searchParams.get("stage"), 40);
  const optin = url.searchParams.get("optin");
  const search = str(url.searchParams.get("q"), 60);
  const where: string[] = [];
  const params: unknown[] = [];
  if (stage) where.push(`c.stage = $${params.push(stage)}`);
  if (optin === "yes") where.push("c.opt_in");
  if (optin === "no") where.push("NOT c.opt_in");
  if (search) {
    const i = params.push("%" + search.toLowerCase() + "%");
    where.push(`(lower(c.name) LIKE $${i} OR c.wa_id LIKE $${i} OR lower(c.area) LIKE $${i})`);
  }
  const leads = await q(
    `SELECT c.id, c.wa_id, c.name, c.profile_name, c.area, c.segment, c.source, c.stage, c.opt_in, c.brochure_sent_at, c.no_whatsapp_at, c.last_message_at, c.created_at, u.name AS assigned_name
     FROM contacts c LEFT JOIN users u ON u.id = c.assigned_to ${where.length ? "WHERE " + where.join(" AND ") : ""}
     ORDER BY c.id DESC LIMIT 1000`,
    params,
  );
  const total = await one<{ n: number }>("SELECT count(*)::int AS n FROM contacts");
  return { leads, total: total?.n ?? 0 };
}, "agent", { manager: true });

// Create one lead or import many: { leads: [{ mobile, name, area, source, stage, opt_in }] }
export const POST = route(async ({ body, user }) => {
  const list = Array.isArray(body.leads) ? (body.leads as Record<string, unknown>[]) : [body];
  if (list.length > 5000) throw new ApiError(400, "Ek baar mein 5000 tak leads import karein.");
  return importLeads(list, user.name);
}, "admin");
