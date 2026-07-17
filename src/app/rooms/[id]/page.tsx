import { Header } from "@/components/header";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getRoomView, joinRoom } from "@/lib/room-service";
import { RoomClient } from "./room-client";

export default async function RoomPage({params}:{params:Promise<{id:string}>}){
  const user=await requireUser(); const {id}=await params; const access=await joinRoom(id,user);
  if(!access.canView)return <main className="shell"><Header user={user}/><section className="card panel" style={{textAlign:"center"}}><div style={{fontSize:48}}>🔒</div><h1>このルームは終了しています</h1><p className="muted">終了前に参加していたメンバーのみ結果を閲覧できます。</p><Link href="/" className="btn btn-primary">ホームへ戻る</Link></section></main>;
  const initial=await getRoomView(id,user);
  return <main className="shell"><Header user={user}/><RoomClient roomId={id} initial={initial}/></main>;
}
