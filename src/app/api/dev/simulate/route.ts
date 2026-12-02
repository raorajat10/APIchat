import { ApiError, route, str } from "@/lib/api";
import { handleWebhook } from "@/lib/inbound";
import { normalizeWaId } from "@/lib/messaging";
import { isDryRun } from "@/lib/whatsapp";

// Test helper: pretends a customer sent a message or tapped a button.
// Only works while WhatsApp is not connected (dry-run), never in live mode.
export const POST = route(async ({ body }) => {
  if (!isDryRun()) throw new ApiError(403, "Live mode mein simulator band hai.");
  const from = normalizeWaId(str(body.mobile, 20));
  if (from.length < 11) throw new ApiError(400, "Mobile number galat hai.");
  const id = "wamid.SIM" + Date.now() + Math.floor(Math.random() * 1000);
  const replyId = str(body.replyId, 100);
  const text = str(body.text, 1000);
  const msg = replyId
    ? { type: "interactive", interactive: replyId.startsWith("area:") || replyId.startsWith("date:") ? { type: "list_reply", list_reply: { id: replyId, title: text } } : { type: "button_reply", button_reply: { id: replyId, title: text } } }
    : body.button
      ? { type: "button", button: { text, payload: text } }
      : { type: "text", text: { body: text } };
  await handleWebhook({
    entry: [{ changes: [{ field: "messages", value: { contacts: [{ wa_id: from, profile: { name: str(body.name, 60) } }], messages: [{ from, id, timestamp: String(Math.floor(Date.now() / 1000)), ...msg }] } }] }],
  });
  return { ok: true };
}, "manager");
