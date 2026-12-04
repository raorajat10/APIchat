import { isDryRun } from "./whatsapp";

// WhatsApp spend from Meta. Meta does not tell a business (only a BSP) how much
// balance is left, but it does report what was spent: pricing_analytics on the
// WhatsApp Business Account, in the account's currency. The balance shown in
// the app is the admin's recharge / budget minus this spend.

type Cached = { at: number; total: number };
const g = globalThis as typeof globalThis & { __metaCost?: Map<string, Cached> };
const CACHE_MS = 10 * 60 * 1000;

// Midnight IST of an ISO date, as a Unix timestamp.
export const istMidnight = (isoDate: string) => Math.floor(new Date(isoDate + "T00:00:00+05:30").getTime() / 1000);

export async function metaSpend(fromUnix: number, toUnix: number = Math.floor(Date.now() / 1000)): Promise<{ ok: true; total: number } | { ok: false; error: string }> {
  const waba = process.env.WHATSAPP_WABA_ID;
  if (isDryRun() || !waba) return { ok: false, error: "WhatsApp live nahi hai ya WHATSAPP_WABA_ID nahi hai." };
  const key = String(fromUnix);
  const cache = (g.__metaCost ??= new Map());
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return { ok: true, total: hit.total };

  const version = process.env.WHATSAPP_API_VERSION || "v21.0";
  const field = `pricing_analytics.start(${fromUnix}).end(${toUnix}).granularity(DAILY).metric_types(["COST"])`;
  try {
    const res = await fetch(`https://graph.facebook.com/${version}/${waba}?fields=${encodeURIComponent(field)}`, {
      headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}` },
      signal: AbortSignal.timeout(15000),
    });
    const j = (await res.json()) as { error?: { message?: string }; pricing_analytics?: { data?: { data_points?: { cost?: number }[] }[] } };
    if (!res.ok || j.error) return { ok: false, error: (j.error?.message ?? `HTTP ${res.status}`).slice(0, 200) };
    let total = 0;
    for (const d of j.pricing_analytics?.data ?? []) for (const p of d.data_points ?? []) total += Number(p.cost) || 0;
    total = Math.round(total * 100) / 100;
    cache.set(key, { at: Date.now(), total });
    return { ok: true, total };
  } catch (e) {
    return { ok: false, error: (e instanceof Error ? e.message : String(e)).slice(0, 200) };
  }
}
