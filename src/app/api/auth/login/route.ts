import { one, q } from "@/db";
import { login } from "@/lib/auth";

// Failed attempts are kept in the database so the limit holds even when the
// host runs several server instances (serverless).
const MAX_TRIES = 5;

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { email?: string; password?: string };
  const email = String(body.email ?? "").trim().toLowerCase().slice(0, 120);
  const password = String(body.password ?? "");
  if (!email || !password) return Response.json({ error: "Email aur password bharein." }, { status: 400 });
  const a = await one<{ n: number; blocked: boolean }>("SELECT n, until > now() AS blocked FROM login_attempts WHERE email = $1", [email]);
  if (a && a.blocked && a.n >= MAX_TRIES) return Response.json({ error: "Bahut galat koshish. 15 minute baad try karein." }, { status: 429 });
  const user = await login(email, password);
  if (!user) {
    await q(
      `INSERT INTO login_attempts (email, n, until) VALUES ($1, 1, now() + interval '15 minutes')
       ON CONFLICT (email) DO UPDATE SET
         n = CASE WHEN login_attempts.until > now() THEN login_attempts.n + 1 ELSE 1 END,
         until = now() + interval '15 minutes'`,
      [email],
    );
    return Response.json({ error: "Email ya password galat hai." }, { status: 401 });
  }
  await q("DELETE FROM login_attempts WHERE email = $1", [email]);
  return Response.json({ user });
}
