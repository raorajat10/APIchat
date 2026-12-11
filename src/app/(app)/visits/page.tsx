"use client";
import { Badge, Button, Card, Page, api, inputCls, phone, useLoad } from "@/components/ui";

type Visit = { id: number; area: string; visit_date: string; slot: string; status: string; sheet_synced: boolean; sheet_error: string; assigned_to: number | null; wa_id: string; name: string; profile_name: string };
const STATUSES = ["booked", "confirmed", "done", "cancelled", "no-show"];

export default function Visits() {
  const { data, reload } = useLoad<{ visits: Visit[] }>("/api/visits", 15000);
  const { data: me } = useLoad<{ team: { id: number; name: string }[]; sheets: boolean; user: { role: string } }>("/api/me");
  // Manager can change only the status; the owner is for agents and admin.
  const ro = !me || me.user.role === "manager";
  const canCsv = me?.user.role === "admin" || me?.user.role === "manager";
  async function patch(body: Record<string, unknown>) {
    await api("/api/visits", { method: "PATCH", body }).catch(() => null);
    reload();
  }
  return (
    <Page title="Site visits" sub={me && !me.sheets ? "Google Sheet abhi connect nahi hai; visits yahan database mein save ho rahi hain." : "Har booking Google Sheet mein bhi jaati hai."} actions={canCsv ? <a className="rounded-lg border border-line bg-white px-3 py-2 text-sm font-medium hover:bg-canvas" href="/api/export?type=visits">Excel (CSV) download</a> : null}>
      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-line text-left text-xs text-mute">{["Din", "Samay", "Customer", "Mobile", "Area", "Engineer / owner", "Status", "Sheet"].map((h) => <th key={h} className="px-3 py-2.5 font-medium">{h}</th>)}</tr></thead>
          <tbody>
            {(data?.visits ?? []).map((v) => (
              <tr key={v.id} className="border-b border-line/60 last:border-0">
                <td className="whitespace-nowrap px-3 py-2 font-medium">{new Date(v.visit_date + "T00:00:00").toLocaleDateString("en-IN", { weekday: "short", day: "2-digit", month: "short" })}</td>
                <td className="whitespace-nowrap px-3 py-2">{v.slot}</td>
                <td className="px-3 py-2">{v.name || v.profile_name || "-"}</td>
                <td className="whitespace-nowrap px-3 py-2 tabular-nums"><a className="text-brand" href={`tel:+${v.wa_id}`}>{phone(v.wa_id)}</a></td>
                <td className="px-3 py-2">{v.area}</td>
                <td className="px-3 py-2"><select disabled={ro} className={inputCls + " min-w-32 py-1"} value={v.assigned_to ?? ""} onChange={(e) => patch({ id: v.id, assigned_to: e.target.value || null })}><option value="">Koi nahi</option>{(me?.team ?? []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></td>
                <td className="px-3 py-2"><select disabled={!me} className={inputCls + " min-w-28 py-1"} value={v.status} onChange={(e) => patch({ id: v.id, status: e.target.value })}>{STATUSES.map((s) => <option key={s}>{s}</option>)}</select></td>
                <td className="px-3 py-2">{v.sheet_synced ? <Badge tone="bg-emerald-100 text-emerald-700">Synced</Badge> : me?.sheets ? <Button kind="ghost" onClick={() => patch({ id: v.id, resync: true })}>Retry</Button> : <Badge>Off</Badge>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {data && !data.visits.length ? <p className="p-8 text-center text-sm text-mute">Abhi koi visit book nahi hui.</p> : null}
      </Card>
    </Page>
  );
}
