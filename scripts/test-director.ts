// Director dashboard parsers against rows shaped like the real sheets (12 Dec 2026).
import { AD_SOURCES, AdBucket, AdLeadFact, SpendFact, adDate, adRanges, adsFilter, adsReport, clockTime, junkWhy, screenLeads, adSource, arrivalFromRemarks, costPer, leadMobile, orderDate, orderKw, trend, weekStart, weeklyAds } from "../src/lib/ads";
import { dashList, DEFAULT_DIRECTOR, readTabsCached } from "../src/lib/director";
import { adsMoney, changePlatforms, goodTone, ledgerPlatform, parseQuality } from "../src/lib/adsMoney";
import { adArrival, dashFv, fixDay, notClosedList, parseCalling, parseFieldVisits, reasonGroups, reasonText, reviewRanges, sourceOf, speedOf, tcFilter, tcReview, tlFilter, tlReview } from "../src/lib/review";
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
// Owner's rule 27 Dec 2026: a meeting counts on the day the customer said yes, never on a re-call.
{
  eq("fixDay: note wins / Call Date / unanswered re-call without a note / not fixed", [
    fixDay("Meeting fixed", "Not answered", "2026-12-12", "x | Meeting fix: 01/12/2026"), fixDay("Visit fixed", "Connected", "2026-12-12", ""),
    fixDay("Meeting fixed", "Not answered", "2026-12-12", ""), fixDay("Warm", "Connected", "2026-12-12", "Meeting fix: 01/12/2026"),
  ], ["2026-12-01", "2026-12-12", null, null]);
  const re = [head,
    row({ "Call Date": "12/12/2026", Mobile: "9000000011", "Customer Name": "New", "Call Outcome": "Connected", "Lead Status": "Meeting fixed" }),
    row({ "Call Date": "12/12/2026", Mobile: "9000000012", "Customer Name": "Old, re-called", "Call Outcome": "Not answered", "Lead Status": "Meeting fixed", Remarks: "Meeting fix: 03/12/2026" }),
    row({ "Call Date": "12/12/2026", Mobile: "9000000013", "Customer Name": "Last month", "Call Outcome": "Connected", "Lead Status": "Meeting fixed", Remarks: "Meeting fix: 17/11/2026" }),
    row({ "Call Date": "12/12/2026", Mobile: "9000000014", "Customer Name": "Twice", "Call Outcome": "Connected", "Lead Status": "Meeting fixed" }),
    row({ "Call Date": "05/12/2026", Mobile: "+91 90000 00014", "Customer Name": "Twice", "Call Outcome": "Connected", "Lead Status": "Visit fixed" }),
  ];
  const x = telecallerReport("P", T, re, today);
  eq("meetings: today only the new one, month without November, one customer once", [x.today.dials, x.today.meetings, x.today.qualified, x.month.meetings], [4, 1, 1, 3]);
  eq("meetings per day: on the day of the yes", x.days.filter((d) => d.meetings).map((d) => [d.date, d.meetings]), [["2026-11-17", 1], ["2026-12-03", 1], ["2026-12-05", 1], ["2026-12-12", 1]]);
  eq("meetings: list = number", tcFilter(parseCalling(re, today), "meetings", { from: today, to: today }, today).map((c) => c.customer), ["New"]);
}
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
// 18 Dec 2026: "17877702555" (11 digits, galat number) is not a mobile any more, so not a lead.
eq("meta month: 2 leads (test, duplicate, wrong mobile, Nov dropped)", [meta.leads, meta.junk, meta.called, meta.connected, meta.meetings, meta.orders, meta.kw], [2, 0, 2, 1, 1, 1, 5]);
eq("meta spend + costs (Nov spend not counted)", [meta.spend, meta.cpl, meta.costPerMeeting, meta.costPerOrder], [300, 150, 300, 300]);
eq("google: 2 leads, 1 called/qualified, cost per lead 200", [google.leads, google.called, google.qualified, google.spend, google.cpl, google.costPerMeeting], [2, 1, 1, 400, 200, null]);
eq("website: 1 lead, no spend", [web.leads, web.spend, web.cpl], [1, 0, null]);
eq("speed: meta median days to first call", meta.speedDays, 1);
eq("ad-wise rows (spend 'Qualified form' has no tag -> own Meta row)", ad.ads.map((x) => [x.ad, x.leads, x.spend]), [["Google ad", 2, 400], ["Website /", 1, 0], ["Meta B2", 1, 0], ["Meta A1", 1, 0], ["Meta", 0, 300]]);
const adT = adsReport({ leadTabs: [tcWeb], calling: [call2], fieldVisits: fv2, spend: [["Date", "Platform", "Campaign / Ad", "Spend (Rs)"], ["05/12/2026", "Meta", "B2 – RT – Reel 14 Feb 709 units", "500"], ["06/12/2026", "Meta", "A3 – Reel PM Surya Ghar subsidy", "168.2"]] }, today);
eq("ad-wise spend by tag + cost per meeting", adT.ads.map((x) => [x.ad, x.leads, x.spend, x.costPerMeeting]), [["Meta B2", 1, 500, 500], ["Meta A1", 1, 0, null], ["Meta A3", 0, 168, null]]);
eq("uncalled (not junk, 14 days): Kuldeep today, Hari 7 days", ad.uncalled.map((u) => [u.name, u.days]), [["Hari", 7], ["Kuldeep", 0]]);
eq("daily leads today", ad.daily[29], { date: today, Meta: 0, Google: 1, Website: 0 });
eq("spend daily 5 Dec", ad.spendDaily.find((d) => d.date === "2026-12-05"), { date: "2026-12-05", Meta: 150, Google: 400 });
eq("total", [ad.total.leads, ad.total.spend, ad.spendTab, ad.spendRows], [5, 700, true, 3]);
eq("no spend tab", adsReport({ leadTabs: [webSheet], calling: [], fieldVisits: [], spend: null }, today).spendTab, false);
// ---------- click-lists of section 5 (28 Dec 2026): every number = the rows of its list ----------
{
  const rows = screenLeads(ad.facts!, today);
  const n = (bucket: AdBucket, source?: (typeof AD_SOURCES)[number], name?: string) => new Set(adsFilter(rows, { bucket, source, ad: name }, today).map((x) => x.mobile)).size;
  const KEYS = ["leads", "junk", "called", "connected", "qualified", "meetings", "visits", "orders", "noKw"] as const;
  eq("lists: funnel tiles = list rows", KEYS.map((k) => n(k)), KEYS.map((k) => ad.total[k]));
  eq("lists: Meta / Google / Website cards = list rows", ad.month.map((m) => KEYS.map((k) => n(k, m.source))), ad.month.map((m) => KEYS.map((k) => m[k])));
  eq("lists: ad-wise rows = list rows", ad.ads.map((a) => n("leads", a.source, a.ad)), ad.ads.map((a) => a.leads));
  eq("lists: gap 'call nahi hui' = leads - called; uncalled box = its list", [n("notCalled"), n("uncalled")], [ad.total.leads - ad.total.called, ad.uncalled.length]);
  eq("lists: gap 'qualified nahi' = connected - qualified + qualified without Connected", n("notQualified"), ad.total.connected - ad.total.qualified + n("qualifiedNotConnected"));
  const o = adsFilter(rows, { bucket: "orders" }, today)[0];
  eq("lists: order row details", [o.name, o.mobile, o.time, o.ad, o.area, o.lastCall, o.outcome, o.status, o.visitDate, o.consultant, o.result, o.kw, o.quote], ["Mahesh", "9782570095", "19:29", "Meta B2", "302017", "2026-12-05", "Connected", "Meeting fixed", "2026-12-06", "Tushar", "Order", 5, 290000]);
  eq("lists: last month's lead is not sent to the page", rows.some((x) => x.date < "2026-12-01" && !!x.called), false);
  eq("clockTime", ["22/11/2026 2:36 am", "12/12/2026 12:05 AM", "28 Nov 9:55 PM", "03/12/2026 08:52", "03/12/2026"].map(clockTime), ["02:36", "00:05", "21:55", "08:52", ""]);
  eq("junkWhy", [junkWhy("Apna ghar: Nahi / kiraye ka · Quality: Kamzor – pehle service area/doori confirm karo"), junkWhy("Galat number – dialer mein nahi"), junkWhy("Quality: Achhi")], [["Kiraye ka ghar", "Kamzor: service area / doori confirm karni hai"], ["Galat number"], []]);
}
const rep2 = { ...rep, ads: ad } as unknown as DirectorReport;
eq("alert: uncalled ad lead 1+ day", buildAlerts(rep2, 15).some((x) => x.text.startsWith("1 ad leads ko 1 din")), true);

// ---------- Week-wise ads box (weeklyAds) ----------
{
  const T0 = "2026-12-17"; // Thursday
  eq("week start: Thu -> Mon, Sun -> same Mon, Mon -> itself", [weekStart(T0), weekStart("2026-12-20"), weekStart("2026-12-14"), weekStart("2026-12-13")], ["2026-12-14", "2026-12-14", "2026-12-14", "2026-12-07"]);
  const rg = adRanges(T0);
  eq("ranges: default 4 full weeks + this week, last week Mon-Sun, this month", [rg.default, rg.lastWeek, rg.thisWeek.from, rg.last4, rg.thisMonth.from], [{ from: "2026-11-16", to: T0 }, { from: "2026-12-07", to: "2026-12-13" }, "2026-12-14", { from: "2026-11-16", to: "2026-12-13" }, "2026-12-01"]);
  eq("IST sheet time 00:30 on a Monday belongs to that Monday's week", weekStart(adDate("14/12/2026 00:30")!), "2026-12-14");
  eq("cost: divide by 0 or no spend = null, never 0 / Infinity", [costPer(100, 0), costPer(0, 5), costPer(300, 2)], [null, null, 150]);
  eq("trend: cheaper = better, 25%+ dearer = worse, +10% = nothing", [trend(90, 100), trend(125, 100), trend(110, 100), trend(null, 100), trend(100, null)], ["better", "worse", null, null, null]);

  const F = (o: Partial<AdLeadFact>): AdLeadFact => ({ date: "2026-12-01", source: "Meta", ad: "Meta A1", by: "Charu", junk: false, called: null, connected: false, qualified: false, meeting: false, meetingDate: null, fvEntry: false, visit: false, noResult: null, consultant: "", order: false, kw: 0, ...o });
  const good = (date: string, o: Partial<AdLeadFact> = {}) => F({ date, called: date, connected: true, meeting: true, fvEntry: true, visit: true, ...o });
  const clean = [good("2026-12-01"), good("2026-12-02"), good("2026-12-03")];
  const S = (date: string, spend: number, source: "Meta" | "Google" = "Meta", ad = source === "Meta" ? "Meta A1" : "Google ad"): SpendFact => ({ date, source, ad, spend });
  const run = (facts: AdLeadFact[], spend: SpendFact[] = [], from = rg.default.from, to = T0) => weeklyAds(facts, spend, from, to, T0);

  const base = run(clean);
  eq("clean data: no weakness, no slowness", [base.weak, base.slow], [[], []]);
  eq("weeks Mon-Sun, newest first, last one cut at 'to'", base.views.all.weeks.map((w) => [w.start, w.end]), [["2026-12-14", T0], ["2026-12-07", "2026-12-13"], ["2026-11-30", "2026-12-06"], ["2026-11-23", "2026-11-29"], ["2026-11-16", "2026-11-22"]]);
  const edge = run([F({ date: "2026-11-15" }), F({ date: "2026-11-16" }), F({ date: "2026-12-13" }), F({ date: "2026-12-14" }), F({ date: "2026-12-18" })], [S("2026-11-15", 999), S("2026-11-16", 100)]);
  eq("range: lead / spend before 'from' or after 'to' not counted", [edge.views.all.total.leads, edge.views.all.total.spend], [3, 100]);
  eq("Sunday lead in the old week, Monday lead in the new week", edge.views.all.weeks.slice(0, 2).map((w) => w.leads), [1, 1]);

  // Cohort: a 17 Nov lead whose order came in December stays in the 16 Nov week.
  const co = run([F({ date: "2026-11-17", called: "2026-11-17", meeting: true, meetingDate: "2026-12-02", fvEntry: true, visit: true, order: true, kw: 5 })], [S("2026-11-18", 3000)]);
  const nov16 = co.views.all.weeks.find((w) => w.start === "2026-11-16")!;
  eq("cohort: meeting / visit / order / kW in the lead's week", [nov16.meetings, nov16.visits, nov16.orders, nov16.kw, nov16.cpo], [1, 1, 1, 5, 3000]);
  eq("cohort: December weeks get no order", co.views.all.weeks.filter((w) => w.start > "2026-11-16").reduce((a, w) => a + w.orders, 0), 0);
  eq("ripening: week whose last day is under 21 days old (29 Nov = 18 days)", co.views.all.weeks.map((w) => w.ripening), [true, true, true, true, false]);
  const z = run([], [S("2026-12-08", 500)]).views.all.weeks[1];
  eq("week with spend but 0 leads: costs '—' (null)", [z.spend, z.cpl, z.cpm, z.cpo], [500, null, null, null]);
  const tg = run([good("2026-11-24"), good("2026-12-01")], [S("2026-11-24", 100), S("2026-12-01", 200)]);
  eq("week trend arrows vs the week before", [tg.views.Meta.weeks[2].trend.cpl, tg.views.Meta.weeks[3].trend.cpl], ["worse", null]);
  const mg = run([...clean, good("2026-12-02", { source: "Google", ad: "Google ad" })], [S("2026-12-01", 300), S("2026-12-02", 100, "Google")]);
  eq("toggle views: Sab / Meta / Google", [mg.views.all.total.leads, mg.views.Meta.total.leads, mg.views.Google.total.leads, mg.views.all.total.spend, mg.views.Google.total.cpl], [4, 3, 1, 400, 100]);

  // Each weakness rule alone.
  eq("weak: spend on an ad with 0 leads", run(clean, [S("2026-12-02", 500, "Meta", "Meta A3")]).weak, ["Meta A3: ₹500 kharcha, 0 lead"]);
  eq("weak: ₹/lead 25%+ above last week", run([good("2026-11-24"), ...clean.slice(0, 1)], [S("2026-11-24", 100), S("2026-12-01", 200)]).weak, ["Meta ₹/lead 30 Nov – 06 Dec: ₹200, pichhle hafte ₹100 se 100% zyada"]);
  eq("weak: ₹/lead +20% is fine", run([good("2026-11-24"), ...clean.slice(0, 1)], [S("2026-11-24", 100), S("2026-12-01", 120)]).weak, []);
  eq("weak: junk above 30%", run([...clean, good("2026-12-04", { ad: "Meta B2", junk: true }), good("2026-12-04", { ad: "Meta B2", junk: true }), good("2026-12-04", { ad: "Meta B2" })]).weak, ["Meta B2: 3 mein se 2 leads kamzor / galat (67%)"]);
  eq("weak: 1 junk in 4 (25%) is fine", run([...clean, good("2026-12-04", { junk: true })]).weak, []);
  const g5 = Array.from({ length: 5 }, () => F({ date: "2026-12-02", source: "Google", ad: "Google ad", called: "2026-12-02" }));
  eq("weak: 5+ leads, meetings under 10%", run([...clean, ...g5]).weak, ["Google ad: 5 leads, sirf 0 meeting (0%)"]);
  eq("weak: week with spend, 0 meetings", run(clean, [S("2026-12-08", 300)]).weak, ["Meta 07 Dec – 13 Dec: ₹300 kharcha, ek bhi meeting nahi (hafta abhi pak raha hai)"]);
  eq("weak: Meta ₹/meeting 2x Google", run([...clean, good("2026-12-02", { source: "Google", ad: "Google ad" })], [S("2026-12-01", 3000), S("2026-12-02", 400, "Google")]).weak, ["Meta ka ₹/meeting ₹1,000, Google (₹400) se 2.5 guna"]);

  // Each slowness rule alone.
  eq("slow: lead called after more than 1 day (with name)", run([...clean, good("2026-12-10", { called: "2026-12-13", by: "Bhoomika" })]).slow, ["1 ad leads ko 1 din ke andar call nahi hui (Bhoomika 1)"]);
  eq("slow: today's uncalled lead is not late yet", run([...clean, F({ date: T0 })]).slow, []);
  const lowCall = run([...clean, F({ date: "2026-12-05", by: "Priyanshi" }), F({ date: "2026-12-06", by: "Priyanshi" })]).slow;
  eq("slow: called under 80% (overall + per telecaller)", [lowCall.includes("Sirf 60% ad leads ko call hui (3 / 5), kam se kam 80% chahiye"), lowCall.includes("Priyanshi: 2 ad leads mein se 0 ko call (0%)")], [true, true]);
  eq("slow: 4 of 5 called (80%) is fine", run([...clean, good("2026-12-04"), F({ date: T0 })]).slow, []);
  const sl = run([0, 1, 2].map((i) => good(`2026-12-0${i + 1}`, { called: `2026-12-0${i + 3}` }))).slow;
  eq("slow: median lead -> first call over 1 day", [sl.includes("Lead aane se pehli call tak median 2 din (1 din se kam hona chahiye)"), sl.includes("Charu: lead se pehli call ka median 2 din")], [true, true]);
  eq("slow: meeting fixed 3+ days ago, no Field Visits entry", run([...clean, F({ date: "2026-12-01", called: "2026-12-01", meeting: true, meetingDate: "2026-12-05" })]).slow, ["1 meeting fix hain (3+ din purani) par Field Visits mein entry nahi (Charu 1)"]);
  eq("slow: meeting 1 day old without entry is fine", run([...clean, F({ date: "2026-12-01", called: "2026-12-01", meeting: true, meetingDate: "2026-12-16" })]).slow, []);
  eq("slow: Field Visit with empty Result (consultant)", run([...clean, good("2026-12-02", { visit: false, noResult: "2026-12-10", consultant: "Rakesh" })]).slow, ["1 Field Visit ka Result khaali hai (Rakesh 1)"]);
  eq("slow: today's visit without result is fine", run([...clean, good("2026-12-02", { visit: false, noResult: T0, consultant: "Rakesh" })]).slow, []);

  // Facts from the real sheet shapes: telecaller names, meeting date, Field Visits.
  const fv3 = [fvHead, ["06/12/2026", "Tushar", "META-046", "Mahesh", "9782570095", "Jaipur", "Domestic", "Telecalling", "Order", "5", "Rs 290,000", "Rs 20,000"], ["10/12/2026", "Rakesh", "", "Hari", "9928615915", "", "", "", "", "", "", ""]];
  const call3 = [head, row({ "Call Date": "05/12/2026", Mobile: "9782570095", "Call Outcome": "Connected", "Lead Status": "Meeting fixed", "Visit / Meeting Date": "06/12/2026" }), row({ "Call Date": "06/12/2026", Mobile: "9928615915", "Call Outcome": "Connected", "Lead Status": "Meeting fixed" })];
  const fa = adsReport({ leadTabs: [webSheet, tcWeb], leadOwners: ["", "Priyanshi"], calling: [calling, call3], callingNames: ["Bhoomika", "Charu"], fieldVisits: fv3, spend }, today).facts!;
  const mahesh = fa.find((x) => x.order)!, hari = fa.find((x) => x.source === "Website")!, pravindar = fa.find((x) => x.date === "2026-12-06")!;
  eq("facts: first caller's name, meeting date, order + kW", [mahesh.by, mahesh.meetingDate, mahesh.fvEntry, mahesh.kw, mahesh.consultant], ["Charu", "2026-12-06", true, 5, "Tushar"]);
  eq("facts: Field Visit row without Result", [hari.by, hari.fvEntry, hari.visit, hari.noResult, hari.consultant, hari.meetingDate], ["Charu", true, false, "2026-12-10", "Rakesh", "2026-12-06"]);
  eq("facts: uncalled lead keeps its tab owner", [pravindar.by, pravindar.called], ["Priyanshi", null]);
  // Tushar's Sales sheet "Website Leads" tab: calling columns, also an ad-lead source.
  const tuHead = [...head.slice(0, 16), "Remarks", "Follow-up Done", "Aaj ki list (Assigned Date)", "", "", "", "", "", "", "Source · Kiski sheet mein"];
  const tr = (o: Record<string, string>) => tuHead.map((h) => o[h] ?? "");
  const tushar = [["Tushar: Ads Leads – Meta ads + Google ad/website (12 Nov se 15 Dec tak, 83 leads, naya upar)"], [], [], [], [], tuHead,
    tr({ "Call Date": "15/12/2026", "Lead ID": "WEB-025", "Customer Name": "Anmol Srivastava", Mobile: "9111111111", "Call Outcome": "Connected", "Lead Status": "Hot", "Visit / Meeting Date": "18/12/2026", "Aaj ki list (Assigned Date)": "15/12/2026", "Source · Kiski sheet mein": "Google ad · Tushar" }),
    tr({ "Lead ID": "META-007", "Customer Name": "Suresh", Mobile: "9222222222", Remarks: "[AD Meta ad (A1) 18/11 10:05]", "Source · Kiski sheet mein": "Meta ad (A1) · Tushar" }),
    tr({ "Call Date": "06/12/2026", "Lead ID": "META-046", "Customer Name": "Mahesh", Mobile: "9782570095", "Call Outcome": "Connected", "Lead Status": "Meeting fixed", "Aaj ki list (Assigned Date)": "05/12/2026", "Source · Kiski sheet mein": "Meta ad (B2) · Charu" }),
    tr({ "Call Date": "14/12/2026", "Lead ID": "", "Customer Name": "Referral", Mobile: "9333333333", "Call Outcome": "Connected" }),
  ];
  const webAnmol = [...webSheet, ["15/12/2026 09:10:00", "WEB-025", "Anmol Srivastava", "9111111111", "", "", "", "", "", "Google ad", "/", "x", "Transferred", "", ""]];
  const tu = adsReport({ leadTabs: [webAnmol, tcWeb], leadOwners: ["", "Charu"], calling: [tushar], callingNames: ["Tushar"], callingLeadTabs: [{ rows: tushar, owner: "Tushar" }], fieldVisits: [], spend: null }, "2026-12-17");
  const anmol = tu.facts!.filter((x) => x.date === "2026-12-15");
  eq("tushar tab: called lead is not 'uncalled', meeting from Visit / Meeting Date, by Tushar", [anmol.length, anmol[0].called, anmol[0].meeting, anmol[0].meetingDate, anmol[0].by, tu.uncalled.some((u) => u.name === "Anmol Srivastava")], [1, "2026-12-15", true, "2026-12-18", "Tushar", false]);
  const suresh = tu.facts!.find((x) => x.date === "2026-11-18");
  eq("tushar tab: META id row becomes a lead (date from Remarks stamp, tag A1)", [suresh?.source, suresh?.ad, suresh?.by, suresh?.called], ["Meta", "Meta A1", "Tushar", null]);
  eq("tushar tab: lead also in another tab counts once (Mahesh, Anmol)", [tu.facts!.filter((x) => x.ad === "Meta B2" && x.date === "2026-12-05" && x.meeting).length, tu.facts!.filter((x) => x.source === "Google" && x.date === "2026-12-15").length], [1, 1]);
  eq("tushar tab: row without META / WEB id is not an ad lead (7 from the lead tabs + Suresh)", tu.facts!.length, 8);
  // ---------- 18 Dec 2026: lead count, arrival date, kW, "Data ki jaanch" ----------
  {
    const D = "2026-12-18";
    const main = [webSheet[0],
      ["17/12/2026 10:00:00", "WEB-030", "Shekhar", "8769855526", "", "", "", "", "", "Google ad", "/", "x", "Transferred", "Priyanshi", ""], // in Tushar's tab too
      ["18/12/2026 09:54:04", "WEB-031", "Abhay", "8572821821", "", "", "", "", "", "Website", "/", "", "Transferred", "Priyanshi", ""], // only here
      ["14/12/2026 13:20:53", "WEB-024", "Rajat", "8619495060", "", "", "", "", "", "Google ad", "/", "", "Duplicate", "", "Same mobile already in this sheet"],
      ["22/11/2026 2:36 am", "", "Rahul", "9216997985", "", "", "", "", "", "Instagram ad", "/", "", "Duplicate", "Priyanshi (META-011)", ""], // tells when META-011 arrived
      ["", "WEB-032", "No mobile", "", "", "", "", "", "", "Website", "/", "", "", "", ""],
      ["", "WEB-033", "No date", "9876543210", "", "", "", "", "", "Website", "/", "", "", "", ""],
    ];
    const tcTab = [tcWeb[0],
      ["16/12/2026 07:08", "Ramvilas", "9001195525", "Home", "", "", "(fb)", "Meta ad (A1)", "", "", "Dialer mein: META-066"], // also in Tushar's tab
      ["17/12/2026 18:05", "Deepak Panwar", "9592172936", "Home", "", "", "(fb)", "Meta ad (A5)", "", "", "Dialer mein: META-043"], // ID already used for RamJeevan
      ["17/12/2026 20:06", "vijendra", "19024183256", "Home", "", "", "", "Meta ad", "", "", "Galat number – dialer mein nahi"],
      ["17/12/2026 16:30", "TEST Claude - ignore", "9999900001", "Home", "", "", "", "Meta ad (A1)", "", "", "TEST"],
    ];
    const tt = [tuHead,
      tr({ "Lead ID": "META-066", "Customer Name": "Ramvilas Meena", Mobile: "9001195525", Remarks: "[AD Meta ad 16/12 07:08] Bill ₹3000", "Aaj ki list (Assigned Date)": "17/12/2026", "Source · Kiski sheet mein": "Meta ad · Tushar (direct)" }),
      tr({ "Lead ID": "META-043", "Customer Name": "RamJeevan Choudhary", Mobile: "9887926299", Remarks: "[AD Meta ad 04/12 21:26]", "Aaj ki list (Assigned Date)": "04/12/2026", "Source · Kiski sheet mein": "Meta ad · Bhoomika ki sheet" }),
      tr({ "Lead ID": "META-028", "Customer Name": "Pooja", Mobile: "9111100028", Remarks: "Meta form 28 Nov 9:55 AM (Reel 14 Feb – Qualified form)", "Aaj ki list (Assigned Date)": "30/11/2026", "Source · Kiski sheet mein": "Meta ad · Priyanshi ki sheet" }),
      tr({ "Lead ID": "META-012", "Customer Name": "Ravi", Mobile: "9111100012", Remarks: "Meta ad lead 21/11 (Facebook) – aaj hi call karo", "Aaj ki list (Assigned Date)": "23/11/2026" }),
      tr({ "Lead ID": "META-020", "Customer Name": "Sunil", Mobile: "9111100020", Remarks: "call not attempt | 26/11: NI: Doosra reason", "Aaj ki list (Assigned Date)": "23/11/2026" }),
      tr({ "Lead ID": "META-011", "Customer Name": "Rahul Singh", Mobile: "9216997985", Remarks: "call cut", "Aaj ki list (Assigned Date)": "23/11/2026" }),
      tr({ "Lead ID": "WEB-006", "Customer Name": "Gopal", Mobile: "9111100006", Remarks: "[AD Google ad 28/11/2026] Website form", "Aaj ki list (Assigned Date)": "29/11/2026", "Source · Kiski sheet mein": "Website/Google ad · Tushar ki sheet" }),
      tr({ "Lead ID": "WEB-030", "Customer Name": "Shekhar", Mobile: "+91 87698 55526", "Aaj ki list (Assigned Date)": "18/12/2026", "Source · Kiski sheet mein": "Google ad · Priyanshi ki sheet" }),
      tr({ "Lead ID": "WEB-029", "Customer Name": "Divakar Dixit", Mobile: "8890991771", Remarks: "[AD Google ad 18/12 10:37]" }), // mobile typo, same Lead ID + name as below
      tr({ "Lead ID": "META-099", "Customer Name": "Test lead", Mobile: "9111100099" }),
    ];
    const main2 = [...main, ["18/12/2026 10:37:49", "WEB-029", "Divakar Dixit", "8890991770", "", "", "", "", "", "Google ad", "/", "", "Transferred", "", ""]];
    const fvK = [fvHead.concat(["Follow-up", "Done", "Remarks"]),
      ["08/12/2026", "", "WEB-018", "Himanshu", "9111100006", "", "", "Telecalling", "Order", "", "", "Rs 11,000", "5 kw order", "", "", ""],
      ["10/12/2026", "", "WEB-019", "Gaurav", "9111100028", "", "", "Telecalling", "Order", "", "", "Rs 3,000", "3.69 kw order", "", "", ""],
      ["11/12/2026", "Tushar", "", "Pipe", "9111100012", "", "", "Telecalling", "Order", "", "", "", "", "", "", ""],
      ["12/12/2026", "Tushar", "", "Nothing", "9111100020", "", "", "Telecalling", "Order", "", "", "", "", "", "", ""],
      ["13/12/2026", "Tushar", "", "Column", "9216997985", "", "", "Telecalling", "Order", "4", "", "", "6 kw likha par column 4", "", "", ""],
      ["15/12/2026", "Rakesh", "", "Open", "9001195525", "", "", "Telecalling", "", "", "", "", "", "", "", ""],
      [D, "Rakesh", "", "Today", "9887926299", "", "", "Telecalling", "", "", "", "", "", "", "", ""],
    ];
    const plK = [["Pipeline"], ["Open deals", "1"], [], [], ["Next Follow-up", "Done By", "Customer", "Mobile", "Area", "Type", "kW", "Quote (Rs)"], ["20/12/2026", "Tushar", "Pipe", "9111100012", "", "", "7", "Rs 1"]];
    const spK = [["Date", "Platform", "Campaign / Ad", "Spend (Rs)"], ["11/12/2026", "Meta", "A1", "100"], ["12/12/2026", "Meta", "A1", "100"], ["13/12/2026", "Meta", "A1", "100"], ["14/12/2026", "Meta", "A1", "100"], ["15/12/2026", "Meta", "A1", "100"], ["16/12/2026", "Meta", "A1", "100"], ["17/12/2026", "Meta", "A1", "100"],
      ["12/12/2026", "Google", "G", "200"], ["14/12/2026", "Google", "G", "200"], ["15/12/2026", "Google", "G", "200"]];
    const rk = adsReport({ leadTabs: [main2, tcTab], leadOwners: ["", "Priyanshi"], calling: [tt], callingNames: ["Tushar"], callingLeadTabs: [{ rows: tt, owner: "Tushar" }], fieldVisits: fvK, spend: spK }, D);
    const fk = rk.facts!, ck = rk.check;
    // 1. Lead count
    eq("dedupe: one lead per person across main / telecaller / Tushar tabs", fk.length, 11);
    eq("dedupe: same mobile in 3 tabs (Ramvilas) and +91 form (Shekhar) counted once", [fk.filter((x) => x.date === "2026-12-16").length, fk.filter((x) => x.date === "2026-12-17" && x.source === "Google").length], [1, 1]);
    eq("dedupe: same Lead ID + same name, mobile typo = one lead (Divakar)", fk.filter((x) => x.date === "2026-12-18" && x.source === "Google").length, 1);
    eq("dedupe: same Lead ID, different person = two leads + clash shown", [ck.leads.idClash, fk.some((x) => x.date === "2026-12-17" && x.ad === "Meta A5")], [["META-043: Deepak Panwar (Priyanshi ki Website Leads) / RamJeevan Choudhary (Tushar ki tab)"], true]);
    eq("skipped rows by reason (test 2, duplicate 2, wrong / no mobile 2, no date 1)", ck.skipped, { test: 2, duplicate: 2, noMobile: 2, noDate: 1 });
    eq("check: dashboard N vs Tushar rows M, leads missing from Tushar's tab named", [ck.leads.total, ck.leads.tushar, ck.leads.tusharCounted, ck.leads.notInTushar], [11, 10, 9, [{ tab: "main Website Leads sheet", names: ["Abhay"] }, { tab: "Priyanshi ki Website Leads", names: ["Deepak Panwar"] }]]);
    eq("check: rows merged with another tab's row (Ramvilas, Shekhar, Divakar)", ck.leads.merged, 3);
    // 2. Arrival date, not Assigned Date
    const dateOf = (kwOrName: (x: AdLeadFact) => boolean) => fk.filter(kwOrName).map((x) => x.date);
    eq("date: '[AD ... dd/mm]' beats Assigned (Ramvilas 16/12, assigned 17/12)", dateOf((x) => x.ad === "Meta A1").includes("2026-12-16"), true);
    eq("date: 'Meta form 28 Nov 9:55 AM' (assigned 30/11)", fk.some((x) => x.date === "2026-11-28" && x.source === "Meta"), true);
    eq("date: 'Meta ad lead 21/11' (assigned 23/11)", fk.some((x) => x.date === "2026-11-21"), true);
    eq("date: '[AD Google ad 28/11/2026]' with year (assigned 29/11)", fk.some((x) => x.date === "2026-11-28" && x.source === "Google"), true);
    eq("date: call note '26/11: NI' is not an arrival -> Assigned 23/11", fk.some((x) => x.date === "2026-11-23"), true);
    eq("date: a Duplicate row's Received (22/11) gives the arrival of META-011", fk.some((x) => x.date === "2026-11-22"), true);
    eq("date: Received in another sheet beats Tushar's Assigned (Shekhar 17/12, assigned 18/12)", fk.some((x) => x.date === "2026-12-18" && x.ad === "Google ad" && x.order), false);
    eq("check: leads whose only date is the Assigned Date", ck.leads.assignedDate, 1);
    eq("arrivalFromRemarks", [arrivalFromRemarks("[AD Meta ad 28/12 09:00]", "2026-12-17"), arrivalFromRemarks("Meta form 30 Nov 10:36 PM", D), arrivalFromRemarks("03/12: 3-4 k bill", D)], ["2025-12-28", "2026-11-30", null]);
    eq("leadMobile: +91 / 0 / 12 digits ok, 11 digits wrong", [leadMobile("+91 87698 55526"), leadMobile("09876543210"), leadMobile("17877702555"), leadMobile("12345"), leadMobile("5123456789")], ["8769855526", "9876543210", "", "", ""]);
    // 3. kW
    eq("kW: only the System Size column (text and Pipeline ignored), empty = 0", fk.filter((x) => x.order).map((x) => x.kw).sort((a, b) => a - b), [0, 0, 0, 0, 4]);
    eq("kW helpers", [orderKw(""), orderKw("6"), orderKw("12.4 kW"), orderKw("?")], [0, 6, 12.4, 0]);
    eq("check: orders without kW named", ck.field.ordersNoKw, ["Himanshu (08/12)", "Gaurav (10/12)", "Pipe (11/12)", "Nothing (12/12)"]);
    eq("check: past visits without Result (today's not counted)", [ck.field.noResult, ck.field.noResultNames], [1, ["Open (15/12)"]]);
    const sk = salesReport(fvK, plK, D);
    eq("sales tile: 5 orders, kW from the column only, 4 khaali", ["orders", "kw", "noKw"].map((k) => sk.people.reduce((a, p) => a + (p[k as "kw"]), 0)), [5, 4, 4]);
    // Order date in Remarks (owner's rule 26 Dec 2026)
    eq("orderDate: Remarks, last one wins, else Visit Date, bad date ignored", [orderDate("x | Order date: 15/12/2026", "2026-12-01"), orderDate("Order date: 01/12/2026 | order date: 5/12/2026", null), orderDate("[AD Meta ad 14/12 19:50]", "2026-12-17"), orderDate("Order date: 45/12/2026", "2026-12-17"), orderDate("", null)], ["2026-12-15", "2026-12-05", "2026-12-17", "2026-12-17", null]);
    const od = (visit: string, name: string, kw: string, remarks: string) => [visit, "Tushar", "", name, "", "", "", "", "Order", kw, "", "", "", "", "", remarks];
    const odRows = [fvHead.concat(["Follow-up", "Done", "Remarks"]), od("28/11/2026", "NovVisitDecOrder", "5", "Order date: 02/12/2026"), od("30/11/2026", "NovBoth", "9", ""), od("", "NoVisitDate", "6", "Order date: 10/12/2026"), od("", "NoDateAtAll", "3", "DATE BAAKI"), od("12/12/2026", "NextMonth", "7", "Order date: 01/01/2027")];
    const so = salesReport(odRows, [], D), to = so.people.find((p) => p.name === "Tushar")!;
    eq("orders by order date: Nov visit + Dec order counts in Dec, undated / Jan do not", [so.monthOrders.map((v) => [v.customer, v.date]), to.orders, to.kw, to.visits], [[["NovVisitDecOrder", "2026-12-02"], ["NoVisitDate", "2026-12-10"]], 2, 11, 1]);
    eq("daily line: order on its order date", [so.daily.find((d) => d.date === "2026-12-10")!.orders, so.daily.find((d) => d.date === "2026-12-12")!.orders, so.daily.find((d) => d.date === "2026-12-12")!.visits], [1, 0, 1]);
    eq("check: order without any date named", adsReport({ leadTabs: [], calling: [], fieldVisits: odRows, spend: null }, D).check.field.ordersNoDate, ["NoDateAtAll"]);
    // 4. Spend days
    eq("check: spend last day + missing days up to yesterday (Google 13, 16, 17 Dec)", ck.spend, [{ source: "Meta", first: "2026-12-11", last: "2026-12-17", missing: [] }, { source: "Google", first: "2026-12-12", last: "2026-12-15", missing: ["2026-12-13", "2026-12-16", "2026-12-17"] }]);
    eq("check: no spend tab = null", adsReport({ leadTabs: [], calling: [], fieldVisits: [], spend: null }, D).check.spend, null);
    eq("check: no Tushar tab = null (not 0)", adsReport({ leadTabs: [main], calling: [], fieldVisits: [], spend: null }, D).check.leads.tushar, null);
  }

  eq("tushar tab: Remarks stamp in the future means last year",adsReport({ leadTabs: [], calling: [], fieldVisits: [], spend: null, callingLeadTabs: [{ rows: [tuHead, tr({ "Lead ID": "META-001", Mobile: "9444444444", Remarks: "[AD Meta ad 28/12 09:00]" })], owner: "Tushar" }] }, "2026-12-17").facts![0].date, "2025-12-28");
}

// Sheet cache: unchanged sheet (same modifiedTime, same day) is not read again.
(async () => {
  let reads = 0, mod = "2026-12-12T09:00:00Z", day = today;
  const deps = { modified: async () => mod, read: async () => (reads++, { ok: true as const, tabs: { A: [["x", String(reads)]] } }), today: () => day };
  const st = { fromCache: 0, read: 0 };
  const r1 = await readTabsCached("sheetX", ["A"], st, deps);
  const r2 = await readTabsCached("sheetX", ["A"], st, deps);
  eq("cache: second read comes from cache", [reads, st.fromCache, r1.ok && r2.ok && r2.tabs.A[0][1]], [1, 1, "1"]);
  eq("cache: tells when the sheet was really read (for 'Data ki jaanch')", [r1.cached, r2.cached, !!r1.at && r1.at === r2.at], [false, true, true]);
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
  // Lists pass the report's time ("at"): rows already in memory are used, Google is not called.
  {
    process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL = "test@example.test";
    process.env.GOOGLE_PRIVATE_KEY = "not a key"; // a real read fails at once
    const mem = (globalThis as typeof globalThis & { __lastRead?: Map<string, { at: string; tabs: Record<string, string[][]> }> }).__lastRead!;
    const now = new Date().toISOString(), t = new Date(Date.now() + 19800000).toISOString().slice(0, 10).split("-").reverse().join("/");
    const rows = [head, row({ "Call Date": t, Mobile: "9000000001", "Call Outcome": "Connected" }), row({ "Call Date": t, Mobile: "9000000002", "Call Outcome": "Busy" })];
    const c = DEFAULT_DIRECTOR.telecallers[0];
    mem.set(`sheetcache:${c.id}:Meri Calling|Website Leads`, { at: now, tabs: { "Meri Calling": rows, "Website Leads": [] } });
    const withAt = await dashList("calls", "today", c.name, now), without = await dashList("calls", "today", c.name);
    eq("list with at: report's rows, no Google call", [withAt?.calls?.length, withAt?.error], [2, undefined]);
    eq("list without at, sheet unreadable: error text, no rows", [without?.calls?.length, !!without?.error], [0, true]);
  }
  // ---------- "Ads ka Paisa" (Ads Ledger + Ads Changes Log, 18 Dec 2026) ----------
  {
    const T0 = "2026-12-18";
    const H = ["Date", "Platform", "Ad set / Campaign", "Ad", "Spend (Rs)", "Impressions", "Clicks", "Leads", "Cost per lead (Rs)", "Updated (IST)"];
    const L = (date: string, p: string, ad: string, spend: number, leads: number, clicks = 1) => [date, p, p === "Google" ? "Sarvatra - Ghar Solar" : "A – Jaipur", ad, String(spend), "100", String(clicks), String(leads), "", "2026-12-18 15:53"];
    const ledger = [H,
      L("2026-12-01", "Meta", "A1", 100, 2),
      ...["2026-12-11", "2026-12-12", "2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17"].flatMap((d) => [L(d, "Meta", "A1", 100, 2), L(d, "Google", "(campaign)", 200, 1)]),
      L("2026-12-13", "Meta", "A1", 100, 2), // Sunday: no Google row
      L("2026-12-17", "Meta", "A5 waste", 350, 0),
      L("2026-12-17", "Meta", "A9 cheap", 60, 3),
      ["17/12/2026", "Meta", "A – Jaipur", "A1", "₹1,000", "", "", "0"], // dd/mm + ₹ format
      ["", "Meta", "x", "y", "50"], // no date: skipped
      ["2026-12-10", "TikTok", "x", "y", "50"], // unknown platform: skipped
      L(T0, "Meta", "A1", 40, 1),
    ];
    const changes = [["Date", "Time", "Platform", "Kya badla", "Kyun", "Kisne (approval)", "Budget asar (Rs/din)", "Result check kab"],
      ["14/12/2026", "10:00", "Google Sarvatra", "Budget 350 -> 500", "Budget badhana", "Director", "150", "17/12/2026"],
      ["16/12/2026", "", "Google RBH", "CPC limit", "RBH", "Claude", "0", "20/12/2026"],
      ["17/12/2026", "17:40", "Meta", "Band: A3", "lead nahi", "Claude", "-100", "20/12/2026"],
      ["18/12/2026", "09:00", "Meta + Google", "Funds", "31 Dec tak", "Director", "-", "-"],
      ["", "", "Meta", "", "", "", "", ""],
    ];
    const m = adsMoney(ledger, changes, T0);
    eq("money: rows / skipped", [m.rows, m.skipped], [18, 2]);
    eq("money: ledger range + last update", [m.first, m.last, m.updated], ["2026-12-01", T0, "2026-12-18 15:53"]);
    eq("money: today so far (partial)", m.today, { spend: 40, leads: 1, cpl: 40, meta: 40, google: 0 });
    eq("money: yesterday incl. dd/mm ₹1,000 row", [m.yesterday.spend, m.yesterday.leads, m.yesterday.meta, m.yesterday.google], [1710, 6, 1510, 200]);
    eq("money: last 7 full days (11–17 Dec, not today)", [m.last7.spend, m.last7.leads], [3310, 23]);
    eq("money: prev 7 days (4–10 Dec)", m.prev7.spend, 0);
    eq("money: month incl. today", m.month.spend, 3450);
    eq("money: 30 chart days, today last", [m.days.length, m.days[29].date, m.days[29].partial], [30, T0, true]);
    eq("money: today point = real partial spend, Google null (no row), never 0", [m.days[29].Meta, m.days[29].Google, m.days[29].GoogleLeads], [40, null, null]);
    eq("money: before first ledger day = null", [m.days[0].date, m.days[0].Meta, m.days[0].Google], ["2026-11-19", null, null]);
    eq("money: Google before its first day null, Sunday after it 0", [m.days.find((d) => d.date === "2026-12-10")!.Google, m.days.find((d) => d.date === "2026-12-13")!.Google], [null, 0]);
    eq("money: Meta gap day after start = 0", m.days.find((d) => d.date === "2026-12-05")!.Meta, 0);
    const noToday = adsMoney(ledger.filter((r) => r[0] !== T0), [], T0);
    eq("money: no row for today -> today null, chart point null (not 0)", [noToday.today, noToday.days[29].Meta, noToday.days[29].Google], [null, null, null]);
    const ad = (n: string) => m.ads.find((a) => a.ad === n);
    eq("money: waste ad (₹350, 0 leads)", [ad("A5 waste")?.flag, ad("A5 waste")?.spend], ["waste", 350]);
    eq("money: best ad = lowest ₹/lead with 3+ leads", [ad("A9 cheap")?.flag, ad("A9 cheap")?.cpl], ["best", 20]);
    eq("money: ad 7 days + today column", [ad("A1")?.spend, ad("A1")?.leads, ad("A1")?.today], [1700, 14, 40]);
    eq("money: ads sorted by spend", m.ads[0].ad, "A1");
    eq("money: changes newest first, empty row dropped", m.changes.map((c) => c.date), [T0, "2026-12-17", "2026-12-16", "2026-12-14"]);
    const c = (d: string) => m.changes.find((x) => x.date === d)!;
    eq("money: change platforms (RBH not in ledger)", [c(T0).on, c("2026-12-16").on, c("2026-12-14").on], [["Meta", "Google"], [], ["Google"]]);
    eq("money: budget + check due", [c("2026-12-14").budget, c("2026-12-14").due, c("2026-12-17").budget, c("2026-12-17").due, c(T0).budget, c(T0).checkOn], [150, true, -100, false, null, null]);
    eq("money: before window (11–13 Dec, Google, Sunday counted as a day)", c("2026-12-14").before, { days: 3, spend: 400, perDay: 133, leads: 2, cpl: 200 });
    eq("money: after window (15–17 Dec)", c("2026-12-14").after, { days: 3, spend: 600, perDay: 200, leads: 3, cpl: 200 });
    eq("money: change yesterday -> no after yet (today not a full day)", c("2026-12-17").after, null);
    eq("money: RBH change -> no before/after", [c("2026-12-16").before, c("2026-12-16").after], [null, null]);
    // "Kaam ki leads" (29 Dec 2026)
    const qh = ["Received", "Name", "Mobile", "Segment", "Bill", "City", "Message", "Source", "Page", "gclid", "Dialer status (auto)"];
    const qr = (d: string, msg: string, src = "Meta ad (A1)", st = "") => [d + " 10:00", "N", "9", "Home", "", "", msg, src, "", "", st];
    const good = "Apna ghar: Haan · Quality: Achhi · (fb)", weak = "Quality: Kamzor – pehle service area", low = "Bill kam – min 3 kW";
    const qTab = [qh,
      ...["11", "12", "13", "14", "15", "16"].flatMap((d) => [qr(d + "/12/2026", good), qr(d + "/12/2026", d === "12" ? low : weak, "Meta ad")]),
      ...[1, 2, 3, 4, 5].map((i) => qr("17/12/2026", i < 3 ? good : low)),
      qr("17/12/2026", good, "Google ad"), qr("17/12/2026", good, "Meta ad", "TEST – Claude (ignore)"), // neither counts
      qr("18/12/2026", good, "Meta ad")];
    eq("good leads: only Meta rows, no test rows", [parseQuality(qTab).length, parseQuality(qTab).filter((x) => x.good).length], [18, 9]);
    const g = adsMoney(ledger, changes, T0, qTab);
    eq("good leads: today", g.good?.today, { leads: 1, good: 1, pct: 100, spend: 40, cost: 40, tone: "green" });
    eq("good leads: last 7 full days, Meta spend only", g.good?.last7, { leads: 17, good: 8, pct: 47, spend: 2110, cost: 263.75, tone: "red" });
    eq("good leads: before / after a Meta change", [g.changes[1].beforeGood, g.changes[1].afterGood], [{ leads: 6, good: 3, pct: 50, spend: 300, cost: 100, tone: "yellow" }, null]);
    eq("good leads: Google-only change has none", [g.changes[3].on, g.changes[3].beforeGood], [["Google"], null]);
    eq("good leads: a day missing in the tab = null, not 0", adsMoney(ledger, [], T0, qTab.filter((r) => !r[0].startsWith("14/12"))).good?.last7, null);
    eq("good leads: colours", [goodTone(1, 99), goodTone(1, 100), goodTone(1, 200), goodTone(1, 201), goodTone(0, 150), goodTone(0, 250)], ["green", "yellow", "yellow", "red", null, "red"]);
    eq("good leads: sheet not read", m.good, { ok: false, today: null, last7: null });
    const empty = adsMoney([], [], T0);
    eq("money: no tab -> not ok", [empty.ok, empty.ledgerTab, empty.changesTab, empty.days.every((d) => d.Meta === null && d.Google === null)], [false, false, false, true]);
    eq("money: platform words", [ledgerPlatform("Facebook"), ledgerPlatform("Google Ads"), ledgerPlatform("x"), changePlatforms("Zapier")], ["Meta", "Google", null, []]);
  }

  // ---------- TL Review + Telecaller Review (spec v3, 19 Dec 2026) ----------
  {
    const T0 = "2026-12-19";
    const fh = ["Visit Date", "Done By", "Lead ID", "Customer Name", "Mobile", "Area", "Type", "Lead Source", "Result", "System Size (kW)", "Quote Value (Rs)", "Advance Received (Rs)", "Next Step", "Next Follow-up Date", "Follow-up Done", "Remarks", "Telecaller (auto)"];
    const fr = (o: Record<string, string>) => fh.map((h) => o[h] ?? "");
    const fvRows = [
      ["Field Visits: Tushar & Rakesh (this month)"], ["Name", "Visits done", "Visit target"], ["Tushar", "7", "100"], ["Rakesh", "4", "100"], ["Team total"], ["Telecaller jo visit..."], fh,
      fr({ "Visit Date": "02/12/2026", "Done By": "Tushar", "Lead ID": "JGP-1", "Customer Name": "A", Result: "Order", "System Size (kW)": "5", "Quote Value (Rs)": "Rs 285,000", "Telecaller (auto)": "Priyanshi" }),
      fr({ "Visit Date": "03/12/2026", "Lead ID": "WEB-018", "Customer Name": "B", Result: "Order", "Next Step": "5 kw order", "Telecaller (auto)": "Bhoomika" }),
      fr({ "Visit Date": "04/12/2026", "Done By": "Rakesh", "Lead ID": "META-040", "Customer Name": "C", Result: "Not interested", "Quote Value (Rs)": "Rs 1,00,000", "Next Step": "rate kam chaiye 10 kw dcr", "Remarks": "Telecaller: Priyanshi | Time: 11:00 AM | [AD Meta ad 03/12 08:52] Bill · Apna ghar: Haan", "Telecaller (auto)": "Priyanshi" }),
      fr({ "Visit Date": "05/12/2026", "Lead ID": "JGP-2", "Customer Name": "D", Result: "Thinking", "Quote Value (Rs)": "Rs 3,00,000", "Next Step": "papa se puch kar batayenge", "Follow-up Done": "FALSE", "Telecaller (auto)": "Priyanshi" }),
      fr({ "Visit Date": "06/12/2026", "Lead ID": "JGP-3", "Customer Name": "E", Result: "Quotation given", "Next Step": "", Remarks: "Telecaller: Bhoomika | Time: 2:00 PM | separate meeting", "Follow-up Done": "TRUE", "Telecaller (auto)": "Bhoomika" }),
      fr({ "Visit Date": "07/12/2026", "Lead ID": "JGP-4", "Customer Name": "F", Result: "No-show", "Telecaller (auto)": "Priyanshi" }),
      fr({ "Visit Date": "08/12/2026", "Lead ID": "JGP-5", "Customer Name": "G", Result: "", "Done By": "Tushar", "Telecaller (auto)": "Priyanshi" }),
      fr({ "Visit Date": "08/12/2026", "Lead ID": "RRSE09", "Customer Name": "H", "Lead Source": "Referral", Result: "Thinking", "Next Step": "solar square se compare", "Done By": "Tushar" }),
      fr({ "Visit Date": "30/11/2026", "Lead ID": "JGP-9", "Customer Name": "Old", Result: "Order" }), // before range
      fr({ "Visit Date": "25/12/2026", "Lead ID": "JGP-8", "Customer Name": "Future", Result: "" }), // after range
      fr({ "Visit Date": "09/12/2026" }), // empty row (no customer, no lead id): skipped
    ];
    const fv = parseFieldVisits(fvRows);
    eq("review: empty row skipped, all dated rows kept", fv.length, 10);
    const R = { from: "2026-12-01", to: T0 };
    const t = tlReview(fv, R, T0);
    const sr = salesReport(fvRows, [], T0), total = (k: "visits" | "quotes" | "orders") => sr.people.reduce((x, p) => x + p[k], 0);
    eq("dashboard: visits / quotations / orders = their lists", (["visits", "quotes", "orders"] as const).map((k) => dashFv(fv, k, T0).length), [total("visits"), total("quotes"), total("orders")]);
    eq("review: fix / hui / order / close nahi / no-show / khaali", [t.fix, t.held, t.order, t.notClosed, t.noShow, t.blank], [8, 6, 2, 4, 1, 1]);
    eq("review: close % = order / hui", [t.closePct, t.notClosedPct], [33, 67]);
    eq("review: '5 kw order' in the text is not kW, empty column = 0", fv.find((r) => r.leadId === "WEB-018")!.kw, 0);
    eq("review: sources", t.sources.filter((s) => s.fix).map((s) => [s.source, s.fix, s.held, s.order]), [["Meta", 1, 1, 0], ["Google/Website", 1, 1, 1], ["Cold calling", 5, 3, 1], ["Referral", 1, 1, 0]]);
    eq("review: Lead ID prefixes + column H", [sourceOf("FB-1"), sourceOf("WA-3"), sourceOf("RBH-1"), sourceOf("REL-1"), sourceOf("REF-1"), sourceOf("", "Own contact"), sourceOf("", "Dealer"), sourceOf("", "", "[AD Google ad 12/12]")], ["Meta", "WhatsApp", "Retail store", "Relative", "Referral", "Relative", "Dealer", "Google/Website"]);
    eq("review: reason text drops Telecaller / Time / [AD ...]", reasonText("Next", "Telecaller: Priyanshi | Time: 11:00 AM | [AD Meta ad 03/12 08:52] Bill · Apna ghar: Haan | 04/12: papa"), "next 04/12: papa");
    eq("review: groups (two at once, word start only)", [reasonGroups("rate kam chaiye 10 kw dcr", ""), reasonGroups("", "separate meeting"), reasonGroups("not intrested", ""), reasonGroups("call me monday", "")], [["Rate / price", "Product"], ["Saaf nahi"], ["Saaf nahi"], ["Sochne ka time"]]);
    eq("review: group counts only on hui par close nahi", t.groups.filter((g) => g.n).map((g) => [g.group, g.n, g.pct]), [["Rate / price", 1, 25], ["Decision maker", 1, 25], ["Doosri company", 1, 25], ["Product", 1, 25], ["Saaf nahi", 1, 25]]);
    eq("review: list sorted by quote", notClosedList(t.rows).map((r) => r.customer), ["D", "C", "E", "H"]);
    eq("review: red flags", t.flags.map((f) => [f.key, f.n]), [["blank", 1], ["noBy", 4], ["noText", 2], ["noFollowUp", 2]]);
    eq("review: every count = its list", [tlFilter(t.rows, "src:Cold calling:held", T0).length, tlFilter(t.rows, "group:Saaf nahi", T0).map((r) => r.customer)], [3, ["E"]]);
    eq("review: field person", t.people.map((p) => [p.name, p.held, p.order, p.unclear]), [["Rakesh", 1, 0, 0], ["Tushar", 2, 1, 0], ["(khaali)", 3, 1, 1]]);
    eq("review: telecaller column Q", [tlFilter(t.rows, "tc:Priyanshi:all", T0).length, tlFilter(t.rows, "tc:Priyanshi:decision", T0).map((r) => r.customer)], [5, ["D"]]);
    eq("review: ranges", reviewRanges(T0), { today: { from: T0, to: T0 }, yesterday: { from: "2026-12-18", to: "2026-12-18" }, week: { from: "2026-12-14", to: T0 }, month: { from: "2026-12-01", to: T0 } });
    eq("review: ad arrival from remarks", [adArrival("[AD Meta ad 19/12 15:56] Bill", T0), adArrival("[AD Google ad 28/12 10:00]", "2027-01-02"), adArrival("no", T0)], [{ date: T0, time: "15:56" }, { date: "2026-12-28", time: "10:00" }, null]);

    const ch = ["Call Date", "Lead ID", "Customer Name", "Mobile", "Area / Pincode", "Type", "Load (kW)", "Monthly Bill (Rs)", "Attempt No.", "Call Outcome", "Lead Status", "Next Follow-up Date", "Visit / Meeting Date", "Visit Time", "Visit By", "Visit Result", "Remarks", "Follow-up Done", "Aaj ki list (Assigned Date)", "WhatsApp OK?", "Q1: Ghar", "Q2: Decision", "Q3: Kab", "Q4: Chhat", "Q5: Meeting confirm"];
    const cr = (o: Record<string, string>) => ch.map((h) => o[h] ?? "");
    const cRows = [["Priyanshi: Daily Call Log"], [""], ["Today"], ["Target"], ["Rule"], ch,
      cr({ "Call Date": "19/12/2026", "Lead ID": "META-077", Mobile: "9000000001", "Attempt No.": "1", "Call Outcome": "Connected", "Lead Status": "Meeting fixed", Remarks: "[AD Meta ad 19/12 15:56] Bill", "Q1: Ghar": "Apni", "Q2: Decision": "Haan", "Q3: Kab": "Is mahine", "Q4: Chhat": "Haan", "Q5: Meeting confirm": "Haan" }),
      cr({ "Call Date": "18/12/2026", "Lead ID": "JGP-1", Mobile: "9000000002", "Attempt No.": "1", "Call Outcome": "Connected", "Lead Status": "Meeting fixed", "Q1: Ghar": "Apni" }),
      cr({ "Call Date": "18/12/2026", "Lead ID": "WEB-30", Mobile: "9000000003", "Attempt No.": "1", "Call Outcome": "Not answered", Remarks: "[AD Google ad 16/12 10:00]" }),
      cr({ "Call Date": "18/12/2026", "Lead ID": "META-070", Mobile: "9000000004", "Attempt No.": "3", "Call Outcome": "Connected", "Lead Status": "Warm", Remarks: "[AD Meta ad 15/12 09:00]", "Next Follow-up Date": "17/12/2026", "Follow-up Done": "FALSE" }),
      cr({ "Lead ID": "META-078", Mobile: "9000000005", Remarks: "[AD Meta ad 19/12 16:10]", "Aaj ki list (Assigned Date)": "19/12/2026" }),
      cr({ "Call Date": "10/11/2026", "Lead ID": "JGP-2", Mobile: "9000000006", "Call Outcome": "Connected", "Lead Status": "Meeting fixed" }), // before range
    ];
    const calls = parseCalling(cRows, T0);
    const tc = tcReview("Priyanshi", calls, fv, R, T0, { dials: 120, connected: 60, meetings: 5 });
    eq("tc: calls / connected / meetings / per 100", [tc.dials, tc.connected, tc.meetings, tc.per100], [4, 3, 2, 50]);
    eq("tc: target = per day × working days (1–19 Dec, 2 Sundays)", [tc.days, tc.target], [17, { dials: 2040, meetings: 85 }]);
    eq("tc: meeting sources", tc.sources.filter((s) => s.n).map((s) => [s.source, s.n, s.pct]), [["Meta", 1, 50], ["Cold calling", 1, 50]]);
    eq("tc: Q1–Q5 filled", tc.qFilled.map((q) => q.filled), [2, 1, 1, 1, 1]);
    eq("tc: quality from Field Visits column Q", tc.quality, { fix: 5, held: 3, heldPct: 60, noShow: 1, noShowPct: 20, order: 1, orderPct: 20, decision: 1 });
    eq("tc: ad speed (days; re-call has its own bucket)", tc.speed.map((s) => [s.key, s.n]), [["sameDay", 1], ["nextDay", 0], ["later", 1], ["recalled", 1], ["noCall", 1]]);
    eq("tc: speedOf", speedOf(calls[2]), "later");
    eq("tc: latki hui", [tc.adNoCall, tc.fuLate, tcFilter(calls, "adNoCall", R, T0).map((r) => r.leadId)], [1, 1, ["META-078"]]);
  }
  console.log(fail ? `RESULT: FAIL (${fail})` : "RESULT: PASS");
  process.exit(fail ? 1 : 0);
})();
