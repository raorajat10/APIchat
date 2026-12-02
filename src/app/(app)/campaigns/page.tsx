"use client";
import { useEffect, useState } from "react";
import { Badge, Button, Card, Field, Modal, Page, api, inputCls, useLoad } from "@/components/ui";

type Campaign = { id: number; name: string; template_name: string; status: string; created_at: string; total: number; sent: number; delivered: number; read: number; failed: number; skipped: number; replied: number };
const TONE: Record<string, string> = { running: "bg-emerald-100 text-emerald-700", draft: "bg-slate-100 text-slate-700", paused: "bg-amber-100 text-amber-800", done: "bg-blue-100 text-blue-700" };

export default function Campaigns() {
  const { data, reload } = useLoad<{ campaigns: Campaign[] }>("/api/campaigns", 8000);
  const [show, setShow] = useState(false);
  const [note, setNote] = useState("");
  async function act(id: number, action: string) {
    if (action === "start" && !confirm("Campaign shuru karein? Message asli customers ko jayenge.")) return;
    try {
      await api(`/api/campaigns/${id}/start`, { body: { action } });
      reload();
    } catch (e) {
      setNote(e instanceof Error ? e.message : String(e));
    }
  }
  async function tick() {
    try {
      const r = await api<{ sent: number; failed: number; skipped: number; note?: string }>("/api/cron/campaigns");
      setNote(r.note ? `Abhi nahi bheja: ${r.note}` : `${r.sent} bheje, ${r.failed} fail, ${r.skipped} skip.`);
      reload();
    } catch (e) {
      setNote(e instanceof Error ? e.message : String(e));
    }
  }
  return (
    <Page title="Campaigns" sub="Approved template sirf opt-in leads ko. Raat 9 se subah 9 tak koi message nahi jata." actions={<><span className="text-xs text-mute">{note}</span><a className="rounded-lg border border-line bg-white px-3 py-2 text-sm font-medium hover:bg-canvas" href="/api/export?type=campaigns">Report (CSV)</a><Button kind="ghost" onClick={tick}>Agla batch bhejein</Button><Button onClick={() => setShow(true)}>+ Naya campaign</Button></>}>
      <div className="space-y-3">
        {(data?.campaigns ?? []).map((c) => (
          <Card key={c.id} className="p-4">
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-0 flex-1"><div className="font-semibold">{c.name}</div><div className="text-xs text-mute">Template: {c.template_name}</div></div>
              <Badge tone={TONE[c.status]}>{c.status}</Badge>
              {["draft", "paused"].includes(c.status) ? <Button onClick={() => act(c.id, "start")}>Start</Button> : null}
              {c.status === "running" ? <Button kind="ghost" onClick={() => act(c.id, "pause")}>Pause</Button> : null}
              {["draft", "paused", "running"].includes(c.status) ? <Button kind="danger" onClick={() => act(c.id, "cancel")}>Cancel</Button> : null}
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2 text-center sm:grid-cols-7">
              {([["Total", c.total], ["Sent", c.sent], ["Delivered", c.delivered], ["Read", c.read], ["Replied", c.replied], ["Failed", c.failed], ["Skipped", c.skipped]] as [string, number][]).map(([k, v]) => (
                <div key={k} className="rounded-lg bg-canvas px-2 py-2"><div className="text-lg font-semibold tabular-nums">{v}</div><div className="text-[11px] text-mute">{k}</div></div>
              ))}
            </div>
          </Card>
        ))}
        {data && !data.campaigns.length ? <Card className="p-8 text-center text-sm text-mute">Abhi koi campaign nahi hai.</Card> : null}
      </div>
      {show ? <NewCampaign onClose={() => setShow(false)} onDone={reload} /> : null}
    </Page>
  );
}

function NewCampaign({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { data: me } = useLoad<{ stages: string[] }>("/api/me");
  const [f, setF] = useState({ name: "", template_name: "", template_language: "hi", header_image_url: "", area: "" });
  const [stages, setStages] = useState<string[]>(["Qualified"]);
  const [eligible, setEligible] = useState<number | null>(null);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    api<{ eligible: number }>(`/api/campaigns?preview=1&stages=${encodeURIComponent(stages.join(","))}`).then((r) => setEligible(r.eligible)).catch(() => setEligible(null));
  }, [stages]);
  async function save() {
    try {
      const r = await api<{ recipients: number }>("/api/campaigns", { body: { ...f, stages } });
      setMsg(`Campaign ban gaya, ${r.recipients} leads judi. Ab list mein "Start" dabayein.`);
      onDone();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    }
  }
  const up = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal title="Naya campaign" onClose={onClose}>
      <div className="space-y-3">
        <Field label="Campaign ka naam"><input className={inputCls} value={f.name} onChange={up("name")} placeholder="Zero investment, Dec week 1" /></Field>
        <Field label="Template ka naam (Meta par approved)" hint="Bilkul wahi naam jo WhatsApp Manager mein hai."><input className={inputCls} value={f.template_name} onChange={up("template_name")} placeholder="sarvatra_zero_investment" /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Language code"><input className={inputCls} value={f.template_language} onChange={up("template_language")} /></Field>
          <Field label="Sirf is area ko (optional)"><input className={inputCls} value={f.area} onChange={up("area")} /></Field>
        </div>
        <Field label="Header image ka link (agar template mein image hai)" hint="https:// wala public link."><input className={inputCls} value={f.header_image_url} onChange={up("header_image_url")} /></Field>
        <Field label="Kin leads ko bhejna hai (stage)">
          <div className="flex flex-wrap gap-1.5">
            {(me?.stages ?? []).filter((s) => !["Opted out", "Wrong number"].includes(s)).map((s) => (
              <button key={s} type="button" onClick={() => setStages(stages.includes(s) ? stages.filter((x) => x !== s) : [...stages, s])} className={`rounded-full border px-2.5 py-1 text-xs ${stages.includes(s) ? "border-brand bg-brand-soft font-medium text-brand" : "border-line text-mute"}`}>{s}</button>
            ))}
          </div>
        </Field>
        <p className="rounded-lg bg-canvas px-3 py-2 text-sm">Eligible leads (opt-in, pause nahi): <b>{eligible ?? "…"}</b></p>
        <div className="flex items-center gap-3"><Button onClick={save}>Campaign banayein</Button><span className="text-sm text-mute">{msg}</span></div>
      </div>
    </Modal>
  );
}
