import fs from "node:fs";
import path from "node:path";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { loadEnvConfig } from "@next/env";
import { topics, users } from "../src/db/schema";
import { normalizeLoginName } from "../src/lib/names";

loadEnvConfig(process.cwd());

async function main() {
  const url=process.env.DIRECT_URL??process.env.DATABASE_URL??"postgresql://icebreak:icebreak@localhost:5432/icebreak_dev";
  const sql=postgres(url,{max:1});const db=drizzle(sql);
  try {
    const lines=fs.readFileSync(path.join(process.cwd(),"data","preset-topics-v1.csv"),"utf8").trim().split(/\r?\n/).slice(1);
    const rows=lines.map(line=>{const [type,text,choiceA,choiceB,category,disclosureLevel]=line.split(",");return{type:type as "choice2"|"who_said",text,choiceA:choiceA||null,choiceB:choiceB||null,category,disclosureLevel:disclosureLevel as "軽い"|"普通"|"深い",isPreset:true}});
    await db.insert(topics).values(rows).onConflictDoNothing({target:[topics.type,topics.text]});
    const userLines=fs.readFileSync(path.join(process.cwd(),"data","seed-users.csv"),"utf8").trim().split(/\r?\n/).slice(1);
    const seedUsers=userLines.map(line=>{const[displayName,role,isActive]=line.split(",");if(!displayName?.trim())throw new Error("data/seed-users.csv に空の表示名があります");if(!(["admin","operator","member"] as string[]).includes(role?.trim()))throw new Error(`${displayName} のroleが不正です`);return{displayName:displayName.trim(),loginNameNormalized:normalizeLoginName(displayName),role:role.trim() as "admin"|"operator"|"member",isActive:isActive?.trim().toLowerCase()!=="false"}});
    for(const user of seedUsers)await db.insert(users).values(user).onConflictDoUpdate({target:users.loginNameNormalized,set:{displayName:user.displayName,role:user.role,isActive:user.isActive,updatedAt:new Date()}});
    console.log(`Seed complete: ${rows.length} topics / ${seedUsers.length} users`);
  } finally {
    await sql.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
