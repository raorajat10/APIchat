import type { FlowConfig } from "./settings";
import type { Outbound } from "./whatsapp";

// Button-driven visit booking + nurture flow. Pure logic: given the current
// state and what the customer sent, it returns the next state, the replies to
// send and side effects for the caller to apply. No keywords needed from the
// customer: every step is a button or a list.

export type FlowState = {
  step: "area" | "area_text" | "date" | "slot" | "confirm";
  area?: string;
  date?: string; // YYYY-MM-DD (IST)
  slot?: string;
  rv?: number; // id of the visit being moved ("समय बदलें")
} | null;

export type Inbound = { text: string; replyId: string };

export type Effect =
  | { type: "book_visit"; area: string; date: string; slot: string }
  | { type: "set_stage"; stage: string }
  | { type: "needs_human" }
  | { type: "pause_bot"; hours: number }
  | { type: "reschedule_visit"; visitId: number; area: string; date: string; slot: string }
  | { type: "assign_owner" }
  | { type: "opt_out" }
  | { type: "opt_in" }
  | { type: "brochure_sent" };

export type FlowResult = { state: FlowState; replies: Outbound[]; effects: Effect[]; handled: boolean };

// What the bot knows about the customer beyond the chat state.
export type ActiveVisit = { id: number; area: string; date: string; slot: string; reschedules: number };
export type FlowCtx = { activeVisit?: ActiveVisit | null; brochureSent?: boolean };

// The kind of request, used by the per-button limits (src/lib/limits.ts).
export type Action =
  | "stop" | "start" | "visit_start" | "booking_reminder" | "reschedule" | "callback"
  | "brochure" | "brochure_reminder" | "info:subsidy" | "info:loan" | "info:savings" | "not_now" | "step" | "free_text";

export const STOP_WORDS = ["stop", "unsubscribe", "बंद", "बंद करो", "बंद करें"];
type Entry = "stop" | "start" | "visit" | "reschedule" | "callback" | "info_menu" | "info:subsidy" | "info:loan" | "info:savings" | "not_now";

function entryOf(cfg: FlowConfig, input: Inbound): Entry | null {
  const id = input.replyId;
  const t = norm(input.text);
  if (STOP_WORDS.includes(t)) return "stop";
  if (t === "start") return "start";
  if (id === "visit:reschedule") return "reschedule";
  if (id === "visit:start" || (!id.includes(":") && matches(cfg.entry.visit, input))) return "visit";
  if (id === "callback" || matches(cfg.entry.callback, input)) return "callback";
  if (id === "info:menu" || matches(cfg.entry.info, input)) return "info_menu";
  if (id === "info:subsidy" || id === "info:loan" || id === "info:savings") return id;
  if (matches(cfg.entry.notNow, input)) return "not_now";
  return null;
}

export function classify(cfg: FlowConfig, state: FlowState, input: Inbound, ctx: FlowCtx = {}, now: Date = new Date()): Action {
  const e = entryOf(cfg, input);
  if (e === "visit") return ctx.activeVisit ? "booking_reminder" : "visit_start";
  if (e === "reschedule") return ctx.activeVisit ? "reschedule" : "visit_start";
  if (e === "info_menu") return ctx.brochureSent ? "brochure_reminder" : "brochure";
  if (e) return e;
  return runFlow(cfg, state, input, now, ctx).handled ? "step" : "free_text";
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
const WEEKDAYS = ["रविवार", "सोमवार", "मंगलवार", "बुधवार", "गुरुवार", "शुक्रवार", "शनिवार"];
const MONTHS = ["जनवरी", "फ़रवरी", "मार्च", "अप्रैल", "मई", "जून", "जुलाई", "अगस्त", "सितंबर", "अक्टूबर", "नवंबर", "दिसंबर"];

function istDate(now: Date, addDays: number): Date {
  // A Date whose UTC fields hold the IST calendar date.
  const ist = new Date(now.getTime() + 19800000);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + addDays));
}
const iso = (d: Date) => d.toISOString().slice(0, 10);

export function dateLabel(isoDate: string, now: Date = new Date()): string {
  const d = new Date(isoDate + "T00:00:00Z");
  const base = `${WEEKDAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  if (isoDate === iso(istDate(now, 0))) return "आज, " + base;
  if (isoDate === iso(istDate(now, 1))) return "कल, " + base;
  return base;
}

export function dateOptions(cfg: FlowConfig, now: Date): string[] {
  const out: string[] = [];
  // Visits start from tomorrow so the team has time to plan.
  for (let i = 1; out.length < Math.min(cfg.daysAhead, 10) && i <= 21; i++) {
    const d = istDate(now, i);
    if (!cfg.closedWeekdays.includes(d.getUTCDay())) out.push(iso(d));
  }
  return out;
}

const fill = (t: string, v: Record<string, string>) => t.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? "");

function matches(list: string[], input: Inbound): boolean {
  const t = norm(input.text);
  return list.some((x) => norm(x) === t);
}

function askArea(cfg: FlowConfig): Outbound {
  const rows = cfg.areas.slice(0, 9).map((a, i) => ({ id: "area:" + i, title: a }));
  rows.push({ id: "area:other", title: "कोई और एरिया" });
  return { kind: "list", text: cfg.text.askArea, button: "एरिया चुनें", rows };
}
function askDate(cfg: FlowConfig, now: Date): Outbound {
  return {
    kind: "list",
    text: cfg.text.askDate,
    button: "दिन चुनें",
    rows: dateOptions(cfg, now).map((d, i) => ({
      id: "date:" + d,
      title: dateLabel(d, new Date(0)),
      ...(i === 0 && d === iso(istDate(now, 1)) ? { description: "कल" } : {}),
    })),
  };
}
function askSlot(cfg: FlowConfig): Outbound {
  const slots = cfg.slots.slice(0, 10);
  if (slots.length <= 3) {
    return { kind: "buttons", text: cfg.text.askSlot, buttons: slots.map((s, i) => ({ id: "slot:" + i, title: s })) };
  }
  return { kind: "list", text: cfg.text.askSlot, button: "समय चुनें", rows: slots.map((s, i) => ({ id: "slot:" + i, title: s })) };
}
function askConfirm(cfg: FlowConfig, s: NonNullable<FlowState>, now: Date): Outbound {
  return {
    kind: "buttons",
    text: fill(cfg.text.confirm, { area: s.area ?? "", date: dateLabel(s.date ?? "", now), slot: s.slot ?? "" }),
    buttons: [
      { id: "confirm:yes", title: "हाँ, बुक करें ✅" },
      { id: "confirm:change", title: "बदलें" },
    ],
  };
}
function existingBooking(cfg: FlowConfig, v: ActiveVisit, now: Date): Outbound {
  return {
    kind: "buttons",
    text: fill(cfg.text.existingBooking, { area: v.area, date: dateLabel(v.date, now), slot: v.slot }),
    buttons: [{ id: "visit:reschedule", title: "समय बदलें" }],
  };
}
// "और जानकारी": the brochure PDF with two buttons (no "और जानकारी" again).
const BROCHURE_BUTTONS = [
  { id: "visit:start", title: "साइट विज़िट बुक करें" },
  { id: "callback", title: "कॉल करवाएँ" },
];
function brochure(cfg: FlowConfig): Outbound {
  return { kind: "buttons", text: cfg.text.brochure, buttons: BROCHURE_BUTTONS, document: { link: cfg.brochureUrl, filename: cfg.brochureFilename } };
}
function brochureReminder(cfg: FlowConfig): Outbound {
  return { kind: "buttons", text: cfg.text.brochureReminder, buttons: BROCHURE_BUTTONS };
}
function welcomeBack(cfg: FlowConfig): Outbound {
  return {
    kind: "buttons",
    text: cfg.text.optIn,
    buttons: [
      { id: "visit:start", title: "साइट विज़िट बुक करें" },
      { id: "info:menu", title: "और जानकारी" },
      { id: "callback", title: "कॉल करवाएँ" },
    ],
  };
}
function afterInfo(text: string): Outbound {
  return {
    kind: "buttons",
    text,
    buttons: [
      { id: "visit:start", title: "फ्री साइट विज़िट" },
      { id: "info:menu", title: "और जानकारी" },
      { id: "callback", title: "कॉल करें" },
    ],
  };
}

export function runFlow(cfg: FlowConfig, state: FlowState, input: Inbound, now: Date = new Date(), ctx: FlowCtx = {}): FlowResult {
  const r = step(cfg, state, input, now, ctx);
  if (!ctx.brochureSent) return r;
  // Once the brochure has gone out, no bot message offers "और जानकारी" again.
  const replies = r.replies.map((m): Outbound => {
    if (m.kind !== "buttons" || !m.buttons.some((b) => b.id === "info:menu")) return m;
    const buttons = m.buttons.filter((b) => b.id !== "info:menu");
    return buttons.length ? { ...m, buttons } : { kind: "text", text: m.text };
  });
  return { ...r, replies };
}

function step(cfg: FlowConfig, state: FlowState, input: Inbound, now: Date, ctx: FlowCtx): FlowResult {
  const id = input.replyId;
  const done = (state: FlowState, replies: Outbound[], effects: Effect[] = []): FlowResult => ({ state, replies, effects, handled: true });
  // While a booking is being moved, every step carries the visit id along.
  const keep = (s: NonNullable<FlowState>): FlowState => (state?.rv ? { ...s, rv: state.rv } : s);
  const active = ctx.activeVisit ?? null;

  // Opt-out / opt-in always work, in any step.
  const entry = entryOf(cfg, input);
  if (entry === "stop") return done(null, [{ kind: "text", text: cfg.text.optOut }], [{ type: "opt_out" }]);
  if (entry === "start") return done(null, [welcomeBack(cfg)], [{ type: "opt_in" }]);

  // Entry points (template buttons or follow-up buttons). One active booking
  // per customer: asking again shows the booking with a "change time" button.
  if (entry === "visit" || (entry === "reschedule" && !active)) {
    if (active) return done(null, [existingBooking(cfg, active, now)]);
    return done({ step: "area" }, [askArea(cfg)], [{ type: "set_stage", stage: "Interested" }]);
  }
  if (entry === "reschedule" && active) return done({ step: "area", rv: active.id }, [askArea(cfg)]);
  if (entry === "callback") {
    return done(null, [{ kind: "text", text: cfg.text.callback }], [{ type: "set_stage", stage: "Hot" }, { type: "needs_human" }]);
  }
  if (entry === "info_menu") {
    if (ctx.brochureSent) return done(null, [brochureReminder(cfg)]);
    return done(null, [brochure(cfg)], [{ type: "brochure_sent" }]);
  }
  if (entry === "info:subsidy") return done(null, [afterInfo(cfg.text.infoSubsidy)]);
  if (entry === "info:loan") return done(null, [afterInfo(cfg.text.infoLoan)]);
  if (entry === "info:savings") return done(null, [afterInfo(cfg.text.infoSavings)]);
  if (entry === "not_now") {
    return done(null, [{ kind: "text", text: cfg.text.notNow }], [{ type: "set_stage", stage: "Not now" }, { type: "pause_bot", hours: cfg.notNowPauseDays * 24 }]);
  }

  // Booking steps. A selection is accepted whenever its id arrives, so an
  // older list tapped again still works.
  if (id.startsWith("area:")) {
    if (id === "area:other") return done(keep({ step: "area_text" }), [{ kind: "text", text: cfg.text.askAreaText }]);
    const area = cfg.areas[Number(id.slice(5))];
    if (area) return done(keep({ step: "date", area }), [askDate(cfg, now)]);
  }
  if (state?.step === "area_text" && !id && input.text.trim()) {
    return done(keep({ step: "date", area: input.text.trim().slice(0, 80) }), [askDate(cfg, now)]);
  }
  if (id.startsWith("date:") && state?.area) {
    const date = id.slice(5);
    if (dateOptions(cfg, now).includes(date)) return done(keep({ step: "slot", area: state.area, date }), [askSlot(cfg)]);
    return done(keep({ step: "date", area: state.area }), [askDate(cfg, now)]);
  }
  if (id.startsWith("slot:") && state?.area && state.date) {
    const slot = cfg.slots[Number(id.slice(5))];
    if (slot) {
      const next = keep({ step: "confirm", area: state.area, date: state.date, slot }) as NonNullable<FlowState>;
      return done(next, [askConfirm(cfg, next, now)]);
    }
  }
  if (id === "confirm:change") return done(keep({ step: "area" }), [askArea(cfg)]);
  if (id === "confirm:yes" && state?.step === "confirm" && state.area && state.date && state.slot) {
    const booked: Outbound = { kind: "text", text: fill(cfg.text.booked, { area: state.area, date: dateLabel(state.date, now), slot: state.slot }) };
    if (state.rv) return done(null, [booked], [{ type: "reschedule_visit", visitId: state.rv, area: state.area, date: state.date, slot: state.slot }]);
    if (active) return done(null, [existingBooking(cfg, active, now)]);
    return done(
      null,
      [booked],
      [{ type: "book_visit", area: state.area, date: state.date, slot: state.slot }, { type: "set_stage", stage: "Visit booked" }],
    );
  }

  // A button from an expired step: restart politely instead of going silent.
  if (id.startsWith("date:") || id.startsWith("slot:") || id.startsWith("confirm:")) {
    return done(keep({ step: "area" }), [askArea(cfg)]);
  }

  // Anything else is a real question: hand over to a person.
  return { state, replies: [], effects: [{ type: "needs_human" }], handled: false };
}
