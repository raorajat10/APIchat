import { one } from "@/db";
import { dialerConfigured } from "@/lib/dialerLead";
import { getRcsSettings, rcsConfigured } from "@/lib/rcs";
import { sheetsConfigured } from "@/lib/sheets";
import { isDryRun } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

// For an uptime monitor: 200 when the database answers, 503 when it does not.
// Shows only on/off flags, never a secret.
export async function GET() {
  try {
    await one("SELECT 1 AS ok");
    const rcs = await getRcsSettings();
    return Response.json({
      ok: true,
      database: process.env.SUPABASE_DB_URL || process.env.DATABASE_URL ? "postgres" : "local file",
      whatsapp: isDryRun() ? "test mode" : "live",
      sheet: sheetsConfigured(),
      scheduler_secret: !!process.env.CRON_SECRET,
      webhook_secret: !!process.env.WHATSAPP_APP_SECRET,
      rcs_configured: rcsConfigured(),
      // "Campaign ke saath RCS bhi bhejo" (off = only "Test bhejo" can send RCS).
      rcs_with_campaigns: rcs.enabled,
      dialer_configured: dialerConfigured(),
    });
  } catch {
    return Response.json({ ok: false, database: "down" }, { status: 503 });
  }
}
