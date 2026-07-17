"use client";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";

type Room = { id:string; title:string; status:"draft"|"open"|"closed"; expiresAt:Date|null; hostUserId:string; hostName:string };

export function HomeClient({ initialRooms }: { initialRooms:Room[] }) {
  const [title,setTitle]=useState(""); const [busy,setBusy]=useState(false); const [error,setError]=useState(""); const router=useRouter();
  async function create(e:React.FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    const res=await fetch("/api/rooms",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({title})});
    const data=await res.json().catch(()=>({}));
    if(!res.ok){setError(data.error??"作成できませんでした");setBusy(false);return;}
    router.push(`/rooms/${data.id}`);
  }
  return <div className="stack" style={{ gap:28, paddingBottom:64 }}>
    <section className="card panel" style={{ background:"var(--ink)",color:"white",overflow:"hidden",position:"relative" }}>
      <div style={{ position:"absolute",right:-30,top:-70,fontSize:210,opacity:.07 }}>✦</div>
      <div className="eyebrow" style={{color:"var(--mint)"}}>Your team, one room</div>
      <h1 style={{fontSize:"clamp(2rem,5vw,3.7rem)",lineHeight:1.02,letterSpacing:"-.06em",maxWidth:700,margin:"12px 0 16px"}}>今日は、どんな意外に<br/>出会えるだろう。</h1>
      <p style={{color:"#c9d7d1",margin:0}}>開催中のルームに入るか、新しい集まりを始めましょう。</p>
    </section>
    <div className="grid2" style={{alignItems:"start"}}>
      <section>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"end",marginBottom:14}}><div><div className="eyebrow">Open rooms</div><h2 style={{margin:"5px 0 0"}}>開催中</h2></div><span className="pill">{initialRooms.filter(r=>r.status==="open").length} rooms</span></div>
        <div className="stack">
          {initialRooms.map((room)=><Link href={`/rooms/${room.id}`} key={room.id} className="card panel" style={{padding:20,display:"flex",justifyContent:"space-between",alignItems:"center",gap:14}}>
            <div><span className="pill" style={{background:room.status==="open"?"#e0f5e9":"#fff1d1"}}>{room.status==="open"?"開催中":"準備中"}</span><h3 style={{margin:"10px 0 4px"}}>{room.title}</h3><small className="muted">ホスト：{room.hostName}</small></div><span className="btn btn-soft" aria-hidden>→</span>
          </Link>)}
          {!initialRooms.length&&<div className="card panel" style={{textAlign:"center"}}><div style={{fontSize:40}}>☕</div><p className="muted">開催中のルームはありません。</p></div>}
        </div>
      </section>
      <section className="card panel">
        <div className="eyebrow">Create a room</div><h2 style={{margin:"6px 0 8px"}}>新しいルーム</h2><p className="muted" style={{margin:"0 0 22px"}}>一般メンバーもルームを作成できます。作成後、公開すると一覧に表示されます。</p>
        <form onSubmit={create} className="stack"><label><span className="label">ルーム名</span><input className="field" value={title} onChange={e=>setTitle(e.target.value)} placeholder="例：7月のチーム会" maxLength={80} required/></label>{error&&<div className="alert">{error}</div>}<button className="btn btn-primary" disabled={busy}>{busy?"作成中…":"ルームを作る"}</button></form>
      </section>
    </div>
  </div>;
}
