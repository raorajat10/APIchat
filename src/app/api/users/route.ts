import { one, q } from "@/db";
import { ApiError, route, str } from "@/lib/api";
import { hashPassword } from "@/lib/auth";

export const GET = route(async () => ({ users: await q("SELECT id, name, email, role, active, created_at FROM users ORDER BY id") }), "admin");

export const POST = route(async ({ body, user }) => {
  const role = String(body.role || "agent");
  if (!["admin", "manager", "agent"].includes(role)) throw new ApiError(400, "Role galat hai.");
  if (body.id) {
    const id = Number(body.id);
    if (id === user.id && (body.active === false || role !== "admin")) throw new ApiError(400, "Aap apna admin access khud nahi hata sakte.");
    await q("UPDATE users SET role = $2, active = $3 WHERE id = $1", [id, role, body.active !== false]);
    if (typeof body.password === "string" && body.password) {
      if (body.password.length < 8) throw new ApiError(400, "Password kam se kam 8 akshar ka rakhein.");
      await q("UPDATE users SET password_hash = $2 WHERE id = $1", [id, await hashPassword(body.password)]);
    }
    return { ok: true };
  }
  const name = str(body.name, 80);
  const email = str(body.email, 120).toLowerCase();
  const password = typeof body.password === "string" ? body.password : "";
  if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new ApiError(400, "Naam aur sahi email bharein.");
  if (password.length < 8) throw new ApiError(400, "Password kam se kam 8 akshar ka rakhein.");
  if (await one("SELECT 1 AS x FROM users WHERE email = $1", [email])) throw new ApiError(400, "Is email ka user pehle se hai.");
  await q("INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4)", [name, email, await hashPassword(password), role]);
  return { ok: true };
}, "admin");
