import { ApiError, route } from "@/lib/api";
import { backfillLeads, dialerConfigured, runBackfill } from "@/lib/dialerLead";
import { logEvent } from "@/lib/messaging";

export const maxDuration = 60;

// Old WhatsApp leads (since 9 Dec 2026) → dialer. Admin only. Without
// { "send": true } it only lists them and sends nothing.
export const POST = route(async ({ body, user }) => {
  if (body.send !== true) {
    const leads = await backfillLeads();
    return { dryRun: true, configured: dialerConfigured(), total: leads.length, leads };
  }
  if (!dialerConfigured()) throw new ApiError(400, "DIALER_URL / WA_LEAD_SECRET Vercel mein set nahi hain.");
  const r = await runBackfill();
  await logEvent(null, "dialer_backfill", r, user.name);
  return { dryRun: false, ...r };
}, "admin");
