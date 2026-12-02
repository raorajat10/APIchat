import { SessionUser, currentUser } from "./auth";

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
type Ctx<P> = { user: SessionUser; req: Request; params: P; body: Record<string, unknown>; url: URL };
const RANK = { agent: 1, manager: 2, admin: 3 } as const;

// Wraps a route handler with login check, role check, JSON parsing and
// uniform error responses.
export function route<P = Record<string, string>>(fn: (c: Ctx<P>) => Promise<unknown>, minRole: keyof typeof RANK = "agent") {
  return async (req: Request, ctx: { params: Promise<P> }) => {
    try {
      const user = await currentUser();
      if (!user) throw new ApiError(401, "Login zaroori hai.");
      if (RANK[user.role] < RANK[minRole]) throw new ApiError(403, "Aapko iski permission nahi hai.");
      let body: Record<string, unknown> = {};
      if (req.method !== "GET" && req.method !== "HEAD") {
        const raw = await req.text();
        if (raw) {
          try {
            body = JSON.parse(raw);
          } catch {
            throw new ApiError(400, "Invalid JSON");
          }
        }
      }
      const data = await fn({ user, req, params: await ctx.params, body, url: new URL(req.url) });
      return Response.json(data ?? { ok: true });
    } catch (e) {
      if (e instanceof ApiError) return Response.json({ error: e.message }, { status: e.status });
      console.error(e);
      return Response.json({ error: "Server error. Dobara try karein." }, { status: 500 });
    }
  };
}

export const str = (v: unknown, max = 500) => (typeof v === "string" ? v.trim().slice(0, max) : "");
export const STAGES = ["New", "Qualified", "Interested", "Hot", "Visit booked", "Quote sent", "Converted", "Not now", "Opted out", "Wrong number"];
