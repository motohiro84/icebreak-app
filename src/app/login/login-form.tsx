"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export function LoginForm() {
  const [name, setName] = useState(""); const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  const router = useRouter();
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    const res = await fetch("/api/auth/login", { method:"POST", headers:{ "Content-Type":"application/json" }, body:JSON.stringify({ name }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { setError(data.error ?? "ログインできませんでした"); setBusy(false); return; }
    router.push("/"); router.refresh();
  }
  return <form onSubmit={submit} className="stack">
    <label><span className="label">あなたの名前</span><input className="field" autoFocus autoComplete="username" value={name} onChange={(e)=>setName(e.target.value)} placeholder="例：山田 花子" required /></label>
    {error && <div className="alert" role="alert">{error}</div>}
    <button className="btn btn-primary" disabled={busy}>{busy ? "確認中…" : "はじめる →"}</button>
  </form>;
}
