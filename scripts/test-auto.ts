// Checks the daily auto campaign without WhatsApp or Google (in-memory
// database, dry-run): reading the telecallers' sheets (who is qualified),
// morning pick + evening follow-up with another poster, retargeting after 7
// days, old leads only if interested, and the higher weekly limit for leads
// who engaged. Prints RESULT: PASS or RESULT: FAIL.
import { one, q } from "../src/db";
import { autoTick, getAutoSettings, pairFor, pickLeads, planLeads, syncAllSheets } from "../src/lib/autoCampaign";
import { markNoWhatsapp } from "../src/lib/failRules";
import { campaignTick } from "../src/lib/campaigns";
import { DEFAULT_DIRECTOR } from "../src/lib/director";
import { getSetting, setSetting } from "../src/lib/settings";
import { Seen, SheetRow, importSheetTabs, importWebsiteSheet, qualify, sheetDate } from "../src/lib/sheetLeads";
import { TELECALLER_SHEETS, sheetErrorHint } from "../src/lib/teamSheets";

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

// Charu's sheet (shared telecaller list) and the main "Sarvatra – Website
// Leads" sheet: a lead only in the main sheet is a website lead, the
// telecaller's verdict always wins, DNC never qualifies.
async function sheetSources() {
  const CHARU = TELECALLER_SHEETS.find((t) => t.name === "Charu");
  check("Charu is in the shared list", CHARU?.id === "1HeD2mvSYxIiZ7VIlatdW3WXsQ9ocE6VPTvMRPlgPw3Q");
  check("director uses the same list", DEFAULT_DIRECTOR.telecallers.some((t) => t.id === CHARU?.id));
  await setSetting("auto_campaign", { ...(await getAutoSettings()), sheets: [{ name: "Bhoomika", id: "1fKwN6PGz5EqTTovlZPqpAfveKLhOU6ye8JzkFcMIdCw" }, { name: "Extra", id: "x".repeat(30) }] });
  const sheets = (await getAutoSettings()).sheets;
  check("auto campaign reads Charu even with an older saved list", sheets.some((s) => s.id === CHARU?.id) && sheets.some((s) => s.name === "Extra") && sheets.filter((s) => s.name === "Bhoomika").length === 1, sheets);

  const seen: Seen = { numbers: new Set(), dnc: new Set() };
  const charuCalling = [
    HEAD,
    lead("META-101", "9200000001", { remarks: "[AD Meta ad (A1) 11/12 20:10] Bill ₹4000" }), // Charu's ad lead, not called yet
    lead("WEB-102", "9200000002", { outcome: "Connected", status: "Not interested" }),
    lead("WEB-103", "9200000005", { outcome: "Connected", status: "Meeting fixed" }),
  ];
  const charuWeb = [["Received", "Name", "Mobile", "Segment", "Bill", "City", "Message", "Source"], [ddmm(-1) + " 20:10", "Charu Ad", "9200000001", "Home", "", "Jaipur", "Quality: Achhi", "Meta ad (A1)"]];
  const r1 = await importSheetTabs({ "Meri Calling": charuCalling, "Website Leads": charuWeb, DNC: [["Mobile"], ["9200000003"]] }, "Charu", seen);
  const c1 = await one<{ sheet_qualified: boolean; telecaller: string }>("SELECT sheet_qualified, telecaller FROM contacts WHERE wa_id = '919200000001'");
  check("Charu's ad lead is qualified", r1.ok && c1?.sheet_qualified === true && c1.telecaller === "Charu", { r1, c1 });

  const main = [
    ["Received", "Lead ID", "Customer Name", "Mobile", "Area / City", "Type", "Solar for", "Monthly bill", "Message", "Source", "Page", "gclid", "Status", "Transferred to", "Remarks"],
    [ddmm(-1) + " 12:33", "WEB-1", "Akela Lead", "+91 92000 00010", "Mansarovar", "Home", "", "", "Apna ghar: Haan", "Google ad", "/", "", "", "", ""],
    [ddmm(-1) + " 12:40", "WEB-2", "Charu NI", "9200000002", "", "Home", "", "", "", "Google ad", "/", "", "", "", ""], // Charu: Not interested
    [ddmm(-1) + " 12:41", "WEB-3", "DNC wala", "9200000003", "", "Home", "", "", "", "Website", "/", "", "", "", ""], // Charu's DNC tab
    [ddmm(-1) + " 12:42", "WEB-4", "Meeting", "9200000005", "", "Home", "", "", "", "Google ad", "/", "", "", "", ""], // Charu: Meeting fixed
    [ddmm(-1) + " 12:43", "WEB-5", "Galat", "9200000006", "", "Home", "", "", "", "Google ad", "/", "", "Galat number", "", ""],
    [ddmm(-1) + " 12:44", "WEB-6", "Kiraye", "9200000007", "", "Home", "", "", "Apna ghar: Nahi", "Website", "/", "", "", "", ""],
  ];
  const r2 = await importWebsiteSheet(main, seen);
  const st = async (m: string) => one<{ sheet_qualified: boolean; telecaller: string; stage: string }>("SELECT sheet_qualified, telecaller, stage FROM contacts WHERE wa_id = $1", ["91" + m]);
  const lone = await st("9200000010");
  check("main sheet: lone lead is qualified (website lead)", lone?.sheet_qualified === true && lone.telecaller === "Website Leads" && lone.stage === "Qualified", lone);
  check("main sheet: DNC lead is not qualified", (await st("9200000003"))?.sheet_qualified === false);
  const ni = await st("9200000002"), mf = await st("9200000005");
  check("main sheet: telecaller verdict wins (not interested, meeting fixed)", ni?.sheet_qualified === false && ni.telecaller === "Charu" && mf?.sheet_qualified === false && mf.telecaller === "Charu", { ni, mf });
  check("main sheet: Galat number -> Wrong number, Apna ghar: Nahi -> no", (await st("9200000006"))?.stage === "Wrong number" && (await st("9200000007"))?.sheet_qualified === false);
  check("main sheet counts only its own leads", r2.rows === 4 && r2.qualified === 1, r2);
  // Charu's sheet unreadable next time: the main sheet still never overrides her verdict.
  await importWebsiteSheet(main, { numbers: new Set(), dnc: new Set() });
  check("Charu sheet unreadable: her verdict still kept", (await st("9200000002"))?.sheet_qualified === false && (await st("9200000002"))?.telecaller === "Charu");

  // No service account here: every sheet fails with a message, nothing throws,
  // and /auto gets the errors.
  const res = await syncAllSheets(await getAutoSettings());
  const log = await getSetting<{ results: { ok: boolean }[] } | null>("auto_sheet_sync", null);
  check("unreadable sheets: errors listed, no crash, saved for /auto", res.length === sheets.length + 1 && res.every((r) => !r.ok && !!r.error) && log?.results.length === res.length, res);
  check("share hint is plain", sheetErrorHint("Charu ki sheet", "Request failed with status code 403").includes("Viewer share nahi hai"));
}

// Failed numbers are not picked again every morning (bug of 14 Dec 2026:
// a failed message did not count, so the 41 never-delivered numbers came first
// every day). 131026 twice = out 60 days + "WhatsApp nahi"; 131049 = 7 days
// (3 in a row = 30); 130472 / 131000 = 3 days; never-tried leads come first.
async function failRules() {
  const mk = async (mobile: string) =>
    (await one<{ id: number }>("INSERT INTO contacts (wa_id, name, stage, sheet_qualified, telecaller) VALUES ($1, 'F', 'Qualified', TRUE, 'Bhoomika') RETURNING id", ["91" + mobile]))!.id;
  const fail = (id: number, daysAgo: number, error: string) =>
    q("INSERT INTO messages (contact_id, direction, type, body, status, error, sent_by, created_at) VALUES ($1, 'out', 'template', 'x', 'failed', $2, 'campaign: Auto', now() - ($3 || ' days')::interval)", [id, error, String(daysAgo)]);
  const shift = (id: number, days: number) => q("UPDATE messages SET created_at = created_at - ($2 || ' days')::interval WHERE contact_id = $1", [id, String(days)]);
  const UND = "131026 Message undeliverable", ECO = "131049: This message was not delivered to maintain healthy ecosystem engagement.";
  const und2 = await mk("9300000001"), und1 = await mk("9300000002"), eco = await mk("9300000003"), eco3 = await mk("9300000004");
  const exp = await mk("9300000005"), gen = await mk("9300000006"), fresh = await mk("9300000007");
  await fail(und2, 2, UND); await fail(und2, 1, UND);
  await fail(und1, 4, UND);
  await fail(eco, 1, ECO);
  for (const d of [24, 16, 8]) await fail(eco3, d, ECO);
  await fail(exp, 2, "130472 User's number is part of an experiment");
  await fail(gen, 4, "131000 Something went wrong");
  const s = await getAutoSettings();
  const plan = async () => (await planLeads(s, 100000));
  let p = await plan();
  const has = (id: number) => p.ids.includes(id);
  check("fail: 131026 twice is not picked the next day", !has(und2), p.ids);
  await markNoWhatsapp();
  const u = await one<{ no_whatsapp_at: string | null; stage: string }>("SELECT no_whatsapp_at, stage FROM contacts WHERE id = $1", [und2]);
  check("fail: 131026 twice gets 'WhatsApp nahi', stage unchanged", !!u?.no_whatsapp_at && u.stage === "Qualified", u);
  check("fail: 131026 once, 4 days ago: tried again", has(und1));
  check("fail: 131049 yesterday is held back", !has(eco));
  check("fail: 131049 three times in a row: still held after 8 days (30-day rule)", !has(eco3));
  check("fail: 130472 two days ago held, 131000 four days ago picked", !has(exp) && has(gen));
  check("fail: held-back counts by reason", p.stats.held.undeliverable >= 1 && p.stats.held.ecosystem >= 2 && p.stats.held.retry >= 1, p.stats);
  check("fail: a never-tried lead comes before leads whose last try failed", has(fresh) && p.ids.indexOf(fresh) < p.ids.indexOf(und1) && p.ids.indexOf(fresh) < p.ids.indexOf(gen), p.ids);
  check("fail: every never-tried lead is ahead of every failed-retry lead", p.ids.slice(0, p.stats.fresh).every((id) => ![und1, gen].includes(id)) && p.stats.retry >= 2, p.stats);
  await shift(eco, 7);
  await shift(exp, 2);
  p = await plan();
  check("fail: 131049 is picked again after 7 days", has(eco), p.ids);
  check("fail: 130472 is picked again after 3 days", has(exp));
  await shift(und2, 57); // last failure now 58 days ago
  p = await plan();
  check("fail: 131026 twice still out at 60 days", !has(und2));
  await shift(und2, 3); // 61 days ago
  p = await plan();
  await markNoWhatsapp();
  const u2 = await one<{ no_whatsapp_at: string | null }>("SELECT no_whatsapp_at FROM contacts WHERE id = $1", [und2]);
  check("fail: after 60 days tried again, mark cleared", has(und2) && !u2?.no_whatsapp_at, u2);
  // Clean up so later checks see only their own leads.
  await q("DELETE FROM contacts WHERE id = ANY($1::int[])", [[und2, und1, eco, eco3, exp, gen, fresh]]);
}

async function main() {
  rules();
  await failRules();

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

  await sheetSources();

  console.log(fails.length ? `RESULT: FAIL (${fails.join(", ")})` : "RESULT: PASS");
  process.exit(fails.length ? 1 : 0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
