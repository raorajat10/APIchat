"use client";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Field, inputCls } from "@/components/ui";

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(data.error || "Login nahi hua.");
    router.replace("/inbox");
    router.refresh();
  }
  return (
    <main className="flex min-h-screen items-center justify-center p-5">
      <form onSubmit={submit} className="w-full max-w-sm rounded-2xl border border-line bg-white p-7 shadow-sm">
        <Image src="/logo.png" alt="Sarvatra Energy" width={72} height={60} className="mx-auto mb-3" priority />
        <h1 className="text-center text-lg font-semibold">WhatsApp Desk</h1>
        <p className="mb-5 text-center text-xs text-mute">Sarvatra Energy Pvt Ltd</p>
        <div className="space-y-3">
          <Field label="Email">
            <input className={inputCls} type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="Password">
            <input className={inputCls} type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
        </div>
        <Button type="submit" disabled={busy} className="mt-5 w-full">{busy ? "Ruko..." : "Login"}</Button>
        <p className="mt-3 min-h-5 text-center text-sm text-accent">{error}</p>
      </form>
    </main>
  );
}
