import { login } from "@/lib/auth";

const attempts = new Map<string, { n: number; until: number }>();

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { email?: string; password?: string };
  const email = String(body.email ?? "").trim().toLowerCase();
  const password = String(body.password ?? "");
  if (!email || !password) return Response.json({ error: "Email aur password bharein." }, { status: 400 });
  const a = attempts.get(email);
  if (a && a.n >= 5 && a.until > Date.now()) return Response.json({ error: "Bahut galat koshish. 15 minute baad try karein." }, { status: 429 });
  const user = await login(email, password);
  if (!user) {
    attempts.set(email, { n: (a && a.until > Date.now() ? a.n : 0) + 1, until: Date.now() + 15 * 60 * 1000 });
    return Response.json({ error: "Email ya password galat hai." }, { status: 401 });
  }
  attempts.delete(email);
  return Response.json({ user });
}
