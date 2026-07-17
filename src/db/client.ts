import "server-only";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as { sql?: ReturnType<typeof postgres> };
const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL が設定されていません");
}

export const sql = globalForDb.sql ?? postgres(connectionString, {
  max: process.env.NODE_ENV === "production" ? 5 : 10,
  prepare: false,
  idle_timeout: 20,
});

if (process.env.NODE_ENV !== "production") globalForDb.sql = sql;
export const db = drizzle(sql, { schema });
export type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
