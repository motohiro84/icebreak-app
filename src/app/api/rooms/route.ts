import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiUser } from "@/lib/auth";
import { apiError } from "@/lib/http";
import { createRoom, listRooms } from "@/lib/room-service";

export async function GET(){try{const user=await requireApiUser();return NextResponse.json(await listRooms(user));}catch(e){return apiError(e)}}
export async function POST(req:Request){try{const user=await requireApiUser();const {title}=z.object({title:z.string().trim().min(1).max(80)}).parse(await req.json());const room=await createRoom(title,user);return NextResponse.json({id:room.id});}catch(e){return apiError(e)}}
