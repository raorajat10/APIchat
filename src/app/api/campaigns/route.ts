import { one, q } from "@/db";
import { ApiError, route, STAGES, str } from "@/lib/api";
import { addRecipients, ELIGIBLE } from "@/lib/campaigns";

export const GET = route(async ({ url }) => {
  if (url.searchParams.get("preview")) {
    const stages = (url.searchParams.get("stages") || "").split(",").filter((s) => STAGES.includes(s));
    const params: unknown[] = [];
    const area = str(url.searchParams.get("area"), 80);
    let extra = stages.length ? ` AND c.stage = ANY($${params.push(stages)}::text[])` : "";
    // Same filters as addRecipients(), so the count matches the leads that will be added.
    if (area) extra += ` AND lower(c.area) = lower($${params.push(area)})`;
    const r = await one<{ n: number }>(`SELECT count(*)::int AS n FROM contacts c WHERE ${ELIGIBLE} ${extra}`, params);
    return { eligible: r?.n ?? 0 };
  }
  const campaigns = await q(
    `SELECT c.*, u.name AS created_by_name,
       count(r.id)::int AS total,
       count(r.id) FILTER (WHERE r.status IN ('sent','delivered','read'))::int AS sent,
       count(r.id) FILTER (WHERE r.status IN ('delivered','read'))::int AS delivered,
       count(r.id) FILTER (WHERE r.status = 'read')::int AS read,
       count(r.id) FILTER (WHERE r.status = 'failed')::int AS failed,
       count(r.id) FILTER (WHERE r.status = 'skipped')::int AS skipped,
       (SELECT count(DISTINCT m.contact_id)::int FROM messages m JOIN campaign_recipients r2 ON r2.contact_id = m.contact_id AND r2.campaign_id = c.id
          WHERE m.direction = 'in' AND m.created_at > r2.sent_at) AS replied
     FROM campaigns c LEFT JOIN campaign_recipients r ON r.campaign_id = c.id LEFT JOIN users u ON u.id = c.created_by
     GROUP BY c.id, u.name ORDER BY c.id DESC LIMIT 100`,
  );
  return { campaigns };
});

export const POST = route(async ({ body, user }) => {
  const name = str(body.name, 80);
  const template = str(body.template_name, 120).toLowerCase();
  if (!name || !/^[a-z0-9_]+$/.test(template)) throw new ApiError(400, "Campaign ka naam aur approved template ka sahi naam (jaise sarvatra_zero_investment) bharein.");
  const image = str(body.header_image_url, 500);
  if (image && !/^https:\/\//.test(image)) throw new ApiError(400, "Header image ka link https:// se shuru hona chahiye.");
  const params = (Array.isArray(body.body_params) ? (body.body_params as unknown[]) : []).slice(0, 10).map((p) => str(p, 1000));
  if (params.some((p) => !p)) throw new ApiError(400, "Template ke saare variables bharein.");
  const stages = (Array.isArray(body.stages) ? (body.stages as unknown[]).map(String) : []).filter((s) => STAGES.includes(s));
  const c = await one<{ id: number }>(
    "INSERT INTO campaigns (name, template_name, template_language, header_image_url, body_params, created_by) VALUES ($1, $2, $3, $4, $5::jsonb, $6) RETURNING id",
    [name, template, str(body.template_language, 10) || "hi", image, JSON.stringify(params), user.id],
  );
  const recipients = await addRecipients(c!.id, stages, str(body.area, 80));
  return { id: c!.id, recipients };
}, "manager");
