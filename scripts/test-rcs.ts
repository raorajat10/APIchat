// RCS checks with the dry-run / fake providers (in-memory database, WhatsApp
// in dry-run). Above all: RCS must never change the WhatsApp campaign. Prints
// RESULT: PASS or RESULT: FAIL.
process.env.RCS_API_KEY = "test-secret-key-123";
process.env.RCS_WEBHOOK_SECRET = "hook-secret";
process.env.RCS_AGENT_ID = "bot-42";
import { one, q } from "../src/db";
import { MIGRATIONS } from "../src/db/migrations";
import { autoTick, getAutoSettings } from "../src/lib/autoCampaign";
import { addRecipients, campaignTick } from "../src/lib/campaigns";
import { handleWebhook } from "../src/lib/inbound";
import { DEFAULT_RCS, EVENING_OFF, RcsMessage, RcsProvider, RcsSettings, authkeyBalance, rcsStatus, rcsTickSafe, sendRcsTest, setRcsProviderForTests } from "../src/lib/rcs";
import { setSetting } from "../src/lib/settings";
import { POST as rcsWebhook } from "../src/app/api/webhooks/rcs/route";
import { POST as rcsWebhookPath } from "../src/app/api/webhooks/rcs/[token]/route";

const NOON = new Date("2026-06-10T06:30:00Z"); // 12:00 IST
const NIGHT = new Date("2026-06-10T17:00:00Z"); // 22:30 IST
const fails: string[] = [];
const check = (name: string, ok: boolean, got?: unknown) => {
  console.log((ok ? "ok   " : "FAIL ") + name + (ok ? "" : "  got: " + JSON.stringify(got)));
  if (!ok) fails.push(name);
};
const n = async (sql: string, p: unknown[] = []) => (await one<{ n: number }>(sql, p))!.n;

const TPL = { approved: true, whatsappTemplate: "test_tpl", rcsTemplateId: "rcs_test", wideImageUrl: "/wa_wide_zero_investment.jpg", text: "Namaste {name} ji" };
// Like the RCS page: every save that turns RCS on or changes the mode sets `since`.
const rcs = (over: Partial<RcsSettings>) => setSetting("rcs", { ...DEFAULT_RCS, callNumber: "+918233555060", templates: [TPL], since: new Date().toISOString(), ...over });

// A provider that records what it was asked to send.
let outbox: { to: string; msg: RcsMessage }[] = [];
const capture: RcsProvider = {
  async send(to, msg) {
    outbox.push({ to, msg });
    return { ok: true, id: "fake." + outbox.length };
  },
};

let seq = 0;
// Leads with a tag in `area`, so each scenario has its own.
async function leads(tag: string, count: number): Promise<number[]> {
  const ids: number[] = [];
  for (let i = 0; i < count; i++) {
    seq++;
    const r = await one<{ id: number }>("INSERT INTO contacts (wa_id, name, stage, area) VALUES ($1, $2, 'Qualified', $3) RETURNING id", [String(919700000000 + seq), "Lead " + seq, tag]);
    ids.push(r!.id);
  }
  return ids;
}
async function campaign(tag: string, opts: { rcs?: boolean; template?: string } = {}): Promise<number> {
  const c = await one<{ id: number }>("INSERT INTO campaigns (name, template_name, status) VALUES ('cmp', $1, 'draft') RETURNING id", [opts.template ?? "test_tpl"]);
  if (opts.rcs) await q("UPDATE campaigns SET rcs = TRUE WHERE id = $1", [c!.id]);
  await addRecipients(c!.id, [], tag);
  await q("UPDATE campaigns SET status = 'running' WHERE id = $1", [c!.id]);
  return c!.id;
}
const waIdOf = async (contactId: number) => (await one<{ wa_message_id: string }>("SELECT wa_message_id FROM messages WHERE contact_id = $1 AND direction = 'out' ORDER BY id DESC LIMIT 1", [contactId]))!.wa_message_id;
// WhatsApp reports a failed delivery (like the webhook from Meta).
const waFail = async (contactId: number, code: number) =>
  handleWebhook({ entry: [{ changes: [{ value: { statuses: [{ id: await waIdOf(contactId), status: "failed", errors: [{ code, title: code === 131026 ? "Message undeliverable" : "Something went wrong" }] }] } }] }] });
const rcsRows = (cid: number) => q<{ contact_id: number; rcs_status: string | null; rcs_error: string | null; rcs_group: string | null }>("SELECT contact_id, rcs_status, rcs_error, rcs_group FROM campaign_recipients WHERE campaign_id = $1 ORDER BY contact_id", [cid]);

// One WhatsApp campaign the way the cron route runs it (WhatsApp tick, then
// RCS), and everything WhatsApp-side that came out of it.
async function waScenario(tag: string) {
  const ids = await leads(tag, 4);
  const cid = await campaign(tag, { rcs: true });
  const t1 = await campaignTick(NOON);
  const r1 = await rcsTickSafe(NOON);
  await waFail(ids[0], 131026);
  await waFail(ids[1], 131000);
  const t2 = await campaignTick(NOON);
  const r2 = await rcsTickSafe(NOON);
  const status = (await one<{ status: string }>("SELECT status FROM campaigns WHERE id = $1", [cid]))!.status;
  const recips = (await q<{ status: string; error: string }>("SELECT status, error FROM campaign_recipients WHERE campaign_id = $1 ORDER BY contact_id", [cid])).map((r) => [r.status, r.error]);
  const msgs = (await q<{ status: string; type: string; sent_by: string }>("SELECT status, type, sent_by FROM messages WHERE campaign_id = $1 ORDER BY contact_id", [cid])).map((m) => [m.status, m.type, m.sent_by]);
  return { cid, ids, wa: { t1, t2, status, recips, msgs }, rcs: [r1, r2] };
}

async function main() {
  // The new migration can run again without harm.
  const m8 = { sql: MIGRATIONS.filter((m) => m.id === 8 || m.id === 10).map((m) => m.sql).join("\n") };
  let rerun = true;
  try {
    for (const stmt of m8.sql.split(";").map((s) => s.trim()).filter(Boolean)) await q(stmt);
  } catch (e) {
    rerun = false;
    console.error(e);
  }
  check("migrations 8 and 10 are safe to run twice", rerun);

  // 1. RCS off (the default): WhatsApp as always, no RCS row at all.
  const off = await waScenario("off");
  check("RCS off: tick says off", off.rcs.every((r) => r.note === "off"), off.rcs);
  check("RCS off: no RCS status anywhere", (await n("SELECT count(*)::int AS n FROM campaign_recipients WHERE rcs_status IS NOT NULL")) === 0);
  check("RCS off: WhatsApp campaign done, 4 sent then 2 failed", off.wa.status === "done" && off.wa.t1.sent === 4 && off.wa.recips.filter((r) => r[0] === "failed").length === 2, off.wa);

  // 2. Provider throws on every call (and leaks its key into the error): WhatsApp unchanged.
  setRcsProviderForTests({ send: async () => { throw new Error("provider down, key test-secret-key-123"); } });
  await rcs({ enabled: true, mode: "both" });
  const boom = await waScenario("boom");
  check("provider error: WhatsApp numbers identical to RCS off", JSON.stringify(boom.wa) === JSON.stringify(off.wa), { off: off.wa, boom: boom.wa });
  const boomRows = await rcsRows(boom.cid);
  check("provider error: RCS rows 'failed'", boomRows.every((r) => r.rcs_status === "failed"), boomRows);
  check("provider error: secret never stored", boomRows.every((r) => !(r.rcs_error ?? "").includes("test-secret-key-123")) && boomRows.some((r) => (r.rcs_error ?? "").includes("***")), boomRows);
  setRcsProviderForTests({ send: async () => ({ ok: false, error: "invalid agent" }) });
  const bad = await waScenario("bad");
  check("provider says no: WhatsApp numbers identical to RCS off", JSON.stringify(bad.wa) === JSON.stringify(off.wa), bad.wa);

  // 3. Fallback: only recipients whose WhatsApp failed; 131026 gets no WhatsApp button.
  setRcsProviderForTests(capture);
  await rcs({ enabled: true, mode: "fallback" });
  const msgsBefore = await n("SELECT count(*)::int AS n FROM messages");
  outbox = [];
  const fb = await waScenario("fb");
  const fbRows = await rcsRows(fb.cid);
  check("fallback: RCS only to the 2 WhatsApp failures", outbox.length === 2 && fbRows.filter((r) => r.rcs_status === "sent").length === 2 && fbRows.filter((r) => r.rcs_status === null).length === 2, fbRows);
  check("fallback: WhatsApp numbers identical to RCS off", JSON.stringify(fb.wa) === JSON.stringify(off.wa), fb.wa);
  const notOnWaNumber = (await one<{ wa_id: string }>("SELECT wa_id FROM contacts WHERE id = $1", [fb.ids[0]]))!.wa_id;
  const notOnWa = outbox.find((o) => o.to === "+" + notOnWaNumber);
  const labels = (o?: { msg: RcsMessage }) => o?.msg.buttons.map((b) => b.label).join(" | ");
  check("131026: only call + website buttons", labels(notOnWa) === "कॉल करें | वेबसाइट देखें", outbox.map(labels));
  const other = outbox.find((o) => o !== notOnWa)!;
  check("other failure: WhatsApp button first, tagged (R<id>)", other.msg.buttons[0].label === "फ्री साइट विज़िट बुक करें" && decodeURIComponent(other.msg.buttons[0].value).endsWith(`(R${fb.cid})`), other.msg.buttons);
  check("website button has utm", other.msg.buttons[2].value.includes("utm_source=rcs") && other.msg.buttons[2].value.includes("utm_campaign=r" + fb.cid), other.msg.buttons[2]);
  check("call button tel:", other.msg.buttons[1].value === "tel:+918233555060", other.msg.buttons[1]);
  check("text with {name}, absolute image link", other.msg.text.startsWith("Namaste Lead") && /^https?:\/\//.test(other.msg.imageUrl), other.msg);
  check("RCS adds no WhatsApp message rows", (await n("SELECT count(*)::int AS n FROM messages")) - msgsBefore === 4);

  // 4. No RCS pair for the template: skipped.
  const np = await leads("nopair", 1);
  const npc = await campaign("nopair", { rcs: true, template: "other_tpl" });
  await campaignTick(NOON);
  await waFail(np[0], 131000);
  await rcsTickSafe(NOON);
  check("template without RCS pair: skipped", (await rcsRows(npc))[0].rcs_status === "skipped", await rcsRows(npc));

  // 5. Campaign without the RCS tick: nothing.
  const nt = await leads("notick", 1);
  const ntc = await campaign("notick");
  await campaignTick(NOON);
  await waFail(nt[0], 131000);
  await rcsTickSafe(NOON);
  check("campaign without RCS tick: no RCS", (await rcsRows(ntc))[0].rcs_status === null);

  // 6. At night: nothing; Opted out: never; one RCS per lead per day.
  const nightLeads = await leads("night", 3);
  const nc = await campaign("night", { rcs: true });
  await campaignTick(NOON);
  for (const id of nightLeads) await waFail(id, 131000);
  outbox = [];
  const night = await rcsTickSafe(NIGHT);
  check("night: no RCS (21:00-09:00)", night.note === "quiet hours" && outbox.length === 0 && (await rcsRows(nc)).every((r) => r.rcs_status === null), night);
  await q("UPDATE contacts SET stage = 'Opted out' WHERE id = $1", [nightLeads[0]]);
  await q("UPDATE campaign_recipients SET rcs_sent_at = now(), rcs_status = 'sent' WHERE contact_id = $1 AND campaign_id <> $2", [nightLeads[1], nc]);
  await q("INSERT INTO campaign_recipients (campaign_id, contact_id, status, rcs_status, rcs_sent_at) VALUES ($1, $2, 'sent', 'sent', now())", [npc, nightLeads[1]]);
  await rcsTickSafe(NOON);
  const nr = await rcsRows(nc);
  check("Opted out: RCS skipped", nr[0].rcs_status === "skipped" && nr[0].rcs_error === "Opted out", nr[0]);
  check("second RCS same day: skipped", nr[1].rcs_status === "skipped" && /Aaj/.test(nr[1].rcs_error ?? ""), nr[1]);
  check("third lead: sent", nr[2].rcs_status === "sent", nr[2]);

  // 7. Both: every recipient WhatsApp was tried for; A/B groups by contact id.
  await rcs({ enabled: true, mode: "both", abTest: true });
  outbox = [];
  const both = await waScenario("both");
  const br = await rcsRows(both.cid);
  check("both: all 4 got RCS", br.every((r) => r.rcs_status === "sent") && outbox.length === 4, { br, outbox: outbox.map((o) => o.to) });
  check("A/B: even id A (WhatsApp first), odd id B (website first)",
    br.every((r) => r.rcs_group === (r.contact_id % 2 === 0 ? "A" : "B")) &&
    outbox.filter((o) => o.msg.buttons.length === 3).every((o) => o.msg.buttons[0].label !== o.msg.buttons[2].label), br);
  check("both: WhatsApp numbers identical to RCS off", JSON.stringify(both.wa) === JSON.stringify(off.wa), both.wa);

  // 8. Evening mode: the auto campaign's evening slot. WhatsApp stops only with "shaam ka WhatsApp band".
  const auto = await getAutoSettings();
  const DAY = "2026-06-10";
  const EVE = new Date(`${DAY}T19:05:00+05:30`);
  async function evening(tag: string, day: string, whatsappOff: boolean) {
    const ids = await leads(tag, 2);
    const am = await one<{ id: number }>("INSERT INTO campaigns (name, template_name, status) VALUES ('am', $1, 'done') RETURNING id", [auto.templates[0].name]);
    await q("INSERT INTO auto_runs (day, slot, campaign_id, contact_ids) VALUES ($1, 'morning', $2, $3)", [day, am!.id, ids]);
    await setSetting("auto_campaign", { ...auto, enabled: true, rcsEveningOnly: whatsappOff });
    const r = await autoTick(new Date(`${day}T19:05:00+05:30`), { sync: false });
    const pm = (await one<{ campaign_id: number }>("SELECT campaign_id FROM auto_runs WHERE day = $1 AND slot = 'evening'", [day]))!.campaign_id;
    return { r, pm, ids };
  }
  await setSetting("rcs", { ...DEFAULT_RCS, enabled: true, mode: "evening", auto: true, eveningWhatsappOff: true, since: new Date().toISOString(), templates: auto.templates.map((t) => ({ ...TPL, whatsappTemplate: t.name })) });
  const ev = await evening("eve", DAY, true);
  const evC = await one<{ status: string }>("SELECT status FROM campaigns WHERE id = $1", [ev.pm]);
  const waBefore = await n("SELECT count(*)::int AS n FROM messages WHERE campaign_id = $1", [ev.pm]);
  await campaignTick(EVE);
  check("evening, WhatsApp off: no WhatsApp message, leads 'skipped'", evC?.status === "done" && waBefore === 0 && (await n("SELECT count(*)::int AS n FROM messages WHERE campaign_id = $1", [ev.pm])) === 0 &&
    (await n("SELECT count(*)::int AS n FROM campaign_recipients WHERE campaign_id = $1 AND status = 'skipped' AND error = $2", [ev.pm, EVENING_OFF])) === 2, evC);
  outbox = [];
  await rcsTickSafe(EVE);
  check("evening, WhatsApp off: both leads get RCS", (await rcsRows(ev.pm)).every((r) => r.rcs_status === "sent") && outbox.length === 2, await rcsRows(ev.pm));
  const ev2 = await evening("eve2", "2026-06-11", false);
  check("evening without 'WhatsApp band': WhatsApp evening runs as before", (await one<{ status: string }>("SELECT status FROM campaigns WHERE id = $1", [ev2.pm]))?.status === "running");
  await campaignTick(new Date("2026-06-11T19:06:00+05:30"));
  await rcsTickSafe(new Date("2026-06-11T19:07:00+05:30"));
  check("evening without 'WhatsApp band': WhatsApp sent, then RCS too",
    (await n("SELECT count(*)::int AS n FROM campaign_recipients WHERE campaign_id = $1 AND status = 'sent' AND rcs_status = 'sent'", [ev2.pm])) === 2);

  // 9. A provider that hangs: the tick stops within ~5 seconds, the rest waits.
  setRcsProviderForTests({ send: () => new Promise(() => {}) });
  await rcs({ enabled: true, mode: "fallback" });
  const slow = await leads("slow", 4);
  const sc = await campaign("slow", { rcs: true });
  await campaignTick(NOON);
  for (const id of slow) await waFail(id, 131000);
  const t0 = Date.now();
  const st = await rcsTickSafe(NOON);
  const took = Date.now() - t0;
  const sr = await rcsRows(sc);
  check("hanging provider: tick ends within 5.5 s", took < 5500, { took, st });
  check("hanging provider: timed out rows 'failed', the rest left for the next tick", sr.some((r) => r.rcs_status === "failed") && sr.some((r) => r.rcs_status === null) && !sr.some((r) => r.rcs_status === "queued"), sr);

  // 10. Customer taps the RCS WhatsApp button: "... (R<id>)".
  setRcsProviderForTests(capture);
  const tapper = fb.ids[1];
  const wa = (await one<{ wa_id: string }>("SELECT wa_id FROM contacts WHERE id = $1", [tapper]))!.wa_id;
  await handleWebhook({ entry: [{ changes: [{ value: { contacts: [{ wa_id: wa, profile: { name: "Tapper" } }], messages: [{ from: wa, id: "wamid.rcs1", type: "text", text: { body: `Namaste, mujhe solar ke baare mein jaankari chahiye (R${fb.cid})` } }] } }] }] });
  const tc = await one<{ source: string }>("SELECT source FROM contacts WHERE id = $1", [tapper]);
  check("(R<id>) reply: source RCS", tc?.source === "RCS", tc);
  check("(R<id>) reply: event with campaign id", (await n("SELECT count(*)::int AS n FROM events WHERE contact_id = $1 AND type = 'rcs_click' AND (data->>'campaign_id')::int = $2", [tapper, fb.cid])) === 1);
  check("(R<id>) reply: recipient 'clicked'", (await rcsRows(fb.cid)).find((r) => r.contact_id === tapper)?.rcs_status === "clicked");
  const welcome = await one<{ type: string; body: string }>("SELECT type, body FROM messages WHERE contact_id = $1 AND direction = 'out' AND sent_by = 'bot' ORDER BY id DESC LIMIT 1", [tapper]);
  check("(R<id>) reply: the 'Hi' welcome template still goes", welcome?.type === "template" && welcome.body.includes("sarvatra_visit_zero_investment"), welcome);
  const fresh = "919811112222";
  await handleWebhook({ entry: [{ changes: [{ value: { contacts: [{ wa_id: fresh, profile: { name: "New" } }], messages: [{ from: fresh, id: "wamid.rcs2", type: "text", text: { body: `Namaste (R${fb.cid})` } }] } }] }] });
  const nc2 = await one<{ id: number; source: string }>("SELECT id, source FROM contacts WHERE wa_id = $1", [fresh]);
  const w2 = await one<{ type: string }>("SELECT type FROM messages WHERE contact_id = $1 AND direction = 'out' ORDER BY id DESC LIMIT 1", [nc2!.id]);
  check("(R<id>) from a new number: lead with source RCS, welcome template", nc2?.source === "RCS" && w2?.type === "template", { nc2, w2 });

  // 11. RCS webhook: secret required; statuses move forward only.
  const sentRow = await one<{ rcs_message_id: string; id: number }>("SELECT id, rcs_message_id FROM campaign_recipients WHERE rcs_status = 'sent' AND rcs_message_id IS NOT NULL ORDER BY id LIMIT 1");
  const hook = (secret: string | null, statuses: unknown[]) =>
    rcsWebhook(new Request("http://x/api/webhooks/rcs", { method: "POST", headers: secret ? { "x-rcs-webhook-secret": secret } : {}, body: JSON.stringify({ statuses }) }));
  check("RCS webhook: wrong secret 401", (await hook("nope", [])).status === 401 && (await hook(null, [])).status === 401);
  await hook("hook-secret", [{ id: sentRow!.rcs_message_id, status: "delivered" }]);
  const afterDel = (await one<{ rcs_status: string }>("SELECT rcs_status FROM campaign_recipients WHERE id = $1", [sentRow!.id]))!.rcs_status;
  await hook("hook-secret", [{ id: sentRow!.rcs_message_id, status: "clicked" }, { id: sentRow!.rcs_message_id, status: "delivered" }]);
  const afterClick = (await one<{ rcs_status: string }>("SELECT rcs_status FROM campaign_recipients WHERE id = $1", [sentRow!.id]))!.rcs_status;
  check("RCS webhook: delivered, then clicked, never back", afterDel === "delivered" && afterClick === "clicked", { afterDel, afterClick });

  // 12. Authkey adapter, with fetch mocked (nothing leaves the machine).
  setRcsProviderForTests(null);
  const realFetch = globalThis.fetch;
  const logs: string[] = [];
  const realLog = console.log;
  const realErr = console.error;
  console.log = (...a: unknown[]) => { logs.push(a.map(String).join(" ")); realLog(...a); };
  console.error = (...a: unknown[]) => { logs.push(a.map(String).join(" ")); realErr(...a); };
  let calls: { url: string; body: Record<string, unknown> }[] = [];
  let reply: (i: number) => { status: number; body: unknown } = (i) => ({ status: 200, body: { status: "success", data: [{ LogID: "L" + i }] } });
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
    const r = reply(calls.length);
    return new Response(JSON.stringify(r.body), { status: r.status });
  }) as typeof fetch;
  await rcs({ enabled: true, mode: "fallback", provider: "authkey", trackingVar: "code", templates: [{ ...TPL, templateNoWhatsApp: "rcs_nowa" }] });
  const ak = await waScenario("ak");
  const akWa = await q<{ id: number; wa_id: string }>("SELECT id, wa_id FROM contacts WHERE id = ANY($1::int[]) ORDER BY id", [ak.ids]);
  const b0 = calls.find((c) => (c.body.messages as { dest: string[] }[])[0].dest[0] === akWa[0].wa_id.slice(2))?.body;
  const b1 = calls.find((c) => (c.body.messages as { dest: string[] }[])[0].dest[0] === akWa[1].wa_id.slice(2))?.body;
  check("authkey: one call per WhatsApp failure, to bulkrcs_json.php", calls.length === 2 && calls.every((c) => c.url === "https://console.authkey.io/restapi/bulkrcs_json.php"), calls.map((c) => c.url));
  check("authkey: body (10-digit dest, authkey + sender from env, 91, no fallback)",
    !!b0 && b0.authkey === "test-secret-key-123" && b0.sender === "bot-42" && b0.country_code === "91" && b0.version === "1.0" && b0.encrpt === "0" && b0.is_unicode === 0 &&
    /^\d{10}$/.test((b0.messages as { dest: string[] }[])[0].dest[0]) && !("is_fallback" in b0) && !("fallback_condition" in b0), b0);
  check("authkey: 131026 lead gets the 'bina WhatsApp' template, other the default", b0?.template_id === "rcs_nowa" && b1?.template_id === "rcs_test", { b0: b0?.template_id, b1: b1?.template_id });
  const p1 = (b1?.messages as { param: Record<string, string> }[])[0].param;
  check("authkey: params name + tracking code", p1.name === "Lead" && p1.code === "R" + ak.cid, p1);
  const akRows = await q<{ rcs_status: string; rcs_message_id: string }>("SELECT rcs_status, rcs_message_id FROM campaign_recipients WHERE campaign_id = $1 AND rcs_status IS NOT NULL ORDER BY id", [ak.cid]);
  check("authkey: success -> sent, id from the answer", akRows.length === 2 && akRows.every((r) => r.rcs_status === "sent" && /^L\d$/.test(r.rcs_message_id)), akRows);
  check("authkey: WhatsApp numbers identical to RCS off", JSON.stringify(ak.wa) === JSON.stringify(off.wa), ak.wa);

  calls = [];
  reply = () => ({ status: 200, body: { status: "failure", code: 400, Message: "Invalid authkey or insufficient balance" } });
  const akf = await waScenario("akf");
  const akfRows = await q<{ rcs_status: string; rcs_error: string }>("SELECT rcs_status, rcs_error FROM campaign_recipients WHERE campaign_id = $1 AND rcs_status IS NOT NULL", [akf.cid]);
  check("authkey failure: failed + code and message", akfRows.length === 2 && akfRows.every((r) => r.rcs_status === "failed" && r.rcs_error === "400: Invalid authkey or insufficient balance"), akfRows);
  reply = () => ({ status: 200, body: { status: "failure", code: 425, desc: "No sender" } });
  calls = [];
  const akg = await waScenario("akg");
  check("authkey failure 425: desc used", (await q<{ rcs_error: string }>("SELECT rcs_error FROM campaign_recipients WHERE campaign_id = $1 AND rcs_status = 'failed'", [akg.cid])).every((r) => r.rcs_error === "425: No sender"));
  check("authkey failure: WhatsApp numbers identical to RCS off", JSON.stringify(akf.wa) === JSON.stringify(off.wa) && JSON.stringify(akg.wa) === JSON.stringify(off.wa), akf.wa);

  // Authkey never answers: the fetch is cut at 4 s, WhatsApp untouched.
  globalThis.fetch = ((_url: string | URL | Request, init?: RequestInit) =>
    new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("The operation was aborted due to timeout"))))) as typeof fetch;
  const t1 = Date.now();
  const akt = await waScenario("akt");
  check("authkey timeout: WhatsApp numbers identical to RCS off", JSON.stringify(akt.wa) === JSON.stringify(off.wa), akt.wa);
  check("authkey timeout: each RCS tick within 5.5 s", Date.now() - t1 < 2 * 5500 + 3000 && akt.rcs.every((r) => r.note !== "error"), { took: Date.now() - t1, rcs: akt.rcs });
  check("authkey timeout: rows failed or left for later, none stuck", (await q<{ rcs_status: string | null }>("SELECT rcs_status FROM campaign_recipients WHERE campaign_id = $1", [akt.cid])).every((r) => r.rcs_status !== "queued"));
  globalThis.fetch = realFetch;
  console.log = realLog;
  console.error = realErr;
  check("authkey: the key never appears in any log line", logs.length > 0 && !logs.some((l) => l.includes("test-secret-key-123")), logs.filter((l) => l.includes("test-secret")));
  check("authkey: request is logged with authkey hidden", logs.some((l) => l.includes("[rcs authkey]") && l.includes('"authkey":"***"')), logs.slice(0, 3));

  // Authkey webhook: token in the URL, Mobile / Status / Log ID.
  const akMobile = akWa[1].wa_id.slice(2);
  const get = (qs: string) => rcsWebhook(new Request("http://x/api/webhooks/rcs?" + qs, { method: "GET" }));
  check("webhook: no / wrong token 401", (await get(`Mobile=${akMobile}&Status=Delivered`)).status === 401 && (await get(`token=bad&Status=Delivered`)).status === 401);
  // Authkey drops the query string, so the secret must also work in the path.
  const viaPath = (token: string) => rcsWebhookPath(new Request(`http://x/api/webhooks/rcs/${token}`, { method: "POST", body: JSON.stringify({ Mobile: "9000000000", Status: "Submitted" }) }), { params: Promise.resolve({ token }) });
  check("webhook: secret in the path", (await viaPath("hook-secret")).status === 200 && (await viaPath("bad")).status === 401);
  await get(`token=hook-secret&Mobile=${akMobile}&Status=Delivered&Log%20ID=L2&Time=2026-06-10`);
  const viaGet = (await one<{ rcs_status: string }>("SELECT rcs_status FROM campaign_recipients WHERE campaign_id = $1 AND rcs_message_id = 'L2'", [ak.cid]))?.rcs_status;
  await rcsWebhook(new Request("http://x/api/webhooks/rcs?token=hook-secret", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ Mobile: akMobile, Status: "Clicked", "Log ID": "unknown-id" }) }));
  const viaPost = (await one<{ rcs_status: string }>("SELECT rcs_status FROM campaign_recipients WHERE campaign_id = $1 AND rcs_message_id = 'L2'", [ak.cid]))?.rcs_status;
  check("webhook GET (Log ID) delivered, POST by mobile clicked", viaGet === "delivered" && viaPost === "clicked", { viaGet, viaPost });

  // 13. Switching RCS off again: nothing more goes.
  await rcs({ enabled: false });
  check("switched off again: tick says off", (await rcsTickSafe(NOON)).note === "off");

  // 14. "Test bhejo" while campaigns are off; status by webhook; replies.
  check("default: RCS with campaigns is off, 50 a day", DEFAULT_RCS.enabled === false && DEFAULT_RCS.auto === false && DEFAULT_RCS.dailyLimit === 50);
  setRcsProviderForTests(capture);
  outbox = [];
  const wamsg = await n("SELECT count(*)::int AS n FROM messages");
  const refused = async (f: Promise<unknown>) => f.then(() => "", (e: Error) => e.message);
  const tNo = "9876500001";
  const tr = await sendRcsTest({ to: tNo, template: "T1", by: "Admin" }, NOON);
  const tRow = () => one<{ id: number; status: string; delivered_at: unknown; read_at: unknown; kind: string }>("SELECT id, status, delivered_at, read_at, kind FROM rcs_messages WHERE wa_id = $1 ORDER BY id DESC LIMIT 1", ["91" + tNo]);
  check("test: one message, logged, RCS still off", tr.ok && outbox.length === 1 && outbox[0].to === "+91" + tNo && (await tRow())?.status === "sent" && (await tRow())?.kind === "test", tr);
  check("test: no WhatsApp message row", (await n("SELECT count(*)::int AS n FROM messages")) === wamsg);
  check("test: refused at night, for a bad number", /Raat/.test(await refused(sendRcsTest({ to: tNo, template: "T1" }, NIGHT))) && /10 ank/.test(await refused(sendRcsTest({ to: "12345", template: "T1" }, NOON))));
  for (const [i, stage] of ["Opted out", "Wrong number", "Not now"].entries()) {
    await q("INSERT INTO contacts (wa_id, stage) VALUES ($1, $2)", ["91987650001" + i, stage]);
    check("test: refused for " + stage, (await refused(sendRcsTest({ to: "987650001" + i, template: "T1" }, NOON))).includes(stage));
  }
  await q("INSERT INTO contacts (wa_id, stage, sheet_status) VALUES ('919876500019', 'New', 'DNC')");
  check("test: refused for DNC in the telecaller sheet", (await refused(sendRcsTest({ to: "9876500019", template: "T1" }, NOON))).includes("DNC"));
  check("refused tests sent nothing", outbox.length === 1);
  const post = (body: unknown) => rcsWebhook(new Request("http://x/api/webhooks/rcs?token=hook-secret", { method: "POST", body: JSON.stringify(body) }));
  await get(`token=hook-secret&Mobile=${tNo}&Status=Submitted&Message=Submitted%20ok&Log%20ID=zz`);
  check("webhook 'Submitted' is neither a status nor a reply", (await tRow())?.status === "sent" && (await n("SELECT count(*)::int AS n FROM rcs_replies")) === 0);
  await post({ data: [{ Mobile: tNo, Status: "Read", "Log ID": tr.id }] });
  await post({ Mobile: tNo, Status: "Delivered", "Log ID": tr.id });
  const read = await tRow();
  check("webhook: read stays read after a late 'delivered', both times filled", read?.status === "read" && !!read.delivered_at && !!read.read_at, read);
  await q("INSERT INTO contacts (wa_id, stage) VALUES ($1, 'Qualified')", ["91" + tNo]);
  await post({ from: "91" + tNo, message: { text: "Kitna kharcha hoga?" } });
  await post({ from: "91" + tNo, text: "STOP" });
  check("webhook: customer's replies saved", (await q<{ body: string }>("SELECT body FROM rcs_replies ORDER BY id")).map((x) => x.body).join("|") === "Kitna kharcha hoga?|STOP");
  check("RCS STOP: contact opted out", (await one<{ stage: string }>("SELECT stage FROM contacts WHERE wa_id = $1", ["91" + tNo]))?.stage === "Opted out");
  const raws = (await q<{ raw: string }>("SELECT raw FROM rcs_webhook_calls")).map((x) => x.raw).join();
  check("webhook: raw calls kept without the token", raws.includes("Kitna") && !raws.includes("hook-secret"));

  // Authkey's real failure call (28 Dec 2026): the reason is in api_response.
  const uf = await sendRcsTest({ to: "9876500077", template: "T1", by: "Admin" }, NOON);
  await post({ mobile: "919876500077", status: "failed", logid: uf.id, time: "2026-12-28 17:35:30", channel: "rcs", keypress: null, sender: "x", template_id: "T1", api_status: 5, api_response: "User Not Found" });
  const ufRow = await one<{ status: string; error: string }>("SELECT status, error FROM rcs_messages WHERE wa_id = '919876500077'");
  check("webhook: failure keeps Authkey's reason", ufRow?.status === "failed" && ufRow.error === "User Not Found", ufRow);

  // 15. Campaign guards: daily limit, unapproved template, "अभी नहीं", DNC.
  await q("DELETE FROM rcs_messages");
  await rcs({ enabled: true, mode: "both", dailyLimit: 3 });
  outbox = [];
  await leads("cap", 5);
  const cap = await campaign("cap", { rcs: true });
  await campaignTick(NOON);
  await rcsTickSafe(NOON);
  await q("DELETE FROM campaign_recipients WHERE campaign_id = $1 AND rcs_status = 'sent'", [cap]);
  const second = await rcsTickSafe(NOON);
  check("daily limit 3 of 5, also after the rows are deleted", outbox.length === 3 && second.note === "daily limit", { sent: outbox.length, second });
  await rcs({ enabled: true, mode: "both", since: "2020-01-01T00:00:00Z", templates: [{ ...TPL, approved: false }] });
  outbox = [];
  await rcsTickSafe(NOON);
  check("template without the approved tick: nothing sent", outbox.length === 0 && (await rcsRows(cap)).length === 2 && (await rcsRows(cap)).every((x) => x.rcs_status === "skipped"), await rcsRows(cap));
  await rcs({ enabled: true, mode: "both" });
  const no = await leads("nn", 2);
  const nn = await campaign("nn", { rcs: true });
  await campaignTick(NOON);
  await q("UPDATE contacts SET stage = 'Not now' WHERE id = $1", [no[0]]);
  await q("UPDATE contacts SET sheet_status = 'DNC' WHERE id = $1", [no[1]]);
  await rcsTickSafe(NOON);
  check("'अभी नहीं' and DNC: no RCS", outbox.length === 0 && (await rcsRows(nn)).every((x) => x.rcs_status === "skipped"), await rcsRows(nn));

  // 16. Balance: read from the answer; never the key.
  globalThis.fetch = (async () => new Response(JSON.stringify({ status: "ok", data: { Balance: "99.65" }, authkey: "test-secret-key-123" }))) as typeof fetch;
  check("balance read", (await authkeyBalance(true)) === "99.65");
  globalThis.fetch = (async () => new Response("key test-secret-key-123 ok")) as typeof fetch;
  check("balance in an unknown shape: key hidden", (await authkeyBalance(true)) === "key *** ok");
  globalThis.fetch = realFetch;
  const page = await rcsStatus();
  check("status page has no secret", page.configured && !/test-secret-key-123|hook-secret|bot-42/.test(JSON.stringify(page)));

  setRcsProviderForTests(null);
  console.log(fails.length ? `RESULT: FAIL (${fails.join(", ")})` : "RESULT: PASS");
  process.exit(fails.length ? 1 : 0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
