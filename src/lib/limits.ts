import { one } from "@/db";
import { Action, ActiveVisit, Effect, FlowCtx, FlowState, classify } from "./flow";
import type { Contact } from "./messaging";
import type { FlowConfig } from "./settings";
import { WaMessage, tapKey } from "./wainput";
import type { Outbound } from "./whatsapp";

// Per-contact limits on the bot's own (paid) messages. Every inbound message
// passes through botGuard() once, before the flow runs. Only messages with
// sent_by = 'bot' count; replies typed by the team never do.
//
// run   : let the flow answer, then record `action`.
// reply : send these replies instead of the flow's (a limit's last word).
// skip  : send nothing; `reason` is logged so the inbox can show why.

export type Guard =
  | { kind: "run"; action: Action; ctx: FlowCtx }
  | { kind: "reply"; action: Action; record: string; reason: string; replies: Outbound[]; effects: Effect[]; ctx: FlowCtx }
  | { kind: "skip"; action: Action; reason: string; ctx: FlowCtx };

// Shown in the inbox under the customer's message.
export const REASONS: Record<string, string> = {
  opted_out: "Customer ne STOP kiya hai",
  double_tap: "Same button turant dobara dabaya",
  cap_24h: "24 ghante ki auto-message limit poori",
  cap_7d: "7 din ki auto-message limit poori",
  brochure_reminder: "Brochure aur uski yaad pehle bheji ja chuki",
  info_topic: "Yeh jaankari 7 din mein pehle bheji ja chuki",
  visit_starts: "Booking 7 din mein limit se zyada baar shuru ki",
  booking_reminder: "Booking ki yaad 7 din mein pehle bheji ja chuki",
  reschedules: "Booking ka samay limit se zyada baar badla",
  callback: "Call request 24 ghante mein pehle aa chuki",
  not_now: "'अभी नहीं' ke baad bot ruka hua hai",
  handover: "Team ko pehle hi bata diya gaya",
};

const ACTIVE_VISIT = `SELECT id, area, visit_date::text AS date, slot, reschedules FROM visits
  WHERE contact_id = $1 AND status IN ('booked', 'confirmed') AND visit_date >= (now() AT TIME ZONE 'Asia/Kolkata')::date
  ORDER BY id DESC LIMIT 1`;

async function used(contactId: number, actions: string[], hours: number): Promise<number> {
  const r = await one<{ n: number }>(
    "SELECT count(*)::int AS n FROM bot_actions WHERE contact_id = $1 AND action = ANY($2::text[]) AND created_at > now() - ($3 || ' hours')::interval",
    [contactId, actions, String(hours)],
  );
  return r?.n ?? 0;
}

// Bot messages that actually went out to this contact (failed sends cost nothing).
async function autoSent(contactId: number): Promise<{ day: number; week: number }> {
  const r = await one<{ day: number; week: number }>(
    `SELECT count(*) FILTER (WHERE created_at > now() - interval '24 hours')::int AS day, count(*)::int AS week
     FROM messages WHERE contact_id = $1 AND direction = 'out' AND sent_by = 'bot' AND status <> 'failed' AND created_at > now() - interval '7 days'`,
    [contactId],
  );
  return { day: r?.day ?? 0, week: r?.week ?? 0 };
}

// Someone from the team wrote to this customer in the last 24 hours.
async function teamActive(contactId: number): Promise<boolean> {
  const r = await one<{ n: number }>(
    `SELECT count(*)::int AS n FROM messages WHERE contact_id = $1 AND direction = 'out' AND sent_by <> 'bot' AND sent_by NOT LIKE 'campaign:%'
       AND created_at > now() - interval '24 hours'`,
    [contactId],
  );
  return (r?.n ?? 0) > 0;
}

async function isDoubleTap(contactId: number, msg: WaMessage, seconds: number): Promise<boolean> {
  const key = tapKey(msg);
  if (!key || seconds <= 0) return false;
  const prev = await one<{ payload: WaMessage }>(
    `SELECT payload FROM messages WHERE contact_id = $1 AND direction = 'in' AND wa_message_id <> $2
       AND created_at > now() - ($3 || ' seconds')::interval ORDER BY id DESC LIMIT 1`,
    [contactId, msg.id ?? "", String(seconds)],
  );
  return tapKey(prev?.payload) === key;
}

// The real Meta template, unless the customer already has the brochure (the
// template always shows "और जानकारी"): then the same poster and buttons go as a
// free interactive message, which the open 24-hour window allows. Opt-in is not
// required (owner's decision, 9 Dec 2026); "Opted out" never gets here.
export function welcomeMessage(cfg: FlowConfig, contact: Pick<Contact, "stage">, ctx: FlowCtx): Outbound {
  if (cfg.welcomeTemplate && contact.stage !== "Opted out" && !ctx.brochureSent) {
    return {
      kind: "template",
      name: cfg.welcomeTemplate,
      language: cfg.welcomeTemplateLanguage,
      headerImageUrl: cfg.welcomeImageUrl,
      preview: `🖼 [Template: ${cfg.welcomeTemplate}]\n[ साइट विज़िट बुक करें ] [ और जानकारी ] [ अभी नहीं ]`,
    };
  }
  const buttons = [
    { id: "visit:start", title: "साइट विज़िट बुक करें" },
    ...(ctx.brochureSent ? [] : [{ id: "info:menu", title: "और जानकारी" }]),
    { id: "not_now", title: "अभी नहीं" },
  ];
  return { kind: "buttons", text: cfg.text.welcome, buttons, image: { link: cfg.welcomeImageUrl } };
}

export async function botGuard(cfg: FlowConfig, contact: Contact, input: { text: string; replyId: string }, msg: WaMessage, now: Date = new Date()): Promise<Guard> {
  const L = cfg.limits;
  const active = await one<ActiveVisit>(ACTIVE_VISIT, [contact.id]);
  const ctx: FlowCtx = { activeVisit: active, brochureSent: !!contact.brochure_sent_at };
  const action = classify(cfg, (contact.flow_state as FlowState) ?? null, input, ctx, now);
  const run = (): Guard => ({ kind: "run", action, ctx });
  const skip = (reason: string): Guard => ({ kind: "skip", action, reason, ctx });
  const reply = (record: string, reason: string, text: string, effects: Effect[]): Guard => ({ kind: "reply", action, record, reason, replies: [{ kind: "text", text }], effects, ctx });

  // STOP: one confirmation, then no automatic message until START.
  if (contact.stage === "Opted out" && !contact.opt_in) return action === "start" ? run() : skip("opted_out");
  if (action === "stop") return run();

  if (await isDoubleTap(contact.id, msg, L.doubleTapSeconds)) return skip("double_tap");

  // Global cap. The last slot is kept for one hand-over note; after that, silence.
  const sent = await autoSent(contact.id);
  const dayFull = sent.day >= L.autoPer24h - 1;
  const weekFull = sent.week >= L.autoPer7d - 1;
  if (dayFull || weekFull) {
    const reason = dayFull ? "cap_24h" : "cap_7d";
    const noted = await used(contact.id, ["cap_handover"], dayFull ? 24 : 24 * 7);
    if (noted || sent.day >= L.autoPer24h || sent.week >= L.autoPer7d) return skip(reason);
    return reply("cap_handover", reason, cfg.text.capHandover, [{ type: "needs_human" }, { type: "pause_bot", hours: L.capPauseHours }]);
  }

  const paused = !!contact.bot_paused_until && new Date(contact.bot_paused_until).getTime() > now.getTime();
  switch (action) {
    case "free_text": {
      if (paused) return skip("not_now");
      // A customer who just writes to us ("Hi") gets our campaign template (poster +
      // "साइट विज़िट बुक करें" / "और जानकारी" / "अभी नहीं") instead of a plain
      // thank-you. Not while a visit is booked, after an order, or while the team
      // is chatting.
      if (L.welcomePer7d > 0 && !active && !["Visit booked", "Quote sent", "Converted"].includes(contact.stage)
        && (await used(contact.id, ["welcome"], 24 * 7)) < L.welcomePer7d && !(await teamActive(contact.id))) {
        return { kind: "reply", action, record: "welcome", reason: "", replies: [welcomeMessage(cfg, contact, ctx)], effects: [{ type: "needs_human" }], ctx };
      }
      if ((await used(contact.id, ["handover", "welcome"], 24)) >= L.handoverPer24h) return skip("handover");
      return reply("handover", "", cfg.text.handover, [{ type: "needs_human" }]);
    }
    // "और जानकारी": the brochure once, then one reminder ever, then silence.
    case "brochure_reminder":
      return (await used(contact.id, ["brochure_reminder"], 24 * 365 * 10)) ? skip("brochure_reminder") : run();
    case "info:subsidy":
    case "info:loan":
    case "info:savings":
      return (await used(contact.id, [action], 24 * 7)) >= L.infoTopicPer7d ? skip("info_topic") : run();
    case "visit_start":
      return (await used(contact.id, ["visit_start"], 24 * 7)) >= L.visitStartsPer7d ? skip("visit_starts") : run();
    case "booking_reminder":
      return (await used(contact.id, ["booking_reminder"], 24 * 7)) >= L.bookingReminderPer7d ? skip("booking_reminder") : run();
    case "reschedule": {
      if ((active?.reschedules ?? 0) < L.reschedulesPerBooking) return run();
      if (await used(contact.id, ["reschedule_handover"], 24)) return skip("reschedules");
      return reply("reschedule_handover", "reschedules", cfg.text.rescheduleHandover, [{ type: "needs_human" }, { type: "assign_owner" }]);
    }
    case "callback":
      return (await used(contact.id, ["callback"], 24)) >= L.callbackPer24h ? skip("callback") : run();
    case "not_now":
      return paused ? skip("not_now") : run();
    default:
      return run();
  }
}

// Actions worth counting; booking steps, STOP and START are not limited.
export const COUNTED: Action[] = ["visit_start", "booking_reminder", "reschedule", "callback", "brochure", "brochure_reminder", "info:subsidy", "info:loan", "info:savings", "not_now"];
