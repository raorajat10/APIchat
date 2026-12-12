import { JWT } from "google-auth-library";

// Appends a booked visit to the team's Google Sheet using a service account.
// Needs GOOGLE_SERVICE_ACCOUNT_EMAIL, GOOGLE_PRIVATE_KEY and VISITS_SHEET_ID.
// The sheet must be shared (Editor) with the service account email.

// The key as pasted from the JSON file: surrounding quotes and literal "\\n" are fine.
function privateKey(): string {
  return (process.env.GOOGLE_PRIVATE_KEY || "").trim().replace(/^"|"$/g, "").replace(/\\n/g, "\n");
}

export function sheetsConfigured(): boolean {
  return !!(process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL && process.env.GOOGLE_PRIVATE_KEY && process.env.VISITS_SHEET_ID);
}

export async function appendVisitRow(values: (string | number)[]): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!sheetsConfigured()) return { ok: false, error: "Google Sheet not configured" };
  try {
    const client = new JWT({
      email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
      key: privateKey(),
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

// Reading the telecallers' sheets needs only the service account (no
// VISITS_SHEET_ID). Each sheet must be shared (Viewer) with its email.
export function sheetReaderConfigured(): boolean {
  return !!(process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL && process.env.GOOGLE_PRIVATE_KEY);
}

// Several tabs of one spreadsheet in one call. A tab that does not exist
// comes back as an empty list instead of failing the whole read.
export async function readTabs(spreadsheetId: string, tabs: string[]): Promise<{ ok: true; tabs: Record<string, string[][]> } | { ok: false; error: string }> {
  if (!sheetReaderConfigured()) return { ok: false, error: "Google service account set nahi hai (GOOGLE_SERVICE_ACCOUNT_EMAIL, GOOGLE_PRIVATE_KEY)." };
  const client = new JWT({
    email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
    key: privateKey(),
    scopes: ["https://www.googleapis.com/auth/spreadsheets.readonly"],
  });
  const base = "https://sheets.googleapis.com/v4/spreadsheets/" + encodeURIComponent(spreadsheetId);
  try {
    const meta = await client.request<{ sheets?: { properties?: { title?: string } }[] }>({ url: base + "?fields=sheets.properties.title", timeout: 15000 });
    const have = new Set((meta.data.sheets ?? []).map((s) => s.properties?.title ?? ""));
    const want = tabs.filter((t) => have.has(t));
    const out: Record<string, string[][]> = Object.fromEntries(tabs.map((t) => [t, []]));
    if (!want.length) return { ok: true, tabs: out };
    const qs = want.map((t) => "ranges=" + encodeURIComponent(`'${t.replace(/'/g, "''")}'!A1:AF`)).join("&");
    const res = await client.request<{ valueRanges?: { values?: string[][] }[] }>({ url: `${base}/values:batchGet?${qs}&valueRenderOption=FORMATTED_VALUE`, timeout: 30000 });
    (res.data.valueRanges ?? []).forEach((vr, i) => (out[want[i]] = (vr.values ?? []).map((r) => r.map((c) => String(c ?? "")))));
    return { ok: true, tabs: out };
  } catch (err) {
    return { ok: false, error: (err instanceof Error ? err.message : String(err)).slice(0, 300) };
  }
}

// Last change time of a Drive file (a Google Sheet), for caching: a sheet whose
// modifiedTime has not moved does not need to be read again. Needs the file to
// be shared with the service account (Viewer is enough). null = unknown.
export async function sheetModifiedTime(fileId: string): Promise<string | null> {
  if (!sheetReaderConfigured()) return null;
  try {
    const client = new JWT({
      email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
      key: privateKey(),
      scopes: ["https://www.googleapis.com/auth/drive.metadata.readonly"],
    });
    const res = await client.request<{ modifiedTime?: string }>({
      url: "https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fileId) + "?fields=modifiedTime&supportsAllDrives=true",
      timeout: 10000,
    });
    return res.data.modifiedTime ?? null;
  } catch {
    return null;
  }
}
