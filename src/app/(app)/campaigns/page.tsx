"use client";
import { useEffect, useState } from "react";
import { Badge, Button, Card, Field, Modal, Page, api, inputCls, useLoad } from "@/components/ui";

type Campaign = { id: number; name: string; template_name: string; header_image_url: string; body_params: string[]; status: string; created_at: string; total: number; sent: number; delivered: number; read: number; failed: number; skipped: number; replied: number; rcs: boolean; rcs_report: RcsReport | null };
type RcsReport = { rcs_sent: number; rcs_delivered: number; rcs_clicked: number; rcs_failed: number; rcs_skipped: number; rcs_sent_a: number; rcs_clicked_a: number; rcs_sent_b: number; rcs_clicked_b: number };
type Template = { name: string; language: string; status: string; category: string; body: string; bodyParams: number; headerFormat: string; buttons: string[] };
const TONE: Record<string, string> = { running: "bg-emerald-100 text-emerald-700", draft: "bg-slate-100 text-slate-700", paused: "bg-amber-100 text-amber-800", done: "bg-blue-100 text-blue-700" };

export default function Campaigns() {
  const { data, reload } = useLoad<{ campaigns: Campaign[] }>("/api/campaigns", 8000);
  const [show, setShow] = useState(false);
  const [note, setNote] = useState("");
  const [edit, setEdit] = useState<Campaign | null>(null);
  async function act(id: number, action: string) {
    if (action === "start" && !confirm("Campaign shuru karein? Message asli customers ko jayenge.")) return;
    if (action === "cancel" && !confirm("Campaign cancel karein? Jo leads abhi baaki hain unhe message nahi jayega, aur yeh dobara shuru nahi hoga.")) return;
    try {
      await api(`/api/campaigns/${id}/start`, { body: { action } });
      reload();
    } catch (e) {
      setNote(e instanceof Error ? e.message : String(e));
    }
  }
  async function remove(c: Campaign) {
    const sent = c.sent + c.failed > 0;
    if (!confirm(`"${c.name}" delete karein?${sent ? " Iski report bhi hat jayegi. Bheje gaye message chats mein rahenge, aur hafte ki limit mein gine jaate rahenge." : ""}`)) return;
    try {
      await api(`/api/campaigns/${c.id}`, { method: "DELETE" });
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
    <Page title="Campaigns" sub="Approved template sabhi leads ko (STOP aur Wrong number chhod kar). Raat 9 se subah 9 tak koi message nahi jata." actions={<><span className="text-xs text-mute">{note}</span><a className="rounded-lg border border-line bg-white px-3 py-2 text-sm font-medium hover:bg-canvas" href="/api/export?type=campaigns">Report (CSV)</a><Button kind="ghost" onClick={tick}>Agla batch bhejein</Button><Button onClick={() => setShow(true)}>+ Naya campaign</Button></>}>
      <div className="space-y-3">
        {(data?.campaigns ?? []).map((c) => (
          <Card key={c.id} className="p-4">
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-0 flex-1"><div className="font-semibold">{c.name}</div><div className="text-xs text-mute">Template: {c.template_name}</div></div>
              <Badge tone={TONE[c.status]}>{c.status}</Badge>
              {["draft", "paused"].includes(c.status) ? <Button onClick={() => act(c.id, "start")}>Start</Button> : null}
              {c.status === "running" ? <Button kind="ghost" onClick={() => act(c.id, "pause")}>Pause</Button> : null}
              {["draft", "paused"].includes(c.status) ? <Button kind="ghost" onClick={() => setEdit(c)}>Edit</Button> : null}
              {["draft", "paused", "running"].includes(c.status) ? <Button kind="danger" onClick={() => act(c.id, "cancel")}>Cancel</Button> : null}
              {c.status !== "running" ? <Button kind="danger" onClick={() => remove(c)}>Delete</Button> : null}
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2 text-center sm:grid-cols-7">
              {([["Total", c.total], ["Sent", c.sent], ["Delivered", c.delivered], ["Read", c.read], ["Replied", c.replied], ["Failed", c.failed], ["Skipped", c.skipped]] as [string, number][]).map(([k, v]) => (
                <div key={k} className="rounded-lg bg-canvas px-2 py-2"><div className="text-lg font-semibold tabular-nums">{v}</div><div className="text-[11px] text-mute">{k}</div></div>
              ))}
            </div>
            {c.rcs_report || c.rcs ? <RcsRow r={c.rcs_report} /> : null}
          </Card>
        ))}
        {data && !data.campaigns.length ? <Card className="p-8 text-center text-sm text-mute">Abhi koi campaign nahi hai.</Card> : null}
      </div>
      {show ? <NewCampaign onClose={() => setShow(false)} onDone={reload} /> : null}
      {edit ? <EditCampaign c={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); reload(); }} /> : null}
    </Page>
  );
}

// RCS numbers, apart from WhatsApp's.
function RcsRow({ r }: { r: RcsReport | null }) {
  const v = r ?? { rcs_sent: 0, rcs_delivered: 0, rcs_clicked: 0, rcs_failed: 0, rcs_skipped: 0, rcs_sent_a: 0, rcs_clicked_a: 0, rcs_sent_b: 0, rcs_clicked_b: 0 };
  const ab = v.rcs_sent_a + v.rcs_sent_b > 0;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-line px-3 py-2 text-xs">
      <span className="font-semibold text-brand">RCS</span>
      <span>Bheje <b>{v.rcs_sent}</b></span><span>Deliver <b>{v.rcs_delivered}</b></span><span>Click <b>{v.rcs_clicked}</b></span><span>Fail <b>{v.rcs_failed}</b></span><span className="text-mute">Skip {v.rcs_skipped}</span>
      {ab ? <span className="text-mute">A/B: A {v.rcs_clicked_a}/{v.rcs_sent_a} click · B {v.rcs_clicked_b}/{v.rcs_sent_b} click</span> : null}
    </div>
  );
}

function NewCampaign({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { data: me } = useLoad<{ stages: string[] }>("/api/me");
  const { data: rcsData } = useLoad<{ settings: { enabled: boolean } }>("/api/rcs");
  const [rcs, setRcs] = useState(false);
  const { data: tpl } = useLoad<{ templates: Template[]; note?: string }>("/api/templates");
  const [f, setF] = useState({ name: "", template_name: "", template_language: "hi", header_image_url: "", area: "", brochure: "" });
  const [params, setParams] = useState<string[]>([]);
  const approved = (tpl?.templates ?? []).filter((t) => t.status === "APPROVED");
  const chosen = approved.find((t) => t.name === f.template_name && t.language === f.template_language);
  function pick(key: string) {
    const t = approved.find((x) => x.name + "|" + x.language === key);
    if (!t) return;
    setF({ ...f, template_name: t.name, template_language: t.language });
    setParams(Array.from({ length: t.bodyParams }, (_, i) => (i === 0 ? "{name}" : "")));
  }
  const [stages, setStages] = useState<string[]>(["Qualified"]);
  const [eligible, setEligible] = useState<number | null>(null);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    const t = setTimeout(() => {
      api<{ eligible: number }>(`/api/campaigns?preview=1&stages=${encodeURIComponent(stages.join(","))}&area=${encodeURIComponent(f.area.trim())}&brochure=${f.brochure}`).then((r) => setEligible(r.eligible)).catch(() => setEligible(null));
    }, 300);
    return () => clearTimeout(t);
  }, [stages, f.area, f.brochure]);
  async function save() {
    try {
      if (chosen?.headerFormat === "IMAGE" && !f.header_image_url) throw new Error("Is template mein header image hai: image ka https:// link bharein.");
      if (params.some((p) => !p.trim())) throw new Error("Template ke saare variables ({{1}}, {{2}}...) bharein.");
      const r = await api<{ recipients: number }>("/api/campaigns", { body: { ...f, stages, body_params: params, rcs: !!rcsData?.settings.enabled && rcs } });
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
        {approved.length ? (
          <Field label="Approved template (Meta se)">
            <select className={inputCls} value={chosen ? chosen.name + "|" + chosen.language : ""} onChange={(e) => pick(e.target.value)}>
              <option value="">Template chunein</option>
              {approved.map((t) => <option key={t.name + t.language} value={t.name + "|" + t.language}>{t.name} ({t.language}, {t.category.toLowerCase()})</option>)}
            </select>
          </Field>
        ) : (
          <Field label="Template ka naam (Meta par approved)" hint={tpl?.note || "Bilkul wahi naam jo WhatsApp Manager mein hai."}><input className={inputCls} value={f.template_name} onChange={up("template_name")} placeholder="sarvatra_zero_investment" /></Field>
        )}
        {chosen ? (
          <div className="rounded-lg bg-canvas px-3 py-2 text-xs">
            <div className="whitespace-pre-wrap">{chosen.body}</div>
            {chosen.buttons.length ? <div className="mt-1.5 text-mute">Buttons: {chosen.buttons.join(" · ")}</div> : null}
          </div>
        ) : null}
        {params.map((p, i) => (
          <Field key={i} label={`Variable {{${i + 1}}}`} hint={i === 0 ? "{name} = customer ka pehla naam" : undefined}>
            <input className={inputCls} value={p} onChange={(e) => setParams(params.map((x, j) => (j === i ? e.target.value : x)))} />
          </Field>
        ))}
        {!approved.length ? (
          <Button kind="ghost" onClick={() => setParams([...params, ""])}>+ Template variable jodein</Button>
        ) : null}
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
        <Field label="Brochure">
          <select className={inputCls} value={f.brochure} onChange={(e) => setF({ ...f, brochure: e.target.value })}>
            <option value="">Sab leads</option>
            <option value="not_sent">Sirf jinhe brochure nahi mila</option>
            <option value="sent">Sirf jinhe brochure mil chuka</option>
          </select>
        </Field>
        {rcsData?.settings.enabled ? <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={rcs} onChange={(e) => setRcs(e.target.checked)} /> RCS par bhi bhejein <span className="text-xs text-mute">(RCS page ke mode ke hisaab se, WhatsApp ke baad)</span></label> : null}
        <p className="rounded-lg bg-canvas px-3 py-2 text-sm">Eligible leads (STOP / wrong number nahi, pause nahi{f.area.trim() ? `, area: ${f.area.trim()}` : ""}{f.brochure === "not_sent" ? ", brochure nahi mila" : f.brochure === "sent" ? ", brochure mil chuka" : ""}): <b>{eligible ?? "…"}</b></p>
        <div className="flex items-center gap-3"><Button onClick={save}>Campaign banayein</Button><span className="text-sm text-mute">{msg}</span></div>
      </div>
    </Modal>
  );
}

// Name, header image and template variables of a draft / paused campaign.
// The leads were fixed when it was created.
function EditCampaign({ c, onClose, onDone }: { c: Campaign; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(c.name);
  const [image, setImage] = useState(c.header_image_url ?? "");
  const [params, setParams] = useState<string[]>(c.body_params ?? []);
  const [msg, setMsg] = useState("");
  async function save() {
    try {
      await api(`/api/campaigns/${c.id}`, { method: "PATCH", body: { name, header_image_url: image, body_params: params } });
      onDone();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    }
  }
  return (
    <Modal title="Campaign badlein" onClose={onClose}>
      <div className="space-y-3">
        <p className="text-xs text-mute">Template: {c.template_name}. Leads wahi rahenge jo campaign banate waqt jude the.</p>
        <Field label="Campaign ka naam"><input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Header image ka link" hint="https:// wala public link."><input className={inputCls} value={image} onChange={(e) => setImage(e.target.value)} /></Field>
        {params.map((p, i) => (
          <Field key={i} label={`Variable {{${i + 1}}}`} hint={i === 0 ? "{name} = customer ka pehla naam" : undefined}>
            <input className={inputCls} value={p} onChange={(e) => setParams(params.map((x, j) => (j === i ? e.target.value : x)))} />
          </Field>
        ))}
        <div className="flex items-center gap-3"><Button onClick={save}>Save</Button><span className="text-sm text-accent">{msg}</span></div>
      </div>
    </Modal>
  );
}
