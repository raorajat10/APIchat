import { one, q } from "@/db";
import type { Action, Effect } from "./flow";

// WhatsApp interest → Priyanshi's dialer (web app action `wa_lead`), 23 Dec 2026.
// Called after the customer's reply has gone out; a dialer problem never
// touches the chat. DIALER_URL and WA_LEAD_SECRET come from env only; the
// secret is never logged, stored or returned.

export type DialerEvent = "hot" | "visit" | "info" | "text";
export type DialerLead = { mobile: string; name?: string; event: DialerEvent; text?: string };

export const dialerConfigured = () => !!(process.env.DIALER_URL && process.env.WA_LEAD_SECRET);

const clean = (s: string) => {
  let out = s;
  for (const v of [process.env.WA_LEAD_SECRET, process.env.DIALER_URL]) if (v) out = out.split(v).join("***");
  return out.slice(0, 300);
};

// Never throws. Apps Script answers 200 even for its own errors, so the body is looked at too.
export async function pushToDialer(p: DialerLead): Promise<{ ok: boolean; error: string }> {
  const url = process.env.DIALER_URL, secret = process.env.WA_LEAD_SECRET;
  if (!url || !secret) return { ok: false, error: "DIALER_URL / WA_LEAD_SECRET Vercel mein set nahi" };
  let error = "";
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({ action: "wa_lead", secret, ...p }),
      redirect: "follow",
      signal: AbortSignal.timeout(20000),
    });
    const text = (await res.text()).trim();
    if (!res.ok) error = `HTTP ${res.status}`;
    else if (text.startsWith("<")) error = "Dialer ne web page lautaya (URL ya access galat)";
    else {
      try {
        const d = JSON.parse(text) as { ok?: unknown; success?: unknown; error?: unknown } | null;
        if (d && typeof d === "object" && (d.ok === false || d.success === false || d.error)) error = String(d.error || "dialer ne mana kiya");
      } catch {
        // plain text such as "ok"
      }
    }
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  error = clean(error);
  if (error) console.error("dialer push failed:", error);
  return { ok: !error, error };
}

// What one customer message means for the dialer; null = nothing to send
// ("अभी नहीं", STOP, START, the steps in between of a booking).
// key: once a day per number; a finished booking has its own key, so its
// details still go after the button press earlier that day.
export function dialerEventFor(action: Action, text: string, effects: Effect[] = []): { event: DialerEvent; key: string; text?: string } | null {
  const v = effects.find((e) => e.type === "book_visit" || e.type === "reschedule_visit");
  if (v && (v.type === "book_visit" || v.type === "reschedule_visit")) return { event: "visit", key: "visit_booked", text: `${v.area}, ${v.date}, ${v.slot}` };
  switch (action) {
    case "callback":
      return { event: "hot", key: "hot" };
    case "visit_start":
    case "booking_reminder":
    case "reschedule":
      return { event: "visit", key: "visit" };
    case "brochure":
    case "brochure_reminder":
    case "info:subsidy":
    case "info:loan":
    case "info:savings":
      return { event: "info", key: "info" };
    case "free_text":
      return { event: "text", key: "text", text: text.slice(0, 1000) };
    default:
      return null;
  }
}

// Sends one event unless it already went today (IST). A failed one may be
// tried again by the customer's next message or by the backfill.
export async function pushOnce(contactId: number, key: string, p: DialerLead): Promise<"sent" | "already" | "failed" | "off"> {
  if (!dialerConfigured()) return "off";
  const claim = await one(
    `INSERT INTO dialer_pushes (contact_id, key, day) VALUES ($1, $2, (now() AT TIME ZONE 'Asia/Kolkata')::date)
     ON CONFLICT (contact_id, key, day) DO UPDATE SET ok = NULL, error = '', created_at = now()
       WHERE dialer_pushes.ok = FALSE OR (dialer_pushes.ok IS NULL AND dialer_pushes.created_at < now() - interval '2 minutes') RETURNING contact_id`,
    [contactId, key],
  );
  if (!claim) return "already";
  const r = await pushToDialer(p);
  await q("UPDATE dialer_pushes SET ok = $3, error = $4 WHERE contact_id = $1 AND key = $2 AND day = (now() AT TIME ZONE 'Asia/Kolkata')::date", [contactId, key, r.ok, r.error]);
  return r.ok ? "sent" : "failed";
}

// ---- Old leads (backfill) ------------------------------------------------------

export const BACKFILL_FROM = "2026-12-09T00:00:00+05:30";
export type BackfillLead = { id: number; mobile: string; name: string; stage: string; event: DialerEvent; text: string };

// Customers who wrote or pressed a button since 9 Dec, are Interested / Hot /
// Visit booked or wait for a person, and never reached the dialer.
export async function backfillLeads(): Promise<BackfillLead[]> {
  const rows = await q<{ id: number; wa_id: string; name: string; stage: string; brochure: boolean; needs_human: boolean; visit: string | null; said: string | null }>(
    `SELECT c.id, c.wa_id, COALESCE(NULLIF(c.profile_name, ''), c.name) AS name, c.stage, c.brochure_sent_at IS NOT NULL AS brochure, c.needs_human,
       (SELECT v.area || ', ' || v.visit_date::text || ', ' || v.slot FROM visits v WHERE v.contact_id = c.id AND v.status <> 'cancelled' ORDER BY v.id DESC LIMIT 1) AS visit,
       (SELECT m.body FROM messages m WHERE m.contact_id = c.id AND m.direction = 'in' AND m.type = 'text' AND m.created_at >= $1::timestamptz ORDER BY m.id DESC LIMIT 1) AS said
     FROM contacts c
     WHERE c.last_inbound_at >= $1::timestamptz AND (c.stage IN ('Interested', 'Hot', 'Visit booked') OR c.needs_human)
       AND c.stage NOT IN ('Opted out', 'Wrong number', 'Not now')
       AND NOT EXISTS (SELECT 1 FROM dialer_pushes d WHERE d.contact_id = c.id AND d.ok)
     ORDER BY c.last_inbound_at DESC`,
    [BACKFILL_FROM],
  );
  return rows.map((r) => {
    const event: DialerEvent = r.stage === "Visit booked" ? "visit" : r.stage === "Hot" ? "hot" : r.needs_human && r.said ? "text" : r.brochure ? "info" : r.stage === "Interested" ? "visit" : "text";
    const text = event === "visit" ? (r.stage === "Visit booked" ? r.visit ?? "" : "") : event === "text" ? (r.said ?? "").slice(0, 1000) : "";
    return { id: r.id, mobile: r.wa_id, name: r.name, stage: r.stage, event, text };
  });
}

// One call works for about 40 seconds and reports what is left; the leads
// already sent are not in the next call's list. Three failures in a row stop it.
export async function runBackfill(budgetMs = 38000): Promise<{ sent: number; failed: number; left: number; error: string }> {
  const list = await backfillLeads();
  const started = Date.now();
  const out = { sent: 0, failed: 0, left: list.length, error: "" };
  let streak = 0;
  for (const l of list) {
    if (Date.now() - started > budgetMs || streak >= 3) break;
    const r = await pushOnce(l.id, l.stage === "Visit booked" ? "visit_booked" : l.event, { mobile: l.mobile, name: l.name, event: l.event, ...(l.text ? { text: l.text } : {}) });
    if (r === "sent") {
      out.sent++;
      streak = 0;
    } else if (r === "failed" || r === "off") {
      out.failed++;
      streak++;
    }
  }
  if (out.failed) out.error = (await one<{ error: string }>("SELECT error FROM dialer_pushes WHERE ok = FALSE ORDER BY created_at DESC LIMIT 1"))?.error ?? "";
  out.left = (await backfillLeads()).length;
  return out;
}
