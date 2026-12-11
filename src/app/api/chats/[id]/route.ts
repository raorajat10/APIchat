import { one, q } from "@/db";
import { ApiError, route, STAGES, str } from "@/lib/api";
import { logEvent, windowOpen } from "@/lib/messaging";

export const GET = route<{ id: string }>(async ({ params }) => {
  const id = Number(params.id);
  const contact = await one(
    `SELECT c.*, u.name AS assigned_name FROM contacts c LEFT JOIN users u ON u.id = c.assigned_to WHERE c.id = $1`,
    [id],
  );
  if (!contact) throw new ApiError(404, "Chat nahi mili.");
  const messages = await q(
    "SELECT id, direction, type, body, payload, status, error, sent_by, created_at FROM (SELECT * FROM messages WHERE contact_id = $1 ORDER BY id DESC LIMIT 300) m ORDER BY id",
    [id],
  );
  const visits = await q("SELECT id, area, visit_date::text AS visit_date, slot, status, reschedules FROM visits WHERE contact_id = $1 ORDER BY id DESC", [id]);
  // Shown inside the chat: times the bot stayed silent because of a limit, and the brochure going out.
  const notes = await q(
    `SELECT id, type, CASE WHEN type = 'brochure_sent' THEN 'Brochure bheja' ELSE data->>'label' END AS label, data->>'button' AS button, created_at
     FROM events WHERE contact_id = $1 AND type IN ('bot_limited', 'brochure_sent') ORDER BY id DESC LIMIT 100`,
    [id],
  );
  await q("UPDATE contacts SET unread_count = 0 WHERE id = $1 AND unread_count > 0", [id]);
  return { contact, messages, visits, notes, window_open: windowOpen(contact as { last_inbound_at: string | null }), now: Date.now() };
}, "agent", { manager: true });

export const PATCH = route<{ id: string }>(async ({ params, body, user }) => {
  const id = Number(params.id);
  const sets: string[] = [];
  const vals: unknown[] = [id];
  const set = (col: string, v: unknown) => sets.push(`${col} = $${vals.push(v)}`);
  if ("name" in body) set("name", str(body.name, 80));
  if ("area" in body) set("area", str(body.area, 80));
  if ("notes" in body) set("notes", str(body.notes, 2000));
  if ("stage" in body) {
    if (!STAGES.includes(String(body.stage))) throw new ApiError(400, "Stage galat hai.");
    set("stage", body.stage);
  }
  if ("starred" in body) set("starred", !!body.starred);
  if ("needs_human" in body) set("needs_human", !!body.needs_human);
  if ("chat_status" in body) {
    if (!["open", "closed"].includes(String(body.chat_status))) throw new ApiError(400, "Status galat hai.");
    set("chat_status", body.chat_status);
    if (body.chat_status === "closed") set("needs_human", false);
  }
  if ("snooze_hours" in body) {
    const h = Number(body.snooze_hours);
    if (!(h >= 0 && h <= 24 * 30)) throw new ApiError(400, "Snooze ka samay galat hai.");
    if (h > 0) sets.push(`snoozed_until = now() + ($${vals.push(String(h))} || ' hours')::interval`);
    else sets.push("snoozed_until = NULL");
  }
  if ("assigned_to" in body) set("assigned_to", body.assigned_to ? Number(body.assigned_to) : null);
  if ("opt_in" in body) {
    set("opt_in", !!body.opt_in);
    if (body.opt_in) sets.push("opt_in_at = now()");
  }
  if (!sets.length) throw new ApiError(400, "Kuch badalne ko nahi mila.");
  await q(`UPDATE contacts SET ${sets.join(", ")} WHERE id = $1`, vals);
  await logEvent(id, "contact_updated", body, user.name);
  return { ok: true };
}, "agent", { manager: true });
