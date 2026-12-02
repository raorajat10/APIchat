import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { one, q } from "@/db";

export type SessionUser = { id: number; name: string; email: string; role: "admin" | "manager" | "agent" };
const COOKIE = "sw_session";
const MAX_AGE = 60 * 60 * 12;

function secret(): Uint8Array {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 32) {
    if (process.env.NODE_ENV === "production") throw new Error("AUTH_SECRET (32+ characters) is required in production");
    return new TextEncoder().encode("dev-only-secret-not-for-production-use-000");
  }
  return new TextEncoder().encode(s);
}

export async function login(email: string, password: string): Promise<SessionUser | null> {
  email = email.trim().toLowerCase();
  // First run: create the admin from environment variables, once.
  const count = await one<{ n: string }>("SELECT count(*)::text AS n FROM users");
  if (count && count.n === "0" && process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {
    await q("INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, 'admin') ON CONFLICT DO NOTHING", [
      process.env.ADMIN_NAME || "Admin",
      process.env.ADMIN_EMAIL.trim().toLowerCase(),
      await bcrypt.hash(process.env.ADMIN_PASSWORD, 12),
    ]);
  }
  const u = await one<{ id: number; name: string; email: string; role: SessionUser["role"]; password_hash: string; active: boolean }>(
    "SELECT id, name, email, role, password_hash, active FROM users WHERE email = $1",
    [email],
  );
  // Compare even when the user is missing so timing does not reveal accounts.
  const ok = await bcrypt.compare(password, u?.password_hash ?? (await dummyHash()));
  if (!u || !u.active || !ok) return null;
  const user: SessionUser = { id: u.id, name: u.name, email: u.email, role: u.role };
  const token = await new SignJWT({ ...user }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime(`${MAX_AGE}s`).sign(secret());
  (await cookies()).set(COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: MAX_AGE });
  return user;
}

export async function logout() {
  (await cookies()).delete(COOKIE);
}

export async function currentUser(): Promise<SessionUser | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret());
    const u = await one<SessionUser & { active: boolean }>("SELECT id, name, email, role, active FROM users WHERE id = $1", [Number(payload.id)]);
    return u && u.active ? { id: u.id, name: u.name, email: u.email, role: u.role } : null;
  } catch {
    return null;
  }
}

let dummy: Promise<string> | null = null;
function dummyHash(): Promise<string> {
  if (!dummy) dummy = bcrypt.hash("not-a-real-password", 12);
  return dummy;
}

export const hashPassword = (p: string) => bcrypt.hash(p, 12);
