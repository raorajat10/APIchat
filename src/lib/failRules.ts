import { q } from "@/db";

// Why a campaign message failed, and how long the auto campaign waits before
// it tries that lead again (owner's rules, 14 Dec 2026). Before this, a failed
// message did not count as a "last campaign", so the same never-delivered
// numbers were picked first every single morning.
//
//   131026 "Message undeliverable" (no WhatsApp on the number): 2 failures in a
//          row (no delivery or reply in between) = out for 60 days and the
//          contact gets the "WhatsApp nahi" mark (contacts.no_whatsapp_at;
//          the stage is NOT changed). After one such failure: 3 days.
//   131049 "healthy ecosystem" (Meta held it back): 7 days; 3 in a row = 30 days.
//   130472 "part of an experiment", 131000 "Something went wrong", anything
//          else: 3 days.
//
// Read from messages.error ("131026 Message undeliverable" from the status
// webhook, "131049: ..." when the send itself failed). Only the auto campaign's
// pick uses this; campaignTick and RCS are unchanged (RCS still reads the
// failed rows and their 131026 text as before).
export const FAIL_WAIT = { undeliverableLimit: 2, undeliverableDays: 60, ecosystemDays: 7, ecosystemStreak: 3, ecosystemLongDays: 30, retryDays: 3 };

export type FailKind = "undeliverable" | "ecosystem" | "experiment" | "generic" | "other";

const kindSql = (e: string) => `CASE
    WHEN ${e} ~ '^\\s*131026' OR ${e} ILIKE '%undeliverable%' THEN 'undeliverable'
    WHEN ${e} ~ '^\\s*131049' OR ${e} ILIKE '%healthy ecosystem%' THEN 'ecosystem'
    WHEN ${e} ~ '^\\s*130472' OR ${e} ILIKE '%experiment%' THEN 'experiment'
    WHEN ${e} ~ '^\\s*131000' OR ${e} ILIKE '%something went wrong%' THEN 'generic'
    ELSE 'other' END`;

// CTEs (no leading WITH) that end in `fb`: one row per contact that was ever
// sent a campaign message, with
//   ok_at          last campaign message that did not fail
//   fail_at        last failed one, fail_kind its reason
//   undeliv        131026 failures since the last delivery / customer message
//   blocked_until  no auto campaign before this (NULL = not blocked)
//   block_kind     'undeliverable' (60-day block) / 'ecosystem' / 'retry'
const W = FAIL_WAIT;
export const FAIL_CTES = `
  cm AS (
    SELECT contact_id, created_at, status = 'failed' AS failed, ${kindSql("error")} AS kind
    FROM messages WHERE direction = 'out' AND sent_by LIKE 'campaign:%'
  ),
  ca AS (
    SELECT cm.contact_id,
      max(cm.created_at) FILTER (WHERE NOT cm.failed) AS ok_at,
      max(cm.created_at) FILTER (WHERE cm.failed) AS fail_at,
      max(cm.created_at) FILTER (WHERE NOT (cm.failed AND cm.kind = 'ecosystem')) AS non_eco_at
    FROM cm GROUP BY cm.contact_id
  ),
  fs AS (
    SELECT ca.contact_id, ca.ok_at, ca.fail_at,
      (SELECT x.kind FROM cm x WHERE x.contact_id = ca.contact_id AND x.failed ORDER BY x.created_at DESC LIMIT 1) AS fail_kind,
      (SELECT count(*)::int FROM cm x WHERE x.contact_id = ca.contact_id AND x.failed AND x.kind = 'undeliverable'
         AND x.created_at > COALESCE(GREATEST(ca.ok_at, ct.last_inbound_at), '-infinity'::timestamptz)) AS undeliv,
      (SELECT max(x.created_at) FROM cm x WHERE x.contact_id = ca.contact_id AND x.failed AND x.kind = 'undeliverable') AS undeliv_at,
      (SELECT count(*)::int FROM cm x WHERE x.contact_id = ca.contact_id AND x.failed AND x.kind = 'ecosystem'
         AND x.created_at > COALESCE(ca.non_eco_at, '-infinity'::timestamptz)) AS eco_streak
    FROM ca JOIN contacts ct ON ct.id = ca.contact_id
  ),
  fw AS (
    SELECT fs.*,
      CASE
        WHEN fs.fail_at IS NULL OR fs.fail_at < COALESCE(fs.ok_at, '-infinity'::timestamptz) THEN NULL
        WHEN fs.undeliv >= ${W.undeliverableLimit} THEN 'undeliverable'
        WHEN fs.fail_kind = 'ecosystem' THEN 'ecosystem'
        ELSE 'retry' END AS block_kind
    FROM fs
  ),
  fb AS (
    SELECT fw.*,
      CASE fw.block_kind
        WHEN 'undeliverable' THEN fw.undeliv_at + interval '${W.undeliverableDays} days'
        WHEN 'ecosystem' THEN fw.fail_at + CASE WHEN fw.eco_streak >= ${W.ecosystemStreak} THEN interval '${W.ecosystemLongDays} days' ELSE interval '${W.ecosystemDays} days' END
        WHEN 'retry' THEN fw.fail_at + interval '${W.retryDays} days'
        END AS blocked_until
    FROM fw
  )`;

// Sets / clears the "WhatsApp nahi" mark from the rules above: set while a lead
// sits in its 60-day 131026 block, cleared once that ends or the number gets a
// message delivered / writes to us. One contact (after a webhook) or all.
export async function markNoWhatsapp(contactId?: number): Promise<number> {
  const rows = await q<{ id: number }>(
    `WITH ${FAIL_CTES},
     want AS (
       SELECT c.id, CASE WHEN fb.block_kind = 'undeliverable' AND fb.blocked_until > now() THEN COALESCE(c.no_whatsapp_at, fb.undeliv_at) END AS mark
       FROM contacts c LEFT JOIN fb ON fb.contact_id = c.id
       WHERE ($1::int IS NULL OR c.id = $1) AND (c.no_whatsapp_at IS NOT NULL OR fb.block_kind = 'undeliverable')
     )
     UPDATE contacts c SET no_whatsapp_at = want.mark FROM want
     WHERE want.id = c.id AND c.no_whatsapp_at IS DISTINCT FROM want.mark RETURNING c.id`,
    [contactId ?? null],
  );
  return rows.length;
}
