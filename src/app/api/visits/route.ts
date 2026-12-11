import { q } from "@/db";
import { ApiError, route, str } from "@/lib/api";
import { syncVisitToSheet } from "@/lib/inbound";

export const GET = route(async () => {
  const visits = await q(
    `SELECT v.id, v.area, v.visit_date::text AS visit_date, v.slot, v.status, v.notes, v.sheet_synced, v.sheet_error, v.created_at, v.assigned_to,
            c.id AS contact_id, c.wa_id, c.name, c.profile_name, u.name AS assigned_name
     FROM visits v JOIN contacts c ON c.id = v.contact_id LEFT JOIN users u ON u.id = v.assigned_to
     ORDER BY v.visit_date DESC, v.id DESC LIMIT 500`,
  );
  return { visits };
}, "agent", { manager: true });

// Manager may change only the status (and retry the Sheet sync); owner and notes stay with agents and admin.
export const PATCH = route(async ({ body, user }) => {
  const id = Number(body.id);
  if (!id) throw new ApiError(400, "Visit id nahi mili.");
  if (user.role === "manager" && ("assigned_to" in body || "notes" in body)) throw new ApiError(403, "Aapko iski permission nahi hai.");
  if (body.resync) return { ok: await syncVisitToSheet(id) };
  const sets: string[] = [];
  const vals: unknown[] = [id];
  if ("status" in body) {
    if (!["booked", "confirmed", "done", "cancelled", "no-show"].includes(String(body.status))) throw new ApiError(400, "Status galat hai.");
    sets.push(`status = $${vals.push(body.status)}`);
  }
  if ("assigned_to" in body) sets.push(`assigned_to = $${vals.push(body.assigned_to ? Number(body.assigned_to) : null)}`);
  if ("notes" in body) sets.push(`notes = $${vals.push(str(body.notes, 1000))}`);
  if (!sets.length) throw new ApiError(400, "Kuch badalne ko nahi mila.");
  await q(`UPDATE visits SET ${sets.join(", ")} WHERE id = $1`, vals);
  return { ok: true };
}, "agent", { manager: true });
