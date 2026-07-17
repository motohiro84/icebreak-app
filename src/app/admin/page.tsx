import { asc } from "drizzle-orm";
import { Header } from "@/components/header";
import { db } from "@/db/client";
import { topics, users } from "@/db/schema";
import { getAnalysisData } from "@/lib/admin-data";
import { requireManagement } from "@/lib/auth";
import { AdminClient } from "./admin-client";

export default async function AdminPage() {
  const user = await requireManagement();
  const [members, topicRows, analysis] = await Promise.all([
    db.select().from(users).orderBy(asc(users.displayName)),
    db.select().from(topics).orderBy(asc(topics.type), asc(topics.createdAt)),
    getAnalysisData(),
  ]);
  return <main className="shell"><Header user={user}/><AdminClient me={{ id: user.id, role: user.role }} initial={{ members, topics: topicRows, analysis }}/></main>;
}
