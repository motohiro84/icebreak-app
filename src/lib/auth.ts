import "server-only";
import { and, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db } from "@/db/client";
import { users } from "@/db/schema";
import { getSession } from "./session";

export async function getCurrentUser() {
  const session = await getSession();
  if (!session.userId) return null;
  return (await db.select().from(users).where(and(eq(users.id, session.userId), eq(users.isActive, true))).limit(1))[0] ?? null;
}

export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

export async function requireManagement() {
  const user = await requireUser();
  if (user.role === "member") redirect("/");
  return user;
}

export async function requireApiUser() {
  const user = await getCurrentUser();
  if (!user) throw new Response("ログインが必要です", { status: 401 });
  return user;
}
