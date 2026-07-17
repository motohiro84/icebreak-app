import { and, count, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db/client";
import { topics, users } from "@/db/schema";
import { requireApiUser } from "@/lib/auth";
import { apiError } from "@/lib/http";
import { normalizeLoginName } from "@/lib/names";
import { assertUserUpdateAllowed } from "@/lib/roles";

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("addUser"), name: z.string().trim().min(1).max(100) }),
  z.object({
    action: z.literal("updateUser"), id: z.string().uuid(),
    role: z.enum(["admin", "operator", "member"]).optional(), isActive: z.boolean().optional(),
    confirmation: z.string().optional(),
  }),
  z.object({ action: z.literal("toggleTopic"), id: z.string().uuid(), hidden: z.boolean() }),
  z.object({
    action: z.literal("addTopic"), type: z.enum(["choice2", "who_said"]), text: z.string().trim().min(1).max(500),
    choiceA: z.string().trim().max(120).optional(), choiceB: z.string().trim().max(120).optional(),
    category: z.string().trim().min(1).max(80), disclosureLevel: z.enum(["軽い", "普通", "深い"]),
  }),
]);

export async function POST(req: Request) {
  try {
    const me = await requireApiUser();
    if (me.role === "member") throw new Error("管理または運用権限が必要です");
    const body = schema.parse(await req.json());

    if (body.action === "addUser") {
      const [user] = await db.insert(users).values({ displayName: body.name, loginNameNormalized: normalizeLoginName(body.name), role: "member" }).returning();
      return NextResponse.json({ user });
    }

    if (body.action === "updateUser") {
      const target = (await db.select().from(users).where(eq(users.id, body.id)).limit(1))[0];
      if (!target) throw new Error("対象メンバーが見つかりません");
      const [{ value: activeAdminCount }] = await db.select({ value: count() }).from(users).where(and(eq(users.role, "admin"), eq(users.isActive, true)));
      assertUserUpdateAllowed(me, target, body, activeAdminCount);
      await db.update(users).set({
        ...(body.role !== undefined ? { role: body.role } : {}),
        ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
        updatedAt: new Date(),
      }).where(eq(users.id, body.id));
      return NextResponse.json({ ok: true });
    }

    if (body.action === "addTopic") {
      if (body.type === "choice2" && (!body.choiceA || !body.choiceB)) throw new Error("多数派のお題には選択肢A・Bが必要です");
      const [topic] = await db.insert(topics).values({
        type: body.type, text: body.text, choiceA: body.choiceA || null, choiceB: body.choiceB || null,
        category: body.category, disclosureLevel: body.disclosureLevel, createdBy: me.id,
      }).returning();
      return NextResponse.json({ topic });
    }

    await db.update(topics).set({ isHidden: body.hidden, updatedAt: new Date() }).where(eq(topics.id, body.id));
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(error);
  }
}
