import { after } from "next/server";
import { q } from "@/db";
import { route, str } from "@/lib/api";
import { kickCampaigns } from "@/lib/campaigns";

export const GET = route(async ({ url, user }) => {
  // Every open screen polls this, so a running campaign keeps going while the team works.
  after(() => kickCampaigns());
  const f = url.searchParams.get("filter") || "all";
  const search = str(url.searchParams.get("q"), 60);
  const where: string[] = ["c.last_message_at IS NOT NULL"];
  const params: unknown[] = [];
  if (f === "unread") where.push("c.unread_count > 0");
  const awake = "(c.snoozed_until IS NULL OR c.snoozed_until < now())";
  if (f === "needs") where.push(`c.needs_human AND c.chat_status = 'open' AND ${awake}`);
  if (f === "snoozed") where.push("c.snoozed_until > now()");
  if (f === "mine") where.push(`c.assigned_to = $${params.push(user.id)}`);
  if (f === "open") where.push("c.chat_status = 'open'");
  if (f === "closed") where.push("c.chat_status = 'closed'");
  if (f === "starred") where.push("c.starred");
  if (f === "window") where.push("c.last_inbound_at > now() - interval '24 hours'");
  if (search) {
    const i = params.push("%" + search.toLowerCase() + "%");
    where.push(`(lower(c.name) LIKE $${i} OR lower(c.profile_name) LIKE $${i} OR c.wa_id LIKE $${i})`);
  }
  const chats = await q(
    `SELECT c.id, c.wa_id, c.name, c.profile_name, c.stage, c.starred, c.needs_human, c.chat_status, c.unread_count,
            c.last_message_text, c.last_message_dir, c.last_message_at, c.last_inbound_at, c.assigned_to, u.name AS assigned_name,
            (c.snoozed_until > now()) AS snoozed
     FROM contacts c LEFT JOIN users u ON u.id = c.assigned_to
     WHERE ${where.join(" AND ")} ORDER BY c.last_message_at DESC LIMIT 200`,
    params,
  );
  const counts = await q(
    `SELECT count(*) FILTER (WHERE unread_count > 0)::int AS unread,
            count(*) FILTER (WHERE needs_human AND chat_status = 'open' AND (snoozed_until IS NULL OR snoozed_until < now()))::int AS needs FROM contacts WHERE last_message_at IS NOT NULL`,
  );
  return { chats, counts: counts[0] };
}, "agent", { manager: true });
