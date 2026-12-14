"use client";
import { useState } from "react";
import { Badge, Button, Card, Field, Page, api, inputCls, useLoad } from "@/components/ui";

type Settings = {
  enabled: boolean; perDay: number; morning: string; evening: string; retargetDays: number; engagedRetargetDays: number; oldLeadDays: number; language: string;
  sheets: { name: string; id: string }[]; templates: { name: string; image: string }[];
};
type Plan = { fresh: number; retarget: number; retry: number; held: { undeliverable: number; ecosystem: number; retry: number } };
type Run = { day: string; slot: string; note: string; stats: Plan | null; picked: number; campaign_id: number | null; template_name: string | null; status: string | null; sent: number | null };
type Sync = { sheet: string; ok: boolean; error?: string; rows: number; qualified: number; interested: number; excluded: number };
type Data = { settings: Settings; runs: Run[]; ready: number; plan: Plan; noWhatsapp: number; counts: { telecaller: string; qualified: number; interested: number; total: number }[]; lastSync: { at: string; results: Sync[] } | null; sheetReader: boolean; serviceAccount: string };

const heldTotal = (p: Plan) => p.held.undeliverable + p.held.ecosystem + p.held.retry;
const istToday = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);

// Fresh / retarget / held back because of failures (failRules.ts), for one run.
function PlanLine({ p }: { p: Plan }) {
  return (
    <span>
      <b>{p.fresh}</b> naye · <b>{p.retarget}</b> retarget{p.retry ? <> (inme {p.retry} pichhli baar fail hue the)</> : null} · <b className={heldTotal(p) ? "text-accent" : ""}>{heldTotal(p)}</b> fail ki wajah se roke
      {heldTotal(p) ? <span className="text-xs text-mute"> (WhatsApp nahi: {p.held.undeliverable}, Meta ne roka 131049: {p.held.ecosystem}, 3 din ruko: {p.held.retry})</span> : null}
    </span>
  );
}

// "RCS par bhi bhejein" for the auto campaign; shown only when RCS is on.
function RcsTick() {
  const { data, reload } = useLoad<{ settings: { enabled: boolean; auto: boolean; mode: string } }>("/api/rcs");
  if (!data?.settings.enabled) return null;
  async function toggle(v: boolean) {
    await api("/api/rcs", { method: "PUT", body: { auto: v } }).catch(() => null);
    reload();
  }
  return (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={data.settings.auto} onChange={(e) => toggle(e.target.checked)} /> RCS par bhi bhejein
      <span className="text-xs text-mute">(mode: {data.settings.mode}; badlav turant save hota hai)</span>
    </label>
  );
}

export default function AutoPage() {
  const { data, reload } = useLoad<Data>("/api/auto");
  if (!data) return <Page title="Auto campaign">Load ho raha hai...</Page>;
  return <Editor data={data} reload={reload} />;
}

function Editor({ data, reload }: { data: Data; reload: () => void }) {
  const [f, setF] = useState<Settings>(data.settings);
  const [msg, setMsg] = useState("");
  const [sync, setSync] = useState<Sync[] | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setF({ ...f, [k]: v });
  async function save() {
    try {
      await api("/api/auto", { method: "PUT", body: f });
      setMsg("Save ho gaya.");
      reload();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    }
  }
  async function readNow() {
    setBusy(true);
    try {
      setSync((await api<{ sync: Sync[] }>("/api/auto", { method: "POST" })).sync);
      reload();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  const pairs = Math.max(1, Math.floor(f.templates.length / 2));
  return (
    <Page title="Auto campaign" sub="Roz subah naye qualified leads ko ek poster, shaam ko unhi ko doosra poster. Telecallers ki sheet se apne aap." actions={<><span className="text-sm text-mute">{msg}</span><Button onClick={save}>Save</Button></>}>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="space-y-4 p-4">
          <label className="flex items-center gap-2 font-medium"><input type="checkbox" checked={f.enabled} onChange={(e) => set("enabled", e.target.checked)} /> Auto campaign chalu rakhein</label>
          <RcsTick />
          <div className="grid grid-cols-3 gap-3">
            <Field label="Roz kitne leads"><input type="number" min={0} max={250} className={inputCls} value={f.perDay} onChange={(e) => set("perDay", Number(e.target.value))} /></Field>
            <Field label="Subah (IST)"><input type="time" className={inputCls} value={f.morning} onChange={(e) => set("morning", e.target.value)} /></Field>
            <Field label="Shaam (IST)"><input type="time" className={inputCls} value={f.evening} onChange={(e) => set("evening", e.target.value)} /></Field>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Dobara bhejna (din baad)" hint="Purane lead ko itne din baad naye poster"><input type="number" className={inputCls} value={f.retargetDays} onChange={(e) => set("retargetDays", Number(e.target.value))} /></Field>
            <Field label="Button dabane wale ko (din baad)" hint="Jisne 30 din mein reply / button kiya"><input type="number" className={inputCls} value={f.engagedRetargetDays} onChange={(e) => set("engagedRetargetDays", Number(e.target.value))} /></Field>
            <Field label="Purana lead (din)" hint="Isse purane ko sirf interested ho to"><input type="number" className={inputCls} value={f.oldLeadDays} onChange={(e) => set("oldLeadDays", Number(e.target.value))} /></Field>
          </div>
          <p className="rounded-lg bg-canvas px-3 py-2 text-sm">Abhi bhejne layak leads: <b>{data.ready}</b>. Kal subah inme se pehle <b>{Math.min(data.ready, f.perDay)}</b> jaayenge.</p>
          {(() => {
            const today = data.runs.find((r) => r.day === istToday() && r.slot === "morning" && r.stats);
            return (
              <div className="space-y-1 rounded-lg bg-canvas px-3 py-2 text-sm">
                {today?.stats ? <p>Aaj subah: <PlanLine p={today.stats} /></p> : <p className="text-mute">Aaj subah ka run abhi nahi hua.</p>}
                <p>Agla run (abhi ke hisaab se, roz {f.perDay}): <PlanLine p={data.plan} /></p>
                <p className="text-xs text-mute">Fail hone par: &quot;Message undeliverable&quot; (131026) 2 baar = 60 din bahar aur lead par &quot;WhatsApp nahi&quot; ({data.noWhatsapp} leads); &quot;healthy ecosystem&quot; (131049) = 7 din, 3 baar lagataar = 30 din; baaki (130472, 131000) = 3 din. Naye lead hamesha pehle.</p>
              </div>
            );
          })()}
          <div className="space-y-2">
            <div className="flex items-center justify-between"><h2 className="text-sm font-semibold">Telecallers ki sheets</h2><Button kind="ghost" onClick={readNow} disabled={busy}>{busy ? "Padh raha hai..." : "Sheet abhi padho"}</Button></div>
            {!data.sheetReader && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-accent">Google service account set nahi hai, isliye sheet nahi padhi ja sakti. Vercel mein GOOGLE_SERVICE_ACCOUNT_EMAIL aur GOOGLE_PRIVATE_KEY bharein.</p>}
            {data.serviceAccount && <p className="text-xs text-mute">Har sheet ko is email ke saath <b>Viewer</b> share karein: <span className="select-all font-mono">{data.serviceAccount}</span></p>}
            {f.sheets.map((s, i) => (
              <div key={i} className="flex gap-2">
                <input className={inputCls + " max-w-32"} value={s.name} placeholder="Naam" onChange={(e) => set("sheets", f.sheets.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                <input className={inputCls} value={s.id} placeholder="Sheet ka link" onChange={(e) => set("sheets", f.sheets.map((x, j) => (j === i ? { ...x, id: e.target.value } : x)))} />
                <Button kind="ghost" onClick={() => set("sheets", f.sheets.filter((_, j) => j !== i))}>✕</Button>
              </div>
            ))}
            <Button kind="ghost" onClick={() => set("sheets", [...f.sheets, { name: "", id: "" }])}>+ Sheet jodein</Button>
            {(() => {
              const list = sync ?? data.lastSync?.results;
              if (!list) return null;
              const bad = list.filter((r) => !r.ok);
              return (
                <div className="space-y-1">
                  {!sync && data.lastSync && <p className="text-xs text-mute">Aakhri baar padhi: {new Date(data.lastSync.at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</p>}
                  {!!bad.length && (
                    <div className="rounded-lg bg-red-50 px-3 py-2 text-xs text-accent">
                      <p className="font-semibold">{bad.length} sheet nahi padhi gayi. Campaign chalta rahega, par in sheets ke naye leads nahi aayenge:</p>
                      <ul className="list-disc pl-4">{bad.map((r) => <li key={r.sheet}>{r.error}</li>)}</ul>
                    </div>
                  )}
                  <ul className="text-sm">{list.filter((r) => r.ok).map((r) => <li key={r.sheet}>{r.sheet}: {r.rows} leads, {r.qualified} qualified ({r.interested} interested), {r.excluded} bahar</li>)}</ul>
                </div>
              );
            })()}
            <p className="text-xs text-mute">Sab telecallers ki sheets aur main &quot;Sarvatra – Website Leads&quot; sheet hamesha padhi jaati hain (main sheet ka link Director page ke Settings mein). Website sheet ka jo number kisi telecaller sheet mein hai, uska faisla telecaller ki sheet se hota hai.</p>
            {!!data.counts.length && <p className="text-xs text-mute">Sheet se: {data.counts.map((c) => `${c.telecaller} ${c.qualified}/${c.total} qualified`).join(" · ")}</p>}
          </div>
          <p className="text-xs text-mute">Qualified = apna ghar / chhat (Q1, Q4, ad form ka &quot;Apna ghar: Haan&quot;), ya Hot / Warm / Cold, ya website / Meta ad se aaya lead. Kabhi nahi: DNC, Wrong number, Not interested, Already installed, kiraye ka ghar / chhat nahi, Meeting fixed, visit book, STOP.</p>
        </Card>
        <Card className="space-y-3 p-4">
          <h2 className="text-sm font-semibold">Templates aur poster (jodi mein: 1-2 pehle din, 3-4 agle din...)</h2>
          <p className="text-xs text-mute">{pairs} jodi hain, to ek lead ko {pairs} baar tak har baar naye poster jaate hain.</p>
          {f.templates.map((t, i) => (
            <div key={i} className="flex items-center gap-2">
              <span className="w-14 shrink-0 text-xs text-mute">{i % 2 === 0 ? "Subah" : "Shaam"} {Math.floor(i / 2) + 1}</span>
              <input className={inputCls} value={t.name} onChange={(e) => set("templates", f.templates.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
              <input className={inputCls} value={t.image} onChange={(e) => set("templates", f.templates.map((x, j) => (j === i ? { ...x, image: e.target.value } : x)))} />
              <a href={t.image} target="_blank" rel="noreferrer" className="shrink-0 text-sm text-brand underline">Dekho</a>
              <Button kind="ghost" onClick={() => set("templates", f.templates.filter((_, j) => j !== i))}>✕</Button>
            </div>
          ))}
          <Button kind="ghost" onClick={() => set("templates", [...f.templates, { name: "", image: "" }])}>+ Template jodein</Button>
        </Card>
        <Card className="space-y-2 p-4 lg:col-span-2">
          <h2 className="text-sm font-semibold">Pichhle runs</h2>
          {!data.runs.length ? <p className="text-sm text-mute">Abhi koi run nahi hua.</p> : (
            <table className="w-full text-sm">
              <thead><tr className="border-b border-line text-left text-xs text-mute">{["Din", "Kab", "Template", "Leads", "Naye / retarget / roke", "Gaye", "Status", "Note"].map((h) => <th key={h} className="px-2 py-2 font-medium">{h}</th>)}</tr></thead>
              <tbody>{data.runs.map((r) => (
                <tr key={r.day + r.slot} className="border-b border-line last:border-0">
                  <td className="px-2 py-2">{r.day}</td><td className="px-2 py-2">{r.slot === "morning" ? "Subah" : "Shaam"}</td>
                  <td className="px-2 py-2">{r.template_name ?? "-"}</td><td className="px-2 py-2">{r.picked}</td><td className="px-2 py-2 tabular-nums">{r.stats ? `${r.stats.fresh} / ${r.stats.retarget} / ${heldTotal(r.stats)}` : "-"}</td><td className="px-2 py-2">{r.sent ?? "-"}</td>
                  <td className="px-2 py-2">{r.status ? <Badge>{r.status}</Badge> : "-"}</td><td className="px-2 py-2 text-xs text-mute">{r.note}</td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </Card>
      </div>
    </Page>
  );
}
