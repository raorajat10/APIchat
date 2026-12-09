import { one, q } from "@/db";
import { getSetting } from "./settings";
import { sendToContact } from "./messaging";

// engagedMaxPerLeadPerWeek: a lead who wrote or pressed a button in the last
// 30 days (owner's rule, 9 Dec 2026) may get more than the normal weekly limit.
export type CampaignRules = { perTick: number; maxPerLeadPerWeek: number; engagedMaxPerLeadPerWeek: number; quietStartHour: number; quietEndHour: number; dailyCap: number };
export const DEFAULT_RULES: CampaignRules = { perTick: 20, maxPerLeadPerWeek: 2, engagedMaxPerLeadPerWeek: 4, quietStartHour: 21, quietEndHour: 9, dailyCap: 250 };

const istHour = (now = new Date()) => new Date(now.getTime() + 19800000).getUTCHours();

// Who may receive a marketing template: every lead except "Opted out" (STOP or
// Meta 131050) and "Wrong number", not paused, and under the weekly limit. The
// owner decided (9 Dec 2026) that opt-in is not required.
export const ELIGIBLE = `c.stage NOT IN ('Opted out', 'Wrong number')
  AND (c.bot_paused_until IS NULL OR c.bot_paused_until < now())`;

// Optional campaign filters. "not_sent" / "sent": only leads that have not got
// (or already got) the brochure PDF.
export type Audience = { stages: string[]; area: string; brochure?: string };

// Extra WHERE conditions for an audience; values are pushed onto params.
export function audienceSql(params: unknown[], a: Audience): string {
  let extra = "";
  if (a.stages.length) extra += ` AND c.stage = ANY($${params.push(a.stages)}::text[])`;
  if (a.area) extra += ` AND lower(c.area) = lower($${params.push(a.area)})`;
  if (a.brochure === "not_sent") extra += " AND c.brochure_sent_at IS NULL";
  if (a.brochure === "sent") extra += " AND c.brochure_sent_at IS NOT NULL";
  return extra;
}

export async function addRecipients(campaignId: number, stages: string[], area: string, brochure = ""): Promise<number> {
  const params: unknown[] = [campaignId];
  const extra = audienceSql(params, { stages, area, brochure });
  const rows = await q(
    `INSERT INTO campaign_recipients (campaign_id, contact_id)
     SELECT $1, c.id FROM contacts c WHERE ${ELIGIBLE} ${extra} ON CONFLICT DO NOTHING RETURNING id`,
    params,
  );
  return rows.length;
}

// Sends the next batch of every running campaign. Called by a scheduler
// every minute; safe to call again while a batch is in flight.
export async function campaignTick(now: Date = new Date()): Promise<{ sent: number; failed: number; skipped: number; note?: string }> {
  const rules = { ...DEFAULT_RULES, ...(await getSetting<Partial<CampaignRules>>("campaign_rules", {})) };
  const h = istHour(now);
  const quiet = rules.quietStartHour > rules.quietEndHour ? h >= rules.quietStartHour || h < rules.quietEndHour : h >= rules.quietStartHour && h < rules.quietEndHour;
  if (quiet) return { sent: 0, failed: 0, skipped: 0, note: "quiet hours" };
  await q("UPDATE campaigns SET status = 'running' WHERE status = 'scheduled' AND scheduled_at <= now()");
  // A batch that crashed half-way (timeout, deploy) leaves rows in 'sending'.
  // Release them after 10 minutes; a row whose message did go out is marked sent
  // so nobody gets the same template twice.
  await q(
    `UPDATE campaign_recipients r SET claimed_at = NULL,
       status = CASE WHEN EXISTS (SELECT 1 FROM messages m WHERE m.campaign_id = r.campaign_id AND m.contact_id = r.contact_id AND m.direction = 'out' AND m.status <> 'failed')
                THEN 'sent' ELSE 'pending' END
     WHERE r.status = 'sending' AND (r.claimed_at IS NULL OR r.claimed_at < now() - interval '10 minutes')`,
  );
  // Counted from the messages themselves (sent_by 'campaign: ...'), so deleting a
  // campaign never resets the daily cap or a lead's weekly limit.
  const today = await one<{ n: number }>("SELECT count(*)::int AS n FROM messages WHERE direction = 'out' AND sent_by LIKE 'campaign:%' AND created_at > now() - interval '24 hours'");
  let budget = Math.min(rules.perTick, rules.dailyCap - (today?.n ?? 0));
  const out = { sent: 0, failed: 0, skipped: 0 };
  if (budget <= 0) return { ...out, note: "daily cap reached" };

  const campaigns = await q<{ id: number; template_name: string; template_language: string; header_image_url: string; body_params: string[]; name: string }>(
    "SELECT id, name, template_name, template_language, header_image_url, body_params FROM campaigns WHERE status = 'running' ORDER BY id",
  );
  for (const c of campaigns) {
    if (budget <= 0) break;
    // Claim rows first so two overlapping ticks never send the same message twice.
    const batch = await q<{ id: number; contact_id: number }>(
      `UPDATE campaign_recipients SET status = 'sending', claimed_at = now() WHERE id IN (
         SELECT id FROM campaign_recipients WHERE campaign_id = $1 AND status = 'pending' ORDER BY id LIMIT $2 FOR UPDATE SKIP LOCKED
       ) RETURNING id, contact_id`,
      [c.id, budget],
    );
    for (const r of batch) {
      const contact = await one<{ id: number; wa_id: string; name: string; profile_name: string; last_inbound_at: string | null; ok: boolean; recent: number; engaged: boolean }>(
        `SELECT c.id, c.wa_id, c.name, c.profile_name, c.last_inbound_at, (${ELIGIBLE}) AS ok,
           EXISTS (SELECT 1 FROM messages mi WHERE mi.contact_id = c.id AND mi.direction = 'in' AND mi.created_at > now() - interval '30 days') AS engaged,
           (SELECT count(*)::int FROM messages m WHERE m.contact_id = c.id AND m.direction = 'out' AND m.sent_by LIKE 'campaign:%' AND m.status <> 'failed' AND m.created_at > now() - interval '7 days') AS recent
         FROM contacts c WHERE c.id = $1`,
        [r.contact_id],
      );
      if (!contact || !contact.ok || contact.recent >= (contact.engaged ? rules.engagedMaxPerLeadPerWeek : rules.maxPerLeadPerWeek)) {
        await q("UPDATE campaign_recipients SET status = 'skipped', error = $2 WHERE id = $1", [r.id, !contact?.ok ? "not eligible" : "weekly limit"]);
        out.skipped++;
        continue;
      }
      const first = (contact.name || contact.profile_name || "").split(" ")[0] || "जी";
      const res = await sendToContact(
        contact,
        {
          kind: "template",
          name: c.template_name,
          language: c.template_language,
          headerImageUrl: c.header_image_url || undefined,
          bodyParams: (c.body_params ?? []).map((p) => String(p).replace(/\{name\}/g, first)),
          preview: `[Template: ${c.template_name}]`,
        },
        { sentBy: "campaign: " + c.name, campaignId: c.id },
      );
      const msg = res.messageId ? await one<{ wa_message_id: string | null }>("SELECT wa_message_id FROM messages WHERE id = $1", [res.messageId]) : null;
      await q("UPDATE campaign_recipients SET status = $2, error = $3, wa_message_id = $4, sent_at = now() WHERE id = $1", [r.id, res.ok ? "sent" : "failed", res.error ?? "", msg?.wa_message_id ?? null]);
      if (res.ok) out.sent++;
      else out.failed++;
      budget--;
    }
    const left = await one<{ n: number }>("SELECT count(*)::int AS n FROM campaign_recipients WHERE campaign_id = $1 AND status IN ('pending', 'sending')", [c.id]);
    if ((left?.n ?? 0) === 0) await q("UPDATE campaigns SET status = 'done' WHERE id = $1", [c.id]);
  }
  return out;
}

// Campaigns keep moving without an outside scheduler: the app calls this on
// its own traffic (WhatsApp status webhooks, the team's open screens, Start).
// At most one tick a minute across all servers; campaignTick() applies every
// rule (quiet hours, daily cap, weekly limit, batches), so extra calls never
// send more than the rules allow. An outside scheduler is only a backup.
export async function kickCampaigns(force = false): Promise<void> {
  // The daily auto campaign (morning / evening) creates its campaigns here.
  try {
    const auto = await one(
      `INSERT INTO settings (key, value) VALUES ('auto_tick_at', to_jsonb(now()::text))
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
       WHERE (settings.value #>> '{}')::timestamptz < now() - interval '60 seconds' RETURNING key`,
    );
    if (auto) await (await import("./autoCampaign")).autoTick();
  } catch (e) {
    console.error("auto campaign failed", e);
  }
  const due = await one("SELECT 1 AS x FROM campaigns WHERE status = 'running' OR (status = 'scheduled' AND scheduled_at <= now()) LIMIT 1");
  if (!due) return;
  const claimed = await one(
    `INSERT INTO settings (key, value) VALUES ('campaign_tick_at', to_jsonb(now()::text))
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
     WHERE $1 OR (settings.value #>> '{}')::timestamptz < now() - interval '60 seconds'
     RETURNING key`,
    [force],
  );
  if (!claimed) return;
  try {
    await campaignTick();
  } catch (e) {
    console.error("campaign tick failed", e);
  }
}
