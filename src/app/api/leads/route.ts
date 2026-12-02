import { one, q } from "@/db";
import { ApiError, route, STAGES, str } from "@/lib/api";
import { normalizeWaId } from "@/lib/messaging";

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
    `SELECT c.id, c.wa_id, c.name, c.profile_name, c.area, c.segment, c.source, c.stage, c.opt_in, c.last_message_at, c.created_at, u.name AS assigned_name
     FROM contacts c LEFT JOIN users u ON u.id = c.assigned_to ${where.length ? "WHERE " + where.join(" AND ") : ""}
     ORDER BY c.id DESC LIMIT 1000`,
    params,
  );
  const total = await one<{ n: number }>("SELECT count(*)::int AS n FROM contacts");
  return { leads, total: total?.n ?? 0 };
});

// Create one lead or import many: { leads: [{ mobile, name, area, source, stage, opt_in }] }
export const POST = route(async ({ body, user }) => {
  const list = Array.isArray(body.leads) ? (body.leads as Record<string, unknown>[]) : [body];
  if (list.length > 5000) throw new ApiError(400, "Ek baar mein 5000 tak leads import karein.");
  let added = 0;
  let updated = 0;
  const skipped: string[] = [];
  for (const l of list) {
    const wa = normalizeWaId(String(l.mobile ?? l.wa_id ?? ""));
    if (wa.length < 11 || wa.length > 15) {
      skipped.push(String(l.mobile ?? ""));
      continue;
    }
    const stage = STAGES.includes(String(l.stage)) ? String(l.stage) : "Qualified";
    const optIn = l.opt_in === true || /^(y|yes|true|1)$/i.test(String(l.opt_in ?? ""));
    const r = await one<{ inserted: boolean }>(
      `INSERT INTO contacts (wa_id, name, area, source, stage, segment, opt_in, opt_in_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, CASE WHEN $7 THEN now() END)
       ON CONFLICT (wa_id) DO UPDATE SET
         name = CASE WHEN EXCLUDED.name <> '' THEN EXCLUDED.name ELSE contacts.name END,
         area = CASE WHEN EXCLUDED.area <> '' THEN EXCLUDED.area ELSE contacts.area END,
         source = CASE WHEN EXCLUDED.source <> '' THEN EXCLUDED.source ELSE contacts.source END,
         opt_in = contacts.opt_in OR (EXCLUDED.opt_in AND contacts.stage <> 'Opted out'),
         opt_in_at = COALESCE(contacts.opt_in_at, EXCLUDED.opt_in_at)
       RETURNING (xmax = 0) AS inserted`,
      [wa, str(l.name, 80), str(l.area, 80), str(l.source, 60) || "Import by " + user.name, stage, str(l.segment, 10) || "B2C", optIn],
    );
    if (r?.inserted) added++;
    else updated++;
  }
  return { added, updated, skipped };
}, "manager");
