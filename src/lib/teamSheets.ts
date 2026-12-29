// The telecallers' Google Sheets, one list for the whole app: the Director
// dashboard (director.ts) and the daily auto campaign (autoCampaign.ts) both
// start from it, so a new telecaller added here shows up in both.
// Each sheet must be shared (Viewer) with the service account email.
export type TeamSheet = { name: string; id: string };

export const TELECALLER_SHEETS: TeamSheet[] = [
  { name: "Charu", id: "1HeD2mvSYxIiZ7VIlatdW3WXsQ9ocE6VPTvMRPlgPw3Q" },
  { name: "Bhoomika", id: "1fKwN6PGz5EqTTovlZPqpAfveKLhOU6ye8JzkFcMIdCw" },
  { name: "Priyanshi", id: "1TGyMHqCqy7gLVJ827Fc20N71Q-Q1NABgu49fxTO0rRE" },
];

// Its tab "Website Leads" gets every Meta form lead with the lead-form check in
// "Message" ("Quality: Achhi / Kamzor", "Bill kam"): the source of "Kaam ki leads" on /director.
export const QUALITY_SHEET = TELECALLER_SHEETS[2].id; // Priyanshi

// "Sarvatra – Website Leads": Google ad / website leads (tab "Website Leads")
// and the daily ad spend (tab "Ad Spend"). Editable on /director (adsSheet).
export const WEBSITE_LEADS_SHEET = "1ZzkNNjaJFCyTfIz51QLH2rOuEs0lZWecyX1IZ503VGs";

// Leads synced from that sheet carry this as their telecaller.
export const WEBSITE_SHEET_NAME = "Website Leads";

// A read error in plain words: a sheet not shared with the service account is
// the usual cause, so say exactly what to do.
export function sheetErrorHint(what: string, err: string): string {
  if (/403|permission|not have|caller does not/i.test(err)) return `${what}: sheet service account (${process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || "service account"}) ke saath Viewer share nahi hai. Sheet kholkar Share karein.`;
  if (/404|not found/i.test(err)) return `${what}: sheet nahi mili (link galat hai ya sheet delete ho gayi).`;
  return `${what}: ${err}`;
}
