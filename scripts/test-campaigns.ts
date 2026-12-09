// Checks the campaign rules without WhatsApp (in-memory database, dry-run):
// no "Opted out" / "Wrong number", quiet hours, weekly limit, crash recovery, Meta opt-out (131050)
// and bulk lead import. Prints RESULT: PASS or RESULT: FAIL.
import { one, q } from "../src/db";
import { addRecipients, campaignTick, kickCampaigns } from "../src/lib/campaigns";
import { handleWebhook } from "../src/lib/inbound";
import { importLeads } from "../src/lib/leads";

const NOON_IST = new Date("2026-06-10T06:30:00Z");
const NIGHT_IST = new Date("2026-06-10T17:00:00Z"); // 22:30 IST
const fails: string[] = [];
const check = (name: string, ok: boolean, got?: unknown) => {
  console.log((ok ? "ok   " : "FAIL ") + name + (ok ? "" : "  got: " + JSON.stringify(got)));
  if (!ok) fails.push(name);
};

async function campaign(name: string) {
  const c = await one<{ id: number }>("INSERT INTO campaigns (name, template_name, body_params, status) VALUES ($1, 'test_tpl', '[\"{name} ji\"]', 'draft') RETURNING id", [name]);
  return c!.id;
}
const n = async (sql: string, p: unknown[] = []) => (await one<{ n: number }>(sql, p))!.n;

async function main() {
  // Import: duplicates collapse, bad numbers are skipped, 0-prefixed numbers normalised.
  const imp = await importLeads(
    [
      { mobile: "9800000001", name: "Amit Kumar", opt_in: "yes" },
      { mobile: "09800000002", name: "Bina", opt_in: "yes" },
      { mobile: "9800000003", name: "Chetan", opt_in: "no" },
      { mobile: "9800000001", name: "Amit K", opt_in: "yes" },
      { mobile: "12345", name: "Bad" },
    ],
    "test",
  );
  check("import counts", imp.added === 3 && imp.updated === 0 && imp.skipped.length === 1, imp);
  const again = await importLeads([{ mobile: "+91 98000 00002", name: "" }], "test");
  check("re-import updates, keeps name", again.updated === 1 && (await one<{ name: string }>("SELECT name FROM contacts WHERE wa_id = '919800000002'"))!.name === "Bina", again);

  // Big import goes through in chunks.
  const big = Array.from({ length: 1200 }, (_, i) => ({ mobile: String(7000000000 + i), opt_in: "no" }));
  const bigRes = await importLeads(big, "test");
  check("1200-lead import", bigRes.added === 1200, bigRes);

  // Opted out and wrong numbers never become recipients (opt-in is not needed).
  await q("UPDATE contacts SET stage = 'Wrong number' WHERE wa_id <> ALL($1::text[])", [["919800000001", "919800000002"]]);
  const c1 = await campaign("c1");
  check("wrong numbers left out", (await addRecipients(c1, ["Qualified"], "")) === 2);
  await q("UPDATE campaigns SET status = 'running' WHERE id = $1", [c1]);

  // Quiet hours: nothing goes out at night.
  const night = await campaignTick(NIGHT_IST);
  check("quiet hours", night.note === "quiet hours" && night.sent === 0, night);

  // A batch that crashed earlier: one row stuck in 'sending' for 20 minutes.
  await q("UPDATE campaign_recipients SET status = 'sending', claimed_at = now() - interval '20 minutes' WHERE id = (SELECT min(id) FROM campaign_recipients WHERE campaign_id = $1)", [c1]);
  const t1 = await campaignTick(NOON_IST);
  check("stuck row recovered and sent", t1.sent === 2, t1);
  check("campaign done", (await one<{ status: string }>("SELECT status FROM campaigns WHERE id = $1", [c1]))!.status === "done");
  const body = await one<{ payload: { bodyParams: string[] } }>("SELECT payload FROM messages WHERE campaign_id = $1 AND contact_id = (SELECT id FROM contacts WHERE wa_id = '919800000001')", [c1]);
  check("{name} filled", body?.payload.bodyParams[0] === "Amit ji", body?.payload);

  // Weekly limit: a third campaign in 7 days is skipped.
  const c2 = await campaign("c2");
  await addRecipients(c2, [], "");
  await q("UPDATE campaigns SET status = 'running' WHERE id = $1", [c2]);
  const t2 = await campaignTick(NOON_IST);
  const c3 = await campaign("c3");
  await addRecipients(c3, [], "");
  await q("UPDATE campaigns SET status = 'running' WHERE id = $1", [c3]);
  const t3 = await campaignTick(NOON_IST);
  check("second campaign sent", t2.sent === 2, t2);
  check("third campaign skipped (weekly limit)", t3.sent === 0 && t3.skipped === 2, t3);

  // Meta says the customer turned off marketing (131050): treat as opt-out.
  const wamid = (await one<{ wa_message_id: string }>("SELECT wa_message_id FROM messages WHERE campaign_id = $1 ORDER BY id LIMIT 1", [c2]))!.wa_message_id;
  await handleWebhook({ entry: [{ changes: [{ value: { statuses: [{ id: wamid, status: "failed", errors: [{ code: 131050, title: "User has stopped marketing messages" }] }] } }] }] });
  check("131050 opts the lead out", (await n("SELECT count(*)::int AS n FROM contacts WHERE stage = 'Opted out' AND NOT opt_in")) === 1);
  const c4 = await campaign("c4");
  check("opted-out lead not added again", (await addRecipients(c4, [], "")) === 1);

  // Deleting old campaigns must not reset the weekly limit.
  await q("DELETE FROM campaigns WHERE id IN ($1, $2)", [c1, c2]);
  await q("UPDATE campaigns SET status = 'running' WHERE id = $1", [c4]);
  const t4 = await campaignTick(NOON_IST);
  check("weekly limit survives deleted campaigns", t4.sent === 0 && t4.skipped === 1, t4);

  // Brochure filter: only leads that did / did not get the brochure PDF.
  // Chetan never opted in: he is still a recipient.
  await q("UPDATE contacts SET stage = 'Qualified' WHERE wa_id = '919800000003'");
  await q("UPDATE contacts SET brochure_sent_at = now() WHERE wa_id = '919800000003'");
  const c5 = await campaign("c5");
  const c6 = await campaign("c6");
  const notSent = await addRecipients(c5, [], "", "not_sent");
  const sent = await addRecipients(c6, [], "", "sent");
  check("brochure filter: not sent / sent (no opt-in needed)", notSent === 1 && sent === 1, { notSent, sent });

  // Self-driving ticks: at most one a minute, whoever calls.
  await q("UPDATE campaigns SET status = 'running' WHERE id = $1", [c5]);
  await kickCampaigns(true);
  const k1 = (await one<{ v: string }>("SELECT value #>> '{}' AS v FROM settings WHERE key = 'campaign_tick_at'"))?.v;
  await kickCampaigns();
  const k2 = (await one<{ v: string }>("SELECT value #>> '{}' AS v FROM settings WHERE key = 'campaign_tick_at'"))?.v;
  await q("UPDATE settings SET value = to_jsonb((now() - interval '2 minutes')::text) WHERE key = 'campaign_tick_at'");
  await q("UPDATE campaigns SET status = 'running' WHERE id = $1", [c5]);
  await kickCampaigns();
  const k3 = (await one<{ v: string }>("SELECT value #>> '{}' AS v FROM settings WHERE key = 'campaign_tick_at'"))?.v;
  check("auto tick: once a minute", !!k1 && k2 === k1 && !!k3 && new Date(k3) >= new Date(k1), { k1, k2, k3 });

  console.log(fails.length ? "RESULT: FAIL" : "RESULT: PASS");
  process.exit(fails.length ? 1 : 0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
