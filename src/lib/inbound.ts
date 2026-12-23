import { one, q } from "@/db";
import { dialerConfigured, dialerEventFor, pushOnce } from "./dialerLead";
import { markNoWhatsapp } from "./failRules";
import { Action, Effect, FlowState, classify, runFlow } from "./flow";
import { COUNTED, REASONS, botGuard } from "./limits";
import { Contact, logEvent, normalizeWaId, sendToContact } from "./messaging";
import { noteRcsReply, rcsRef } from "./rcs";
import { getFlowConfig } from "./settings";
import { appendVisitRow, sheetsConfigured } from "./sheets";
import { WaMessage, readMessage } from "./wainput";
type WaStatus = { id?: string; status?: string; errors?: { code?: number; title?: string; message?: string }[] };
type WaValue = { messages?: WaMessage[]; statuses?: WaStatus[]; contacts?: { wa_id?: string; profile?: { name?: string } }[] };
export type WebhookBody = { entry?: { changes?: { field?: string; value?: WaValue }[] }[] };

const STATUS_RANK: Record<string, number> = { sent: 1, delivered: 2, read: 3, failed: 4 };

// Slow side work (the Google Sheet) can be handed to the caller to run after
// the HTTP response, so the customer's reply is not delayed. Without a
// `defer` it runs inline (scripts, tests).
export type Task = () => Promise<unknown>;
export type Defer = (task: Task) => void;

export async function handleWebhook(body: WebhookBody, defer?: Defer): Promise<{ messages: number; statuses: number }> {
  let messages = 0;
  let statuses = 0;
  for (const entry of body.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const v = change.value;
      if (!v) continue;
      const names = new Map<string, string>();
      for (const c of v.contacts ?? []) if (c.wa_id) names.set(c.wa_id, c.profile?.name ?? "");
      for (const m of v.messages ?? []) {
        const later: Task[] = [];
        if (await handleMessage(m, names.get(m.from ?? "") ?? "", later)) messages++;
        for (const task of later) {
          const safe = () => task().catch((e) => console.error("background task failed", e));
          if (defer) defer(safe);
          else await safe();
        }
      }
      for (const s of v.statuses ?? []) {
        if (await handleStatus(s)) statuses++;
      }
    }
  }
  return { messages, statuses };
}

async function handleStatus(s: WaStatus): Promise<boolean> {
  if (!s.id || !s.status || !(s.status in STATUS_RANK)) return false;
  const row = await one<{ id: number; status: string }>("SELECT id, status FROM messages WHERE wa_message_id = $1", [s.id]);
  if (!row) return false;
  // Statuses can arrive out of order; never move backwards.
  if ((STATUS_RANK[row.status] ?? 0) >= STATUS_RANK[s.status] && s.status !== "failed") return false;
  const err = s.errors?.[0];
  await q("UPDATE messages SET status = $2, error = $3 WHERE id = $1", [row.id, s.status, err ? `${err.code ?? ""} ${err.title ?? err.message ?? ""}`.trim() : ""]);
  if (s.status === "failed") {
    await q("UPDATE campaign_recipients SET status = 'failed', error = $2 WHERE wa_message_id = $1", [s.id, err?.title ?? "failed"]);
    // 131026 (number not on WhatsApp): the second one in a row sets the
    // "WhatsApp nahi" mark (failRules.ts). The stage is not changed.
    if (err?.code === 131026) {
      const m = await one<{ contact_id: number }>("SELECT contact_id FROM messages WHERE id = $1", [row.id]);
      if (m) await markNoWhatsapp(m.contact_id).catch((e) => console.error("no-whatsapp mark failed", e));
    }
    // 131050: the customer turned off marketing messages from us inside WhatsApp.
    // Treat it like STOP so no campaign is sent to them again.
    if (err?.code === 131050) {
      const m = await one<{ contact_id: number }>("SELECT contact_id FROM messages WHERE id = $1", [row.id]);
      if (m) {
        await q("UPDATE contacts SET opt_in = FALSE, stage = 'Opted out' WHERE id = $1", [m.contact_id]);
        await logEvent(m.contact_id, "opt_out", { reason: "Meta 131050: user stopped marketing messages" });
      }
    }
  } else {
    await q("UPDATE campaign_recipients SET status = $2 WHERE wa_message_id = $1 AND status <> 'failed'", [s.id, s.status]);
  }
  return true;
}

async function handleMessage(m: WaMessage, profileName: string, later: Task[]): Promise<boolean> {
  const waId = normalizeWaId(m.from ?? "");
  if (!waId || !m.id) return false;
  // Meta retries webhooks; the unique message id makes this idempotent.
  const dup = await one("SELECT 1 AS x FROM messages WHERE wa_message_id = $1", [m.id]);
  if (dup) return false;

  const input = readMessage(m);
  const contact = (await one<Contact>(
    `INSERT INTO contacts (wa_id, profile_name, source) VALUES ($1, $2, 'WhatsApp inbound')
     ON CONFLICT (wa_id) DO UPDATE SET profile_name = CASE WHEN EXCLUDED.profile_name <> '' THEN EXCLUDED.profile_name ELSE contacts.profile_name END
     RETURNING *`,
    [waId, profileName],
  )) as Contact;

  await q(
    `INSERT INTO messages (contact_id, direction, type, body, payload, wa_message_id, status)
     VALUES ($1, 'in', $2, $3, $4::jsonb, $5, 'received')`,
    [contact.id, m.type ?? "text", input.text, JSON.stringify(m), m.id],
  );
  await q(
    `UPDATE contacts SET last_inbound_at = now(), last_message_at = now(), last_message_text = $2, last_message_dir = 'in',
       unread_count = unread_count + 1, chat_status = 'open', snoozed_until = NULL WHERE id = $1`,
    [contact.id, input.text.slice(0, 200)],
  );
  contact.last_inbound_at = new Date();
  // The customer came from an RCS button ("... (R12)"). Only noted; the
  // message still goes through the bot as ordinary text (the "Hi" welcome).
  const rcsCampaign = rcsRef(input.text);
  if (rcsCampaign) await noteRcsReply(contact.id, rcsCampaign);

  // Interest goes to the telecaller's dialer, after the customer's reply (and
  // after the HTTP response): `later` tasks never delay or break the chat.
  const toDialer = (action: Action, effects: Effect[] = []) => {
    if (!dialerConfigured() || contact.stage === "Opted out") return;
    const d = dialerEventFor(action, input.text, effects);
    if (d) later.push(() => pushOnce(contact.id, d.key, { mobile: waId, name: contact.profile_name || contact.name, event: d.event, ...(d.text ? { text: d.text } : {}) }));
  };

  const cfg = await getFlowConfig();
  if (!cfg.enabled) {
    toDialer(classify(cfg, null, input));
    await q("UPDATE contacts SET needs_human = TRUE WHERE id = $1", [contact.id]);
    return true;
  }

  // Limits on the bot's paid messages are checked here, once, before the flow.
  const g = await botGuard(cfg, contact, input, m);
  if (g.action === "free_text") await q("UPDATE contacts SET needs_human = TRUE WHERE id = $1", [contact.id]);
  // A booking finished in this message is pushed below, with its details.
  if (g.action !== "step") toDialer(g.action);
  // A typed message stopped by a limit is ordinary chat for the team, not worth a note.
  const note = (reason: string) =>
    reason && g.action !== "free_text" ? logEvent(contact.id, "bot_limited", { button: input.text.slice(0, 80), reason, label: REASONS[reason] ?? reason }) : null;

  if (g.kind === "skip") {
    await note(g.reason);
    return true;
  }
  if (g.kind === "reply") {
    for (const e of g.effects) await applyEffect(contact, e, later);
    await q("INSERT INTO bot_actions (contact_id, action) VALUES ($1, $2)", [contact.id, g.record]);
    for (const r of g.replies) await sendToContact(contact, r);
    await note(g.reason);
    return true;
  }

  const result = runFlow(cfg, (contact.flow_state as FlowState) ?? null, input, new Date(), g.ctx);
  if (g.action === "step") toDialer(g.action, result.effects);
  await q("UPDATE contacts SET flow_state = $2::jsonb WHERE id = $1", [contact.id, JSON.stringify(result.state)]);
  if (COUNTED.includes(g.action)) await q("INSERT INTO bot_actions (contact_id, action) VALUES ($1, $2)", [contact.id, g.action]);
  // The brochure counts as sent only when WhatsApp accepted it.
  for (const e of result.effects) if (e.type !== "brochure_sent") await applyEffect(contact, e, later);
  let allSent = true;
  for (const r of result.replies) if (!(await sendToContact(contact, r)).ok) allSent = false;
  if (allSent) for (const e of result.effects) if (e.type === "brochure_sent") await applyEffect(contact, e, later);
  return true;
}

async function applyEffect(contact: Contact, e: Effect, later: Task[]) {
  if (e.type === "set_stage") {
    await q("UPDATE contacts SET stage = $2 WHERE id = $1", [contact.id, e.stage]);
  } else if (e.type === "needs_human") {
    await q("UPDATE contacts SET needs_human = TRUE WHERE id = $1", [contact.id]);
  } else if (e.type === "pause_bot") {
    await q("UPDATE contacts SET bot_paused_until = now() + ($2 || ' hours')::interval WHERE id = $1", [contact.id, String(e.hours)]);
  } else if (e.type === "assign_owner") {
    const cfg = await getFlowConfig();
    if (cfg.visitOwnerUserId) await q("UPDATE contacts SET assigned_to = $2 WHERE id = $1", [contact.id, cfg.visitOwnerUserId]);
  } else if (e.type === "reschedule_visit") {
    const cfg = await getFlowConfig();
    const visit = await one<{ id: number }>(
      `UPDATE visits SET area = $3, visit_date = $4, slot = $5, reschedules = reschedules + 1, status = 'booked', sheet_synced = FALSE
       WHERE id = $1 AND contact_id = $2 RETURNING id`,
      [e.visitId, contact.id, e.area, e.date, e.slot],
    );
    await q("UPDATE contacts SET area = $2, needs_human = TRUE, assigned_to = COALESCE($3, assigned_to) WHERE id = $1", [contact.id, e.area, cfg.visitOwnerUserId]);
    await logEvent(contact.id, "visit_rescheduled", e);
    if (visit && sheetsConfigured()) later.push(() => syncVisitToSheet(visit.id));
  } else if (e.type === "opt_out") {
    await q("UPDATE contacts SET opt_in = FALSE, stage = 'Opted out' WHERE id = $1", [contact.id]);
  } else if (e.type === "opt_in") {
    // START: the customer asked for messages again. Leave a later stage (Visit booked,
    // Converted...) as it is; otherwise they are now an interested lead, and the
    // "not now" pause ends.
    await q(
      `UPDATE contacts SET opt_in = TRUE, opt_in_at = now(), bot_paused_until = NULL,
         stage = CASE WHEN stage IN ('Opted out', 'New', 'Not now') THEN 'Interested' ELSE stage END
       WHERE id = $1`,
      [contact.id],
    );
  } else if (e.type === "brochure_sent") {
    await q(
      `UPDATE contacts SET brochure_sent_at = now(),
         stage = CASE WHEN stage IN ('New', 'Qualified') THEN 'Interested' ELSE stage END
       WHERE id = $1`,
      [contact.id],
    );
  } else if (e.type === "book_visit") {
    const cfg = await getFlowConfig();
    const visit = await one<{ id: number }>(
      "INSERT INTO visits (contact_id, area, visit_date, slot, assigned_to) VALUES ($1, $2, $3, $4, $5) RETURNING id",
      [contact.id, e.area, e.date, e.slot, cfg.visitOwnerUserId],
    );
    await q("UPDATE contacts SET area = $2, needs_human = TRUE, assigned_to = COALESCE($3, assigned_to) WHERE id = $1", [contact.id, e.area, cfg.visitOwnerUserId]);
    await logEvent(contact.id, "visit_booked", e);
    if (visit && sheetsConfigured()) later.push(() => syncVisitToSheet(visit.id));
  }
  if (e.type !== "book_visit" && e.type !== "reschedule_visit") await logEvent(contact.id, e.type, e);
}

export async function syncVisitToSheet(visitId: number): Promise<boolean> {
  const v = await one<{ id: number; area: string; visit_date: string | Date; slot: string; status: string; created_at: string | Date; wa_id: string; name: string; profile_name: string; owner: string | null }>(
    `SELECT v.id, v.area, v.visit_date, v.slot, v.status, v.created_at, c.wa_id, c.name, c.profile_name, u.name AS owner
     FROM visits v JOIN contacts c ON c.id = v.contact_id LEFT JOIN users u ON u.id = v.assigned_to WHERE v.id = $1`,
    [visitId],
  );
  if (!v) return false;
  const day = typeof v.visit_date === "string" ? v.visit_date.slice(0, 10) : new Date(v.visit_date.getTime() + 19800000).toISOString().slice(0, 10);
  const booked = new Date(new Date(v.created_at).getTime() + 19800000).toISOString().replace("T", " ").slice(0, 16);
  const res = await appendVisitRow([booked, v.name || v.profile_name, "+" + v.wa_id, v.area, day, v.slot, v.status, v.owner ?? "", "WhatsApp bot", v.id]);
  await q("UPDATE visits SET sheet_synced = $2, sheet_error = $3 WHERE id = $1", [visitId, res.ok, res.ok ? "" : res.error]);
  return res.ok;
}
