import { after } from "next/server";
import { kickCampaigns } from "@/lib/campaigns";
import { handleWebhook, WebhookBody } from "@/lib/inbound";

export const maxDuration = 60;
import { verifySignature } from "@/lib/whatsapp";

// Meta calls GET once to verify the URL, then POSTs every message and status.
export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  // Trim: a space or newline pasted into the hosting dashboard must not break verification.
  const token = process.env.WHATSAPP_VERIFY_TOKEN?.trim();
  if (token && p.get("hub.mode") === "subscribe" && p.get("hub.verify_token")?.trim() === token) {
    return new Response(p.get("hub.challenge") ?? "", { status: 200 });
  }
  return new Response("Forbidden", { status: 403 });
}

export async function POST(req: Request) {
  const raw = await req.text();
  if (!verifySignature(raw, req.headers.get("x-hub-signature-256"))) return new Response("Bad signature", { status: 401 });
  try {
    // Google Sheet sync runs after the response so Meta gets its 200 quickly.
    await handleWebhook(JSON.parse(raw) as WebhookBody, (task) => after(task));
  } catch (e) {
    // Return 200 anyway: a 5xx makes Meta retry the same payload for hours.
    console.error("webhook error", e);
  }
  // Delivery receipts of one batch arrive within seconds, so they move a running campaign on.
  after(() => kickCampaigns());
  return new Response("OK", { status: 200 });
}
