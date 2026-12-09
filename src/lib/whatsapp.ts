import crypto from "node:crypto";

// Thin client for the WhatsApp Cloud API (Meta).
// With no WHATSAPP_TOKEN set, it runs in dry-run mode: nothing is sent,
// a fake message id is returned, so the whole product can be tested locally.

export type Outbound =
  | { kind: "text"; text: string }
  | { kind: "buttons"; text: string; buttons: { id: string; title: string }[]; document?: { link: string; filename: string }; image?: { link: string } }
  | { kind: "list"; text: string; button: string; rows: { id: string; title: string; description?: string }[] }
  | {
      kind: "template";
      name: string;
      language: string;
      headerImageUrl?: string;
      bodyParams?: string[];
      preview: string;
    };

export type SendResult = { ok: true; id: string; dryRun: boolean } | { ok: false; error: string };

const clip = (s: string, n: number) => (Array.from(s).length > n ? Array.from(s).slice(0, n).join("") : s);

export function isDryRun(): boolean {
  return !process.env.WHATSAPP_TOKEN || !process.env.WHATSAPP_PHONE_NUMBER_ID;
}

export function buildPayload(to: string, m: Outbound): Record<string, unknown> {
  const base = { messaging_product: "whatsapp", recipient_type: "individual", to };
  if (m.kind === "text") return { ...base, type: "text", text: { body: clip(m.text, 4096), preview_url: false } };
  if (m.kind === "buttons") {
    return {
      ...base,
      type: "interactive",
      interactive: {
        type: "button",
        // A PDF (the brochure) can ride on top of the buttons in the same message.
        // Or a poster (the welcome message), so it looks like our campaign templates.
        ...(m.image && !m.document ? { header: { type: "image", image: { link: m.image.link } } } : {}),
        ...(m.document ? { header: { type: "document", document: { link: m.document.link, filename: clip(m.document.filename, 240) } } } : {}),
        body: { text: clip(m.text, 1024) },
        action: {
          buttons: m.buttons.slice(0, 3).map((b) => ({ type: "reply", reply: { id: clip(b.id, 256), title: clip(b.title, 20) } })),
        },
      },
    };
  }
  if (m.kind === "list") {
    return {
      ...base,
      type: "interactive",
      interactive: {
        type: "list",
        body: { text: clip(m.text, 1024) },
        action: {
          button: clip(m.button, 20),
          sections: [
            {
              title: clip(m.button, 24),
              rows: m.rows.slice(0, 10).map((r) => ({
                id: clip(r.id, 200),
                title: clip(r.title, 24),
                ...(r.description ? { description: clip(r.description, 72) } : {}),
              })),
            },
          ],
        },
      },
    };
  }
  const components: Record<string, unknown>[] = [];
  if (m.headerImageUrl) {
    components.push({ type: "header", parameters: [{ type: "image", image: { link: m.headerImageUrl } }] });
  }
  if (m.bodyParams && m.bodyParams.length) {
    components.push({ type: "body", parameters: m.bodyParams.map((t) => ({ type: "text", text: t })) });
  }
  return {
    ...base,
    type: "template",
    template: { name: m.name, language: { code: m.language }, ...(components.length ? { components } : {}) },
  };
}

export function previewText(m: Outbound): string {
  if (m.kind === "template") return m.preview;
  if (m.kind === "buttons") return (m.document ? "📄 " + m.document.filename + "\n" : m.image ? "🖼 Poster\n" : "") + m.text + "\n" + m.buttons.map((b) => "[ " + b.title + " ]").join(" ");
  if (m.kind === "list") return m.text + "\n" + m.rows.map((r) => "• " + r.title).join("\n");
  return m.text;
}

export async function sendWhatsApp(to: string, m: Outbound): Promise<SendResult> {
  if (isDryRun()) {
    return { ok: true, id: "dryrun." + crypto.randomUUID(), dryRun: true };
  }
  const version = process.env.WHATSAPP_API_VERSION || "v21.0";
  const url = `https://graph.facebook.com/${version}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify(buildPayload(to, m)),
      signal: AbortSignal.timeout(15000),
    });
    const data = (await res.json().catch(() => ({}))) as {
      messages?: { id: string }[];
      error?: { message?: string; code?: number; error_data?: { details?: string } };
    };
    if (!res.ok || !data.messages?.[0]?.id) {
      const e = data.error;
      return { ok: false, error: e ? `${e.code ?? res.status}: ${e.error_data?.details || e.message || "send failed"}` : `HTTP ${res.status}` };
    }
    return { ok: true, id: data.messages[0].id, dryRun: false };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

// Downloads a file a customer sent (photo of the bill, PDF, voice note).
// Meta gives a media id; the id resolves to a short-lived URL that needs the token.
export async function fetchMedia(mediaId: string): Promise<{ ok: true; body: ArrayBuffer; type: string } | { ok: false; error: string }> {
  if (isDryRun()) return { ok: false, error: "Test mode: media download nahi hota." };
  const version = process.env.WHATSAPP_API_VERSION || "v21.0";
  const auth = { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}` };
  try {
    const meta = await fetch(`https://graph.facebook.com/${version}/${encodeURIComponent(mediaId)}`, { headers: auth, signal: AbortSignal.timeout(15000) });
    const info = (await meta.json().catch(() => ({}))) as { url?: string; mime_type?: string };
    if (!meta.ok || !info.url) return { ok: false, error: `Media nahi mila (HTTP ${meta.status})` };
    const file = await fetch(info.url, { headers: auth, signal: AbortSignal.timeout(30000) });
    if (!file.ok) return { ok: false, error: `Media download fail (HTTP ${file.status})` };
    return { ok: true, body: await file.arrayBuffer(), type: info.mime_type || file.headers.get("content-type") || "application/octet-stream" };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

// Meta signs every webhook body with the app secret (X-Hub-Signature-256).
export function verifySignature(rawBody: string, header: string | null): boolean {
  const secret = process.env.WHATSAPP_APP_SECRET;
  if (!secret) return process.env.NODE_ENV !== "production";
  if (!header || !header.startsWith("sha256=")) return false;
  const expected = crypto.createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  const got = header.slice(7);
  if (got.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(got), Buffer.from(expected));
}
