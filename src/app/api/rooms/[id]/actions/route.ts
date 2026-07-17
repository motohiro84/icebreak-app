import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiUser } from "@/lib/auth";
import { apiError } from "@/lib/http";
import { addQueuedQuestion, advanceQuestion, cancelQuestion, closeRoom, deleteQueuedQuestion, deleteRoom, moveQueuedQuestion, openRoom, setTeams, splitTeams, splitTeamsBySize, startQuestion, startQueuedQuestion, transferHost } from "@/lib/room-service";

const schema=z.discriminatedUnion("action",[
  z.object({action:z.literal("open")}),
  z.object({action:z.literal("start"),gameType:z.enum(["choice2","who_said","liar","work"]),prompt:z.string().trim().min(1).max(500),topicId:z.string().uuid().optional(),choiceA:z.string().max(120).optional(),choiceB:z.string().max(120).optional(),targetUserId:z.string().uuid().optional(),durationSeconds:z.number().int().min(30).max(3600).optional()}),
  z.object({action:z.literal("queueAdd"),gameType:z.enum(["choice2","who_said","liar","work"]),prompt:z.string().trim().min(1).max(500),topicId:z.string().uuid().optional(),choiceA:z.string().max(120).optional(),choiceB:z.string().max(120).optional(),targetUserId:z.string().uuid().optional(),durationSeconds:z.number().int().min(30).max(3600).optional()}),
  z.object({action:z.literal("queueStart"),questionId:z.string().uuid()}),
  z.object({action:z.literal("queueMove"),questionId:z.string().uuid(),direction:z.enum(["up","down"])}),
  z.object({action:z.literal("queueDelete"),questionId:z.string().uuid()}),
  z.object({action:z.literal("advance"),questionId:z.string().uuid()}),
  z.object({action:z.literal("cancel"),questionId:z.string().uuid(),reason:z.string().max(300).default("")}),
  z.object({action:z.literal("close")}),
  z.object({action:z.literal("delete")}),
  z.object({action:z.literal("transfer"),targetUserId:z.string().uuid()}),
  z.object({action:z.literal("splitTeams"),teamCount:z.number().int().min(1).max(10)}),
  z.object({action:z.literal("splitTeamsBySize"),membersPerTeam:z.number().int().min(1).max(20)}),
  z.object({action:z.literal("setTeams"),teams:z.array(z.object({name:z.string().trim().min(1).max(50),userIds:z.array(z.string().uuid()).min(1)})).min(1).max(10)}),
]);

export async function POST(req:Request,{params}:{params:Promise<{id:string}>}){try{const user=await requireApiUser();const {id}=await params;const body=schema.parse(await req.json());switch(body.action){case"open":await openRoom(id,user);break;case"start":await startQuestion({roomId:id,...body},user);break;case"queueAdd":await addQueuedQuestion({roomId:id,...body},user);break;case"queueStart":await startQueuedQuestion(id,body.questionId,user);break;case"queueMove":await moveQueuedQuestion(id,body.questionId,body.direction,user);break;case"queueDelete":await deleteQueuedQuestion(id,body.questionId,user);break;case"advance":await advanceQuestion(body.questionId,user);break;case"cancel":await cancelQuestion(body.questionId,body.reason,user);break;case"close":await closeRoom(id,user);break;case"delete":await deleteRoom(id,user);break;case"transfer":await transferHost(id,body.targetUserId,user);break;case"splitTeams":await splitTeams(id,body.teamCount,user);break;case"splitTeamsBySize":await splitTeamsBySize(id,body.membersPerTeam,user);break;case"setTeams":await setTeams(id,body.teams,user);break;}return NextResponse.json({ok:true});}catch(e){return apiError(e)}}
