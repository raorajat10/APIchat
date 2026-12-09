import { autoTick } from "@/lib/autoCampaign";
import { campaignTick } from "@/lib/campaigns";
import { currentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Called every minute by the host's scheduler (Authorization: Bearer CRON_SECRET),
// or by a logged-in manager pressing "Send next batch".
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const bearer = req.headers.get("authorization");
  let allowed = !!secret && bearer === `Bearer ${secret}`;
  if (!allowed) {
    const u = await currentUser();
    allowed = !!u && u.role !== "agent";
  }
  if (!allowed) return new Response("Unauthorized", { status: 401 });
  // The daily auto campaign first (it may create today's run), then the next batch.
  const auto = await autoTick().catch((e) => ({ note: "auto failed: " + (e instanceof Error ? e.message : String(e)) }));
  return Response.json({ ...(await campaignTick()), auto });
}
