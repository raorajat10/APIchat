import { ApiError, route } from "@/lib/api";
import { istMidnight, metaSpend } from "@/lib/billing";
import { logEvent } from "@/lib/messaging";
import { getSetting, setSetting } from "@/lib/settings";
import { isDryRun } from "@/lib/whatsapp";

// The admin's WhatsApp recharge / budget and what Meta says was spent since.
type Wallet = { amount: number; since: string } | null;

const todayIst = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);

export const GET = route(async () => {
  if (isDryRun()) return { live: false };
  const wallet = await getSetting<Wallet>("wallet", null);
  const monthStart = todayIst().slice(0, 8) + "01";
  const month = await metaSpend(istMidnight(monthStart));
  const spent = wallet ? await metaSpend(istMidnight(wallet.since)) : null;
  const error = !month.ok ? month.error : spent && !spent.ok ? spent.error : "";
  return {
    live: true,
    wallet,
    month_spent: month.ok ? month.total : null,
    spent: spent?.ok ? spent.total : null,
    balance: wallet && spent?.ok ? Math.round((wallet.amount - spent.total) * 100) / 100 : null,
    error,
  };
}, "admin");

export const PUT = route(async ({ body, user }) => {
  const amount = Number(body.amount);
  const since = String(body.since ?? "");
  if (!Number.isFinite(amount) || amount <= 0 || amount > 10_000_000) throw new ApiError(400, "Sahi amount bharein.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(since) || since > todayIst()) throw new ApiError(400, "Recharge ki sahi date bharein (aaj ya pehle ki).");
  const wallet = { amount: Math.round(amount * 100) / 100, since };
  await setSetting("wallet", wallet);
  await logEvent(null, "wallet_set", wallet, user.name);
  return { wallet };
}, "admin");
