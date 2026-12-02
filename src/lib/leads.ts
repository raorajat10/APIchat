import { q } from "@/db";
import { STAGES, str } from "./api";
import { normalizeWaId } from "./messaging";

// Adds or updates many leads. One row per number (the last one wins), then
// inserts in chunks: one round trip per 500 leads keeps a big import inside
// the host's time limit. An opted-out lead is never opted back in by an import.
export async function importLeads(list: Record<string, unknown>[], by: string): Promise<{ added: number; updated: number; skipped: string[] }> {
  let added = 0;
  let updated = 0;
  const skipped: string[] = [];
  const rows = new Map<string, [string, string, string, string, string, string, boolean]>();
  for (const l of list) {
    const wa = normalizeWaId(String(l.mobile ?? l.wa_id ?? ""));
    if (wa.length < 11 || wa.length > 15) {
      skipped.push(String(l.mobile ?? ""));
      continue;
    }
    const stage = STAGES.includes(String(l.stage)) ? String(l.stage) : "Qualified";
    const optIn = l.opt_in === true || /^(y|yes|true|1)$/i.test(String(l.opt_in ?? ""));
    rows.set(wa, [wa, str(l.name, 80), str(l.area, 80), str(l.source, 60) || "Import by " + by, stage, str(l.segment, 10) || "B2C", optIn]);
  }
  const all = [...rows.values()];
  for (let i = 0; i < all.length; i += 500) {
    const chunk = all.slice(i, i + 500);
    const col = (k: number) => chunk.map((r) => r[k]);
    const res = await q<{ inserted: boolean }>(
      `INSERT INTO contacts (wa_id, name, area, source, stage, segment, opt_in, opt_in_at)
       SELECT w, n, a, s, st, sg, o, CASE WHEN o THEN now() END
       FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::boolean[]) AS t(w, n, a, s, st, sg, o)
       ON CONFLICT (wa_id) DO UPDATE SET
         name = CASE WHEN EXCLUDED.name <> '' THEN EXCLUDED.name ELSE contacts.name END,
         area = CASE WHEN EXCLUDED.area <> '' THEN EXCLUDED.area ELSE contacts.area END,
         source = CASE WHEN EXCLUDED.source <> '' THEN EXCLUDED.source ELSE contacts.source END,
         opt_in = contacts.opt_in OR (EXCLUDED.opt_in AND contacts.stage <> 'Opted out'),
         opt_in_at = COALESCE(contacts.opt_in_at, EXCLUDED.opt_in_at)
       RETURNING (xmax = 0) AS inserted`,
      [col(0), col(1), col(2), col(3), col(4), col(5), col(6)],
    );
    for (const r of res) {
      if (r.inserted) added++;
      else updated++;
    }
  }
  return { added, updated, skipped };
}
