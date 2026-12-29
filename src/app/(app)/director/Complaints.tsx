"use client";
import type { DirectorReport } from "@/lib/director";
import { Empty, Fill, List, ScrollCard, Tile } from "./parts";

export function Complaints({ c }: { c: DirectorReport["complaints"] }) {
  if (!c.configured) return <Empty text="Complaint Desk abhi bana nahi hai. Banne ke baad Settings mein uski sheet ka link daalte hi yahan open / late complaints dikhengi." />;
  if (!c.ok) return <Empty text="Complaint sheet nahi padhi ja saki." />;
  return (
    <Fill>
      <div className="grid shrink-0 grid-cols-3 gap-3">
        <Tile label="Open" value={c.open} sub={`Kul ${c.total}`} />
        <Tile label="3 din se zyada" value={c.overdue} sub="late" tone={c.overdue ? "bad" : undefined} />
        <Tile label="Band hui (mahina)" value={c.closedMonth} sub="" />
      </div>
      <ScrollCard title="Open complaints" note="Complaint Desk sheet se.">
        <List empty="Koi open complaint nahi." rows={c.list.map((x) => [x.customer || "—", `${x.issue} · ${x.owner || "kisi ko nahi di"}`, <span key="s" className={x.age > 3 ? "text-accent" : ""}>{x.status} · {x.age} din</span>])} />
      </ScrollCard>
    </Fill>
  );
}
