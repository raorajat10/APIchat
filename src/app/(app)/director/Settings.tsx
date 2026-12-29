"use client";
import { useState } from "react";
import { Button, Field, Modal, api, inputCls } from "@/components/ui";
import type { DirectorConfig } from "@/lib/director";

export function Settings({ config, managers, onClose, onDone }: { config: DirectorConfig; managers: { id: number; name: string; email: string }[]; onClose: () => void; onDone: () => void }) {
  const [c, setC] = useState<DirectorConfig>(config);
  const [msg, setMsg] = useState("");
  const setTc = (i: number, patch: Partial<DirectorConfig["telecallers"][number]>) => setC({ ...c, telecallers: c.telecallers.map((t, j) => (j === i ? { ...t, ...patch } : t)) });
  async function save() {
    try {
      await api("/api/director", { method: "PUT", body: c });
      onDone();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    }
  }
  return (
    <Modal title="Director dashboard: settings" onClose={onClose}>
      <div className="space-y-4">
        <p className="text-xs text-mute">Har sheet ko service account ke saath <b>Viewer</b> share karna zaroori hai. Sheet ka poora link ya ID, dono chalega.</p>
        <div>
          <div className="mb-1 text-xs font-medium text-mute">Telecallers (naam, sheet, roz ka target: calls / connected / qualified / meetings)</div>
          <div className="space-y-2">
            {c.telecallers.map((t, i) => (
              <div key={i} className="space-y-1.5 rounded-lg border border-line p-2">
                <div className="flex gap-2">
                  <input className={inputCls + " w-28"} value={t.name} onChange={(e) => setTc(i, { name: e.target.value })} placeholder="Naam" />
                  <input className={inputCls} value={t.id} onChange={(e) => setTc(i, { id: e.target.value })} placeholder="Sheet link" />
                  <button className="px-2 text-mute" onClick={() => setC({ ...c, telecallers: c.telecallers.filter((_, j) => j !== i) })} aria-label="Hatayein">✕</button>
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {(["dials", "connected", "qualified", "meetings"] as const).map((k) => (
                    <input key={k} type="number" min={0} title={k} className={inputCls} value={t.target[k]} onChange={(e) => setTc(i, { target: { ...t.target, [k]: Number(e.target.value) } })} />
                  ))}
                </div>
              </div>
            ))}
          </div>
          <button className="mt-2 text-sm text-brand" onClick={() => setC({ ...c, telecallers: [...c.telecallers, { name: "", id: "", target: { dials: 120, connected: 60, qualified: 10, meetings: 5 } }] })}>+ Telecaller jodein</button>
        </div>
        <Field label="Tushar ki TL sales sheet"><input className={inputCls} value={c.salesSheet} onChange={(e) => setC({ ...c, salesSheet: e.target.value })} /></Field>
        <Field label="Loan Manager sheet"><input className={inputCls} value={c.loanSheet} onChange={(e) => setC({ ...c, loanSheet: e.target.value })} /></Field>
        <Field label="Website Leads sheet (ads; tab 'Ad Spend' mein kharcha)"><input className={inputCls} value={c.adsSheet ?? ""} onChange={(e) => setC({ ...c, adsSheet: e.target.value })} /></Field>
        <Field label="Complaint Desk sheet (banne ke baad)"><input className={inputCls} value={c.complaintSheet} onChange={(e) => setC({ ...c, complaintSheet: e.target.value })} placeholder="Khaali = abhi nahi" /></Field>
        <div>
          <div className="mb-1 text-xs font-medium text-mute">Kaun dekh sakta hai (admin hamesha). Koi tick nahi = har manager.</div>
          {managers.length ? managers.map((m) => (
            <label key={m.id} className="flex items-center gap-2 py-1 text-sm">
              <input type="checkbox" checked={c.access.includes(m.id)} onChange={(e) => setC({ ...c, access: e.target.checked ? [...c.access, m.id] : c.access.filter((x) => x !== m.id) })} />
              {m.name} <span className="text-xs text-mute">{m.email}</span>
            </label>
          )) : <p className="text-sm text-mute">Koi manager user nahi hai. Team page par Deepak ji ka user (role: manager) banayein.</p>}
        </div>
        <div className="flex items-center gap-3"><Button onClick={save}>Save</Button><span className="text-sm text-accent">{msg}</span></div>
      </div>
    </Modal>
  );
}
