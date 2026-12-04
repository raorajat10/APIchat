import { one, q } from "@/db";
import { Outbound, previewText, sendWhatsApp } from "./whatsapp";

export type Contact = {
  id: number;
  wa_id: string;
  name: string;
  profile_name: string;
  area: string;
  stage: string;
  opt_in: boolean;
  assigned_to: number | null;
  needs_human: boolean;
  bot_paused_until: string | Date | null;
  flow_state: unknown;
  last_inbound_at: string | Date | null;
  brochure_sent_at?: string | Date | null;
};

export const WINDOW_MS = 24 * 60 * 60 * 1000;

export function normalizeWaId(v: string): string {
  let d = String(v || "").replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  if (d.length === 10) d = "91" + d;
  return d;
}

export function windowOpen(c: { last_inbound_at: string | Date | null }, now = Date.now()): boolean {
  return !!c.last_inbound_at && now - new Date(c.last_inbound_at).getTime() < WINDOW_MS;
}

export async function logEvent(contactId: number | null, type: string, data: unknown, actor = "system") {
  await q("INSERT INTO events (contact_id, type, data, actor) VALUES ($1, $2, $3::jsonb, $4)", [contactId, type, JSON.stringify(data ?? {}), actor]);
}

// Sends one message to a contact and records it. Free-form messages are only
// allowed inside the 24-hour window; templates can go any time.
export async function sendToContact(
  contact: Pick<Contact, "id" | "wa_id" | "last_inbound_at">,
  m: Outbound,
  opts: { sentBy: string; campaignId?: number | null } = { sentBy: "bot" },
): Promise<{ ok: boolean; error?: string; messageId?: number }> {
  if (m.kind !== "template" && !windowOpen(contact)) {
    return { ok: false, error: "24 ghante ki window band hai. Sirf approved template bheja ja sakta hai." };
  }
  const res = await sendWhatsApp(contact.wa_id, m);
  const body = previewText(m);
  const row = await one<{ id: number }>(
    `INSERT INTO messages (contact_id, direction, type, body, payload, wa_message_id, status, error, sent_by, campaign_id)
     VALUES ($1, 'out', $2, $3, $4::jsonb, $5, $6, $7, $8, $9) RETURNING id`,
    [
      contact.id,
      m.kind,
      body,
      JSON.stringify(m),
      res.ok ? res.id : null,
      res.ok ? "sent" : "failed",
      res.ok ? "" : res.error,
      opts.sentBy,
      opts.campaignId ?? null,
    ],
  );
  if (res.ok) {
    await q("UPDATE contacts SET last_message_text = $2, last_message_dir = 'out', last_message_at = now() WHERE id = $1", [contact.id, body.slice(0, 200)]);
  }
  return res.ok ? { ok: true, messageId: row?.id } : { ok: false, error: res.error, messageId: row?.id };
}
