import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiUser } from "@/lib/auth";
import { apiError } from "@/lib/http";
import { submitAnswer, submitGuesses, submitLiarStatements, submitLiarVote } from "@/lib/room-service";

const schema=z.discriminatedUnion("action",[
  z.object({action:z.literal("answer"),choice:z.enum(["a","b"]).optional(),text:z.string().max(2000).optional(),expectedVersion:z.number().int().optional()}),
  z.object({action:z.literal("guesses"),assignments:z.array(z.object({answerId:z.string().uuid(),userId:z.string().uuid()}))}),
  z.object({action:z.literal("statements"),values:z.array(z.object({text:z.string().min(1).max(500),isLie:z.boolean()})).length(3)}),
  z.object({action:z.literal("vote"),statementId:z.string().uuid()}),
]);
export async function POST(req:Request,{params}:{params:Promise<{id:string}>}){try{const user=await requireApiUser();const{id}=await params;const body=schema.parse(await req.json());if(body.action==="answer")await submitAnswer(id,{choice:body.choice,text:body.text},user,body.expectedVersion);if(body.action==="guesses")await submitGuesses(id,body.assignments,user);if(body.action==="statements")await submitLiarStatements(id,body.values,user);if(body.action==="vote")await submitLiarVote(id,body.statementId,user);return NextResponse.json({ok:true});}catch(e){return apiError(e)}}
