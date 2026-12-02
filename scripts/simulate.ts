// End-to-end check of the bot without WhatsApp: feeds webhook payloads into
// the real handler (in-memory database, dry-run sending) and prints the chat.
import { q } from "../src/db";
import { handleWebhook } from "../src/lib/inbound";

let n = 0;
const wa = "919812345678";
const mk = (m: Record<string, unknown>) => ({
  entry: [{ changes: [{ field: "messages", value: { contacts: [{ wa_id: wa, profile: { name: "Ramesh Sharma" } }], messages: [{ from: wa, id: "wamid.T" + ++n, timestamp: String(Math.floor(Date.now() / 1000)), ...m }] } }] }],
});
const btn = (text: string) => mk({ type: "button", button: { text, payload: text } });
const reply = (id: string, title: string, list = false) =>
  mk({ type: "interactive", interactive: list ? { type: "list_reply", list_reply: { id, title } } : { type: "button_reply", button_reply: { id, title } } });
const text = (body: string) => mk({ type: "text", text: { body } });

async function lastOut(): Promise<{ payload: { rows?: { id: string }[] } }> {
  const r = await q<{ payload: { rows?: { id: string }[] } }>("SELECT payload FROM messages WHERE direction='out' ORDER BY id DESC LIMIT 1");
  return r[0];
}

async function main() {
  await handleWebhook(btn("और जानकारी"));
  await handleWebhook(reply("info:subsidy", "सब्सिडी"));
  await handleWebhook(reply("visit:start", "फ्री साइट विज़िट"));
  await handleWebhook(reply("area:0", "Jagatpura", true));
  const dateId = (await lastOut()).payload.rows![1].id;
  await handleWebhook(reply(dateId, "date", true));
  await handleWebhook(reply("slot:2", "शाम 4 से 7"));
  await handleWebhook(reply("confirm:yes", "हाँ, बुक करें ✅"));
  await handleWebhook(text("Engineer kitne baje aayega?"));
  await handleWebhook(text("aur ek sawal"));
  // Duplicate delivery from Meta must be ignored.
  const dupe = text("dupe");
  const a = await handleWebhook(dupe);
  const b = await handleWebhook(dupe);

  const msgs = await q<{ direction: string; body: string }>("SELECT direction, body FROM messages ORDER BY id");
  for (const m of msgs) console.log((m.direction === "in" ? "CUSTOMER > " : "BOT      < ") + m.body.replace(/\n/g, "\n           "));
  const visits = await q("SELECT area, visit_date::text AS d, slot, status FROM visits");
  const c = await q("SELECT stage, needs_human, unread_count, area, flow_state FROM contacts");
  console.log("\nVISITS", JSON.stringify(visits));
  console.log("CONTACT", JSON.stringify(c));
  console.log("DUPLICATE CHECK", a.messages, b.messages);
  const ok = visits.length === 1 && (c[0] as { stage: string }).stage === "Visit booked" && a.messages === 1 && b.messages === 0;
  console.log(ok ? "RESULT: PASS" : "RESULT: FAIL");
  process.exit(ok ? 0 : 1);
}
main().catch((e) => { console.error(e); process.exit(1); });
