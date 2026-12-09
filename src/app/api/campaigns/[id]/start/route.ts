import { after } from "next/server";
import { one, q } from "@/db";
import { ApiError, route } from "@/lib/api";
import { kickCampaigns } from "@/lib/campaigns";

// action: start | pause | cancel
export const POST = route<{ id: string }>(async ({ params, body }) => {
  const id = Number(params.id);
  const c = await one<{ status: string }>("SELECT status FROM campaigns WHERE id = $1", [id]);
  if (!c) throw new ApiError(404, "Campaign nahi mila.");
  const action = String(body.action || "start");
  if (action === "start") {
    if (!["draft", "paused"].includes(c.status)) throw new ApiError(400, "Yeh campaign pehle se chal raha hai ya poora ho chuka hai.");
    const n = await one<{ n: number }>("SELECT count(*)::int AS n FROM campaign_recipients WHERE campaign_id = $1 AND status = 'pending'", [id]);
    if (!n?.n) throw new ApiError(400, "Is campaign mein koi eligible lead nahi hai (sab STOP / wrong number / weekly limit).");
    await q("UPDATE campaigns SET status = 'running' WHERE id = $1", [id]);
    // First batch right away (quiet hours and limits still apply).
    after(() => kickCampaigns(true));
  } else if (action === "pause") {
    await q("UPDATE campaigns SET status = 'paused' WHERE id = $1 AND status = 'running'", [id]);
  } else if (action === "cancel") {
    await q("UPDATE campaign_recipients SET status = 'skipped', error = 'cancelled' WHERE campaign_id = $1 AND status = 'pending'", [id]);
    await q("UPDATE campaigns SET status = 'done' WHERE id = $1", [id]);
  } else throw new ApiError(400, "Action galat hai.");
  return { ok: true };
}, "manager");
