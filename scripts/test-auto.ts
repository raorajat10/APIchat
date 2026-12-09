// Checks the daily auto campaign without WhatsApp or Google (in-memory
// database, dry-run): reading the telecallers' sheets (who is qualified),
// morning pick + evening follow-up with another poster, retargeting after 7
// days, old leads only if interested, and the higher weekly limit for leads
// who engaged. Prints RESULT: PASS or RESULT: FAIL.
import { one, q } from "../src/db";
import { autoTick, getAutoSettings, pairFor, pickLeads } from "../src/lib/autoCampaign";
import { campaignTick } from "../src/lib/campaigns";
import { setSetting } from "../src/lib/settings";
import { SheetRow, importSheetTabs, qualify, sheetDate } from "../src/lib/sheetLeads";

const fails: string[] = [];
const check = (name: string, ok: boolean, got?: unknown) => {
  console.log((ok ? "ok   " : "FAIL ") + name + (ok ? "" : "  got: " + JSON.stringify(got)));
  if (!ok) fails.push(name);
};
const DAY = 86400000;
const istDay = (offset: number) => new Date(Date.now() + 19800000 + offset * DAY).toISOString().slice(0, 10);
const at = (offset: number, hhmm: string) => new Date(Date.parse(`${istDay(offset)}T${hhmm}:00+05:30`));
const ddmm = (offset: number) => istDay(offset).split("-").reverse().join("/");
const idOf = async (mobile: string) => (await one<{ id: number }>("SELECT id FROM contacts WHERE wa_id = $1", ["91" + mobile]))!.id;
const sentTo = async (campaignId: number) => (await q<{ contact_id: number }>("SELECT contact_id FROM campaign_recipients WHERE campaign_id = $1 AND status = 'sent' ORDER BY contact_id", [campaignId])).map((r) => r.contact_id);
const run = (day: string, slot: string) => one<{ campaign_id: number | null; contact_ids: number[]; template: string }>(
  "SELECT r.campaign_id, r.contact_ids, c.template_name AS template FROM auto_runs r LEFT JOIN campaigns c ON c.id = r.campaign_id WHERE r.day = $1 AND r.slot = $2", [day, slot]);
// Moves every campaign message back in time, as if `days` had gone by.
const age = (days: number) => q("UPDATE messages SET created_at = created_at - ($1 || ' days')::interval", [String(days)]);

function rules() {
  const row = (over: Partial<SheetRow>): SheetRow => ({ mobile: "9000000001", name: "", area: "", status: "", outcome: "", remarks: "", own: "", roof: "", whatsapp: "", date: "", website: false, ...over });
  const dnc = new Set(["919000000009"]);
  const yes = (r: Partial<SheetRow>) => qualify(row(r), dnc).qualified;
  check("ad form 'Apna ghar: Haan' qualifies", yes({ remarks: "[AD Meta ad 08/12 21:50] Bill ₹6000 se zyada · Apna ghar: Haan" }));
  check("Q1 'Apni' qualifies", yes({ own: "Apni", status: "" }));
  check("Hot / Warm / Cold qualify", yes({ status: "Hot" }) && yes({ status: "Warm" }) && yes({ status: "Cold" }));
  check("Hot is interested, Cold is not", qualify(row({ status: "Hot" }), dnc).interested && !qualify(row({ status: "Cold" }), dnc).interested);
  check("website lead qualifies", yes({ website: true }));
  check("cold data nobody spoke to: no", !yes({ outcome: "Not answered" }));
  check("not interested / NI remark: no", !yes({ status: "Not interested" }) && !yes({ status: "Cold", remarks: "30/11: NI: Doosra reason" }));
  check("DNC (status or DNC tab): no", !yes({ status: "DNC" }) && !yes({ mobile: "9000000009", status: "Hot" }));
  check("wrong number: no, flagged", !yes({ outcome: "Wrong number" }) && qualify(row({ outcome: "Wrong number" }), dnc).wrongNumber);
  check("already installed: no", !yes({ status: "Already installed" }) && !yes({ status: "Cold", remarks: "already installed" }));
  check("rented / no roof / apartment: no", !yes({ own: "Kiraye", status: "Hot" }) && !yes({ status: "Cold", remarks: "Roof nhi h apartment me rahte h" }) && !yes({ remarks: "Apna ghar: Nahi", website: true }));
  check("Q4 chhat 'Nahi': no", !yes({ own: "Apni", roof: "Nahi" }));
  check("said no to WhatsApp: no", !yes({ status: "Hot", whatsapp: "Nahi" }));
  check("meeting fixed: left to the team", !yes({ status: "Meeting fixed" }));
  check("sheet date dd/mm/yyyy", sheetDate("08/12/2026") === "2026-12-08" && sheetDate("08/12/2026 21:50") === "2026-12-08" && sheetDate("") === null);
}

// The real layout: a title block, the header on row 6, then leads.
const HEAD = ["Call Date", "Lead ID", "Customer Name", "Mobile", "Area / Pincode", "Type", "Load (kW)", "Monthly Bill (Rs)", "Attempt No.", "Call Outcome", "Lead Status", "Next Follow-up Date", "Visit / Meeting Date", "Visit Time", "Visit By", "Visit Result", "Remarks", "Follow-up Done", "Aaj ki list (Assigned Date)", "WhatsApp OK? (customer ne haan kaha)", "Q1: Ghar/dukaan apni hai?", "Q2", "Q3", "Q4: Chhat/jagah khaali, chhaya nahi?"];
const lead = (id: string, mobile: string, f: { outcome?: string; status?: string; remarks?: string; days?: number; own?: string; wa?: string }) => {
  const r = Array(HEAD.length).fill("");
  r[1] = id; r[2] = "Lead " + id; r[3] = mobile; r[4] = "302017 (Meta ad)"; r[9] = f.outcome ?? ""; r[10] = f.status ?? ""; r[16] = f.remarks ?? "";
  r[18] = ddmm(-(f.days ?? 1)); r[19] = f.wa ?? ""; r[20] = f.own ?? "";
  return r;
};

async function main() {
  rules();

  const calling = [
    ["Bhoomika: Daily Call Log"], ["", "Dials"], ["Today", "0"], ["Target", "120"], ["Rule: ..."], HEAD,
    lead("META-1", "9100000001", { remarks: "[AD Meta ad] Apna ghar: Haan" }), // fresh, qualified
    lead("JGP-1", "9100000002", {}), // cold data: no
    lead("JGP-2", "9100000003", { outcome: "Connected", status: "Cold", days: 3 }), // qualified
    lead("JGP-3", "9100000004", { outcome: "Connected", status: "Hot", days: 40 }), // old but interested
    lead("JGP-4", "9100000005", { outcome: "Connected", status: "Cold", days: 40 }), // old, not interested: no
    lead("JGP-5", "9100000006", { outcome: "Connected", status: "Not interested" }),
    lead("JGP-6", "9100000007", { outcome: "Wrong number" }),
    lead("JGP-7", "9100000008", { outcome: "Connected", status: "Hot" }), // in the DNC tab
    lead("JGP-8", "9100000009", { outcome: "Connected", status: "Meeting fixed" }),
    lead("JGP-9", "9100000010", { outcome: "Connected", status: "Cold", own: "Kiraye" }),
  ];
  const website = [
    ["Received", "Name", "Mobile", "Segment", "Bill", "City", "Message", "Source"],
    [ddmm(-1) + " 10:00", "TEST - delete me", "9000000000", "Home"],
    [ddmm(-2) + " 08:52", "Web Lead", "9100000011", "Home", "", "Vaishali Nagar", "Quality: Achhi", "Website"],
    [ddmm(-1) + " 09:00", "Dup", "9100000001", "Home", "", "", "", "Meta ad"],
  ];
  const dncTab = [["Mobile", "Customer Name"], ["9100000008", "X"]];
  const res = await importSheetTabs({ "Meri Calling": calling, "Website Leads": website, DNC: dncTab }, "Bhoomika");
  check("sheet import: 11 numbers, 5 qualified, 1 interested", res.rows === 11 && res.qualified === 5 && res.interested === 1, res);
  const wrong = await one<{ stage: string }>("SELECT stage FROM contacts WHERE wa_id = '919100000007'");
  check("wrong number gets stage 'Wrong number'", wrong?.stage === "Wrong number", wrong);
  check("test row skipped", !(await one("SELECT 1 AS x FROM contacts WHERE wa_id = '919000000000'")));
  // A second read changes nothing it should not (no duplicates, stage kept).
  await q("UPDATE contacts SET stage = 'Interested' WHERE wa_id = '919100000003'");
  await importSheetTabs({ "Meri Calling": calling, "Website Leads": website, DNC: dncTab }, "Bhoomika");
  check("re-read keeps the app's stage", (await one<{ stage: string }>("SELECT stage FROM contacts WHERE wa_id = '919100000003'"))?.stage === "Interested");

  const s = await getAutoSettings();
  const ready = await pickLeads(s);
  const want = await Promise.all(["9100000004", "9100000001", "9100000003", "9100000011"].map(idOf));
  // want[0] is Hot, want[2] is Interested in the app: both before the others.
  check("pick: 4 qualified, interested first, old Cold left out", ready.length === 4 && ready.slice(0, 2).includes(want[0]) && ready.slice(0, 2).includes(want[2]) && want.every((w) => ready.includes(w)), ready);

  // Off by default: nothing happens.
  check("off by default", (await autoTick(at(0, "09:31"))).note === "off");
  await setSetting("auto_campaign", { ...s, enabled: true, perDay: 3 });

  // Day 0 morning: 3 leads, template A. Too early does nothing.
  check("08:59: nothing", !(await autoTick(at(0, "08:59"), { sync: false })).ran);
  const m0 = await autoTick(at(0, "09:31"), { sync: false });
  check("09:31: morning run, 3 picked", m0.ran === "morning" && m0.picked === 3, m0);
  check("same morning again: nothing", !(await autoTick(at(0, "09:45"), { sync: false })).ran);
  const am = (await run(istDay(0), "morning"))!;
  const [a, b] = pairFor(istDay(0), s.templates);
  check("morning uses template A", am.template === a.name, am);
  await campaignTick(at(0, "09:32"));
  check("morning sent to all 3", (await sentTo(am.campaign_id!)).length === 3);

  // A morning lead books a visit: no evening poster for them.
  const booked = am.contact_ids[2];
  await q("UPDATE contacts SET stage = 'Visit booked' WHERE id = $1", [booked]);
  check("18:30: no late morning run, no evening yet", !(await autoTick(at(0, "18:30"), { sync: false })).ran);
  const e0 = await autoTick(at(0, "19:01"), { sync: false });
  const pm = (await run(istDay(0), "evening"))!;
  check("19:01: evening to the morning's leads minus the booked one", e0.ran === "evening" && pm.contact_ids.length === 2 && !pm.contact_ids.includes(booked) && pm.contact_ids.every((id) => am.contact_ids.includes(id)), pm);
  check("evening uses template B (another poster)", pm.template === b.name && b.name !== a.name, { a, b });
  await campaignTick(at(0, "19:02"));
  check("evening sent (2nd message this week is allowed)", (await sentTo(pm.campaign_id!)).length === 2);

  // Day 1: only the lead not yet messaged; the others wait for retargeting.
  await age(1);
  const m1 = await autoTick(at(1, "09:31"), { sync: false });
  const d1 = (await run(istDay(1), "morning"))!;
  check("next day: only the one fresh lead", m1.picked === 1 && !am.contact_ids.includes(d1.contact_ids[0]), d1);
  check("next day: another template pair", d1.template !== a.name, d1);
  await campaignTick(at(1, "09:32"));

  // 8 days later the first leads come back (retarget), with new posters.
  await age(7);
  const m8 = await autoTick(at(8, "09:31"), { sync: false });
  const d8 = (await run(istDay(8), "morning"))!;
  const back = am.contact_ids.filter((id) => id !== booked);
  check("after 7 days: retargeted (booked lead never)", m8.picked === 3 && back.every((id) => d8.contact_ids.includes(id)) && !d8.contact_ids.includes(booked), d8);
  check("retarget poster differs from their first", d8.template !== a.name && d8.template !== b.name, d8.template);
  await campaignTick(at(8, "09:32"));

  // Engaged lead: wrote to us; picked again after 3 days instead of 7, and
  // may get more than 2 campaign messages a week.
  const eng = back[0];
  const quiet = back[1];
  await age(4);
  await q("INSERT INTO messages (contact_id, direction, type, body, status) VALUES ($1, 'in', 'text', 'Hi', 'received')", [eng]);
  await setSetting("auto_campaign", { ...s, enabled: true, perDay: 10 });
  const m12 = await autoTick(at(12, "09:31"), { sync: false });
  const d12 = (await run(istDay(12), "morning"))!;
  check("engaged lead back after 3+ days, quiet one not", d12.contact_ids.includes(eng) && !d12.contact_ids.includes(quiet), { d12, eng, quiet, m12 });
  // Two more campaign messages this week for both: the engaged one gets a 3rd and 4th.
  for (const id of [eng, quiet]) {
    for (let k = 0; k < 2; k++) await q("INSERT INTO messages (contact_id, direction, type, body, status, sent_by) VALUES ($1, 'out', 'template', 'x', 'sent', 'campaign: old')", [id]);
  }
  const c = await one<{ id: number }>("INSERT INTO campaigns (name, template_name, status) VALUES ('extra', 'test_tpl', 'running') RETURNING id");
  await q("INSERT INTO campaign_recipients (campaign_id, contact_id) VALUES ($1, $2), ($1, $3)", [c!.id, eng, quiet]);
  await q("UPDATE campaigns SET status = 'done' WHERE id <> $1", [c!.id]);
  const t = await campaignTick(at(12, "10:00"));
  check("weekly limit: engaged gets more than 2, quiet one stops at 2", t.sent === 1 && t.skipped === 1 && (await sentTo(c!.id))[0] === eng, t);

  console.log(fails.length ? `RESULT: FAIL (${fails.join(", ")})` : "RESULT: PASS");
  process.exit(fails.length ? 1 : 0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
