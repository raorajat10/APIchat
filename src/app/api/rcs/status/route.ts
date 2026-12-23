import { route } from "@/lib/api";
import { rcsStatus } from "@/lib/rcs";

export const dynamic = "force-dynamic";

// Channel health for /rcs: env set or not, balance, cost, last messages,
// replies and webhook calls. Never a secret. ?fresh=1 asks Authkey again.
export const GET = route(async ({ url }) => rcsStatus(url.searchParams.get("fresh") === "1"), "admin", { manager: true });
