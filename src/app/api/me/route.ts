import { route, STAGES } from "@/lib/api";
import { q } from "@/db";
import { isDryRun } from "@/lib/whatsapp";
import { sheetsConfigured } from "@/lib/sheets";

export const GET = route(async ({ user }) => {
  const team = await q("SELECT id, name, role FROM users WHERE active ORDER BY name");
  return { user, team, stages: STAGES, dryRun: isDryRun(), sheets: sheetsConfigured(), dev: process.env.NODE_ENV !== "production" };
}, "agent", { manager: true });
