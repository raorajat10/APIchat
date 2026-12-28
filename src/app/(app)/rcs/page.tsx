"use client";
import { useEffect, useState } from "react";
import { Badge, Button, Card, Field, Page, api, inputCls, phone, useLoad, when } from "@/components/ui";

type Tpl = { name?: string; approved?: boolean; whatsappTemplate: string; rcsTemplateId: string; templateNoWhatsApp?: string; templateWebsiteFirst?: string; wideImageUrl: string; text: string };
type Settings = {
  enabled: boolean; provider: "none" | "authkey"; trackingVar: string; mode: "fallback" | "evening" | "both"; eveningWhatsappOff: boolean; auto: boolean;
  whatsappLink: string; callNumber: string; websiteUrl: string; abTest: boolean; templates: Tpl[]; dailyLimit: number;
};
type Data = { settings: Settings; whatsappTemplates: string[]; configured: boolean; appUrl: string; admin: boolean };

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

type Msg = { id: number; kind: string; provider: string; wa_id: string; template_id: string; message_id: string | null; status: string; error: string; created_at: string; delivered_at: string | null; read_at: string | null; failed_at: string | null };
type Status = {
  configured: boolean; missing: string[]; balance: string | null; today: number; month: number; rate: number; lastWebhook: string | null;
  messages: Msg[]; replies: { id: number; wa_id: string; body: string; created_at: string }[]; hooks: { id: number; method: string; raw: string; result: string; created_at: string }[];
};
type TestResult = { provider: string; ok: boolean; id: string | null; error: string; raw: string; ms: number };

const rs = (n: number) => "₹" + n.toFixed(2);
const TONE: Record<string, string> = { sent: "bg-blue-100 text-blue-700", delivered: "bg-emerald-100 text-emerald-700", read: "bg-emerald-200 text-emerald-800", clicked: "bg-emerald-200 text-emerald-800", failed: "bg-red-100 text-red-700" };
const WORD: Record<string, string> = { sent: "Bheja", delivered: "Pahuncha", read: "Padha", clicked: "Button dabaya", failed: "Fail" };

// Authkey's failure words in plain language.
const reason = (e: string) => (/user not found/i.test(e) ? "Is number par RCS nahi mila (User Not Found)" : !e || /^failed$/i.test(e) ? "Wajah darj nahi hui" : e);

// What really happened to a test: "accepted" only means Authkey took it; the
// phone's answer comes later through the webhook.
function outcome(res: TestResult, m: Msg | undefined, late: boolean): { tone: string; title: string; note: string } {
  if (!res.ok) return { tone: "bg-red-50", title: "Fail: Authkey ne message nahi liya", note: res.error };
  if (res.provider !== "authkey") return { tone: "bg-canvas", title: "Test mode: kuch nahi bheja", note: "" };
  if (m?.status === "failed") return { tone: "bg-red-50", title: "Fail: phone tak nahi pahuncha", note: reason(m.error) };
  if (m?.status === "read" || m?.status === "clicked") return { tone: "bg-emerald-50", title: "Pahunch gaya aur padha bhi gaya ✓", note: "" };
  if (m?.status === "delivered") return { tone: "bg-emerald-50", title: "Phone par pahunch gaya ✓", note: "" };
  if (late) return { tone: "bg-amber-50", title: "Authkey ne le liya, par phone ki khabar abhi nahi aayi", note: "Phone band ya bina internet ho sakta hai. Khabar aate hi yahan dikhegi. Dobara na bhejein." };
  return { tone: "bg-amber-50", title: "Authkey ne le liya. Phone tak pahuncha ya nahi, dekh rahe hain...", note: "Aam taur par 10-15 second lagte hain." };
}

function Tile({ label, value, sub, bad }: { label: string; value: string; sub?: string; bad?: boolean }) {
  return (
    <div className="min-w-36 flex-1 rounded-lg bg-canvas px-3 py-2">
      <div className="text-xs text-mute">{label}</div>
      <div className={`font-semibold ${bad ? "text-accent" : ""}`}>{value}</div>
      {sub ? <div className="text-xs text-mute">{sub}</div> : null}
    </div>
  );
}

function StatusCard({ st, error }: { st: Status | null; error: string }) {
  return (
    <Card className="space-y-2 p-4 lg:col-span-2">
      <h2 className="text-sm font-semibold">Haal</h2>
      {error ? <p className="text-sm text-accent">{error}</p> : null}
      {st ? (
        <div className="flex flex-wrap gap-2">
          <Tile label="Configured" value={st.configured ? "Haan" : "Nahi"} bad={!st.configured} sub={st.missing.length ? "Vercel mein nahi mila: " + st.missing.join(", ") : "Teeno env mil rahe hain"} />
          <Tile label="Authkey balance" value={st.balance ?? "Pata nahi chala"} sub={st.balance ? undefined : "Authkey ke panel mein dekhein"} />
          <Tile label="Aakhri webhook" value={st.lastWebhook ? when(st.lastWebhook) : "Abhi tak nahi aaya"} />
          <Tile label="Aaj bheje" value={String(st.today)} sub={"andaza " + rs(st.today * st.rate)} />
          <Tile label="Is mahine bheje" value={String(st.month)} sub={"andaza " + rs(st.month * st.rate)} />
        </div>
      ) : error ? null : <p className="text-sm text-mute">Load ho raha hai...</p>}
    </Card>
  );
}

// One message to one number (admin only; works while campaign RCS is off).
function TestSend({ templates, configured, messages, refresh }: { templates: { id: string; name: string }[]; configured: boolean; messages: Msg[]; refresh: () => void }) {
  const [to, setTo] = useState("");
  const [tpl, setTpl] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<TestResult | null>(null);
  const [msg, setMsg] = useState("");
  const [late, setLate] = useState(false);
  const row = res?.id ? messages.find((m) => m.message_id === res.id) : undefined;
  const waiting = !!res?.ok && res.provider === "authkey" && !late && (!row || row.status === "sent");
  // Ask every 3 seconds for a minute; after that the page's normal refresh goes on.
  useEffect(() => {
    if (!waiting) return;
    const every = setInterval(refresh, 3000);
    const stop = setTimeout(() => setLate(true), 60000);
    return () => {
      clearInterval(every);
      clearTimeout(stop);
    };
  }, [waiting, refresh]);
  const out = res ? outcome(res, row, late) : null;
  async function go() {
    setBusy(true);
    setMsg("");
    setRes(null);
    setLate(false);
    try {
      setRes(await api<TestResult>("/api/rcs/test", { body: { to, template: tpl } }));
      refresh();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card className="space-y-3 p-4 lg:col-span-2">
      <h2 className="text-sm font-semibold">Test bhejo</h2>
      <p className="text-xs text-mute">Ek number par ek message ({configured ? "Authkey se asli message jayega, lagbhag 35 paise" : "env set nahi, isliye kuch nahi jayega"}). Sirf apne ya team ke number par karein. Raat 9 se subah 9 band.</p>
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Mobile (10 ank)"><input className={inputCls + " w-44"} value={to} onChange={(e) => setTo(e.target.value)} placeholder="98XXXXXXXX" /></Field>
        <Field label="Template ID">
          <input className={inputCls + " w-56"} list="rcs-tpls" value={tpl} onChange={(e) => setTpl(e.target.value)} />
          <datalist id="rcs-tpls">{templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</datalist>
        </Field>
        <Button onClick={go} disabled={busy || !to.trim() || !tpl.trim()}>{busy ? "Bhej raha hai..." : "Test bhejo"}</Button>
        <span className="text-sm text-accent">{msg}</span>
      </div>
      {res && out ? (
        <div className={`rounded-lg px-3 py-2 text-sm ${out.tone}`} role="status">
          <div className="font-semibold">{out.title}</div>
          {out.note ? <div>{out.note}</div> : null}
          <details className="mt-1 text-xs text-mute"><summary className="cursor-pointer">Authkey ka jawab ({res.ms} ms)</summary><pre className="whitespace-pre-wrap break-all">{res.raw || res.id}</pre></details>
        </div>
      ) : null}
    </Card>
  );
}

function Activity({ st }: { st: Status }) {
  return (
    <>
      <Card className="space-y-2 p-4 lg:col-span-2">
        <h2 className="text-sm font-semibold">Aakhri 20 RCS message</h2>
        {st.messages.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-line text-left text-xs text-mute">{["Kab", "Number", "Template ID", "Kisliye", "Haal", "Pahuncha", "Padha", "Error"].map((h) => <th key={h} className="px-2 py-2 font-medium">{h}</th>)}</tr></thead>
              <tbody>
                {st.messages.map((m) => (
                  <tr key={m.id} className="border-b border-line/60 align-top last:border-0">
                    <td className="px-2 py-2 whitespace-nowrap">{when(m.created_at)}</td>
                    <td className="px-2 py-2 whitespace-nowrap">{phone(m.wa_id)}</td>
                    <td className="px-2 py-2 font-mono text-xs">{m.template_id}</td>
                    <td className="px-2 py-2">{m.kind === "test" ? "Test" : "Campaign"}{m.provider !== "authkey" ? " (test mode)" : ""}</td>
                    <td className="px-2 py-2"><Badge tone={TONE[m.status]}>{WORD[m.status] ?? m.status}</Badge></td>
                    <td className="px-2 py-2 whitespace-nowrap">{when(m.delivered_at)}</td>
                    <td className="px-2 py-2 whitespace-nowrap">{when(m.read_at)}</td>
                    <td className="px-2 py-2 text-xs text-accent">{m.status === "failed" ? reason(m.error) : m.error}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="text-sm text-mute">Abhi koi RCS nahi bheja.</p>}
      </Card>
      <Card className="space-y-2 p-4">
        <h2 className="text-sm font-semibold">Customer ke jawab (RCS)</h2>
        {st.replies.length ? st.replies.map((r) => <div key={r.id} className="text-sm"><span className="text-xs text-mute">{when(r.created_at)} · {phone(r.wa_id)}</span><br />{r.body}</div>) : <p className="text-sm text-mute">Abhi koi jawab nahi.</p>}
      </Card>
      <Card className="space-y-2 p-4">
        <h2 className="text-sm font-semibold">Webhook mein kya aaya (aakhri 10)</h2>
        <p className="text-xs text-mute">Authkey ne jo bheja, waisa hi (token chhupa hua). &quot;samajh nahi aaya&quot; dikhe to iska screenshot Claude ko dein.</p>
        {st.hooks.length ? st.hooks.map((h) => (
          <details key={h.id} className="text-xs"><summary className="cursor-pointer">{when(h.created_at)} · {h.method} · {h.result || "error"}</summary><pre className="whitespace-pre-wrap break-all rounded bg-canvas p-2">{h.raw}</pre></details>
        )) : <p className="text-sm text-mute">Abhi tak kuch nahi aaya.</p>}
      </Card>
    </>
  );
}

function Editor({ data, reload }: { data: Data; reload: () => void }) {
  const [f, setF] = useState<Settings>(data.settings);
  const [msg, setMsg] = useState("");
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setF({ ...f, [k]: v });
  const { data: st, error: stError, reload: reloadStatus } = useLoad<Status>("/api/rcs/status", 15000);
  const setRow = (i: number, patch: Partial<Tpl>) => set("templates", f.templates.map((t, k) => (k === i ? { ...t, ...patch } : t)));
  async function save() {
    try {
      // Rows without a Template ID are dropped.
      const templates = f.templates.filter((t) => t.rcsTemplateId.trim());
      await api("/api/rcs", { method: "PUT", body: { ...f, templates } });
      setF({ ...f, templates });
      setMsg("Save ho gaya.");
      reload();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    }
  }
  return (
    <Page title="RCS" sub="WhatsApp ke saath doosra raasta: Google Messages mein poster aur buttons. WhatsApp campaign par iska koi asar nahi." actions={<><span className="text-sm text-mute">{msg}</span>{data.admin ? <Button onClick={save}>Save</Button> : <span className="text-xs text-mute">Badlaav sirf admin kar sakte hain</span>}</>}>
      <div className="grid gap-4 lg:grid-cols-2">
        <StatusCard st={st} error={stError} />
        {data.admin ? <TestSend templates={f.templates.flatMap((t) => [t.rcsTemplateId, t.templateNoWhatsApp ?? "", t.templateWebsiteFirst ?? ""].filter(Boolean).map((id) => ({ id, name: t.name ?? "" })))} configured={data.configured} messages={st?.messages ?? []} refresh={reloadStatus} /> : null}
        <Card className="space-y-4 p-4">
          <label className="flex items-center gap-2 font-medium"><input type="checkbox" checked={f.enabled} onChange={(e) => set("enabled", e.target.checked)} /> Campaign ke saath RCS bhi bhejo</label>
          <p className="text-xs text-mute">{data.settings.enabled ? "Abhi ON hai." : "Abhi OFF hai: kisi customer ko RCS nahi jata. Upar wala \"Test bhejo\" phir bhi chalta hai."}</p>
          <p className={`rounded-lg px-3 py-2 text-xs ${f.provider === "authkey" && data.configured ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"}`}>
            {f.provider === "none" ? "Test mode: kuch bhi asli customer ko nahi jayega, sirf log hoga." : data.configured ? "Authkey ki key aur Bot ID Vercel mein set hain." : "Authkey chuna hai, par RCS_API_KEY / RCS_AGENT_ID Vercel mein set nahi: har message fail hoga."}
          </p>
          <Field label="Provider"><select className={inputCls} value={f.provider} onChange={(e) => set("provider", e.target.value as Settings["provider"])}><option value="none">Koi nahi (test mode)</option><option value="authkey">Authkey</option></select></Field>
          <Field label="Tracking variable (optional)" hint="Authkey template ka variable jisme campaign code (R12) jaye, jaise link ke liye. Khaali = nahi bhejte."><input className={inputCls} value={f.trackingVar} placeholder="code" onChange={(e) => set("trackingVar", e.target.value)} /></Field>
          <p className="text-xs text-mute">Authkey webhook (Channel: RCS): <span className="select-all font-mono">{data.appUrl}/api/webhooks/rcs/RCS_WEBHOOK_SECRET</span> (RCS_WEBHOOK_SECRET ki jagah Vercel wali value).</p>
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
          <Field label="Roz ki seema (campaign RCS)" hint="Ek din mein isse zyada RCS nahi, balance bachane ke liye."><input type="number" min={0} className={inputCls + " w-32"} value={f.dailyLimit} onChange={(e) => set("dailyLimit", Number(e.target.value))} /></Field>
          <p className="text-xs text-mute">Niyam: raat 9 se subah 9 tak RCS nahi; STOP / Wrong number / अभी नहीं / DNC ko kabhi nahi; ek lead ko din mein ek se zyada RCS nahi. RCS WhatsApp ki kisi limit mein nahi gina jata.</p>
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
          <h2 className="text-sm font-semibold">RCS template (Authkey ki Template ID)</h2>
          <p className="text-xs text-mute">Template Authkey mein bante aur approve hote hain; yahan sirf unki ID darj karein, phir Save dabayein. &quot;Approved&quot; tab tick karein jab Authkey mein approve ho jaye: bina tick ke campaign mein nahi jayega, test ja sakta hai. &quot;Bina WhatsApp&quot; = jinke number par WhatsApp nahi; &quot;Website pehle&quot; = A/B test ka group B. Dono khaali chhod sakte hain. Variable {"{name}"} = customer ka pehla naam.</p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-line text-left text-xs text-mute">{["Template ID", "Naam", "WhatsApp template (jodi)", "Approved", "Bina WhatsApp: ID", "Website pehle: ID", ""].map((h) => <th key={h} className="px-2 py-2 font-medium">{h}</th>)}</tr></thead>
              <tbody>
                {f.templates.map((t, i) => (
                  <tr key={i} className="border-b border-line/60 last:border-0 align-top">
                    <td className="px-2 py-2"><input aria-label="Template ID" className={inputCls + " min-w-28 py-1"} value={t.rcsTemplateId} onChange={(e) => setRow(i, { rcsTemplateId: e.target.value })} /></td>
                    <td className="px-2 py-2"><input aria-label="Naam" className={inputCls + " min-w-32 py-1"} value={t.name ?? ""} onChange={(e) => setRow(i, { name: e.target.value })} /></td>
                    <td className="px-2 py-2">
                      <select aria-label="WhatsApp template" className={inputCls + " min-w-44 py-1"} value={t.whatsappTemplate} onChange={(e) => setRow(i, { whatsappTemplate: e.target.value })}>
                        <option value="">Koi nahi (sirf test)</option>
                        {[...new Set([...data.whatsappTemplates, t.whatsappTemplate])].filter(Boolean).map((n) => <option key={n} value={n}>{n}</option>)}
                      </select>
                    </td>
                    <td className="px-2 py-2 text-center"><input aria-label="Approved" type="checkbox" checked={!!t.approved} onChange={(e) => setRow(i, { approved: e.target.checked })} /></td>
                    <td className="px-2 py-2"><input aria-label="Bina WhatsApp ID" className={inputCls + " min-w-24 py-1"} value={t.templateNoWhatsApp ?? ""} placeholder="(wahi)" onChange={(e) => setRow(i, { templateNoWhatsApp: e.target.value })} /></td>
                    <td className="px-2 py-2"><input aria-label="Website pehle ID" className={inputCls + " min-w-24 py-1"} value={t.templateWebsiteFirst ?? ""} placeholder="(wahi)" onChange={(e) => setRow(i, { templateWebsiteFirst: e.target.value })} /></td>
                    <td className="px-2 py-2">{data.admin ? <Button kind="danger" className="py-1" onClick={() => set("templates", f.templates.filter((_, k) => k !== i))}>Hatao</Button> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!f.templates.length ? <p className="p-4 text-center text-sm text-mute">Abhi koi RCS template darj nahi hai.</p> : null}
          </div>
          {data.admin ? <Button kind="ghost" onClick={() => set("templates", [...f.templates, { name: "", approved: false, whatsappTemplate: "", rcsTemplateId: "", wideImageUrl: "", text: "" }])}>+ Template jodein</Button> : null}
        </Card>
        {st ? <Activity st={st} /> : null}
      </div>
    </Page>
  );
}
