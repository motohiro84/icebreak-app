import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { LoginForm } from "./login-form";

export default async function LoginPage() {
  if (await getCurrentUser()) redirect("/");
  return <main className="shell" style={{ minHeight:"100vh", display:"grid", placeItems:"center", padding:"32px 0" }}>
    <section style={{ width:"min(920px,100%)" }} className="grid2">
      <div style={{ alignSelf:"center", padding:"20px 8px" }}>
        <div className="eyebrow">Meet. Laugh. Connect.</div>
        <h1 className="title">場がほぐれると、<br/><span style={{ color:"var(--orange)" }}>チームは動き出す。</span></h1>
        <p className="muted" style={{ maxWidth:520, lineHeight:1.8 }}>5分のゲームから、そのままチームワークへ。知っている人の意外な一面に出会える進行アプリです。</p>
      </div>
      <div className="card panel" style={{ alignSelf:"center" }}>
        <div className="brand" style={{ marginBottom:28 }}><span className="brand-mark">✦</span>Icebreak</div>
        <h2 style={{ fontSize:"1.5rem", margin:"0 0 8px" }}>ようこそ</h2>
        <p className="muted" style={{ margin:"0 0 24px" }}>登録されている表示名でログインしてください。</p>
        <LoginForm />
      </div>
    </section>
  </main>;
}
