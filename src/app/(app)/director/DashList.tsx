"use client";
import { useEffect, useState } from "react";
import { useLoad } from "@/components/ui";
import { CallRow, FvRow } from "@/lib/review";
import { ListOverlay } from "./Review";
import type { DashPick } from "./parts";

// The list behind a Dashboard number: read from the sheet on click with the filter that counts
// (dashList in lib/director.ts). If the sheet changed since the report, say so and update it.
export function DashList({ pick, today, at, onClose, onStale }: { pick: DashPick; today: string; at: string; onClose: () => void; onStale: () => void }) {
  // The rows the number was counted from (no new Google read). Frozen: a page refresh must not reload an open list.
  const [reportAt] = useState(at);
  const { data, error } = useLoad<{ calls?: CallRow[]; fv?: FvRow[]; error?: string }>(`/api/director?part=list&key=${encodeURIComponent(pick.key)}&when=${pick.when ?? "today"}&tc=${encodeURIComponent(pick.tc ?? "")}&at=${encodeURIComponent(reportAt)}`);
  const n = data ? (data.fv ?? data.calls ?? []).length : null;
  const stale = n !== null && n !== pick.n && !data?.error;
  useEffect(() => {
    if (stale) onStale();
    // once per opened list
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stale]);
  const failed = !n && data?.error; // nothing could be read: say why, not "(0)"
  const note = data?.error ? data.error : stale ? `Sheet abhi badli hai: ${pick.n} se ${n} ho gaya. Dashboard bhi update ho raha hai.` : pick.key === "meetings" ? "Jis din customer ne haan ki, usi din gini. Purani meeting par dobara call isme nahi." : undefined;
  return <ListOverlay today={today} onClose={onClose} o={{ title: pick.title, note: failed ? undefined : note, fv: data?.fv, calls: data?.calls, loading: failed ? failed : data ? undefined : error || "Sheet se list aa rahi hai..." }} />;
}
