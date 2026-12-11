"use client";
import { useState } from "react";
import { Badge, Button, Card, Field, Modal, Page, api, inputCls, useLoad } from "@/components/ui";

type U = { id: number; name: string; email: string; role: string; active: boolean };
export default function Team() {
  const { data, reload, error } = useLoad<{ users: U[] }>("/api/users");
  const [show, setShow] = useState(false);
  const [f, setF] = useState({ name: "", email: "", password: "", role: "agent" });
  const [msg, setMsg] = useState("");
  async function save(body: Record<string, unknown>) {
    try {
      await api("/api/users", { body });
      setShow(false);
      setMsg("");
      reload();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    }
  }
  return (
    <Page title="Team" sub="Admin: sab kuch. Agent: inbox, dashboard, leads, visits. Manager: sirf dashboard, inbox, leads aur site visits (visit ka status badal sakta hai)." actions={<Button onClick={() => setShow(true)}>+ Naya member</Button>}>
      {error ? <p className="mb-3 text-sm text-accent">{error}</p> : null}
      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-line text-left text-xs text-mute">{["Naam", "Email", "Role", "Status", ""].map((h) => <th key={h} className="px-3 py-2.5 font-medium">{h}</th>)}</tr></thead>
          <tbody>{(data?.users ?? []).map((u) => (
            <tr key={u.id} className="border-b border-line/60 last:border-0">
              <td className="px-3 py-2 font-medium">{u.name}</td><td className="px-3 py-2">{u.email}</td>
              <td className="px-3 py-2"><select className={inputCls + " w-32 py-1"} value={u.role} onChange={(e) => save({ id: u.id, role: e.target.value, active: u.active })}><option>agent</option><option>manager</option><option>admin</option></select></td>
              <td className="px-3 py-2">{u.active ? <Badge tone="bg-emerald-100 text-emerald-700">Active</Badge> : <Badge>Band</Badge>}</td>
              <td className="px-3 py-2 text-right"><Button kind="ghost" onClick={() => save({ id: u.id, role: u.role, active: !u.active })}>{u.active ? "Band karein" : "Chalu karein"}</Button></td>
            </tr>))}</tbody>
        </table>
      </Card>
      <p className="mt-2 text-sm text-accent">{!show ? msg : ""}</p>
      {show ? (
        <Modal title="Naya team member" onClose={() => setShow(false)}>
          <div className="space-y-3">
            <Field label="Naam"><input className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
            <Field label="Email"><input className={inputCls} type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
            <Field label="Password (8+ akshar)" hint="Member ko khud batayein; baad mein admin badal sakta hai."><input className={inputCls} type="password" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
            <Field label="Role"><select className={inputCls} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}><option>agent</option><option>manager</option><option>admin</option></select></Field>
            <div className="flex items-center gap-3"><Button onClick={() => save(f)}>Add karein</Button><span className="text-sm text-accent">{msg}</span></div>
          </div>
        </Modal>
      ) : null}
    </Page>
  );
}
