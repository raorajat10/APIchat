"use client";
import { useState } from "react";
import { Badge, Button, Card, Field, Modal, Page, api, inputCls, phone, useLoad, when } from "@/components/ui";

type Lead = { id: number; wa_id: string; name: string; profile_name: string; area: string; source: string; stage: string; opt_in: boolean; brochure_sent_at: string | null; no_whatsapp_at: string | null; last_message_at: string | null; assigned_name: string | null };
type Me = { stages: string[]; user: { role: string } };

export default function Leads() {
  const [stage, setStage] = useState("");
  const [optin, setOptin] = useState("");
  const [search, setSearch] = useState("");
  const [show, setShow] = useState(false);
  const [dialer, setDialer] = useState(false);
  const { data: me } = useLoad<Me>("/api/me");
  const role = me?.user.role;
  const { data, reload } = useLoad<{ leads: Lead[]; total: number }>(`/api/leads?stage=${encodeURIComponent(stage)}&optin=${optin}&q=${encodeURIComponent(search)}`);
  return (
    <Page title="Leads" sub={data ? `${data.leads.length} dikh rahi hain, total ${data.total}` : ""} actions={<>{role === "admin" || role === "manager" ? <a className="rounded-lg border border-line bg-white px-3 py-2 text-sm font-medium hover:bg-canvas" href="/api/export?type=leads">Excel (CSV) download</a> : null}{role === "admin" ? <Button kind="ghost" onClick={() => setDialer(true)}>Purani lead dialer mein</Button> : null}{role === "admin" ? <Button onClick={() => setShow(true)}>+ Leads import karein</Button> : null}</>}>
      <div className="mb-3 flex flex-wrap gap-2">
        <input className={inputCls + " max-w-xs"} placeholder="Naam, number ya area" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className={inputCls + " max-w-44"} value={stage} onChange={(e) => setStage(e.target.value)}><option value="">Sab stage</option>{(me?.stages ?? []).map((s) => <option key={s}>{s}</option>)}</select>
        <select className={inputCls + " max-w-44"} value={optin} onChange={(e) => setOptin(e.target.value)}><option value="">Opt-in: sab</option><option value="yes">Opt-in hai</option><option value="no">Opt-in nahi</option></select>
      </div>
      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-line text-left text-xs text-mute">{["Naam", "Mobile", "Area", "Stage", "Opt-in", "Brochure", "Source", "Assigned", "Last message"].map((h) => <th key={h} className="px-3 py-2.5 font-medium">{h}</th>)}</tr></thead>
          <tbody>
            {(data?.leads ?? []).map((l) => (
              <tr key={l.id} className="border-b border-line/60 last:border-0">
                <td className="px-3 py-2 font-medium">{l.name || l.profile_name || "-"}</td>
                <td className="whitespace-nowrap px-3 py-2 tabular-nums">{phone(l.wa_id)}</td>
                <td className="px-3 py-2">{l.area || "-"}</td>
                <td className="whitespace-nowrap px-3 py-2"><Badge>{l.stage}</Badge>{l.no_whatsapp_at && <span title="Is number par WhatsApp message 2 baar deliver nahi hua (131026). Auto campaign 60 din tak nahi bhejega."> <Badge tone="bg-red-100 text-red-700">WhatsApp nahi</Badge></span>}</td>
                <td className="px-3 py-2">{l.opt_in ? <Badge tone="bg-emerald-100 text-emerald-700">Haan</Badge> : <Badge>Nahi</Badge>}</td>
                <td className="whitespace-nowrap px-3 py-2">{l.brochure_sent_at ? <Badge tone="bg-sky-100 text-sky-700">Haan · {new Date(l.brochure_sent_at).toLocaleDateString("en-IN", { day: "2-digit", month: "short", timeZone: "Asia/Kolkata" })}</Badge> : <span className="text-mute">Nahi</span>}</td>
                <td className="px-3 py-2 text-mute">{l.source || "-"}</td>
                <td className="px-3 py-2">{l.assigned_name || "-"}</td>
                <td className="px-3 py-2 text-mute">{when(l.last_message_at) || "-"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {data && !data.leads.length ? <p className="p-8 text-center text-sm text-mute">Koi lead nahi mili. Upar se import karein.</p> : null}
      </Card>
      {show ? <ImportModal onClose={() => setShow(false)} onDone={reload} /> : null}
      {dialer ? <DialerModal onClose={() => setDialer(false)} /> : null}
    </Page>
  );
}

type Old = { configured: boolean; total: number; leads: { id: number; mobile: string; name: string; stage: string; event: string; text: string }[] };
const EVENT: Record<string, string> = { hot: "Call chahiye", visit: "Site visit", info: "Jaankari", text: "Message likha" };

// WhatsApp leads since 9 Dec that never reached the dialer: list first, send only on the button.
function DialerModal({ onClose }: { onClose: () => void }) {
  const [list, setList] = useState<Old | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  async function run(send: boolean) {
    setBusy(true);
    setMsg("");
    try {
      if (send) {
        const r = await api<{ sent: number; failed: number; left: number; error: string }>("/api/admin/dialer-backfill", { body: { send: true } });
        setMsg(`${r.sent} bheji, ${r.failed} fail, ${r.left} baaki.${r.error ? " Error: " + r.error : r.left ? " Baaki ke liye dobara dabayein." : ""}`);
      }
      setList(await api<Old>("/api/admin/dialer-backfill", { body: { send: false } }));
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  }
  return (
    <Modal title="Purani WhatsApp lead dialer mein" onClose={onClose}>
      <div className="space-y-3 text-sm">
        <p className="text-mute">9 Dec se jin customers ne WhatsApp par interest dikhaya aur jo Priyanshi ke dialer tak nahi pahunche. Pehle list dekhein; list dekhne se kuch nahi jata.</p>
        <Button kind="ghost" onClick={() => run(false)} disabled={busy}>{busy ? "Ruko..." : "List dekhein"}</Button>
        {list ? (
          <>
            <p><b>{list.total}</b> lead jayengi.{list.configured ? "" : " Dialer abhi juda nahi hai (Vercel mein DIALER_URL aur WA_LEAD_SECRET daalein)."}</p>
            <div className="max-h-72 space-y-1 overflow-auto">
              {list.leads.map((l) => <div key={l.id} className="rounded bg-canvas px-2 py-1"><b>{l.name || "-"}</b> · {phone(l.mobile)} · {l.stage} · {EVENT[l.event]}{l.text ? <span className="text-mute">: {l.text.slice(0, 100)}</span> : null}</div>)}
            </div>
            <Button onClick={() => run(true)} disabled={busy || !list.configured || !list.total}>{list.total} lead dialer mein bhejein</Button>
          </>
        ) : null}
        <p>{msg}</p>
      </div>
    </Modal>
  );
}

function ImportModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [raw, setRaw] = useState("");
  const [optIn, setOptIn] = useState(false);
  const [source, setSource] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const rows = raw.split(/\r?\n/).map((l) => l.split(/\t|,/).map((x) => x.trim())).filter((r) => r[0] && /\d{10}/.test(r[0].replace(/\D/g, "")));
  async function go() {
    setBusy(true);
    setMsg("");
    try {
      const r = await api<{ added: number; updated: number; skipped: string[] }>("/api/leads", { body: { leads: rows.map((r) => ({ mobile: r[0], name: r[1] ?? "", area: r[2] ?? "", source, opt_in: optIn })) } });
      setMsg(`${r.added} nayi, ${r.updated} update, ${r.skipped.length} chhoot gayi.`);
      onDone();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  }
  return (
    <Modal title="Leads import karein" onClose={onClose}>
      <div className="space-y-3">
        <Field label="Sheet se copy karke yahan paste karein" hint="Har line mein: Mobile, Naam, Area (comma ya tab se alag). Sirf qualified leads daalein.">
          <textarea className={inputCls + " h-40 font-mono text-xs"} value={raw} onChange={(e) => setRaw(e.target.value)} placeholder={"9828184131, Ramesh Sharma, Jagatpura"} />
        </Field>
        <Field label="Source"><input className={inputCls} value={source} onChange={(e) => setSource(e.target.value)} placeholder="Jaise: Meta ads Dec, Telecalling" /></Field>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={optIn} onChange={(e) => setOptIn(e.target.checked)} /><span>In sab customers ne WhatsApp par message lene ki haan ki hai (opt-in). Sirf record ke liye; campaign bina opt-in ke bhi jaata hai.</span></label>
        <div className="flex items-center gap-3"><Button onClick={go} disabled={busy || !rows.length}>{rows.length} leads import karein</Button><span className="text-sm text-mute">{msg}</span></div>
      </div>
    </Modal>
  );
}
