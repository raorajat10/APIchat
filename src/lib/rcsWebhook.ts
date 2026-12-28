import { createHash, timingSafeEqual } from "node:crypto";
import { one, q } from "@/db";
import { STOP_WORDS } from "@/lib/flow";
import { logEvent } from "@/lib/messaging";

// RCS delivery / read / click statuses and customer replies from Authkey
// ("Configure Webhook", channels RCS and "Rcs Conversation").
// Authkey cannot send a header, and with "Is JSON" it drops everything after
// "?" in the saved URL (seen 28 Dec 2026), so the secret is part of the path:
//   https://<app>/api/webhooks/rcs/<RCS_WEBHOOK_SECRET>
// The older ?token=<secret> and the header x-rcs-webhook-secret still work.
// It adds Mobile, Status, Log ID and Time, as query parameters (GET) or in
// the body (POST, JSON or form). The exact field names are not documented:
// several spellings are read, and the last 30 raw calls (token hidden) are kept
// in rcs_webhook_calls and shown on /rcs, to fix the parsing after a real test.
// Also accepted: { "statuses": [{ "id", "status", "error" }] } (generic).

type Status = "delivered" | "read" | "clicked" | "failed";
const RANK: Record<string, number> = { queued: 0, failed: 0, sent: 1, delivered: 2, read: 3, clicked: 4 };

function secretOk(given: string | null): boolean {
  const secret = process.env.RCS_WEBHOOK_SECRET;
  if (!secret || !given) return false;
  // Compare hashes: equal length, constant time.
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(secret).digest();
  return timingSafeEqual(a, b);
}

const word = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");

// Provider words → our status; anything else (submitted, sent...) is ignored.
function mapStatus(s: string): Status | null {
  const v = word(s);
  if (/^(delivered|deliver)$/.test(v)) return "delivered";
  if (/^(read|seen|displayed)$/.test(v)) return "read";
  if (/^(clicked|click|suggestionclicked|suggestion|reply|replied|buttonclicked)$/.test(v)) return "clicked";
  if (/^(failed|fail|undelivered|rejected|expired|error|notdelivered)$/.test(v)) return "failed";
  return null;
}

type Flat = Record<string, unknown>;
type Item = { id: string; mobile: string; status: string; error: string; text: string };

// Reads one item from a flat map, whatever the spelling (Log ID, logid, log_id, ...).
function fromFlat(m: Flat): Item {
  const get = (...names: string[]) => {
    for (const n of names) for (const [k, v] of Object.entries(m)) if (k.toLowerCase().replace(/[\s_-]/g, "") === n && v != null && String(v)) return String(v);
    return "";
  };
  const status = get("status", "event", "deliverystatus", "eventtype");
  // A customer's reply: no delivery status, or a status word that says so.
  const isReply = !status || /^(reply|replied|suggestion|suggestionclicked|inbound|incoming|received|usermessage|message|text|conversation)$/.test(word(status));
  return {
    id: get("logid", "messageid", "msgid", "requestid", "id").slice(0, 200),
    mobile: get("mobile", "dest", "msisdn", "phone", "number", "from", "to").replace(/\D/g, "").slice(-10),
    status,
    error: get("error", "apiresponse", "desc", "reason", "message").slice(0, 300),
    text: isReply ? get("text", "reply", "usertext", "usermessage", "content", "body", "message", "suggestiontext", "postbackdata").trim().slice(0, 1000) : "",
  };
}

// One flat map per message, however the body is nested: a list inside an
// object gives one item per entry, a plain nested object is merged in.
function flatten(v: unknown, base: Flat = {}, depth = 0): Flat[] {
  if (depth > 5) return [];
  if (Array.isArray(v)) return v.slice(0, 500).flatMap((x) => flatten(x, base, depth + 1));
  if (!v || typeof v !== "object") return [];
  const flat: Flat = { ...base };
  const lists: unknown[][] = [];
  const walk = (o: Flat, d: number, top: boolean) => {
    for (const [k, x] of Object.entries(o)) {
      if (Array.isArray(x)) {
        if (x.some((y) => y && typeof y === "object")) lists.push(x);
      } else if (x && typeof x === "object") {
        if (d < 5) walk(x as Flat, d + 1, false);
      } else if (top || !(k in flat)) flat[k] = x;
    }
  };
  walk(v as Flat, 0, true);
  return lists.length ? lists.flatMap((l) => flatten(l, flat, depth + 1)) : [flat];
}

async function apply(it: Item): Promise<number> {
  const status = mapStatus(it.status);
  if (!status) return 0;
  type LogRow = { id: number; status: string; kind: string; recipient_id: number | null };
  // By Authkey's log id; if it is unknown, the latest RCS to that mobile (last 3 days).
  let log = it.id ? await one<LogRow>("SELECT id, status, kind, recipient_id FROM rcs_messages WHERE message_id = $1 ORDER BY id DESC LIMIT 1", [it.id]) : null;
  let row = it.id ? await one<{ id: number; rcs_status: string }>("SELECT id, rcs_status FROM campaign_recipients WHERE rcs_message_id = $1", [it.id]) : null;
  if (!log && !row && it.mobile.length === 10) {
    log = await one<LogRow>("SELECT id, status, kind, recipient_id FROM rcs_messages WHERE wa_id = $1 AND created_at > now() - interval '3 days' ORDER BY id DESC LIMIT 1", ["91" + it.mobile]);
    if (!log) {
      row = await one<{ id: number; rcs_status: string }>(
        `SELECT r.id, r.rcs_status FROM campaign_recipients r JOIN contacts c ON c.id = r.contact_id
         WHERE c.wa_id = $1 AND r.rcs_status IN ('sent', 'delivered', 'clicked') AND r.rcs_sent_at > now() - interval '3 days'
         ORDER BY r.rcs_sent_at DESC LIMIT 1`,
        ["91" + it.mobile],
      );
    }
  }
  if (!row && log?.recipient_id) row = await one<{ id: number; rcs_status: string }>("SELECT id, rcs_status FROM campaign_recipients WHERE id = $1", [log.recipient_id]);
  let changed = 0;
  if (log) changed = await applyLog(log, status, it.error);
  if (row) changed = (await applyRecipient(row, status, it.error)) || changed;
  return changed;
}

async function applyLog(log: { id: number; status: string }, status: Status, error: string): Promise<number> {
  if (status === "failed") {
    if (!["sent", "delivered"].includes(log.status)) return 0;
    await q("UPDATE rcs_messages SET status = 'failed', failed_at = now(), error = $2 WHERE id = $1", [log.id, error || "failed"]);
    return 1;
  }
  // Statuses can arrive out of order: times are filled in, the status never moves back.
  await q(
    `UPDATE rcs_messages SET delivered_at = COALESCE(delivered_at, now()), read_at = CASE WHEN $2 = 'delivered' THEN read_at ELSE COALESCE(read_at, now()) END,
       status = CASE WHEN $3::boolean THEN $2 ELSE status END WHERE id = $1`,
    [log.id, status, (RANK[log.status] ?? 9) < RANK[status]],
  );
  return 1;
}

// Campaign rows keep their old words: "read" is counted as delivered there.
async function applyRecipient(row: { id: number; rcs_status: string }, s: Status, error: string): Promise<number> {
  const status = s === "read" ? "delivered" : s;
  if (status === "failed") {
    if (!["sent", "delivered"].includes(row.rcs_status)) return 0;
    await q("UPDATE campaign_recipients SET rcs_status = 'failed', rcs_error = $2 WHERE id = $1", [row.id, error || "failed"]);
    return 1;
  }
  if (row.rcs_status === "failed" || (RANK[row.rcs_status] ?? 9) >= RANK[status]) return 0;
  await q("UPDATE campaign_recipients SET rcs_status = $2 WHERE id = $1", [row.id, status]);
  return 1;
}

// A customer's reply on RCS: shown on /rcs. STOP works here as on WhatsApp.
async function saveReply(it: Item): Promise<number> {
  if (!it.text || it.mobile.length !== 10) return 0;
  const wa = "91" + it.mobile;
  await q("INSERT INTO rcs_replies (wa_id, body) VALUES ($1, $2)", [wa, it.text]);
  if (STOP_WORDS.includes(it.text.toLowerCase().replace(/\s+/g, " "))) {
    const c = await one<{ id: number }>("UPDATE contacts SET opt_in = FALSE, stage = 'Opted out' WHERE wa_id = $1 RETURNING id", [wa]);
    if (c) await logEvent(c.id, "opt_out", { reason: "RCS par STOP likha" });
  }
  return 1;
}

// Keeps the raw call (token hidden) so the exact field names can be read on /rcs.
async function saveRaw(method: string, url: URL, body: string): Promise<number | null> {
  const u = new URL(url);
  u.searchParams.delete("token");
  const secret = process.env.RCS_WEBHOOK_SECRET ?? "";
  const clean = (s: string) => (secret ? s.split(secret).join("***") : s).slice(0, 2000);
  const r = await one<{ id: number }>("INSERT INTO rcs_webhook_calls (method, raw) VALUES ($1, $2) RETURNING id", [method, [clean(u.search), clean(body)].filter(Boolean).join("\n")]);
  await q("DELETE FROM rcs_webhook_calls WHERE id <= $1", [(r?.id ?? 0) - 30]);
  return r?.id ?? null;
}

export async function handleRcsWebhook(req: Request, pathToken?: string): Promise<Response> {
  const url = new URL(req.url);
  if (!secretOk(pathToken ?? url.searchParams.get("token") ?? req.headers.get("x-rcs-webhook-secret"))) return new Response("Unauthorized", { status: 401 });
  let updated = 0;
  let replies = 0;
  try {
    const raw = req.method === "POST" ? await req.text() : "";
    const callId = await saveRaw(req.method, url, raw).catch(() => null);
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
      for (const f of flatten(data).slice(0, 500)) items.push(fromFlat(f));
    }
    for (const it of items) {
      updated += await apply(it);
      replies += await saveReply(it);
    }
    if (callId) await q("UPDATE rcs_webhook_calls SET result = $2 WHERE id = $1", [callId, updated || replies ? `status ${updated}, reply ${replies}` : "samajh nahi aaya"]);
  } catch (e) {
    console.error("rcs webhook error", e instanceof Error ? e.message : String(e));
  }
  // 200 after the secret check, so the provider does not retry forever.
  return Response.json({ ok: true, updated, replies });
}
