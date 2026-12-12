// Director dashboard parsers against rows shaped like the real sheets (12 Dec 2026).
import { adsReport, adSource } from "../src/lib/ads";
import { readTabsCached } from "../src/lib/director";
import { buildAlerts, complaintReport, DirectorReport, moneyReport, salesReport, telecallerReport } from "../src/lib/director";

let fail = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fail++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
};
const today = "2026-12-12";
const T = { dials: 120, connected: 60, qualified: 10, meetings: 5 };

// Telecaller "Meri Calling": title, summary block, rule line, header on row 6.
const head = ["Call Date", "Lead ID", "Customer Name", "Mobile", "Area / Pincode", "Type", "Load (kW)", "Monthly Bill (Rs)", "Attempt No.", "Call Outcome", "Lead Status", "Next Follow-up Date", "Visit / Meeting Date", "Visit Time", "Visit By", "Visit Result", "Remarks", "Follow-up Done", "Aaj ki list (Assigned Date)"];
const row = (o: Record<string, string>) => head.map((h) => o[h] ?? "");
const calling = [
  ["Bhoomika: Daily Call Log"], ["", "Dials", "Connected"], ["Today", "0", "0"], ["Target", "120"], ["Rule: ..."], head,
  row({ "Call Date": "12/12/2026", Mobile: "9000000001", "Call Outcome": "Connected", "Lead Status": "Meeting fixed", "Visit / Meeting Date": "12/12/2026" }),
  row({ "Call Date": "12/12/2026", Mobile: "9000000002", "Call Outcome": "Not answered" }),
  row({ "Call Date": "12/12/2026", Mobile: "9000000003", "Call Outcome": "Connected", "Lead Status": "Warm", "Next Follow-up Date": "10/12/2026", "Follow-up Done": "FALSE" }),
  row({ "Call Date": "11/12/2026", Mobile: "9000000004", "Call Outcome": "Connected", "Lead Status": "Not interested", "Next Follow-up Date": "01/12/2026" }),
  row({ "Call Date": "02/12/2026", Mobile: "9000000005", "Call Outcome": "Connected", "Lead Status": "Hot", "Next Follow-up Date": "12/12/2026", "Follow-up Done": "TRUE" }),
  row({ "Call Date": "20/11/2026", Mobile: "9000000006", "Call Outcome": "Connected", "Lead Status": "Visit fixed" }),
  row({ "Lead ID": "WEB-021", Mobile: "7023370107", Remarks: "[AD Google ad 12/12 12:33]", "Aaj ki list (Assigned Date)": "12/12/2026", "Follow-up Done": "FALSE" }),
  row({ "Lead ID": "WEB-020", Mobile: "9982611559", "Aaj ki list (Assigned Date)": "11/12/2026" }),
  row({ "Call Date": "12/12/2026" }), // no mobile: ignored
];
const t = telecallerReport("Bhoomika", T, calling, today);
eq("today", t.today, { dials: 3, connected: 2, qualified: 2, meetings: 1 });
eq("week", t.week, { dials: 4, connected: 3, qualified: 2, meetings: 1 });
eq("month", t.month, { dials: 5, connected: 4, qualified: 3, meetings: 1 });
eq("follow-ups due (warm, overdue, not done)", t.followupsDue, 1);
eq("ad leads today / pending", [t.adToday, t.adPending], [1, 2]);
eq("meetings today", t.meetingsToday, 1);
eq("30 days, last 7", t.days.slice(-7).map((d) => d.dials), [0, 0, 0, 0, 0, 1, 3]);
eq("30 days long, oldest first", [t.days.length, t.days[0].date, t.days[29].date], [30, "2026-11-13", today]);
eq("connected per day", t.days.slice(-1)[0].connected, 2);
eq("no header -> not ok", telecallerReport("X", T, [["junk"]], today).ok, false);

// Tushar "Field Visits" + "Pipeline".
const fvHead = ["Visit Date", "Done By", "Lead ID", "Customer Name", "Mobile", "Area", "Type", "Lead Source", "Result", "System Size (kW)", "Quote Value (Rs)", "Advance Received (Rs)", "Next Step"];
const fv = [
  ["Field Visits: Tushar & Rakesh (this month)"],
  ["Name", "Visits done", "Visit target", "Orders", "Order target", "kW sold"],
  ["Tushar", "6", "100", "2", "30", "11.0"],
  ["Rakesh", "3", "100", "0", "15", "0.0"],
  ["Team total", "9", "200", "2", "45"],
  ["Telecaller jo visit..."],
  fvHead,
  ["01/09/2026", "Tushar", "R1", "Old Order", "1", "Jaipur", "Domestic", "Referral", "Order", "10", "Rs 520,000", ""],
  ["03/12/2026", "Tushar", "R2", "A", "2", "Mansarovar", "Domestic", "Telecalling", "Order", "5", "Rs 290,000", "Rs 50,000"],
  ["05/12/2026", "Rakesh", "R3", "B", "3", "Jagatpura", "Domestic", "Telecalling", "Quotation given", "3", "Rs 195,000", ""],
  ["08/12/2026", "Rakesh", "R4", "C", "4", "Sanganer", "Domestic", "Telecalling", "", "", "", ""],
  ["12/12/2026", "Tushar", "R5", "D", "5", "Vaishali", "Commercial", "Ads", "", "", "", ""],
  ["10/12/2026", "Tushar", "R6", "E", "6", "Malviya", "Domestic", "Telecalling", "No-show", "", "", ""],
];
const pl = [
  ["Tushar: Open Deals Pipeline"], ["Open deals", "38", "Total quote value (Rs)", "Rs 8,119,000", "Follow-up aaj ya pehle ka", "27"], ["note"], [],
  ["Next Follow-up", "Done By", "Customer", "Mobile", "Area", "Type", "kW", "Quote (Rs)", "Next Step"],
  ["03/12/2026", "Tushar", "Small", "1", "Jaipur", "Domestic", "3", "Rs 180,000", "call"],
  ["20/12/2026", "Tushar", "Big", "2", "Jaipur", "Commercial", "50", "Rs 1,500,000", "meet"],
];
const s = salesReport(fv, pl, today);
const tu = s.people.find((p) => p.name === "Tushar")!, ra = s.people.find((p) => p.name === "Rakesh")!;
eq("tushar month (no-show not a visit, Sept order not counted)", [tu.visits, tu.orders, tu.kw, tu.advance, tu.visitTarget, tu.orderTarget], [1, 1, 5, 50000, 100, 30]);
eq("rakesh month (blank result not a visit)", [ra.visits, ra.quotes, ra.orderTarget], [1, 1, 15]);
eq("today visits", s.todayVisits.map((v) => v.customer), ["D"]);
eq("result pending", s.resultPending.map((v) => v.customer), ["C"]);
eq("advance / quotes month", [s.advanceMonth, s.quoteMonth], [50000, 485000]);
eq("sales daily (today: D no result; 3 Dec order + advance)", [s.daily.length, s.daily.find((d) => d.date === "2026-12-03"), s.daily[29]], [30, { date: "2026-12-03", visits: 1, quotes: 1, orders: 1, advance: 50000 }, { date: today, visits: 0, quotes: 0, orders: 0, advance: 0 }]);
eq("pipeline summary", [s.pipeline.open, s.pipeline.value, s.pipeline.overdue], [38, 8119000, 27]);
eq("pipeline top by value + overdue flag", s.pipeline.top.map((d) => [d.customer, d.overdue]), [["Big", false], ["Small", true]]);

// Loan Manager.
const loans = [
  ["Loan ID", "Loan name", "Company", "Loan number", "Lender type", "Product", "Repayment", "Start date", "End date", "Due day", "Tenure (months)", "Principal", "Rate %", "EMI / Interest", "Status"],
  ["L01", "IDFC SEnergy", "SEnergy", "", "", "", "EMI", "2026-07-23", "2029-06-28", "28", "36", "2040000", "17.1", "86000", "active"],
  ["L02", "BAJAJ SEnergy", "SEnergy", "", "", "", "EMI", "2026-07-21", "2031-07-02", "2", "60", "", "", "37867", "active"],
  ["L03", "CHOLA", "SEnergy", "", "", "", "EMI", "2026-07-20", "2030-07-05", "5", "48", "", "", "74083", "active"],
  ["L04", "Old", "RBH", "", "", "", "EMI", "2020-01-01", "2025-01-01", "10", "", "", "", "5000", "closed"],
];
const pays = [
  ["Payment ID", "Loan ID", "Due date", "Kind", "Due amount", "Paid amount", "Paid on"],
  ["P1", "L01", "2026-11-28", "EMI", "86000", "86000", "2026-11-29"],
  ["P2", "L02", "2026-12-02", "EMI", "37867", "37867", "2026-12-02"],
  ["P3", "L02", "2026-11-02", "EMI", "37867", "37867", "2026-11-02"],
  ["P4", "L03", "2026-11-05", "EMI", "74083", "74083", "2026-11-05"],
];
const m = moneyReport(loans, pays, today);
eq("monthly emi (active only)", m.monthlyEmi, 197950);
eq("overdue: Chola 5 Dec unpaid", m.overdue.map((e) => [e.name, e.due, e.amount]), [["CHOLA", "2026-12-05", 74083]]);
eq("due soon: none within 10 days (IDFC 28th)", m.dueSoon.length, 0);
eq("this month due / paid", [m.dueThisMonth, m.paidThisMonth], [197950, 37867]);
eq("due soon on 20 Dec", moneyReport(loans, pays, "2026-12-20").dueSoon.map((e) => e.due), ["2026-12-28"]);

const feb = moneyReport([loans[0], ["L9", "X", "RBH", "", "", "", "EMI", "2025-01-01", "2030-01-01", "30", "", "", "", "1000", "active"]], [pays[0]], "2027-02-20");
eq("due day 30 in February = 28th", feb.dueSoon.map((e) => e.due), ["2027-02-28"]);

eq("EMI months: 8 points, Dec due/paid, future paid 0", [m.months.length, m.months[5], m.months[7].paid], [8, { month: "2026-12", due: 197950, paid: 37867 }, 0]);
eq("EMI months: Nov paid", m.months[4], { month: "2026-11", due: 197950, paid: 197950 });

// Complaints.
const c = complaintReport([[["Complaint ID", "Date", "Customer", "Issue", "Assigned to", "Status", "Closed on"], ["C1", "05/12/2026", "Ram", "Inverter off", "Pramod", "Open", ""], ["C2", "11/12/2026", "Shyam", "Net meter", "", "In progress", ""], ["C3", "01/12/2026", "Mohan", "Panel", "Pramod", "Closed", "03/12/2026"]]], today);
eq("complaints", [c.open, c.overdue, c.closedMonth, c.list[0].customer], [2, 1, 1, "Ram"]);

// Alerts.
const rep = { today, setup: [], presales: [t], sales: s, money: m, whatsapp: { needsReply: 6 }, complaints: c, alerts: [] } as unknown as DirectorReport;
const al = buildAlerts(rep, 15);
eq("alerts red first", al[0].level, "red");
eq("alerts include EMI overdue + complaints + whatsapp", ["EMI overdue: CHOLA", "complaints", "WhatsApp"].every((k) => al.some((a) => a.text.includes(k))), true);
eq("alert: low calls at 3 PM", al.some((a) => a.text.startsWith("Bhoomika: aaj sirf 3 calls")), true);

// Ads: Website Leads sheet (Google/website) + telecaller "Website Leads" tab (Meta), matched by mobile.
const webSheet = [
  ["Received", "Lead ID", "Customer Name", "Mobile", "Area / City", "Type", "Solar for", "Monthly bill", "Message", "Source", "Page", "gclid", "Status", "Transferred to", "Remarks"],
  ["22/11/2026 2:36 am", "", "Rahul", "9216997985", "", "", "", "", "", "Instagram ad", "/", "", "Duplicate", "", ""],
  ["03/12/2026 12:40:50", "WEB-014", "Magan", "9468609527", "", "", "", "", "", "Google ad", "/", "x", "Transferred", "", ""],
  ["05/12/2026 19:24:29", "WEB-017", "Hari", "9928615915", "", "", "", "", "", "Website", "/", "", "Transferred", "", ""],
  ["12/12/2026 12:33:49", "WEB-021", "Kuldeep", "7023370107", "", "", "", "", "", "Google ad", "/", "x", "Transferred", "", ""],
];
const tcWeb = [
  ["Received", "Name", "Mobile", "Segment", "Bill", "City", "Message", "Source", "Page", "gclid", "Dialer status (auto)"],
  ["05/12/2026 12:52", "TEST Zapier (company number)", "8619495060", "Home", "", "", "(ig)", "Meta ad (A1)", "", "", "Test row"],
  ["05/12/2026 19:29", "Mahesh", "9782570095", "Home", "", "302017", "Apna ghar: Haan · Quality: Achhi · (fb)", "Meta ad (B2)", "", "", "Dialer mein: META-046"],
  ["05/12/2026 20:39", "Mdnlal", "17877702555", "Home", "", "", "Quality: Kamzor – pehle service area/doori confirm karo", "Meta ad (B2)", "", "", "Galat number – dialer mein nahi"],
  ["06/12/2026 19:53", "Pravindar", "+91 94142 29699", "Home", "", "", "Quality: Achhi", "Meta ad (A1)", "", "", "Dialer mein: META-047"],
  ["20/11/2026 10:00", "Old", "9000011111", "Home", "", "", "", "Meta ad (A1)", "", "", ""],
];
const call2 = [head,
  row({ "Call Date": "05/12/2026", Mobile: "9782570095", "Call Outcome": "Connected", "Lead Status": "Meeting fixed" }),
  row({ "Call Date": "07/12/2026", Mobile: "9414229699", "Call Outcome": "Not answered" }),
  row({ "Call Date": "04/12/2026", Mobile: "9468609527", "Call Outcome": "Connected", "Lead Status": "Hot" }),
];
const fv2 = [fvHead, ["06/12/2026", "Tushar", "META-046", "Mahesh", "9782570095", "Jaipur", "Domestic", "Telecalling", "Order", "5", "Rs 290,000", "Rs 20,000"]];
const spend = [["Date", "Platform", "Campaign", "Spend (Rs)", "Clicks", "Impressions"], ["01/12/2026", "Meta", "Qualified form", "150"], ["05/12/2026", "Meta", "Qualified form", "150"], ["05/12/2026", "Google Ads", "Search Jaipur", "400"], ["10/11/2026", "Meta", "old", "999"]];
const ad = adsReport({ leadTabs: [webSheet, tcWeb], calling: [calling, call2], fieldVisits: fv2, spend }, today);
const meta = ad.month.find((x) => x.source === "Meta")!, google = ad.month.find((x) => x.source === "Google")!, web = ad.month.find((x) => x.source === "Website")!;
eq("source names", [adSource("Instagram ad"), adSource("Meta ad (B2)"), adSource("Google ad"), adSource("Website"), adSource("Referral")], ["Meta", "Meta", "Google", "Website", null]);
eq("meta month: 3 leads (test, duplicate, Nov dropped), 1 junk", [meta.leads, meta.junk, meta.called, meta.connected, meta.meetings, meta.orders, meta.kw], [3, 1, 2, 1, 1, 1, 5]);
eq("meta spend + costs (Nov spend not counted)", [meta.spend, meta.cpl, meta.costPerMeeting, meta.costPerOrder], [300, 100, 300, 300]);
eq("google: 2 leads, 1 called/qualified, cost per lead 200", [google.leads, google.called, google.qualified, google.spend, google.cpl, google.costPerMeeting], [2, 1, 1, 400, 200, null]);
eq("website: 1 lead, no spend", [web.leads, web.spend, web.cpl], [1, 0, null]);
eq("speed: meta median days to first call", meta.speedDays, 1);
eq("ad-wise rows (spend 'Qualified form' has no tag -> own Meta row)", ad.ads.map((x) => [x.ad, x.leads, x.spend]), [["Google ad", 2, 400], ["Meta B2", 2, 0], ["Website /", 1, 0], ["Meta A1", 1, 0], ["Meta", 0, 300]]);
const adT = adsReport({ leadTabs: [tcWeb], calling: [call2], fieldVisits: fv2, spend: [["Date", "Platform", "Campaign / Ad", "Spend (Rs)"], ["05/12/2026", "Meta", "B2 – RT – Reel 14 Feb 709 units", "500"], ["06/12/2026", "Meta", "A3 – Reel PM Surya Ghar subsidy", "168.2"]] }, today);
eq("ad-wise spend by tag + cost per meeting", adT.ads.map((x) => [x.ad, x.leads, x.spend, x.costPerMeeting]), [["Meta B2", 2, 500, 500], ["Meta A1", 1, 0, null], ["Meta A3", 0, 168, null]]);
eq("uncalled (not junk, 14 days): Kuldeep today, Hari 7 days", ad.uncalled.map((u) => [u.name, u.days]), [["Hari", 7], ["Kuldeep", 0]]);
eq("daily leads today", ad.daily[29], { date: today, Meta: 0, Google: 1, Website: 0 });
eq("spend daily 5 Dec", ad.spendDaily.find((d) => d.date === "2026-12-05"), { date: "2026-12-05", Meta: 150, Google: 400 });
eq("total", [ad.total.leads, ad.total.spend, ad.spendTab, ad.spendRows], [6, 700, true, 3]);
eq("no spend tab", adsReport({ leadTabs: [webSheet], calling: [], fieldVisits: [], spend: null }, today).spendTab, false);
const rep2 = { ...rep, ads: ad } as unknown as DirectorReport;
eq("alert: uncalled ad lead 1+ day", buildAlerts(rep2, 15).some((x) => x.text.startsWith("1 ad leads ko 1 din")), true);

// Sheet cache: unchanged sheet (same modifiedTime, same day) is not read again.
(async () => {
  let reads = 0, mod = "2026-12-12T09:00:00Z", day = today;
  const deps = { modified: async () => mod, read: async () => (reads++, { ok: true as const, tabs: { A: [["x", String(reads)]] } }), today: () => day };
  const st = { fromCache: 0, read: 0 };
  const r1 = await readTabsCached("sheetX", ["A"], st, deps);
  const r2 = await readTabsCached("sheetX", ["A"], st, deps);
  eq("cache: second read comes from cache", [reads, st.fromCache, r1.ok && r2.ok && r2.tabs.A[0][1]], [1, 1, "1"]);
  mod = "2026-12-12T09:05:00Z";
  const r3 = await readTabsCached("sheetX", ["A"], st, deps);
  eq("cache: changed sheet is read again", [reads, r3.ok && r3.tabs.A[0][1]], [2, "2"]);
  day = "2026-12-13";
  await readTabsCached("sheetX", ["A"], st, deps);
  eq("cache: new day reads again", reads, 3);
  const noMod = { ...deps, modified: async () => null };
  await readTabsCached("sheetX", ["A"], st, noMod);
  await readTabsCached("sheetX", ["A"], st, noMod);
  eq("cache: Drive unknown = always read", reads, 5);
  eq("cache: other tabs list = other entry", (await readTabsCached("sheetX", ["A", "B"], st, { ...deps, modified: async () => mod })).ok && reads, 6);
  console.log(fail ? `RESULT: FAIL (${fail})` : "RESULT: PASS");
  process.exit(fail ? 1 : 0);
})();
