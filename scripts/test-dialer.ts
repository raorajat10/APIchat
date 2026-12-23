// WhatsApp interest → dialer (src/lib/dialerLead.ts), with fetch mocked:
// nothing leaves the machine. Prints RESULT: PASS or RESULT: FAIL.
import { one, q } from "../src/db";
import { backfillLeads, dialerConfigured, runBackfill } from "../src/lib/dialerLead";
import { Task, handleWebhook } from "../src/lib/inbound";

const fails: string[] = [];
const check = (name: string, ok: boolean, got?: unknown) => {
  console.log((ok ? "ok   " : "FAIL ") + name + (ok ? "" : "  got: " + JSON.stringify(got)));
  if (!ok) fails.push(name);
};
let k = 0;
const send = (wa: string, m: Record<string, unknown>, defer?: (t: Task) => void) =>
  handleWebhook({ entry: [{ changes: [{ value: { contacts: [{ wa_id: wa, profile: { name: "Ramesh" } }], messages: [{ from: wa, id: "wamid.D" + ++k, ...m }] } }] }] }, defer);
const btn = (wa: string, text: string) => send(wa, { type: "button", button: { text, payload: text } });
const tap = (wa: string, id: string, list = false) => send(wa, { type: "interactive", interactive: list ? { list_reply: { id, title: id } } : { button_reply: { id, title: id } } });
const say = (wa: string, body: string, defer?: (t: Task) => void) => send(wa, { type: "text", text: { body } }, defer);
const outN = async () => (await one<{ n: number }>("SELECT count(*)::int AS n FROM messages WHERE direction = 'out'"))!.n;

async function main() {
  const calls: { url: string; body: Record<string, string> }[] = [];
  let answer: () => Response = () => new Response('{"ok":true}');
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
    return answer();
  }) as typeof fetch;
  const last = () => calls.at(-1)?.body;
  const logs: string[] = [];
  const realErr = console.error;
  console.error = (...a: unknown[]) => void logs.push(a.map(String).join(" "));

  delete process.env.DIALER_URL;
  delete process.env.WA_LEAD_SECRET;
  await btn("919800000001", "और जानकारी");
  check("no env: nothing sent, the bot still answers", !dialerConfigured() && calls.length === 0 && (await outN()) === 1);

  process.env.DIALER_URL = "https://dialer.test/exec";
  process.env.WA_LEAD_SECRET = "s3cret-value";
  await btn("919800000002", "और जानकारी");
  check("info: body as agreed", calls.length === 1 && calls[0].url === "https://dialer.test/exec" && JSON.stringify(last()) === JSON.stringify({ action: "wa_lead", secret: "s3cret-value", mobile: "919800000002", name: "Ramesh", event: "info" }), calls);
  await btn("919800000002", "और जानकारी");
  check("same event, same day: once", calls.length === 1);
  await btn("919800000003", "हाँ, कॉल करें");
  check("call button: hot", last()?.event === "hot");

  const v = "919800000004";
  await btn(v, "साइट विज़िट बुक करें");
  check("visit button: visit", last()?.event === "visit" && !last()?.text);
  const before = calls.length;
  await tap(v, "area:0", true);
  const row = await one<{ payload: { rows: { id: string }[] } }>("SELECT payload FROM messages WHERE direction = 'out' ORDER BY id DESC LIMIT 1");
  const day = row!.payload.rows[0].id;
  await tap(v, day, true);
  await tap(v, "slot:0");
  check("booking steps: nothing", calls.length === before);
  await tap(v, "confirm:yes");
  check("booked: visit again, with area, day and slot", calls.length === before + 1 && last()?.event === "visit" && last()?.text === `Jagatpura, ${day.slice(5)}, सुबह 10 से 1`, last());

  await say("919800000005", "Mere ghar 5 kW ka kitna lagega?");
  check("typed message: text", last()?.event === "text" && last()?.text === "Mere ghar 5 kW ka kitna lagega?");
  const quiet = calls.length;
  await btn("919800000006", "अभी नहीं");
  await say("919800000007", "STOP");
  await say("919800000007", "hello");
  check("'अभी नहीं', STOP and anything after STOP: nothing", calls.length === quiet, calls.slice(quiet));

  // The customer's reply is out before the push runs.
  const tasks: Task[] = [];
  const o = await outN();
  await say("919800000008", "Hi", (t) => tasks.push(t));
  check("reply first, dialer later", (await outN()) === o + 1 && calls.length === quiet && tasks.length === 1);
  for (const t of tasks) await t();
  check("deferred push runs", calls.length === quiet + 1);

  // Dialer broken: the chat works, nothing secret is logged, the next message tries again.
  const o2 = await outN();
  answer = () => { throw new Error("connect failed https://dialer.test/exec s3cret-value"); };
  await btn("919800000009", "और जानकारी");
  answer = () => new Response('{"ok":false,"error":"bad secret"}');
  await btn("919800000009", "और जानकारी");
  answer = () => new Response("<html>login</html>");
  await btn("919800000010", "हाँ, कॉल करें");
  const bad = await q<{ ok: boolean; error: string }>("SELECT ok, error FROM dialer_pushes WHERE ok = FALSE");
  check("dialer down: customer still answered, failure kept", (await outN()) >= o2 + 2 && bad.length === 2, bad);
  check("secret and URL never logged or stored", logs.length === 3 && !/s3cret-value|dialer\.test/.test(logs.join() + JSON.stringify(bad)), logs);

  // Backfill: the ones that never arrived (…001 before the env, …009, …010).
  const n0 = calls.length;
  const list = await backfillLeads();
  const ids = list.map((l) => l.mobile.slice(-3)).sort().join();
  check("backfill list: only leads that never reached the dialer; sends nothing", ids === "001,009,010" && calls.length === n0, list);
  answer = () => new Response("no", { status: 500 });
  const f = await runBackfill();
  check("backfill, dialer down: all left", f.sent === 0 && f.failed === 3 && f.left === 3 && f.error === "HTTP 500", f);
  answer = () => new Response("OK");
  const r = await runBackfill();
  check("backfill: sent, then nothing left", r.sent === 3 && r.left === 0 && (await runBackfill()).sent === 0, r);
  check("backfill events", calls.slice(-3).map((c) => c.body.event).sort().join() === "hot,info,info", calls.slice(-3));
  const old = await one<{ id: number }>("INSERT INTO contacts (wa_id, stage, last_inbound_at) VALUES ('919800000099', 'Interested', '2026-12-08T10:00:00Z') RETURNING id");
  check("backfill: before 9 Dec not taken", !(await backfillLeads()).some((l) => l.id === old!.id));

  console.error = realErr;
  console.log(fails.length ? `RESULT: FAIL (${fails.join(", ")})` : "RESULT: PASS");
  process.exit(fails.length ? 1 : 0);
}
main().catch((e) => {
  console.log("Error:", e);
  process.exit(1);
});
