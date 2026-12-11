import { SessionUser, currentUser } from "./auth";

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
type Ctx<P> = { user: SessionUser; req: Request; params: P; body: Record<string, unknown>; url: URL };
// Roles (owner's rule 11 Dec 2026):
// - admin: everything.
// - agent: inbox, dashboard, leads, visits (the default for a route).
// - manager: ONLY the dashboard, inbox, leads (view) and site visits (view + status). A route lets a
//   manager in only when it says so with { manager: true }. Screens are
//   limited in components/Shell.tsx.

// Wraps a route handler with login check, role check, JSON parsing and
// uniform error responses.
export function route<P = Record<string, string>>(fn: (c: Ctx<P>) => Promise<unknown>, minRole: "agent" | "admin" = "agent", opts: { manager?: boolean } = {}) {
  return async (req: Request, ctx: { params: Promise<P> }) => {
    try {
      const user = await currentUser();
      if (!user) throw new ApiError(401, "Login zaroori hai.");
      const ok = user.role === "admin" || (user.role === "manager" ? !!opts.manager : minRole === "agent");
      if (!ok) throw new ApiError(403, "Aapko iski permission nahi hai.");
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
