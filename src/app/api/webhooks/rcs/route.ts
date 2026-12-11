import { createHash, timingSafeEqual } from "node:crypto";
import { one, q } from "@/db";

export const dynamic = "force-dynamic";

// RCS delivery / click statuses from Authkey ("Configure Webhook", channel RCS).
// Authkey cannot send a header, so the secret is in the URL:
//   https://<app>/api/webhooks/rcs?token=<RCS_WEBHOOK_SECRET>
// It adds Mobile, Status, Log ID and Time, as query parameters (GET) or in
// the body (POST, JSON or form). The exact field names are not documented yet:
// the first 5 calls are logged (token hidden) and several spellings are read.
// Also accepted: { "statuses": [{ "id", "status", "error" }] } (generic).
// The "Rcs Conversation" channel (customer replies) is not handled here yet.

const RANK: Record<string, number> = { queued: 0, sent: 1, delivered: 2, clicked: 3 };

function secretOk(given: string | null): boolean {
  const secret = process.env.RCS_WEBHOOK_SECRET;
  if (!secret || !given) return false;
  // Compare hashes: equal length, constant time.
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(secret).digest();
  return timingSafeEqual(a, b);
}

// Provider words → our rcs_status; anything else (submitted, sent...) is ignored.
function mapStatus(s: string): "delivered" | "clicked" | "failed" | null {
  const v = s.toLowerCase().replace(/[^a-z]/g, "");
  if (/^(delivered|deliver|read|seen|displayed)$/.test(v)) return "delivered";
  if (/^(clicked|click|suggestionclicked|suggestion|reply|replied|buttonclicked)$/.test(v)) return "clicked";
  if (/^(failed|fail|undelivered|rejected|expired|error|notdelivered)$/.test(v)) return "failed";
  return null;
}

type Item = { id: string; mobile: string; status: string; error: string };

// Reads one item from a flat map, whatever the spelling (Log ID, logid, log_id, ...).
function fromFlat(m: Record<string, unknown>): Item {
  const get = (...names: string[]) => {
    for (const [k, v] of Object.entries(m)) if (names.includes(k.toLowerCase().replace(/[\s_-]/g, ""))) return v == null ? "" : String(v);
    return "";
  };
  return {
    id: get("logid", "id", "messageid", "msgid", "requestid").slice(0, 200),
    mobile: get("mobile", "dest", "number", "phone", "to").replace(/\D/g, "").slice(-10),
    status: get("status", "event", "deliverystatus"),
    error: get("error", "desc", "reason", "message").slice(0, 300),
  };
}

async function apply(it: Item): Promise<number> {
  const status = mapStatus(it.status);
  if (!status) return 0;
  // By Authkey's log id; if it is unknown, the latest RCS to that mobile (last 3 days).
  let row = it.id ? await one<{ id: number; rcs_status: string }>("SELECT id, rcs_status FROM campaign_recipients WHERE rcs_message_id = $1", [it.id]) : null;
  if (!row && it.mobile.length === 10) {
    row = await one<{ id: number; rcs_status: string }>(
      `SELECT r.id, r.rcs_status FROM campaign_recipients r JOIN contacts c ON c.id = r.contact_id
       WHERE c.wa_id = $1 AND r.rcs_status IN ('sent', 'delivered', 'clicked') AND r.rcs_sent_at > now() - interval '3 days'
       ORDER BY r.rcs_sent_at DESC LIMIT 1`,
      ["91" + it.mobile],
    );
  }
  if (!row) return 0;
  if (status === "failed") {
    if (!["sent", "delivered"].includes(row.rcs_status)) return 0;
    await q("UPDATE campaign_recipients SET rcs_status = 'failed', rcs_error = $2 WHERE id = $1", [row.id, it.error || "failed"]);
    return 1;
  }
  // Statuses can arrive out of order; never move backwards.
  if ((RANK[row.rcs_status] ?? 9) >= RANK[status]) return 0;
  await q("UPDATE campaign_recipients SET rcs_status = $2 WHERE id = $1", [row.id, status]);
  return 1;
}

// The first 5 calls are logged (token hidden), to learn the exact field names.
async function logRaw(method: string, url: URL, body: string) {
  const n = await one<{ n: number }>(
    `INSERT INTO settings (key, value) VALUES ('rcs_webhook_logged', '1'::jsonb)
     ON CONFLICT (key) DO UPDATE SET value = to_jsonb((settings.value #>> '{}')::int + 1) RETURNING (value #>> '{}')::int AS n`,
  );
  if ((n?.n ?? 99) > 5) return;
  const u = new URL(url);
  u.searchParams.delete("token");
  const secret = process.env.RCS_WEBHOOK_SECRET ?? "";
  const clean = (s: string) => (secret ? s.split(secret).join("***") : s).slice(0, 2000);
  console.log(`[rcs webhook ${n?.n}/5] ${method} ${clean(u.pathname + u.search)} body: ${clean(body)}`);
}

async function handle(req: Request): Promise<Response> {
  const url = new URL(req.url);
  if (!secretOk(url.searchParams.get("token") ?? req.headers.get("x-rcs-webhook-secret"))) return new Response("Unauthorized", { status: 401 });
  let updated = 0;
  try {
    const raw = req.method === "POST" ? await req.text() : "";
    await logRaw(req.method, url, raw).catch(() => null);
    const items: Item[] = [];
    const query = Object.fromEntries([...url.searchParams.entries()].filter(([k]) => k !== "token"));
    if (Object.keys(query).length) items.push(fromFlat(query));
    if (raw) {
      let data: unknown = null;
      try {
        data = JSON.parse(raw);
      } catch {
        data = Object.fromEntries(new URLSearchParams(raw).entries());
      }
      const list = Array.isArray(data) ? data : data && typeof data === "object" && Array.isArray((data as { statuses?: unknown }).statuses) ? (data as { statuses: unknown[] }).statuses : [data];
      for (const x of list.slice(0, 500)) if (x && typeof x === "object") items.push(fromFlat(x as Record<string, unknown>));
    }
    for (const it of items) updated += await apply(it);
  } catch (e) {
    console.error("rcs webhook error", e instanceof Error ? e.message : String(e));
  }
  // 200 after the secret check, so the provider does not retry forever.
  return Response.json({ ok: true, updated });
}

export const GET = handle;
export const POST = handle;
