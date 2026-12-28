"use client";
import { useEffect, useRef, useState } from "react";
import { Badge, Button, api, inputCls, phone, useLoad, when } from "@/components/ui";

type Chat = { id: number; wa_id: string; name: string; profile_name: string; stage: string; starred: boolean; needs_human: boolean; chat_status: string; unread_count: number; last_message_text: string; last_message_dir: string; last_message_at: string; last_inbound_at: string | null; assigned_name: string | null; snoozed?: boolean };
type Msg = { id: number; direction: string; type: string; body: string; payload: { kind?: string; text?: string; buttons?: { id: string; title: string }[]; rows?: { id: string; title: string }[] } | null; status: string; error: string; sent_by: string; created_at: string };
type Note = { id: number; type?: string; label: string; button: string; created_at: string };
type Detail = { contact: Chat & { area: string; notes: string; opt_in: boolean; assigned_to: number | null; source: string; snoozed_until: string | null }; messages: Msg[]; notes: Note[]; visits: { id: number; area: string; visit_date: string; slot: string; status: string; reschedules?: number }[]; window_open: boolean; now: number };
type Me = { team: { id: number; name: string }[]; stages: string[]; dryRun: boolean };

const FILTERS = [
  ["all", "Sab"], ["needs", "Jawab baaki"], ["unread", "Unread"], ["mine", "Meri chats"], ["window", "24h window khuli"], ["snoozed", "Snoozed"], ["starred", "Starred"], ["closed", "Closed"],
];
const displayName = (c: { name: string; profile_name: string; wa_id: string }) => c.name || c.profile_name || phone(c.wa_id);
const TICK: Record<string, string> = { sent: "✓", delivered: "✓✓", read: "✓✓", failed: "!" };

export default function Inbox() {
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [sel, setSel] = useState<number | null>(null);
  // /inbox?chat=<contact id> opens that chat (link from the Director dashboard's lead lists)
  useEffect(() => {
    const id = Number(new URLSearchParams(window.location.search).get("chat"));
    const t = Number.isInteger(id) && id > 0 ? setTimeout(() => setSel(id), 0) : undefined;
    return () => clearTimeout(t);
  }, []);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const { data: me } = useLoad<Me>("/api/me");
  const canned = useLoad<{ replies: { id: number; title: string; body: string }[] }>("/api/canned");
  const list = useLoad<{ chats: Chat[] }>(`/api/chats?filter=${filter}&q=${encodeURIComponent(search)}`, 5000);
  const chat = useLoad<Detail>(sel ? `/api/chats/${sel}` : null, 4000);
  const box = useRef<HTMLDivElement>(null);
  const count = chat.data?.messages.length ?? 0;
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [count, sel]);

  const c = chat.data?.contact;
  const open = !!chat.data?.window_open;

  async function patch(body: Record<string, unknown>) {
    if (!sel) return;
    try {
      await api(`/api/chats/${sel}`, { method: "PATCH", body });
      chat.reload();
      list.reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }
  async function send() {
    if (!sel || !text.trim()) return;
    setBusy(true);
    setErr("");
    try {
      await api(`/api/chats/${sel}/send`, { body: { text } });
      setText("");
      chat.reload();
      list.reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  }
  // Test mode only: tap a bot button as if the customer did.
  async function simulate(body: Record<string, unknown>) {
    if (!c) return;
    try {
      await api("/api/dev/simulate", { body: { mobile: c.wa_id, ...body } });
      chat.reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <div className="flex h-full min-h-0">
      <section className={`${sel ? "hidden md:flex" : "flex"} w-full shrink-0 flex-col border-r border-line bg-white md:w-80`}>
        <div className="space-y-2 border-b border-line p-3">
          <input className={inputCls} placeholder="Naam ya number se dhundhein" value={search} onChange={(e) => setSearch(e.target.value)} />
          <div className="flex gap-1.5 overflow-x-auto pb-0.5">
            {FILTERS.map(([k, label]) => (
              <button key={k} onClick={() => setFilter(k)} className={`whitespace-nowrap rounded-full border px-2.5 py-1 text-xs ${filter === k ? "border-brand bg-brand-soft font-medium text-brand" : "border-line text-mute hover:bg-canvas"}`}>{label}</button>
            ))}
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          {(list.data?.chats ?? []).map((x) => (
            <button key={x.id} onClick={() => { setSel(x.id); setErr(""); }} className={`flex w-full gap-2.5 border-b border-line/60 px-3 py-2.5 text-left hover:bg-canvas ${sel === x.id ? "bg-brand-soft" : ""}`}>
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-300 text-sm font-semibold text-white">{displayName(x).replace(/[^A-Za-zऀ-ॿ]/g, "").charAt(0).toUpperCase() || "#"}</div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1">
                  <span className="truncate font-medium">{x.starred ? "★ " : ""}{displayName(x)}</span>
                  <span className="ml-auto shrink-0 text-[11px] text-mute">{when(x.last_message_at)}</span>
                </div>
                <div className="truncate text-xs text-mute">{x.last_message_dir === "out" ? "Aap: " : ""}{x.last_message_text}</div>
                <div className="mt-1 flex items-center gap-1">
                  <Badge>{x.stage}</Badge>
                  {x.snoozed ? <Badge tone="bg-violet-100 text-violet-700">Snoozed</Badge> : x.needs_human && x.chat_status === "open" ? <Badge tone="bg-red-100 text-red-700">Jawab baaki</Badge> : null}
                  {x.unread_count ? <span className="ml-auto rounded-full bg-accent px-1.5 text-[11px] font-semibold text-white">{x.unread_count}</span> : null}
                </div>
              </div>
            </button>
          ))}
          {list.data && !list.data.chats.length ? <p className="p-6 text-center text-sm text-mute">Yahan abhi koi chat nahi hai.</p> : null}
        </div>
      </section>

      <section className={`${sel ? "flex" : "hidden md:flex"} min-w-0 flex-1 flex-col`}>
        {!c ? (
          <div className="flex flex-1 items-center justify-center p-6 text-center text-sm text-mute">{sel ? "Load ho raha hai..." : "Left side se koi chat chunein."}</div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 border-b border-line bg-white px-4 py-2.5">
              <button className="rounded-md border border-line px-2 py-1 md:hidden" onClick={() => setSel(null)} aria-label="Back">←</button>
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold">{displayName(c)}</div>
                <div className="text-xs text-mute">{phone(c.wa_id)}{c.area ? " · " + c.area : ""}</div>
              </div>
              <Button kind="ghost" onClick={() => patch({ starred: !c.starred })}>{c.starred ? "★ Starred" : "☆ Star"}</Button>
              <select className="rounded-lg border border-line bg-white px-2 py-2 text-sm" value="" onChange={(e) => e.target.value !== "" && patch({ snooze_hours: Number(e.target.value) })} aria-label="Snooze">
                <option value="">{c.snoozed_until && new Date(c.snoozed_until).getTime() > chat.data!.now ? "Snoozed" : "Snooze"}</option>
                <option value="1">1 ghanta</option><option value="3">3 ghante</option><option value="24">Kal tak</option><option value="72">3 din</option><option value="0">Snooze hatayein</option>
              </select>
              <Button kind="ghost" onClick={() => patch({ chat_status: c.chat_status === "closed" ? "open" : "closed" })}>{c.chat_status === "closed" ? "Reopen" : "Close chat"}</Button>
            </div>
            <div ref={box} className="min-h-0 flex-1 space-y-2 overflow-auto bg-[#eef1f5] p-4">
              {chat.data!.messages.map((m, i) => {
                const last = i === chat.data!.messages.length - 1;
                const next = chat.data!.messages[i + 1];
                // Limit notes that happened after this message and before the next one.
                const notes = (chat.data!.notes ?? []).filter((n) => n.created_at >= m.created_at && (!next || n.created_at < next.created_at)).reverse();
                const opts = m.direction === "out" ? [...(m.payload?.buttons ?? []), ...(m.payload?.rows ?? [])] : [];
                return (
                  <div key={m.id}>
                  <div className={`flex ${m.direction === "out" ? "justify-end" : "justify-start"}`}>
                    <div className={`max-w-[78%] rounded-2xl px-3 py-2 shadow-sm ${m.direction === "out" ? (m.status === "failed" ? "rounded-tr-sm bg-red-100" : "rounded-tr-sm bg-[#dcf1ff]") : "rounded-tl-sm bg-white"}`}>
                      {m.direction === "in" ? <Media m={m} live={!me?.dryRun} /> : null}
                      <div className="whitespace-pre-wrap break-words">{opts.length ? m.payload?.text : m.body}</div>
                      {opts.length ? (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {opts.map((o) => (
                            <button key={o.id} disabled={!me?.dryRun || !last} onClick={() => simulate({ replyId: o.id, text: o.title })} title={me?.dryRun && last ? "Test: customer ki tarah dabayein" : ""} className={`rounded-lg border border-brand/30 bg-white px-2.5 py-1 text-xs font-medium text-brand ${me?.dryRun && last ? "hover:bg-brand-soft" : "cursor-default opacity-80"}`}>{o.title}</button>
                          ))}
                        </div>
                      ) : null}
                      <div className="mt-1 text-right text-[10.5px] text-mute">
                        {m.direction === "out" && m.sent_by ? m.sent_by + " · " : ""}
                        {when(m.created_at)} {m.direction === "out" ? <span className={m.status === "read" ? "text-brand" : m.status === "failed" ? "text-accent" : ""}>{TICK[m.status] ?? ""}</span> : null}
                        {m.error ? <span className="text-accent"> {m.error}</span> : null}
                      </div>
                    </div>
                  </div>
                  {notes.map((n) => (
                    <div key={"n" + n.id} className="my-1.5 text-center text-[11px] text-mute">
                      <span className="rounded-full bg-white/70 px-2.5 py-0.5">{n.type === "brochure_sent" ? "📘 " + n.label : "🤖 Bot ne jawab nahi diya: " + n.label} · {when(n.created_at)}</span>
                    </div>
                  ))}
                  </div>
                );
              })}
            </div>
            {err ? <div className="border-t border-red-200 bg-red-50 px-4 py-2 text-sm text-accent">{err}</div> : null}
            {!open ? <div className="border-t border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800">24 ghante ki window band hai. Is customer ko ab sirf approved template (campaign) bheja ja sakta hai.</div> : null}
            <div className="flex items-end gap-2 border-t border-line bg-white p-3">
              {canned.data?.replies.length ? (
                <select className="h-11 w-28 shrink-0 rounded-lg border border-line bg-white px-2 text-sm" value="" disabled={!open} aria-label="Quick reply"
                  onChange={(e) => { const r = canned.data!.replies.find((x) => String(x.id) === e.target.value); if (r) setText(r.body.replace(/\{name\}/g, (c.name || c.profile_name || "").split(" ")[0] || "जी")); }}>
                  <option value="">Quick reply</option>
                  {canned.data.replies.map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}
                </select>
              ) : null}
              <textarea className={inputCls + " h-11 max-h-36 resize-none"} placeholder={open ? "Reply likhein (Ctrl + Enter se bhejein)" : "Window band hai"} disabled={!open} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.ctrlKey && e.key === "Enter") send(); }} />
              <Button onClick={send} disabled={!open || busy || !text.trim()}>Send</Button>
            </div>
          </>
        )}
      </section>

      {c ? (
        <aside className="hidden w-72 shrink-0 space-y-4 overflow-auto border-l border-line bg-white p-4 xl:block">
          <Side label="Naam"><input className={inputCls} defaultValue={c.name} key={"n" + c.id} placeholder={c.profile_name || "Customer ka naam"} onBlur={(e) => e.target.value !== c.name && patch({ name: e.target.value })} /></Side>
          <Side label="Stage">
            <select className={inputCls} value={c.stage} onChange={(e) => patch({ stage: e.target.value })}>{(me?.stages ?? [c.stage]).map((s) => <option key={s}>{s}</option>)}</select>
          </Side>
          <Side label="Assigned to">
            <select className={inputCls} value={c.assigned_to ?? ""} onChange={(e) => patch({ assigned_to: e.target.value || null })}>
              <option value="">Koi nahi</option>
              {(me?.team ?? []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </Side>
          <Side label="Area"><input className={inputCls} defaultValue={c.area} key={"a" + c.id} onBlur={(e) => e.target.value !== c.area && patch({ area: e.target.value })} /></Side>
          <Side label="Marketing opt-in">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={c.opt_in} onChange={(e) => patch({ opt_in: e.target.checked })} /> Customer ne message lene ki haan ki hai</label>
          </Side>
          <Side label="Notes (sirf team ko dikhega)"><textarea className={inputCls + " h-20"} defaultValue={c.notes} key={"t" + c.id} onBlur={(e) => e.target.value !== c.notes && patch({ notes: e.target.value })} /></Side>
          <Side label="Site visits">
            {chat.data!.visits.length ? chat.data!.visits.map((v) => (
              <div key={v.id} className="mb-1.5 rounded-lg border border-line p-2 text-xs"><div className="font-medium">{v.visit_date} · {v.slot}</div><div className="text-mute">{v.area} · {v.status}</div></div>
            )) : <p className="text-xs text-mute">Abhi koi visit book nahi hai.</p>}
          </Side>
          {c.needs_human ? <Button kind="ghost" className="w-full" onClick={() => patch({ needs_human: false })}>Jawab de diya (flag hatayein)</Button> : null}
          {me?.dryRun ? (
            <Side label="Test: customer ki tarah message">
              <SimBox onSend={(t, button) => simulate({ text: t, button })} />
            </Side>
          ) : null}
        </aside>
      ) : null}
    </div>
  );
}

// Photo / PDF / voice note sent by the customer, loaded through our server.
function Media({ m, live }: { m: Msg; live: boolean }) {
  if (!["image", "sticker", "audio", "video", "document"].includes(m.type) || !live) return null;
  const src = `/api/media/${m.id}`;
  if (m.type === "image" || m.type === "sticker") {
    return (
      <a href={src} target="_blank" rel="noreferrer" className="mb-1 block">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt="Customer ki photo" className="max-h-64 rounded-lg" loading="lazy" />
      </a>
    );
  }
  if (m.type === "audio") return <audio controls src={src} className="mb-1 max-w-full" />;
  return <a href={src} target="_blank" rel="noreferrer" className="mb-1 inline-block rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-xs font-medium text-brand">📎 {m.type === "video" ? "Video dekhein" : "File kholein"}</a>;
}

function Side({ label, children }: { label: string; children: React.ReactNode }) {
  return (<div><div className="mb-1 text-xs font-medium text-mute">{label}</div>{children}</div>);
}

function SimBox({ onSend }: { onSend: (text: string, button: boolean) => void }) {
  const [t, setT] = useState("");
  return (
    <div className="space-y-1.5">
      <input className={inputCls} value={t} onChange={(e) => setT(e.target.value)} placeholder="Customer ka message" />
      <div className="flex flex-wrap gap-1.5">
        <Button kind="ghost" onClick={() => { if (t.trim()) { onSend(t, false); setT(""); } }}>Text bhejein</Button>
        <Button kind="ghost" onClick={() => onSend("साइट विज़िट बुक करें", true)}>Visit button</Button>
        <Button kind="ghost" onClick={() => onSend("और जानकारी", true)}>Info button</Button>
      </div>
    </div>
  );
}
