import { q } from "@/db";
import { ApiError, route, str } from "@/lib/api";

// Saved answers the team reuses in the inbox. Everyone can use them;
// managers and admins add and remove them.
export const GET = route(async () => ({ replies: await q("SELECT id, title, body FROM canned_replies ORDER BY title") }), "agent", { manager: true });

export const POST = route(async ({ body, user }) => {
  const title = str(body.title, 60);
  const text = str(body.body, 4000);
  if (!title || !text) throw new ApiError(400, "Title aur message dono bharein.");
  await q("INSERT INTO canned_replies (title, body, created_by) VALUES ($1, $2, $3)", [title, text, user.id]);
  return { ok: true };
}, "admin");

export const DELETE = route(async ({ url }) => {
  const id = Number(url.searchParams.get("id"));
  if (!id) throw new ApiError(400, "Id nahi mili.");
  await q("DELETE FROM canned_replies WHERE id = $1", [id]);
  return { ok: true };
}, "admin");
