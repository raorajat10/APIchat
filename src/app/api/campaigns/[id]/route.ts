import { one, q } from "@/db";
import { ApiError, route, str } from "@/lib/api";
import { logEvent } from "@/lib/messaging";

// Edit a campaign that is not sending: name, header image, template variables.
// The template itself can change only while it is a draft. The list of leads
// was fixed when the campaign was created.
export const PATCH = route<{ id: string }>(async ({ params, body, user }) => {
  const id = Number(params.id);
  const c = await one<{ status: string }>("SELECT status FROM campaigns WHERE id = $1", [id]);
  if (!c) throw new ApiError(404, "Campaign nahi mila.");
  if (!["draft", "paused"].includes(c.status)) throw new ApiError(400, "Sirf draft ya paused campaign badla ja sakta hai. Chalte campaign ko pehle Pause karein.");
  const sets: string[] = [];
  const vals: unknown[] = [id];
  const set = (col: string, v: unknown, cast = "") => sets.push(`${col} = $${vals.push(v)}${cast}`);
  if ("name" in body) {
    const name = str(body.name, 80);
    if (!name) throw new ApiError(400, "Campaign ka naam bharein.");
    set("name", name);
  }
  if ("header_image_url" in body) {
    const image = str(body.header_image_url, 500);
    if (image && !/^https:\/\//.test(image)) throw new ApiError(400, "Header image ka link https:// se shuru hona chahiye.");
    set("header_image_url", image);
  }
  if ("body_params" in body) {
    const p = (Array.isArray(body.body_params) ? (body.body_params as unknown[]) : []).slice(0, 10).map((x) => str(x, 1000));
    if (p.some((x) => !x)) throw new ApiError(400, "Template ke saare variables bharein.");
    set("body_params", JSON.stringify(p), "::jsonb");
  }
  if ("template_name" in body) {
    if (c.status !== "draft") throw new ApiError(400, "Template sirf draft campaign mein badla ja sakta hai.");
    const t = str(body.template_name, 120).toLowerCase();
    if (!/^[a-z0-9_]+$/.test(t)) throw new ApiError(400, "Template ka naam sahi nahi hai.");
    set("template_name", t);
    set("template_language", str(body.template_language, 10) || "hi");
  }
  if (!sets.length) throw new ApiError(400, "Kuch badalne ko nahi mila.");
  await q(`UPDATE campaigns SET ${sets.join(", ")} WHERE id = $1`, vals);
  await logEvent(null, "campaign_edited", { id, ...body }, user.name);
  return { ok: true };
}, "manager");

// Delete a campaign that is not sending. Messages already sent stay in the
// chats; only the campaign and its report go.
export const DELETE = route<{ id: string }>(async ({ params, user }) => {
  const id = Number(params.id);
  const c = await one<{ status: string; name: string }>("SELECT status, name FROM campaigns WHERE id = $1", [id]);
  if (!c) throw new ApiError(404, "Campaign nahi mila.");
  if (c.status === "running" || c.status === "scheduled") throw new ApiError(400, "Chalta campaign delete nahi hota. Pehle Pause ya Cancel karein.");
  const sending = await one<{ n: number }>("SELECT count(*)::int AS n FROM campaign_recipients WHERE campaign_id = $1 AND status = 'sending'", [id]);
  if (sending?.n) throw new ApiError(400, "Is campaign ka ek batch abhi ja raha hai. Ek minute baad try karein.");
  await q("DELETE FROM campaigns WHERE id = $1", [id]);
  await logEvent(null, "campaign_deleted", { id, name: c.name, status: c.status }, user.name);
  return { ok: true };
}, "manager");
