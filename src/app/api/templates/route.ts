import { ApiError, route } from "@/lib/api";
import { isDryRun } from "@/lib/whatsapp";

type Component = { type?: string; format?: string; text?: string; buttons?: { text?: string }[] };
type MetaTemplate = { name: string; language: string; status: string; category: string; components?: Component[] };

// Approved templates straight from Meta, so nobody has to type a template
// name by hand. Needs WHATSAPP_WABA_ID (the WhatsApp Business Account id).
export const GET = route(async () => {
  const waba = process.env.WHATSAPP_WABA_ID;
  if (isDryRun() || !waba) return { templates: [], note: "WhatsApp connect nahi hai (ya WHATSAPP_WABA_ID nahi bhara). Template ka naam haath se likhein." };
  const version = process.env.WHATSAPP_API_VERSION || "v21.0";
  const url = `https://graph.facebook.com/${version}/${encodeURIComponent(waba)}/message_templates?fields=name,language,status,category,components&limit=200`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}` }, signal: AbortSignal.timeout(15000) });
  const data = (await res.json().catch(() => ({}))) as { data?: MetaTemplate[]; error?: { message?: string } };
  if (!res.ok) throw new ApiError(502, "Meta se template list nahi aayi: " + (data.error?.message ?? `HTTP ${res.status}`));
  const templates = (data.data ?? []).map((t) => {
    const body = t.components?.find((c) => c.type === "BODY")?.text ?? "";
    const header = t.components?.find((c) => c.type === "HEADER");
    const vars = new Set(body.match(/\{\{\s*\d+\s*\}\}/g) ?? []);
    return {
      name: t.name,
      language: t.language,
      status: t.status,
      category: t.category,
      body,
      bodyParams: vars.size,
      headerFormat: header?.format ?? "",
      buttons: (t.components?.find((c) => c.type === "BUTTONS")?.buttons ?? []).map((b) => b.text ?? ""),
    };
  });
  return { templates };
}, "manager");
