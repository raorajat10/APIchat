// Checks the database in .env.local: connects, applies migrations, lists tables.
// Run: npx tsx --env-file=.env.local scripts/db-check.ts
// Never prints the connection string or password.
import { q } from "../src/db";

async function main() {
  if (!process.env.DATABASE_URL) {
    console.log("DATABASE_URL khali hai: .env.local mein Supabase ka connection string bharein.");
    process.exit(1);
  }
  const host = new URL(process.env.DATABASE_URL).hostname;
  console.log("Connecting to", host, "...");
  const [v] = await q<{ v: string }>("SELECT version() AS v");
  console.log("Connected:", v.v.split(",")[0]);
  const m = await q<{ id: number }>("SELECT id FROM schema_migrations ORDER BY id");
  console.log("Migrations applied:", m.map((r) => r.id).join(", "));
  const t = await q<{ name: string; rls: boolean }>(
    "SELECT c.relname AS name, c.relrowsecurity AS rls FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r' ORDER BY 1",
  );
  for (const r of t) console.log(`  ${r.name.padEnd(22)} RLS ${r.rls ? "on" : "OFF"}`);
  const users = await q<{ n: number }>("SELECT count(*)::int AS n FROM users");
  console.log("Users:", users[0].n);
  console.log(t.every((r) => r.rls) ? "RESULT: DATABASE OK" : "RESULT: some tables have RLS off");
  process.exit(0);
}
main().catch((e) => {
  console.error("Database error:", e instanceof Error ? e.message : e);
  process.exit(1);
});
