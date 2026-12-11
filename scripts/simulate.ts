// End-to-end check of the bot without WhatsApp: feeds webhook payloads into
// the real handler (in-memory database, dry-run sending) and prints the chat.
// Then checks every per-contact bot limit (src/lib/limits.ts).
import { one, q } from "../src/db";
import { handleWebhook } from "../src/lib/inbound";
import { DEFAULT_FLOW } from "../src/lib/settings";
import { buildPayload, type Outbound } from "../src/lib/whatsapp";

let n = 0;
const mk = (wa: string, m: Record<string, unknown>) => ({
  entry: [{ changes: [{ field: "messages", value: { contacts: [{ wa_id: wa, profile: { name: "Ramesh Sharma" } }], messages: [{ from: wa, id: "wamid.T" + ++n, timestamp: String(Math.floor(Date.now() / 1000)), ...m }] } }] }],
});
// A customer: template button, interactive reply (button or list), typed text.
function customer(wa: string) {
  return {
    wa,
    btn: (text: string) => handleWebhook(mk(wa, { type: "button", button: { text, payload: text } })),
    tap: (id: string, title = id, list = false) =>
      handleWebhook(mk(wa, { type: "interactive", interactive: list ? { type: "list_reply", list_reply: { id, title } } : { type: "button_reply", button_reply: { id, title } } })),
    text: (body: string) => handleWebhook(mk(wa, { type: "text", text: { body } })),
  };
}

// Moves the past back by `min` minutes, as if that much time had gone by.
async function advance(min: number) {
  const iv = `${min} minutes`;
  await q("UPDATE messages SET created_at = created_at - $1::interval", [iv]);
  await q("UPDATE bot_actions SET created_at = created_at - $1::interval", [iv]);
  await q("UPDATE events SET created_at = created_at - $1::interval", [iv]);
  await q("UPDATE contacts SET bot_paused_until = bot_paused_until - $1::interval WHERE bot_paused_until IS NOT NULL", [iv]);
}

const contactId = async (wa: string) => (await one<{ id: number }>("SELECT id FROM contacts WHERE wa_id = $1", [wa]))!.id;
async function botOut(wa: string): Promise<{ body: string; payload: { rows?: { id: string }[]; buttons?: { id: string }[]; document?: { link: string; filename: string } } }[]> {
  return q("SELECT m.body, m.payload FROM messages m JOIN contacts c ON c.id = m.contact_id WHERE c.wa_id = $1 AND m.direction = 'out' AND m.sent_by = 'bot' ORDER BY m.id", [wa]);
}
const lastOut = async (wa: string) => (await botOut(wa)).at(-1)!;
const limited = async (wa: string, reason?: string) =>
  (await one<{ n: number }>(
    `SELECT count(*)::int AS n FROM events WHERE type = 'bot_limited' AND contact_id = $1 ${reason ? "AND data->>'reason' = $2" : ""}`,
    reason ? [await contactId(wa), reason] : [await contactId(wa)],
  ))!.n;

const fails: string[] = [];
const check = (name: string, ok: boolean, got?: unknown) => {
  console.log((ok ? "ok   " : "FAIL ") + name + (ok ? "" : "  got: " + JSON.stringify(got)));
  if (!ok) fails.push(name);
};
const T = DEFAULT_FLOW.text;

// Area → first offered day → slot → confirm. Two minutes between taps, so no double tap.
async function book(c: ReturnType<typeof customer>, confirm = true) {
  await c.tap("area:0", "Jagatpura", true);
  await advance(2);
  // After a limit the last message may have no list; any day id then does.
  const dateId = (await lastOut(c.wa)).payload.rows?.[0]?.id ?? "date:2099-01-01";
  await c.tap(dateId, "date", true);
  await advance(2);
  await c.tap("slot:2", "शाम 4 से 7");
  await advance(2);
  if (confirm) {
    await c.tap("confirm:yes", "हाँ, बुक करें ✅");
    await advance(2);
  }
}

async function transcript() {
  const wa = "919812345678";
  const c = customer(wa);
  await c.btn("और जानकारी");
  await c.tap("info:subsidy", "सब्सिडी");
  await c.tap("visit:start", "फ्री साइट विज़िट");
  await c.tap("area:0", "Jagatpura", true);
  const dateId = (await lastOut(wa)).payload.rows![1].id;
  await c.tap(dateId, "date", true);
  await c.tap("slot:2", "शाम 4 से 7");
  await c.tap("confirm:yes", "हाँ, बुक करें ✅");
  await c.text("Engineer kitne baje aayega?");
  await c.text("aur ek sawal");
  // Duplicate delivery from Meta must be ignored.
  const dupe = mk(wa, { type: "text", text: { body: "dupe" } });
  const a = await handleWebhook(dupe);
  const b = await handleWebhook(dupe);

  const msgs = await q<{ direction: string; body: string }>("SELECT direction, body FROM messages ORDER BY id");
  for (const m of msgs) console.log((m.direction === "in" ? "CUSTOMER > " : "BOT      < ") + m.body.replace(/\n/g, "\n           "));
  const visits = await q("SELECT area, visit_date::text AS d, slot, status FROM visits");
  const ct = await q<{ stage: string }>("SELECT stage, needs_human, unread_count, area, flow_state FROM contacts");
  console.log("\nVISITS", JSON.stringify(visits));
  console.log("CONTACT", JSON.stringify(ct));
  check("booking flow books one visit", visits.length === 1 && ct[0].stage === "Visit booked", { visits, ct });
  check("duplicate webhook ignored", a.messages === 1 && b.messages === 0, [a, b]);
  check("typed questions: one acknowledgement", (await botOut(wa)).filter((m) => m.body === T.handover).length === 1);
}

async function limits() {
  console.log("\n--- Bot limits ---");

  // 1. "और जानकारी": brochure PDF once, one reminder, then silence.
  const a = customer("919800000101");
  await a.btn("और जानकारी");
  await advance(2);
  let aOut = await botOut(a.wa);
  const first = aOut[0];
  const wire = buildPayload(a.wa, first?.payload as unknown as Outbound) as { interactive?: { header?: { type: string; document?: { link: string; filename: string } }; action?: { buttons: { reply: { title: string } }[] } } };
  check("brochure: 1st press = document message with the PDF", aOut.length === 1 && wire.interactive?.header?.type === "document" && !!wire.interactive.header.document?.link.endsWith("/sarvatra-brochure-hindi.pdf") && wire.interactive.header.document?.filename === "Sarvatra Energy Brochure.pdf", wire);
  check("brochure: buttons are visit + call, no 'और जानकारी'", JSON.stringify(first?.payload.buttons?.map((b) => b.id)) === JSON.stringify(["visit:start", "callback"]), first?.payload.buttons);
  const ac = await one<{ stage: string; sent: boolean }>("SELECT stage, brochure_sent_at IS NOT NULL AS sent FROM contacts WHERE wa_id = $1", [a.wa]);
  check("brochure: saved on the lead, stage New -> Interested", !!ac?.sent && ac.stage === "Interested", ac);
  check("brochure: timeline note", (await one<{ n: number }>("SELECT count(*)::int AS n FROM events WHERE type = 'brochure_sent' AND contact_id = $1", [await contactId(a.wa)]))!.n === 1);
  await a.btn("और जानकारी");
  await advance(2);
  aOut = await botOut(a.wa);
  check("brochure: 2nd press = one reminder with the same 2 buttons, no PDF", aOut.length === 2 && aOut[1].body.startsWith(T.brochureReminder) && !aOut[1].payload.document && aOut[1].payload.buttons?.length === 2, aOut.map((m) => m.body));
  await a.btn("और जानकारी");
  await advance(2);
  await a.tap("info:menu", "और जानकारी");
  await advance(2);
  check("brochure: 3rd press and later = silence (shown in inbox)", (await botOut(a.wa)).length === 2 && (await limited(a.wa, "brochure_reminder")) === 2);
  // No bot message offers "और जानकारी" after the brochure.
  await a.tap("info:subsidy", "सब्सिडी");
  await advance(2);
  const after = await lastOut(a.wa);
  check("after brochure: other bot messages have no 'और जानकारी' button", after.body.startsWith(T.infoSubsidy) && !(after.payload.buttons ?? []).some((b) => b.id === "info:menu"), after.payload.buttons);

  // 2. Each info topic: once per 7 days.
  const b = customer("919800000102");
  await b.tap("info:subsidy", "सब्सिडी");
  await advance(2);
  await b.tap("info:subsidy", "सब्सिडी");
  await advance(2);
  await b.tap("info:loan", "लोन / EMI");
  const bOut = await botOut(b.wa);
  check("info topic: repeat topic gets no answer, other topic does", bOut.length === 2 && bOut[0].body.startsWith(T.infoSubsidy) && bOut[1].body.startsWith(T.infoLoan), bOut.map((m) => m.body));
  check("info topic: logged", (await limited(b.wa, "info_topic")) === 1);

  // 3. One active booking: asking again shows it once (with "change time"), then silence.
  const c = customer("919800000103");
  await c.btn("साइट विज़िट बुक करें");
  await advance(2);
  await book(c);
  await c.btn("साइट विज़िट बुक करें");
  await advance(2);
  const reminder = await lastOut(c.wa);
  check("booked customer asking again sees the booking + 'समय बदलें'", reminder.body.startsWith("आपकी फ्री साइट विज़िट पहले से बुक है") && reminder.payload.buttons?.[0]?.id === "visit:reschedule", reminder);
  await c.btn("साइट विज़िट बुक करें");
  await advance(2);
  check("booking reminder: only once in 7 days", (await botOut(c.wa)).length === 6 && (await limited(c.wa, "booking_reminder")) === 1);
  check("still one visit", (await one<{ n: number }>("SELECT count(*)::int AS n FROM visits WHERE contact_id = $1", [await contactId(c.wa)]))!.n === 1);

  // 4. Reschedule: twice per booking, the third time a person takes over.
  for (let i = 1; i <= 2; i++) {
    await advance(25 * 60); // a day later, so the daily cap does not interfere
    await c.tap("visit:reschedule", "समय बदलें");
    await advance(2);
    await book(c);
  }
  const v = await one<{ n: number; r: number }>("SELECT count(*)::int AS n, max(reschedules)::int AS r FROM visits WHERE contact_id = $1", [await contactId(c.wa)]);
  check("two reschedules move the same visit", v?.n === 1 && v?.r === 2, v);
  await advance(25 * 60);
  await c.tap("visit:reschedule", "समय बदलें");
  await advance(2);
  const third = await lastOut(c.wa);
  const cc = await one<{ needs_human: boolean }>("SELECT needs_human FROM contacts WHERE wa_id = $1", [c.wa]);
  check("3rd reschedule: hand-over message, flagged for the team", third.body === T.rescheduleHandover && !!cc?.needs_human, third.body);
  await c.tap("visit:reschedule", "समय बदलें");
  check("3rd reschedule: hand-over only once", (await botOut(c.wa)).filter((m) => m.body === T.rescheduleHandover).length === 1);

  // 5. Callback: once per 24 hours.
  const d = customer("919800000104");
  await d.btn("हाँ, कॉल करें");
  await advance(2);
  await d.btn("हाँ, कॉल करें");
  check("callback: one answer per 24 hours", (await botOut(d.wa)).length === 1 && (await limited(d.wa, "callback")) === 1);

  // 6. "अभी नहीं": one answer and a 30-day pause; pressing again stays silent.
  const e = customer("919800000105");
  await e.btn("अभी नहीं");
  await advance(2);
  await e.btn("अभी नहीं");
  check("not now: one answer, then silent during the pause", (await botOut(e.wa)).length === 1 && (await limited(e.wa, "not_now")) === 1);

  // 7. Typed message: one acknowledgement per 24 hours.
  const f = customer("919800000106");
  await f.text("Rate kya hai?");
  await advance(2);
  await f.text("Hello?");
  await advance(25 * 60);
  await f.text("Koi hai?");
  check("typed text: acknowledged once per 24 hours", (await botOut(f.wa)).length === 2);

  // 8. Double tap: the same button within 60 seconds is ignored and not counted.
  const g = customer("919800000107");
  await g.tap("info:savings", "कितनी बचत");
  await g.tap("info:savings", "कितनी बचत");
  check("double tap ignored", (await botOut(g.wa)).length === 1 && (await limited(g.wa, "double_tap")) === 1);
  check("double tap not counted", (await one<{ n: number }>("SELECT count(*)::int AS n FROM bot_actions WHERE contact_id = $1", [await contactId(g.wa)]))!.n === 1);

  // 9. Global cap: 11 normal messages a day, the 12th is the hand-over note, then silence.
  const h = customer("919800000108");
  await h.tap("visit:start", "फ्री साइट विज़िट");
  await advance(2);
  for (let i = 0; i < 4; i++) {
    await book(h, false); // area → day → slot, then "बदलें" back to the area list
    await h.tap("confirm:change", "बदलें");
    await advance(2);
  }
  const hOut = await botOut(h.wa);
  check("cap: 12th auto message is the hand-over note", hOut.length === 12 && hOut[11].body === T.capHandover, hOut.length);
  const hc = await one<{ needs_human: boolean; paused: boolean }>("SELECT needs_human, bot_paused_until > now() AS paused FROM contacts WHERE wa_id = $1", [h.wa]);
  check("cap: needs human and bot paused", !!hc?.needs_human && !!hc?.paused, hc);
  check("cap: 13th and later get nothing", hOut.length === 12 && (await limited(h.wa, "cap_24h")) >= 2);

  // 10. STOP: one confirmation, then nothing until START.
  const s = customer("919800000109");
  await s.text("STOP");
  await advance(2);
  await s.text("STOP");
  await advance(2);
  await s.btn("साइट विज़िट बुक करें");
  await advance(2);
  await s.text("hello");
  const sOut = await botOut(s.wa);
  check("STOP: one confirmation, then silence", sOut.length === 1 && sOut[0].body === T.optOut, sOut.map((m) => m.body));
  await s.text("START");
  check("START works again", (await botOut(s.wa)).length === 2);
  const sc = await one<{ stage: string; opt_in: boolean }>("SELECT stage, opt_in FROM contacts WHERE wa_id = $1", [s.wa]);
  check("START: opt-in back and stage Interested (campaigns can reach them)", sc?.stage === "Interested" && sc.opt_in, sc);

  // Agent replies are never counted.
  const counted = await one<{ n: number }>("SELECT count(*)::int AS n FROM messages WHERE direction = 'out' AND sent_by <> 'bot'");
  check("only bot messages were sent here", counted?.n === 0);
}

// "Hi" from a customer: the poster with the booking buttons, not a plain thank-you.
async function welcome() {
  console.log("\n--- Welcome on Hi ---");
  const w = customer("919800000201");
  await w.text("Hi");
  let out = await botOut(w.wa);
  const p = buildPayload(w.wa, out[0].payload as unknown as Outbound) as { type?: string; template?: { name: string; components?: { parameters: { image?: { link: string } }[] }[] } };
  check("hi (new, no opt-in): one approved template", out.length === 1 && p.type === "template" && p.template?.name === DEFAULT_FLOW.welcomeTemplate, out);
  check("hi: poster goes as the template header", !!p.template?.components?.[0]?.parameters[0]?.image?.link.endsWith("/wa_poster_zero_investment.jpg"), p.template);
  const wc = await one<{ needs_human: boolean }>("SELECT needs_human FROM contacts WHERE wa_id = $1", [w.wa]);
  check("hi: team still sees it as waiting", !!wc?.needs_human);
  await advance(5);
  await w.text("hello");
  check("second hi the same day: silence", (await botOut(w.wa)).length === 1);
  await advance(60 * 25);
  await w.text("rate kya hai");
  out = await botOut(w.wa);
  check("next day inside 7 days: plain hand-over, no second poster", out.length === 2 && out[1].body === T.handover, out.map((m) => m.body));
  await advance(60 * 24 * 7);
  await w.text("Hi");
  out = await botOut(w.wa);
  check("after 7 days: welcome again", out.length === 3 && out[2].body.includes(DEFAULT_FLOW.welcomeTemplate));
  // The welcome button starts the booking flow.
  await advance(2);
  await w.tap("visit:start", "साइट विज़िट बुक करें");
  check("welcome button starts booking", (await lastOut(w.wa)).body.startsWith(T.askArea.slice(0, 10)));

  // Imported lead writes "Hi": the same template; its "अभी नहीं" works.
  const t = customer("919800000204");
  await q("INSERT INTO contacts (wa_id, name, opt_in, opt_in_at, stage) VALUES ($1, 'Suresh', TRUE, now(), 'Qualified')", [t.wa]);
  await t.text("Hi");
  out = await botOut(t.wa);
  const tp = buildPayload(t.wa, out[0]?.payload as unknown as Outbound) as { type?: string; template?: { name: string; components?: { type: string; parameters: { image?: { link: string } }[] }[] } };
  check("imported lead hi: the approved template", out.length === 1 && tp.type === "template" && tp.template?.name === DEFAULT_FLOW.welcomeTemplate, out);
  check("imported lead hi: poster as template header", !!tp.template?.components?.[0]?.parameters[0]?.image?.link.endsWith("/wa_poster_zero_investment.jpg"));
  await advance(2);
  await t.btn("अभी नहीं");
  check("template 'अभी नहीं' button works", (await lastOut(t.wa)).body === T.notNow);
  // Brochure already sent: no template (it would show "और जानकारी" again).
  const b = customer("919800000205");
  await q("INSERT INTO contacts (wa_id, opt_in, stage, brochure_sent_at) VALUES ($1, TRUE, 'Interested', now())", [b.wa]);
  await b.text("Hi");
  out = await botOut(b.wa);
  check("brochure sent: interactive, no 'और जानकारी'", out.length === 1 && out[0].payload.buttons?.length === 2 && !out[0].body.includes("और जानकारी"), out);
  // The interactive welcome's "अभी नहीं".
  await advance(2);
  await w.tap("not_now", "अभी नहीं");
  check("interactive 'अभी नहीं' works", (await lastOut(w.wa)).body === T.notNow, (await lastOut(w.wa)).body);

  // Customer with a booked visit gets the normal hand-over, not the poster.
  const v = customer("919800000202");
  await v.btn("साइट विज़िट बुक करें");
  await advance(2);
  await book(v);
  await advance(2);
  await v.text("Hi");
  check("booked customer: no poster", (await lastOut(v.wa)).body === T.handover, (await lastOut(v.wa)).body);

  // Any stage gets the welcome: an old "Visit booked" / "Quote sent" lead too.
  const o = customer("919800000299");
  await o.text("Hi");
  await advance(60 * 24 * 8);
  await q("UPDATE contacts SET stage = 'Quote sent' WHERE wa_id = $1", [o.wa]);
  const before = (await botOut(o.wa)).length;
  await o.text("Hi");
  const oOut = await botOut(o.wa);
  check("quote-sent customer: welcome again after 7 days", oOut.length === before + 1 && oOut.at(-1)!.body !== T.handover, oOut.at(-1)?.body);

  // STOP, then Hi: nothing.
  const s = customer("919800000203");
  await s.text("STOP");
  await advance(2);
  await s.text("Hi");
  check("after STOP: no welcome", (await botOut(s.wa)).length === 1);
}

async function main() {
  await transcript();
  await limits();
  await welcome();
  console.log(fails.length ? `RESULT: FAIL (${fails.join(", ")})` : "RESULT: PASS");
  process.exit(fails.length ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
