import { JWT } from "google-auth-library";

// Appends a booked visit to the team's Google Sheet using a service account.
// Needs GOOGLE_SERVICE_ACCOUNT_EMAIL, GOOGLE_PRIVATE_KEY and VISITS_SHEET_ID.
// The sheet must be shared (Editor) with the service account email.

export function sheetsConfigured(): boolean {
  return !!(process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL && process.env.GOOGLE_PRIVATE_KEY && process.env.VISITS_SHEET_ID);
}

export async function appendVisitRow(values: (string | number)[]): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!sheetsConfigured()) return { ok: false, error: "Google Sheet not configured" };
  try {
    const client = new JWT({
      email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
      key: (process.env.GOOGLE_PRIVATE_KEY || "").replace(/\\n/g, "\n"),
      scopes: ["https://www.googleapis.com/auth/spreadsheets"],
    });
    const tab = process.env.VISITS_SHEET_TAB || "Visits";
    const url =
      "https://sheets.googleapis.com/v4/spreadsheets/" +
      encodeURIComponent(process.env.VISITS_SHEET_ID as string) +
      "/values/" +
      encodeURIComponent(tab + "!A1") +
      ":append?valueInputOption=RAW&insertDataOption=INSERT_ROWS";
    await client.request({ url, method: "POST", data: { values: [values] }, timeout: 15000 });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err instanceof Error ? err.message : String(err)).slice(0, 300) };
  }
}
