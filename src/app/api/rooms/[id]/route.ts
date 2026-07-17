import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { apiError } from "@/lib/http";
import { getRoomView, joinRoom } from "@/lib/room-service";

export const dynamic="force-dynamic";
export async function GET(_:Request,{params}:{params:Promise<{id:string}>}){try{const user=await requireApiUser();const {id}=await params;const access=await joinRoom(id,user);if(!access.canView){const res=NextResponse.json({error:access.reason==="expired"?"このルームは期限切れです":"このルームは終了しています"},{status:410});res.headers.set("Cache-Control","private, no-store");return res}const res=NextResponse.json(await getRoomView(id,user));res.headers.set("Cache-Control","private, no-store");return res;}catch(e){return apiError(e)}}
