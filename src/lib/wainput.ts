// Reading what a customer sent, shared by the webhook handler and the bot limits.
export type WaMessage = {
  from?: string;
  id?: string;
  timestamp?: string;
  type?: string;
  text?: { body?: string };
  button?: { text?: string; payload?: string };
  interactive?: { button_reply?: { id?: string; title?: string }; list_reply?: { id?: string; title?: string } };
  image?: { caption?: string };
  document?: { caption?: string; filename?: string };
  location?: { latitude?: number; longitude?: number; name?: string; address?: string };
};

export function readMessage(m: WaMessage): { text: string; replyId: string } {
  if (m.type === "text") return { text: m.text?.body ?? "", replyId: "" };
  if (m.type === "button") {
    // Template quick-reply button. The payload defaults to the button text.
    return { text: m.button?.text ?? "", replyId: "" };
  }
  if (m.type === "interactive") {
    const r = m.interactive?.button_reply ?? m.interactive?.list_reply;
    return { text: r?.title ?? "", replyId: r?.id ?? "" };
  }
  if (m.type === "location") {
    const l = m.location;
    return { text: `[Location] ${l?.name ?? ""} ${l?.address ?? ""} ${l?.latitude ?? ""},${l?.longitude ?? ""}`.trim(), replyId: "" };
  }
  const caption = m.image?.caption ?? m.document?.caption ?? m.document?.filename ?? "";
  return { text: `[${m.type ?? "message"}] ${caption}`.trim(), replyId: "" };
}

// Identifies a button press, so a double tap can be recognised. Typed text has no key.
export function tapKey(m: WaMessage | null | undefined): string | null {
  if (!m) return null;
  const r = readMessage(m);
  if (m.type === "interactive" && r.replyId) return "i:" + r.replyId;
  if (m.type === "button" && r.text) return "b:" + r.text.trim().toLowerCase();
  return null;
}
