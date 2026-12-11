"use client";
import { useState } from "react";
import { Button, Card, Field, Page, api, inputCls, useLoad } from "@/components/ui";

type Tpl = { whatsappTemplate: string; rcsTemplateId: string; wideImageUrl: string; text: string };
type Settings = {
  enabled: boolean; provider: string; mode: "fallback" | "evening" | "both"; eveningWhatsappOff: boolean; auto: boolean;
  whatsappLink: string; callNumber: string; websiteUrl: string; abTest: boolean; templates: Tpl[];
};
type Data = { settings: Settings; whatsappTemplates: string[]; configured: boolean };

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
          <p className={`rounded-lg px-3 py-2 text-xs ${data.configured ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"}`}>
            {data.configured ? "RCS ki key Vercel mein set hai." : "RCS provider abhi tay nahi hua: test mode. Kuch bhi asli customer ko nahi jayega, sirf log hoga."}
          </p>
          <Field label="Provider"><select className={inputCls} value={f.provider} disabled><option value="none">Abhi koi nahi (test mode)</option></select></Field>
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
          <h2 className="text-sm font-semibold">Template ki jodi (WhatsApp template → RCS template)</h2>
          <p className="text-xs text-mute">Jis WhatsApp template ki RCS jodi nahi bani (RCS template ID khaali), us campaign par RCS nahi jayega. Text mein {"{name}"} = customer ka pehla naam.</p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-line text-left text-xs text-mute">{["WhatsApp template", "RCS template ID", "Wide image link", "Text"].map((h) => <th key={h} className="px-2 py-2 font-medium">{h}</th>)}</tr></thead>
              <tbody>
                {names.map((n) => {
                  const r = row(n);
                  return (
                    <tr key={n} className="border-b border-line/60 last:border-0 align-top">
                      <td className="px-2 py-2 font-mono text-xs">{n}</td>
                      <td className="px-2 py-2"><input className={inputCls + " py-1"} value={r.rcsTemplateId} onChange={(e) => setRow(n, { rcsTemplateId: e.target.value })} /></td>
                      <td className="px-2 py-2"><input className={inputCls + " py-1"} value={r.wideImageUrl} placeholder="/wa_wide_....jpg ya https://" onChange={(e) => setRow(n, { wideImageUrl: e.target.value })} /></td>
                      <td className="px-2 py-2"><textarea className={inputCls + " py-1"} rows={2} value={r.text} onChange={(e) => setRow(n, { text: e.target.value })} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!names.length ? <p className="p-4 text-center text-sm text-mute">Abhi koi WhatsApp template nahi mila.</p> : null}
          </div>
        </Card>
      </div>
    </Page>
  );
}
