"use client";
import { useState } from "react";
import { Button, Card, Field, Page, api, inputCls, useLoad } from "@/components/ui";

type Tpl = { whatsappTemplate: string; rcsTemplateId: string; templateNoWhatsApp?: string; templateWebsiteFirst?: string; wideImageUrl: string; text: string };
type Settings = {
  enabled: boolean; provider: "none" | "authkey"; trackingVar: string; mode: "fallback" | "evening" | "both"; eveningWhatsappOff: boolean; auto: boolean;
  whatsappLink: string; callNumber: string; websiteUrl: string; abTest: boolean; templates: Tpl[];
};
type Data = { settings: Settings; whatsappTemplates: string[]; configured: boolean; appUrl: string };

export default function RcsPage() {
  const { data, reload } = useLoad<Data>("/api/rcs");
  if (!data) return <Page title="RCS">Load ho raha hai...</Page>;
  return <Editor data={data} reload={reload} />;
}

const MODES: { v: Settings["mode"]; label: string; hint: string }[] = [
  { v: "fallback", label: "Sirf fail par", hint: "Jin leads par WhatsApp message fail hua, sirf unhe RCS." },
  { v: "evening", label: "Shaam ke slot mein", hint: "Auto campaign ke shaam wale leads ko RCS bhi. WhatsApp tabhi rukega jab neeche wala tick lagayein." },
  { v: "both", label: "Dono", hint: "Har lead ko WhatsApp ke saath RCS bhi." },
];

type TestResult = { provider: string; ok: boolean; id: string | null; error: string; raw: string; ms: number };

// One message to one number, through the saved provider (works while RCS is off).
function TestSend({ templates, provider }: { templates: string[]; provider: string }) {
  const [to, setTo] = useState("");
  const [tpl, setTpl] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<TestResult | null>(null);
  const [msg, setMsg] = useState("");
  async function go() {
    setBusy(true);
    setMsg("");
    setRes(null);
    try {
      setRes(await api<TestResult>("/api/rcs/test", { body: { to, template: tpl } }));
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card className="space-y-3 p-4 lg:col-span-2">
      <h2 className="text-sm font-semibold">Test bhejein</h2>
      <p className="text-xs text-mute">Ek number par ek message, saved provider se ({provider === "authkey" ? "Authkey: asli message jayega" : "test mode: kuch nahi jayega"}). Provider badla ho to pehle Save karein.</p>
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Mobile (10 ank)"><input className={inputCls + " w-44"} value={to} onChange={(e) => setTo(e.target.value)} placeholder="98XXXXXXXX" /></Field>
        <Field label="Authkey template">
          <input className={inputCls + " w-56"} list="rcs-tpls" value={tpl} onChange={(e) => setTpl(e.target.value)} />
          <datalist id="rcs-tpls">{templates.map((t) => <option key={t} value={t} />)}</datalist>
        </Field>
        <Button onClick={go} disabled={busy || !to || !tpl}>{busy ? "Bhej raha hai..." : "Test bhejein"}</Button>
        <span className="text-sm text-accent">{msg}</span>
      </div>
      {res ? (
        <div className={`rounded-lg px-3 py-2 text-sm ${res.ok ? "bg-emerald-50" : "bg-red-50"}`}>
          <div><b>{res.ok ? "Chala gaya" : "Fail"}</b> · {res.provider} · {res.ms} ms {res.id ? <>· id <span className="font-mono">{res.id}</span></> : null}</div>
          {res.error ? <div className="text-accent">{res.error}</div> : null}
          {res.raw ? <pre className="mt-1 whitespace-pre-wrap break-all text-xs text-mute">{res.raw}</pre> : null}
        </div>
      ) : null}
    </Card>
  );
}

function Editor({ data, reload }: { data: Data; reload: () => void }) {
  const [f, setF] = useState<Settings>(data.settings);
  const [msg, setMsg] = useState("");
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setF({ ...f, [k]: v });
  // One row per WhatsApp template we know of, plus rows already saved.
  const names = [...new Set([...data.whatsappTemplates, ...f.templates.map((t) => t.whatsappTemplate)])];
  const row = (name: string): Tpl => f.templates.find((t) => t.whatsappTemplate === name) ?? { whatsappTemplate: name, rcsTemplateId: "", wideImageUrl: "", text: "" };
  const setRow = (name: string, patch: Partial<Tpl>) => {
    const next = { ...row(name), ...patch };
    set("templates", [...f.templates.filter((t) => t.whatsappTemplate !== name), next]);
  };
  async function save() {
    try {
      // Rows with no RCS template id are not a pair: RCS is skipped for that template.
      await api("/api/rcs", { method: "PUT", body: { ...f, templates: f.templates.filter((t) => t.rcsTemplateId.trim()) } });
      setMsg("Save ho gaya.");
      reload();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    }
  }
  return (
    <Page title="RCS" sub="WhatsApp ke saath doosra raasta: Google Messages mein poster aur buttons. WhatsApp campaign par iska koi asar nahi." actions={<><span className="text-sm text-mute">{msg}</span><Button onClick={save}>Save</Button></>}>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="space-y-4 p-4">
          <label className="flex items-center gap-2 font-medium"><input type="checkbox" checked={f.enabled} onChange={(e) => set("enabled", e.target.checked)} /> RCS chalu rakhein</label>
          <p className={`rounded-lg px-3 py-2 text-xs ${f.provider === "authkey" && data.configured ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"}`}>
            {f.provider === "none" ? "Test mode: kuch bhi asli customer ko nahi jayega, sirf log hoga." : data.configured ? "Authkey ki key aur Bot ID Vercel mein set hain." : "Authkey chuna hai, par RCS_API_KEY / RCS_AGENT_ID Vercel mein set nahi: har message fail hoga."}
          </p>
          <Field label="Provider"><select className={inputCls} value={f.provider} onChange={(e) => set("provider", e.target.value as Settings["provider"])}><option value="none">Koi nahi (test mode)</option><option value="authkey">Authkey</option></select></Field>
          <Field label="Tracking variable (optional)" hint="Authkey template ka variable jisme campaign code (R12) jaye, jaise link ke liye. Khaali = nahi bhejte."><input className={inputCls} value={f.trackingVar} placeholder="code" onChange={(e) => set("trackingVar", e.target.value)} /></Field>
          <p className="text-xs text-mute">Authkey webhook (Channel: RCS): <span className="select-all font-mono">{data.appUrl}/api/webhooks/rcs?token=RCS_WEBHOOK_SECRET</span> (RCS_WEBHOOK_SECRET ki jagah Vercel wali value).</p>
          <Field label="Kab bhejein">
            <div className="space-y-1.5">
              {MODES.map((m) => (
                <label key={m.v} className="flex items-start gap-2 text-sm"><input type="radio" className="mt-1" checked={f.mode === m.v} onChange={() => set("mode", m.v)} /><span><b>{m.label}</b> <span className="text-xs text-mute">{m.hint}</span></span></label>
              ))}
            </div>
          </Field>
          {f.mode === "evening" ? (
            <label className="flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm"><input type="checkbox" className="mt-1" checked={f.eveningWhatsappOff} onChange={(e) => set("eveningWhatsappOff", e.target.checked)} />
              <span><b>Shaam ka WhatsApp band</b> <span className="text-xs text-mute">Auto campaign ka shaam wala WhatsApp poster nahi jayega, sirf RCS. Default: band nahi.</span></span></label>
          ) : null}
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.auto} onChange={(e) => set("auto", e.target.checked)} /> Auto campaign mein bhi RCS</label>
          <p className="text-xs text-mute">Niyam: raat 9 se subah 9 tak RCS nahi; STOP / Wrong number ko kabhi nahi; ek lead ko din mein ek se zyada RCS nahi. RCS WhatsApp ki kisi limit mein nahi gina jata.</p>
        </Card>
        <Card className="space-y-4 p-4">
          <h2 className="text-sm font-semibold">Buttons</h2>
          <Field label="1. फ्री साइट विज़िट बुक करें (WhatsApp link)" hint="Customer ke message ke ant mein (R<campaign>) apne aap judta hai, taaki pata chale RCS se aaya."><input className={inputCls} value={f.whatsappLink} onChange={(e) => set("whatsappLink", e.target.value)} /></Field>
          <Field label="2. कॉल करें (number)" hint="Khaali = call button nahi."><input className={inputCls} value={f.callNumber} placeholder="+91..." onChange={(e) => set("callNumber", e.target.value)} /></Field>
          <Field label="3. वेबसाइट देखें" hint="utm_source=rcs apne aap judta hai."><input className={inputCls} value={f.websiteUrl} onChange={(e) => set("websiteUrl", e.target.value)} /></Field>
          <p className="text-xs text-mute">Jis number par WhatsApp nahi hai (error 131026), use sirf कॉल करें और वेबसाइट देखें jaate hain.</p>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={f.abTest} onChange={(e) => set("abTest", e.target.checked)} />
            <span><b>A/B test</b> <span className="text-xs text-mute">Aadhe leads (A) ko pehla button WhatsApp, baaki (B) ko pehla button Website. Report mein dono ke click alag.</span></span></label>
        </Card>
        <Card className="space-y-3 p-4 lg:col-span-2">
          <h2 className="text-sm font-semibold">Template ki jodi (WhatsApp template → Authkey template)</h2>
          <p className="text-xs text-mute">Authkey mein poster, text aur buttons template ke andar hote hain, isliye button ke niyam alag template se: &quot;Bina WhatsApp&quot; = jinke number par WhatsApp nahi (131026); &quot;Website pehle&quot; = A/B test ka group B. Khaali = default wala. Default khaali = us campaign par RCS nahi. Variable {"{name}"} = customer ka pehla naam.</p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-line text-left text-xs text-mute">{["WhatsApp template", "Template (default)", "Bina WhatsApp button", "Website pehle (A/B)"].map((h) => <th key={h} className="px-2 py-2 font-medium">{h}</th>)}</tr></thead>
              <tbody>
                {names.map((n) => {
                  const r = row(n);
                  return (
                    <tr key={n} className="border-b border-line/60 last:border-0 align-top">
                      <td className="px-2 py-2 font-mono text-xs">{n}</td>
                      <td className="px-2 py-2"><input className={inputCls + " py-1"} value={r.rcsTemplateId} onChange={(e) => setRow(n, { rcsTemplateId: e.target.value })} /></td>
                      <td className="px-2 py-2"><input className={inputCls + " py-1"} value={r.templateNoWhatsApp ?? ""} placeholder="(default)" onChange={(e) => setRow(n, { templateNoWhatsApp: e.target.value })} /></td>
                      <td className="px-2 py-2"><input className={inputCls + " py-1"} value={r.templateWebsiteFirst ?? ""} placeholder="(default)" onChange={(e) => setRow(n, { templateWebsiteFirst: e.target.value })} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!names.length ? <p className="p-4 text-center text-sm text-mute">Abhi koi WhatsApp template nahi mila.</p> : null}
          </div>
        </Card>
        <TestSend templates={[...new Set(f.templates.flatMap((t) => [t.rcsTemplateId, t.templateNoWhatsApp ?? "", t.templateWebsiteFirst ?? ""]).filter(Boolean))]} provider={data.settings.provider} />
      </div>
    </Page>
  );
}
