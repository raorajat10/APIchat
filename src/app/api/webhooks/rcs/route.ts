import { handleRcsWebhook } from "@/lib/rcsWebhook";

export const dynamic = "force-dynamic";

// Secret in ?token= or in a header. Authkey needs the [token] route next to this.
export const GET = (req: Request) => handleRcsWebhook(req);
export const POST = (req: Request) => handleRcsWebhook(req);
