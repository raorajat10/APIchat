import { q } from "@/db";
import { currentUser } from "@/lib/auth";

const QUERIES: Record<string, string> = {
  leads: `SELECT c.name AS "Name", '+' || c.wa_id AS "Mobile", c.area AS "Area", c.segment AS "Segment", c.stage AS "Stage",
            CASE WHEN c.opt_in THEN 'Yes' ELSE 'No' END AS "Opt-in",
            CASE WHEN c.brochure_sent_at IS NULL THEN 'No' ELSE 'Yes ' || to_char(c.brochure_sent_at AT TIME ZONE 'Asia/Kolkata', 'DD/MM/YYYY') END AS "Brochure", c.source AS "Source", COALESCE(u.name, '') AS "Assigned to",
            to_char(c.last_message_at AT TIME ZONE 'Asia/Kolkata', 'DD/MM/YYYY HH24:MI') AS "Last message", c.notes AS "Notes",
            to_char(c.created_at AT TIME ZONE 'Asia/Kolkata', 'DD/MM/YYYY') AS "Added on"
          FROM contacts c LEFT JOIN users u ON u.id = c.assigned_to ORDER BY c.id`,
  visits: `SELECT to_char(v.visit_date, 'DD/MM/YYYY') AS "Visit date", v.slot AS "Slot", COALESCE(NULLIF(c.name, ''), c.profile_name) AS "Customer",
            '+' || c.wa_id AS "Mobile", v.area AS "Area", v.status AS "Status", COALESCE(u.name, '') AS "Owner", v.notes AS "Notes",
            to_char(v.created_at AT TIME ZONE 'Asia/Kolkata', 'DD/MM/YYYY HH24:MI') AS "Booked at"
          FROM visits v JOIN contacts c ON c.id = v.contact_id LEFT JOIN users u ON u.id = v.assigned_to ORDER BY v.visit_date DESC, v.id DESC`,
  campaigns: `SELECT ca.name AS "Campaign", ca.template_name AS "Template", COALESCE(NULLIF(c.name, ''), c.profile_name) AS "Customer", '+' || c.wa_id AS "Mobile",
            r.status AS "Status", r.error AS "Error", to_char(r.sent_at AT TIME ZONE 'Asia/Kolkata', 'DD/MM/YYYY HH24:MI') AS "Sent at",
            CASE WHEN EXISTS (SELECT 1 FROM messages m WHERE m.contact_id = c.id AND m.direction = 'in' AND m.created_at > r.sent_at) THEN 'Yes' ELSE 'No' END AS "Replied",
            COALESCE(r.rcs_status, '') AS "RCS status", COALESCE(r.rcs_error, '') AS "RCS error", COALESCE(r.rcs_group, '') AS "RCS group",
            COALESCE(to_char(r.rcs_sent_at AT TIME ZONE 'Asia/Kolkata', 'DD/MM/YYYY HH24:MI'), '') AS "RCS sent at"
          FROM campaign_recipients r JOIN campaigns ca ON ca.id = r.campaign_id JOIN contacts c ON c.id = r.contact_id ORDER BY ca.id DESC, r.id`,
};

function cell(v: unknown): string {
  let s = v == null ? "" : String(v);
  // Stop spreadsheet apps from running a cell that starts like a formula.
  if (/^[=+\-@\t\r]/.test(s) && !/^\+\d+$/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return new Response("Login zaroori hai.", { status: 401 });
  const type = new URL(req.url).searchParams.get("type") || "";
  // Agents: no export. Manager: only leads and visits. Admin: all.
  if (user.role === "agent" || (user.role === "manager" && type === "campaigns")) return new Response("Aapko iski permission nahi hai.", { status: 403 });
  const sql = QUERIES[type];
  if (!sql) return new Response("Unknown export", { status: 400 });
  const rows = await q<Record<string, unknown>>(sql);
  const head = rows.length ? Object.keys(rows[0]) : ["No data"];
  const csv = "﻿" + [head.map(cell).join(","), ...rows.map((r) => head.map((h) => cell(r[h])).join(","))].join("\r\n");
  const day = new Date(Date.now() + 19800000).toISOString().slice(0, 10);
  return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="sarvatra-${type}-${day}.csv"` } });
}
