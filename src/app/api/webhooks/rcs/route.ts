import { createHash, timingSafeEqual } from "node:crypto";
import { q } from "@/db";

export const dynamic = "force-dynamic";

// RCS delivery / click statuses. A frame only: the body format is filled in
// once the RCS provider is chosen. For now it accepts
//   { "statuses": [{ "id": "<provider message id>", "status": "delivered" | "clicked" | "failed", "error": "..." }] }
// The caller must send the header  x-rcs-webhook-secret: <RCS_WEBHOOK_SECRET>.

const RANK: Record<string, number> = { queued: 0, sent: 1, delivered: 2, clicked: 3 };

function secretOk(header: string | null): boolean {
  const secret = process.env.RCS_WEBHOOK_SECRET;
  if (!secret || !header) return false;
  // Compare hashes: equal length, constant time.
  const a = createHash("sha256").update(header).digest();
  const b = createHash("sha256").update(secret).digest();
  return timingSafeEqual(a, b);
}

export async function POST(req: Request) {
  if (!secretOk(req.headers.get("x-rcs-webhook-secret"))) return new Response("Unauthorized", { status: 401 });
  let updated = 0;
  try {
    const body = (await req.json()) as { statuses?: { id?: unknown; status?: unknown; error?: unknown }[] };
    for (const s of (body.statuses ?? []).slice(0, 500)) {
      const id = typeof s.id === "string" ? s.id.slice(0, 200) : "";
      const status = typeof s.status === "string" ? s.status : "";
      if (!id || !["delivered", "clicked", "failed"].includes(status)) continue;
      const rows =
        status === "failed"
          ? await q("UPDATE campaign_recipients SET rcs_status = 'failed', rcs_error = $2 WHERE rcs_message_id = $1 AND rcs_status IN ('sent', 'delivered') RETURNING id", [id, String(s.error ?? "failed").slice(0, 300)])
          : // Statuses can arrive out of order; never move backwards.
            await q(
              `UPDATE campaign_recipients SET rcs_status = $2 WHERE rcs_message_id = $1
                 AND COALESCE(CASE rcs_status WHEN 'queued' THEN 0 WHEN 'sent' THEN 1 WHEN 'delivered' THEN 2 WHEN 'clicked' THEN 3 END, 9) < $3 RETURNING id`,
              [id, status, RANK[status]],
            );
      updated += rows.length;
    }
  } catch (e) {
    console.error("rcs webhook error", e instanceof Error ? e.message : String(e));
  }
  // 200 after the secret check, like the WhatsApp webhook, so the provider does not retry forever.
  return Response.json({ ok: true, updated });
}
