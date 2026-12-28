import { handleRcsWebhook } from "@/lib/rcsWebhook";

export const dynamic = "force-dynamic";

// /api/webhooks/rcs/<RCS_WEBHOOK_SECRET>: the URL to save on Authkey's panel.
type Ctx = { params: Promise<{ token: string }> };
const handle = async (req: Request, { params }: Ctx) => handleRcsWebhook(req, (await params).token);
export const GET = handle;
export const POST = handle;
