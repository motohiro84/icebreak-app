import Link from "next/link";
import type { User } from "@/db/schema";

export function Header({ user }: { user: User }) {
  return <header className="topbar">
    <Link href="/" className="brand"><span className="brand-mark">✦</span><span>Icebreak</span></Link>
    <div style={{ display:"flex", gap:8, alignItems:"center" }}>
      {user.role !== "member" && <Link className="btn btn-soft desktop-only" href="/admin">管理</Link>}
      <span className="pill">{user.displayName}</span>
      <form action="/api/auth/logout" method="post"><button className="btn btn-soft" type="submit">退出</button></form>
    </div>
  </header>;
}
