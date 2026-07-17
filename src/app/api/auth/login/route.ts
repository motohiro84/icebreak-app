import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db/client";
import { users } from "@/db/schema";
import { normalizeLoginName } from "@/lib/names";
import { getSession } from "@/lib/session";
import { apiError } from "@/lib/http";

export async function POST(req: Request) {
  try {
    const { name } = z.object({ name:z.string().trim().min(1,"名前を入力してください").max(100) }).parse(await req.json());
    const user = (await db.select().from(users).where(and(eq(users.loginNameNormalized, normalizeLoginName(name)), eq(users.isActive, true))).limit(1))[0];
    if (!user) return NextResponse.json({ error:"登録された名前が見つかりません" }, { status:401 });
    const session = await getSession(); session.userId = user.id; await session.save();
    return NextResponse.json({ ok:true });
  } catch (e) { return apiError(e); }
}
