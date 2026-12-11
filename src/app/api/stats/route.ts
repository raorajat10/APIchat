import { one, q } from "@/db";
import { route } from "@/lib/api";

export const GET = route(async () => {
  const s = await one(
    `SELECT (SELECT count(*)::int FROM contacts) AS leads,
       (SELECT count(*)::int FROM contacts WHERE opt_in) AS opted_in,
       (SELECT count(*)::int FROM contacts WHERE needs_human AND chat_status = 'open') AS needs_reply,
       (SELECT count(*)::int FROM messages WHERE direction = 'out' AND created_at > now() - interval '7 days') AS sent_7d,
       (SELECT count(*)::int FROM messages WHERE direction = 'in' AND created_at > now() - interval '7 days') AS received_7d,
       (SELECT count(*)::int FROM visits WHERE created_at > now() - interval '7 days') AS visits_7d,
       (SELECT count(*)::int FROM visits WHERE status IN ('booked','confirmed') AND visit_date >= (now() AT TIME ZONE 'Asia/Kolkata')::date) AS visits_upcoming,
       -- Bot messages that went out (each is a paid service message). IST day / IST week from Monday.
       (SELECT count(*)::int FROM messages WHERE sent_by = 'bot' AND status <> 'failed'
          AND created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata') AS auto_today,
       (SELECT count(*)::int FROM messages WHERE sent_by = 'bot' AND status <> 'failed'
          AND created_at >= date_trunc('week', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata') AS auto_week,
       (SELECT count(*)::int FROM events WHERE type = 'bot_limited'
          AND created_at >= date_trunc('week', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata') AS limited_week`,
  );
  const stages = await q("SELECT stage, count(*)::int AS n FROM contacts GROUP BY stage ORDER BY n DESC");
  return { stats: s, stages };
}, "agent", { manager: true });
