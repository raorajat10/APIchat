"use client";
import { useState } from "react";
import { Button, Card, Field, Page, api, inputCls, useLoad } from "@/components/ui";

type Flow = { enabled: boolean; areas: string[]; slots: string[]; daysAhead: number; closedWeekdays: number[]; visitOwnerUserId: number | null; brochureUrl: string; welcomeTemplate: string; welcomeImageUrl: string; limits: Record<string, number>; text: Record<string, string> };
// Per-contact limits on the bot's own messages. Team replies are never counted.
const LIMITS: [string, string][] = [
  ["infoTopicPer7d", "Purane buttons: subsidy / loan / bachat (7 din mein)"],
  ["visitStartsPer7d", "Booking shuru karna (7 din mein)"], ["bookingReminderPer7d", "'Booking pehle se hai' message (7 din mein)"],
  ["reschedulesPerBooking", "Ek booking ka samay badalna (kitni baar)"], ["callbackPer24h", "'Call karein' ka jawab (24 ghante mein)"],
  ["handoverPer24h", "Likhe sawal par jawab (24 ghante mein)"], ["welcomePer7d", "'Hi' par poster + button wala welcome (7 din mein, 0 = band)"], ["doubleTapSeconds", "Double tap: itne second mein same button ignore"],
  ["autoPer24h", "Kul auto messages (24 ghante mein)"], ["autoPer7d", "Kul auto messages (7 din mein)"], ["capPauseHours", "Kul limit ke baad bot ruke (ghante)"],
];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const TEXTS: [string, string][] = [
  ["askArea", "Area poochne ka message"], ["askDate", "Din poochne ka message"], ["askSlot", "Samay poochne ka message"],
  ["confirm", "Confirm message ({area} {date} {slot})"], ["booked", "Booking ho jaane ka message"], ["callback", "'Call karein' ka jawab"],
  ["notNow", "'Abhi nahi' ka jawab"], ["welcome", "'Hi' / pehla message aane par welcome (poster + button ke saath)"], ["handover", "Sawal aane par (team ko handover)"],
  ["infoSubsidy", "Jaankari: subsidy"], ["infoLoan", "Jaankari: loan / EMI"], ["infoSavings", "Jaankari: bachat"],
  ["brochure", "'और जानकारी': brochure PDF ke saath message"], ["brochureReminder", "'और जानकारी' dobara: ek baar yaad (phir bot chup)"],
  ["optIn", "START likhne par"], ["existingBooking", "Booking pehle se hai ({area} {date} {slot}), 'समय बदलें' button ke saath"],
  ["rescheduleHandover", "Samay badalne ki limit poori hone par"], ["capHandover", "Kul auto-message limit poori hone par"],
];

export default function FlowPage() {
  const { data } = useLoad<{ flow: Flow }>("/api/flow");
  if (!data) return <Page title="Auto-reply flow">Load ho raha hai...</Page>;
  return <Editor initial={data.flow} />;
}

function Editor({ initial }: { initial: Flow }) {
  const { data: me } = useLoad<{ team: { id: number; name: string }[] }>("/api/me");
  const [f, setF] = useState<Flow>(initial);
  const [msg, setMsg] = useState("");
  async function save() {
    try {
      await api("/api/flow", { method: "PUT", body: f });
      setMsg("Save ho gaya.");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    }
  }
  return (
    <Page title="Auto-reply flow" sub="Button se site visit booking: Area → Din → Samay → Confirm → Sheet" actions={<><span className="text-sm text-mute">{msg}</span><Button onClick={save}>Save</Button></>}>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="space-y-4 p-4">
          <label className="flex items-center gap-2 font-medium"><input type="checkbox" checked={f.enabled} onChange={(e) => setF({ ...f, enabled: e.target.checked })} /> Auto-reply chalu rakhein</label>
          <Field label="Areas (har line mein ek, 9 tak)" hint="List mein 'Koi aur area' apne aap judta hai."><textarea className={inputCls + " h-44"} value={f.areas.join("\n")} onChange={(e) => setF({ ...f, areas: e.target.value.split("\n") })} /></Field>
          <Field label="Time slots (har line mein ek, 20 akshar tak)" hint="3 tak slot button bante hain, zyada ho to list."><textarea className={inputCls + " h-24"} value={f.slots.join("\n")} onChange={(e) => setF({ ...f, slots: e.target.value.split("\n") })} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Kitne din aage tak booking"><input type="number" min={1} max={10} className={inputCls} value={f.daysAhead} onChange={(e) => setF({ ...f, daysAhead: Number(e.target.value) })} /></Field>
            <Field label="Visit ka owner (TL)"><select className={inputCls} value={f.visitOwnerUserId ?? ""} onChange={(e) => setF({ ...f, visitOwnerUserId: e.target.value ? Number(e.target.value) : null })}><option value="">Koi nahi</option>{(me?.team ?? []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></Field>
          </div>
          <Field label="Brochure PDF ka link ('और जानकारी' par jaata hai)" hint="Khaali chhodein to app wala brochure (sarvatra-brochure-hindi.pdf) jaayega.">
            <div className="flex gap-2"><input className={inputCls} value={f.brochureUrl} onChange={(e) => setF({ ...f, brochureUrl: e.target.value })} /><a href={f.brochureUrl} target="_blank" rel="noreferrer" className="shrink-0 self-center text-sm text-brand underline">Kholein</a></div>
          </Field>
          <Field label="'Hi' par jaane wala template (Meta ka naam)" hint="Yeh asli template jaata hai. Jisko brochure mil chuka (ya khaali chhodne par sabko) wahi poster + button free message mein.">
            <input className={inputCls} value={f.welcomeTemplate} onChange={(e) => setF({ ...f, welcomeTemplate: e.target.value })} placeholder="sarvatra_visit_zero_investment" />
          </Field>
          <Field label="Welcome poster ka link (template ki header image)" hint="Template wali image hi rakhein. Khaali = wa_poster_zero_investment.jpg">
            <div className="flex gap-2"><input className={inputCls} value={f.welcomeImageUrl} onChange={(e) => setF({ ...f, welcomeImageUrl: e.target.value })} /><a href={f.welcomeImageUrl} target="_blank" rel="noreferrer" className="shrink-0 self-center text-sm text-brand underline">Kholein</a></div>
          </Field>
          <Field label="Chhutti ke din (in dino visit nahi)">
            <div className="flex flex-wrap gap-1.5">{DAYS.map((d, i) => (<button key={d} type="button" onClick={() => setF({ ...f, closedWeekdays: f.closedWeekdays.includes(i) ? f.closedWeekdays.filter((x) => x !== i) : [...f.closedWeekdays, i] })} className={`rounded-full border px-3 py-1 text-xs ${f.closedWeekdays.includes(i) ? "border-accent bg-red-50 font-medium text-accent" : "border-line text-mute"}`}>{d}</button>))}</div>
          </Field>
        </Card>
        <Card className="space-y-3 p-4">
          <h2 className="text-sm font-semibold">Bot ke messages</h2>
          {TEXTS.map(([k, label]) => (<Field key={k} label={label}><textarea className={inputCls + " h-20"} value={f.text[k] ?? ""} onChange={(e) => setF({ ...f, text: { ...f.text, [k]: e.target.value } })} /></Field>))}
        </Card>
        <Card className="space-y-3 p-4 lg:col-span-2">
          <h2 className="text-sm font-semibold">Bot ki limits (har customer ke liye)</h2>
          <p className="text-xs text-mute">Bot ka har message paid hai. Limit poori hone par bot chup rehta hai aur Inbox mein note dikhta hai. Team ke reply kabhi nahi gine jaate. Kul limit ka aakhri message team ko handover ke liye rakha jaata hai.</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {LIMITS.map(([k, label]) => (
              <Field key={k} label={label}><input type="number" min={0} className={inputCls} value={f.limits?.[k] ?? ""} onChange={(e) => setF({ ...f, limits: { ...f.limits, [k]: Number(e.target.value) } })} /></Field>
            ))}
          </div>
        </Card>
        <Canned />
      </div>
    </Page>
  );
}

// Quick replies the team picks in the inbox. {name} becomes the customer's first name.
function Canned() {
  const { data, reload } = useLoad<{ replies: { id: number; title: string; body: string }[] }>("/api/canned");
  const [t, setT] = useState({ title: "", body: "" });
  const [msg, setMsg] = useState("");
  async function add() {
    try {
      await api("/api/canned", { body: t });
      setT({ title: "", body: "" });
      setMsg("");
      reload();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    }
  }
  async function del(id: number) {
    if (!confirm("Yeh quick reply hatayein?")) return;
    await api(`/api/canned?id=${id}`, { method: "DELETE" }).catch(() => {});
    reload();
  }
  return (
    <Card className="space-y-3 p-4 lg:col-span-2">
      <h2 className="text-sm font-semibold">Inbox quick replies</h2>
      <p className="text-xs text-mute">Team inbox mein ek click se yeh message bhar sakti hai. {"{name}"} likhne par customer ka pehla naam aa jayega.</p>
      {(data?.replies ?? []).map((r) => (
        <div key={r.id} className="flex items-start gap-2 rounded-lg border border-line p-2 text-sm">
          <div className="min-w-0 flex-1"><div className="font-medium">{r.title}</div><div className="whitespace-pre-wrap text-xs text-mute">{r.body}</div></div>
          <Button kind="danger" onClick={() => del(r.id)}>Hatayein</Button>
        </div>
      ))}
      <div className="grid gap-2 sm:grid-cols-[180px_1fr_auto]">
        <input className={inputCls} placeholder="Title (jaise: Address)" value={t.title} onChange={(e) => setT({ ...t, title: e.target.value })} />
        <textarea className={inputCls + " h-11"} placeholder="Message" value={t.body} onChange={(e) => setT({ ...t, body: e.target.value })} />
        <Button onClick={add} disabled={!t.title.trim() || !t.body.trim()}>Jodein</Button>
      </div>
      {msg ? <p className="text-sm text-accent">{msg}</p> : null}
    </Card>
  );
}
