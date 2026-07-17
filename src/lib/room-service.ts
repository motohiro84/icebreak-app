import "server-only";
import { and, asc, eq, gt, inArray, isNull, max, ne, or, sql as dsql } from "drizzle-orm";
import { db, type DbTransaction } from "@/db/client";
import {
  answers, liarStatements, liarVotes, questionParticipants, questions, questionTeamMembers,
  roomEvents, roomMembers, rooms, teamMembers, teams, topics, users, whoSaidGuesses,
  type Question, type User,
} from "@/db/schema";
import { liarStatementDto, whoSaidAnswerDto } from "./dto";

type Executor = typeof db | DbTransaction;
const activePhases = ["answering", "collecting_answers", "guessing", "authoring", "voting", "closed"] as const;
type QuestionInput = {
  roomId: string; gameType: "choice2" | "who_said" | "liar" | "work"; prompt: string;
  topicId?: string; choiceA?: string; choiceB?: string; targetUserId?: string; durationSeconds?: number;
};

function phaseFor(game: QuestionInput["gameType"]): Question["phase"] {
  return game === "choice2" || game === "work" ? "answering" : game === "who_said" ? "collecting_answers" : "authoring";
}

function validateQuestionInput(input: QuestionInput) {
  if (!input.prompt.trim()) throw new Error("お題を入力してください");
  if (input.gameType === "choice2" && (!input.choiceA?.trim() || !input.choiceB?.trim())) throw new Error("2つの選択肢を入力してください");
  if (input.gameType === "liar" && !input.targetUserId) throw new Error("主役を選んでください");
}

async function bump(ex: Executor, roomId: string, questionId?: string) {
  await ex.update(rooms).set({ version: dsql`${rooms.version} + 1`, updatedAt: new Date() }).where(eq(rooms.id, roomId));
  if (questionId) await ex.update(questions).set({ version: dsql`${questions.version} + 1`, updatedAt: new Date() }).where(eq(questions.id, questionId));
}

async function event(ex: Executor, roomId: string, actorUserId: string, eventType: string, questionId?: string, payloadJson?: unknown) {
  await ex.insert(roomEvents).values({ roomId, actorUserId, eventType, questionId, payloadJson });
}

async function roomForHost(ex: Executor, roomId: string, user: User) {
  const room = (await ex.select().from(rooms).where(and(eq(rooms.id, roomId), isNull(rooms.deletedAt))).limit(1))[0];
  if (!room) throw new Error("ルームが見つかりません");
  if (room.hostUserId !== user.id && user.role !== "admin") throw new Error("ホスト権限が必要です");
  return room;
}

export async function joinRoom(roomId: string, user: User) {
  return db.transaction(async (tx) => {
    const room = (await tx.select().from(rooms).where(and(eq(rooms.id, roomId), isNull(rooms.deletedAt))).limit(1))[0];
    if (!room) throw new Error("ルームが見つかりません");
    const existing = await tx.select({ userId: roomMembers.userId }).from(roomMembers).where(and(eq(roomMembers.roomId, roomId), eq(roomMembers.userId, user.id))).limit(1);
    const canViewClosed = existing.length > 0 || room.hostUserId === user.id || user.role === "admin";
    if (room.status === "open" && room.expiresAt && room.expiresAt <= new Date()) {
      await expireRoom(tx, roomId, user.id, room.expiresAt);
      return { canView: canViewClosed, reason: "expired" as const };
    }
    if (room.status === "closed") return { canView: canViewClosed, reason: "closed" as const };
    if (existing.length) {
      await tx.update(roomMembers).set({ lastSeenAt: new Date() }).where(and(eq(roomMembers.roomId, roomId), eq(roomMembers.userId, user.id)));
    } else {
      await tx.insert(roomMembers).values({ roomId, userId: user.id });
      await bump(tx, roomId);
    }
    return { canView: true as const };
  });
}

async function expireRoom(tx: DbTransaction, roomId: string, actorId: string, expiresAt: Date) {
  await tx.update(rooms).set({ status: "closed", closedAt: expiresAt, version: dsql`${rooms.version} + 1` })
    .where(and(eq(rooms.id, roomId), eq(rooms.status, "open"), eq(rooms.expiresAt, expiresAt)));
  const active = await tx.select({ id: questions.id }).from(questions).where(and(eq(questions.roomId, roomId), inArray(questions.phase, [...activePhases])));
  for (const q of active) await tx.update(questions).set({ phase: "cancelled", cancelledAt: new Date(), cancelledBy: actorId, cancelReason: "ルーム期限切れ" }).where(eq(questions.id, q.id));
  await event(tx, roomId, actorId, "expire_room");
}

export async function listRooms(user: User) {
  const now = new Date();
  return db.select({ id: rooms.id, title: rooms.title, status: rooms.status, expiresAt: rooms.expiresAt, hostUserId: rooms.hostUserId, hostName: users.displayName })
    .from(rooms).innerJoin(users, eq(users.id, rooms.hostUserId))
    .where(and(
      isNull(rooms.deletedAt),
      or(
        and(eq(rooms.status, "draft"), eq(rooms.hostUserId, user.id)),
        and(eq(rooms.status, "open"), gt(rooms.expiresAt, now)),
      ),
    ))
    .orderBy(asc(rooms.createdAt));
}

export async function createRoom(title: string, user: User) {
  return db.transaction(async (tx) => {
    const [room] = await tx.insert(rooms).values({ title, createdBy: user.id, hostUserId: user.id }).returning();
    await tx.insert(roomMembers).values({ roomId: room.id, userId: user.id });
    await event(tx, room.id, user.id, "create_room");
    return room;
  });
}

export async function openRoom(roomId: string, user: User) {
  await db.transaction(async (tx) => {
    const room = await roomForHost(tx, roomId, user);
    if (room.status === "open") return;
    if (room.status !== "draft") throw new Error("公開できない状態です");
    const now = new Date();
    await tx.update(rooms).set({ status: "open", openedAt: now, expiresAt: new Date(now.getTime() + 86_400_000), version: dsql`${rooms.version} + 1` }).where(eq(rooms.id, roomId));
    await event(tx, roomId, user.id, "open_room");
  });
}

async function initializeQuestion(tx: DbTransaction, q: Question) {
  const members = await tx.select({ userId: roomMembers.userId }).from(roomMembers).where(eq(roomMembers.roomId, q.roomId));
  if (q.gameType !== "work") {
    if (members.length) await tx.insert(questionParticipants).values(members.map(({ userId }) => ({
      questionId: q.id, userId, canAnswer: q.gameType !== "liar" || userId === q.targetUserId,
      canView: true, participationStatus: "pending" as const,
    })));
  } else {
    const currentTeams = await tx.select({ userId: teamMembers.userId, teamId: teamMembers.teamId }).from(teamMembers).where(eq(teamMembers.roomId, q.roomId));
    const memberIds = new Set(members.map((member) => member.userId));
    if (currentTeams.length !== members.length || currentTeams.some((member) => !memberIds.has(member.userId))) {
      throw new Error("参加者全員をワーク用チームへ割り当ててください");
    }
    await tx.insert(questionTeamMembers).values(currentTeams.map((member) => ({ questionId: q.id, ...member })));
  }
}

export async function addQueuedQuestion(input: QuestionInput, user: User) {
  validateQuestionInput(input);
  return db.transaction(async (tx) => {
    const room = await roomForHost(tx, input.roomId, user);
    if (room.status === "closed") throw new Error("終了したルームには追加できません");
    const [{ value }] = await tx.select({ value: max(questions.queueOrder) }).from(questions).where(and(eq(questions.roomId, room.id), eq(questions.phase, "draft"), isNull(questions.deletedAt)));
    const [question] = await tx.insert(questions).values({
      roomId: room.id, topicId: input.topicId, gameType: input.gameType, phase: "draft",
      targetUserId: input.targetUserId, promptSnapshot: input.prompt.trim(), queueOrder: (value ?? 0) + 1,
      durationSeconds: input.durationSeconds,
      optionsSnapshot: input.gameType === "choice2" ? { a: input.choiceA!.trim(), b: input.choiceB!.trim() } : null,
    }).returning();
    await bump(tx, room.id);
    await event(tx, room.id, user.id, "queue_add", question.id, { gameType: input.gameType });
    return question;
  });
}

export async function moveQueuedQuestion(roomId: string, questionId: string, direction: "up" | "down", user: User) {
  await db.transaction(async (tx) => {
    await roomForHost(tx, roomId, user);
    const queue = await tx.select().from(questions).where(and(eq(questions.roomId, roomId), eq(questions.phase, "draft"), isNull(questions.deletedAt))).orderBy(asc(questions.queueOrder), asc(questions.createdAt));
    const index = queue.findIndex((item) => item.id === questionId);
    const otherIndex = direction === "up" ? index - 1 : index + 1;
    if (index < 0 || otherIndex < 0 || otherIndex >= queue.length) return;
    const current = queue[index]!; const other = queue[otherIndex]!;
    await tx.update(questions).set({ queueOrder: other.queueOrder, updatedAt: new Date() }).where(eq(questions.id, current.id));
    await tx.update(questions).set({ queueOrder: current.queueOrder, updatedAt: new Date() }).where(eq(questions.id, other.id));
    await bump(tx, roomId);
    await event(tx, roomId, user.id, "queue_reorder", questionId, { direction });
  });
}

export async function deleteQueuedQuestion(roomId: string, questionId: string, user: User) {
  await db.transaction(async (tx) => {
    await roomForHost(tx, roomId, user);
    const result = await tx.update(questions).set({ deletedAt: new Date(), updatedAt: new Date() }).where(and(eq(questions.id, questionId), eq(questions.roomId, roomId), eq(questions.phase, "draft"), isNull(questions.deletedAt))).returning({ id: questions.id });
    if (!result.length) throw new Error("キューのお題が見つかりません");
    await bump(tx, roomId);
    await event(tx, roomId, user.id, "queue_delete", questionId);
  });
}

export async function startQueuedQuestion(roomId: string, questionId: string, user: User) {
  return db.transaction(async (tx) => {
    const room = await roomForHost(tx, roomId, user);
    if (room.status !== "open") throw new Error("ルームを公開してから開始してください");
    if (room.expiresAt && room.expiresAt <= new Date()) {
      await expireRoom(tx, room.id, user.id, room.expiresAt);
      throw new Error("ルームが期限切れです");
    }
    const active = await tx.select({ id: questions.id }).from(questions).where(and(eq(questions.roomId, room.id), inArray(questions.phase, [...activePhases]), isNull(questions.deletedAt))).limit(1);
    if (active.length) throw new Error("進行中の出題があります");
    const queued = (await tx.select().from(questions).where(and(eq(questions.id, questionId), eq(questions.roomId, room.id), eq(questions.phase, "draft"), isNull(questions.deletedAt))).limit(1))[0];
    if (!queued) throw new Error("キューのお題が見つかりません");
    const phase = phaseFor(queued.gameType);
    const startedAt = new Date();
    const [started] = await tx.update(questions).set({ phase, startedAt, deadlineAt: queued.durationSeconds ? new Date(startedAt.getTime() + queued.durationSeconds * 1000) : null, queueOrder: null, version: dsql`${questions.version} + 1`, updatedAt: startedAt }).where(and(eq(questions.id, queued.id), eq(questions.phase, "draft"))).returning();
    if (!started) throw new Error("すでに開始または削除されています");
    await initializeQuestion(tx, started);
    await bump(tx, room.id);
    await event(tx, room.id, user.id, "start_question", started.id, { gameType: started.gameType, fromQueue: true });
    return started;
  });
}

export async function startQuestion(input: QuestionInput, user: User) {
  validateQuestionInput(input);
  return db.transaction(async (tx) => {
    const room = await roomForHost(tx, input.roomId, user);
    if (room.status !== "open") throw new Error("ルームを公開してから開始してください");
    if (room.expiresAt && room.expiresAt <= new Date()) {
      await expireRoom(tx, room.id, user.id, room.expiresAt);
      throw new Error("ルームが期限切れです");
    }
    const existing = await tx.select({ id: questions.id }).from(questions).where(and(eq(questions.roomId, room.id), inArray(questions.phase, [...activePhases]), isNull(questions.deletedAt))).limit(1);
    if (existing.length) throw new Error("進行中の出題があります");
    const phase = phaseFor(input.gameType);
    const startedAt = new Date();
    const [q] = await tx.insert(questions).values({
      roomId: room.id, topicId: input.topicId, gameType: input.gameType, phase,
      targetUserId: input.targetUserId, promptSnapshot: input.prompt.trim(),
      optionsSnapshot: input.gameType === "choice2" ? { a: input.choiceA!.trim(), b: input.choiceB!.trim() } : null,
      durationSeconds: input.durationSeconds, startedAt,
      deadlineAt: input.durationSeconds ? new Date(startedAt.getTime() + input.durationSeconds * 1000) : null,
    }).returning();
    await initializeQuestion(tx, q);
    await bump(tx, room.id, q.id);
    await event(tx, room.id, user.id, "start_question", q.id, { gameType: input.gameType });
    return q;
  });
}

export async function submitAnswer(questionId: string, content: { choice?: "a" | "b"; text?: string }, user: User, expectedVersion?: number) {
  await db.transaction(async (tx) => {
    const q = (await tx.select().from(questions).where(eq(questions.id, questionId)).limit(1))[0];
    if (!q) throw new Error("出題が見つかりません");
    if (!(["answering", "collecting_answers"] as string[]).includes(q.phase)) throw new Error("回答受付は終了しています");
    if (q.gameType === "choice2" && !(["a", "b"] as unknown[]).includes(content.choice)) throw new Error("選択肢を選んでください");
    if (q.gameType !== "choice2" && !content.text?.trim()) throw new Error("回答を入力してください");
    if (q.gameType === "work") {
      const member = (await tx.select().from(questionTeamMembers).where(and(eq(questionTeamMembers.questionId, q.id), eq(questionTeamMembers.userId, user.id))).limit(1))[0];
      if (!member) throw new Error("この出題のチームに所属していません");
      const old = (await tx.select().from(answers).where(and(eq(answers.questionId, q.id), eq(answers.teamId, member.teamId))).limit(1))[0];
      if (old && expectedVersion !== undefined && old.version !== expectedVersion) throw new Error("別のメンバーが更新しました。内容を確認して再送してください");
      await tx.insert(answers).values({ questionId: q.id, teamId: member.teamId, content: { text: content.text!.trim() }, updatedBy: user.id })
        .onConflictDoUpdate({ target: [answers.questionId, answers.teamId], targetWhere: dsql`${answers.teamId} is not null`, set: { content: { text: content.text!.trim() }, updatedBy: user.id, version: dsql`${answers.version} + 1`, updatedAt: new Date() } });
    } else {
      await tx.insert(questionParticipants).values({ questionId: q.id, userId: user.id, canAnswer: true, canView: true, participationStatus: "submitted" })
        .onConflictDoUpdate({ target: [questionParticipants.questionId, questionParticipants.userId], set: { participationStatus: "submitted", canAnswer: true } });
      await tx.insert(answers).values({ questionId: q.id, userId: user.id, content, updatedBy: user.id })
        .onConflictDoUpdate({ target: [answers.questionId, answers.userId], targetWhere: dsql`${answers.userId} is not null`, set: { content, updatedBy: user.id, version: dsql`${answers.version} + 1`, updatedAt: new Date() } });
    }
    await bump(tx, q.roomId, q.id);
  });
}

export async function submitLiarStatements(questionId: string, values: { text: string; isLie: boolean }[], user: User) {
  if (values.length !== 3 || values.filter((v) => v.isLie).length !== 1 || values.some((v) => !v.text.trim())) throw new Error("真実2つと嘘1つをすべて入力してください");
  await db.transaction(async (tx) => {
    const q = (await tx.select().from(questions).where(eq(questions.id, questionId)).limit(1))[0];
    if (!q || q.phase !== "authoring" || q.targetUserId !== user.id) throw new Error("主役のみ入力できます");
    await tx.delete(liarStatements).where(eq(liarStatements.questionId, q.id));
    await tx.insert(liarStatements).values(values.map((v) => ({ questionId: q.id, authorUserId: user.id, content: v.text.trim(), isLie: v.isLie })));
    await tx.update(questionParticipants).set({ participationStatus: "submitted" }).where(and(eq(questionParticipants.questionId, q.id), eq(questionParticipants.userId, user.id)));
    await bump(tx, q.roomId, q.id);
  });
}

function shuffledOrders(ids: string[]) {
  return ids.map((id) => ({ id, key: Math.random() })).sort((a, b) => a.key - b.key).map((v, i) => ({ id: v.id, order: i + 1 }));
}

export async function advanceQuestion(questionId: string, user: User) {
  await db.transaction(async (tx) => {
    const q = (await tx.select().from(questions).where(eq(questions.id, questionId)).limit(1))[0];
    if (!q) throw new Error("出題が見つかりません");
    await roomForHost(tx, q.roomId, user);
    let next: Question["phase"];
    if (q.phase === "collecting_answers") {
      const submitted = await tx.select({ userId: answers.userId, id: answers.id }).from(answers).where(and(eq(answers.questionId, q.id), isNull(answers.teamId)));
      if (submitted.length < 3) throw new Error("回答者が3人以上必要です");
      for (const item of shuffledOrders(submitted.map((a) => a.id))) await tx.update(answers).set({ version: item.order }).where(eq(answers.id, item.id));
      const ids = submitted.flatMap((a) => a.userId ? [a.userId] : []);
      await tx.update(questionParticipants).set({ canGuess: true }).where(and(eq(questionParticipants.questionId, q.id), inArray(questionParticipants.userId, ids)));
      await tx.update(questionParticipants).set({ participationStatus: "excluded", canGuess: false }).where(and(eq(questionParticipants.questionId, q.id), ne(questionParticipants.participationStatus, "submitted")));
      next = "guessing";
    } else if (q.phase === "authoring") {
      const statements = await tx.select().from(liarStatements).where(eq(liarStatements.questionId, q.id));
      if (statements.length !== 3 || statements.filter((s) => s.isLie).length !== 1) throw new Error("主役の入力がまだ完了していません");
      for (const item of shuffledOrders(statements.map((s) => s.id))) await tx.update(liarStatements).set({ displayOrder: item.order }).where(eq(liarStatements.id, item.id));
      const members = await tx.select({ userId: roomMembers.userId }).from(roomMembers).where(and(eq(roomMembers.roomId, q.roomId), ne(roomMembers.userId, q.targetUserId!)));
      for (const m of members) await tx.insert(questionParticipants).values({ questionId: q.id, userId: m.userId, canVote: true, canView: true })
        .onConflictDoUpdate({ target: [questionParticipants.questionId, questionParticipants.userId], set: { canVote: true } });
      next = "voting";
    } else if ((["answering", "guessing", "voting"] as string[]).includes(q.phase)) {
      next = "closed";
      await tx.update(questionParticipants).set({ participationStatus: "excluded" }).where(and(eq(questionParticipants.questionId, q.id), eq(questionParticipants.participationStatus, "pending")));
    } else if (q.phase === "closed") next = "revealed";
    else throw new Error("次へ進めない状態です");
    const nextIsTimed = (["answering", "collecting_answers", "guessing", "authoring", "voting"] as string[]).includes(next);
    await tx.update(questions).set({ phase: next, answerClosedAt: next === "closed" ? new Date() : q.answerClosedAt, revealedAt: next === "revealed" ? new Date() : q.revealedAt, deadlineAt: nextIsTimed && q.durationSeconds ? new Date(Date.now() + q.durationSeconds * 1000) : null, version: dsql`${questions.version} + 1` })
      .where(and(eq(questions.id, q.id), eq(questions.phase, q.phase)));
    await bump(tx, q.roomId);
    await event(tx, q.roomId, user.id, next === "revealed" ? "reveal_question" : next === "closed" ? "close_question" : `start_${next}`, q.id);
  });
}

export async function submitGuesses(questionId: string, assignments: { answerId: string; userId: string }[], user: User) {
  await db.transaction(async (tx) => {
    const q = (await tx.select().from(questions).where(eq(questions.id, questionId)).limit(1))[0];
    if (!q || q.phase !== "guessing") throw new Error("推理受付中ではありません");
    const p = (await tx.select().from(questionParticipants).where(and(eq(questionParticipants.questionId, q.id), eq(questionParticipants.userId, user.id), eq(questionParticipants.canGuess, true))).limit(1))[0];
    if (!p) throw new Error("推理に参加できません");
    const answerRows = await tx.select({ id: answers.id, userId: answers.userId }).from(answers).where(eq(answers.questionId, q.id));
    const allowedAnswers = new Set(answerRows.map((a) => a.id));
    const allowedUsers = new Set(answerRows.flatMap((a) => a.userId ? [a.userId] : []));
    if (assignments.length !== answerRows.length || new Set(assignments.map((a) => a.answerId)).size !== assignments.length || new Set(assignments.map((a) => a.userId)).size !== assignments.length || assignments.some((a) => !allowedAnswers.has(a.answerId) || !allowedUsers.has(a.userId))) throw new Error("全回答に名前を一対一で割り当ててください");
    await tx.delete(whoSaidGuesses).where(and(eq(whoSaidGuesses.questionId, q.id), eq(whoSaidGuesses.voterUserId, user.id)));
    await tx.insert(whoSaidGuesses).values(assignments.map((a) => ({ questionId: q.id, voterUserId: user.id, targetAnswerId: a.answerId, guessedUserId: a.userId })));
    await bump(tx, q.roomId, q.id);
  });
}

export async function submitLiarVote(questionId: string, statementId: string, user: User) {
  await db.transaction(async (tx) => {
    const q = (await tx.select().from(questions).where(eq(questions.id, questionId)).limit(1))[0];
    if (!q || q.phase !== "voting") throw new Error("投票受付中ではありません");
    const p = (await tx.select().from(questionParticipants).where(and(eq(questionParticipants.questionId, q.id), eq(questionParticipants.userId, user.id), eq(questionParticipants.canVote, true))).limit(1))[0];
    const statement = (await tx.select({ id: liarStatements.id }).from(liarStatements).where(and(eq(liarStatements.questionId, q.id), eq(liarStatements.id, statementId))).limit(1))[0];
    if (!p || !statement) throw new Error("投票できません");
    await tx.insert(liarVotes).values({ questionId: q.id, voterUserId: user.id, statementId })
      .onConflictDoUpdate({ target: [liarVotes.questionId, liarVotes.voterUserId], set: { statementId, updatedAt: new Date() } });
    await tx.update(questionParticipants).set({ participationStatus: "submitted" }).where(and(eq(questionParticipants.questionId, q.id), eq(questionParticipants.userId, user.id)));
    await bump(tx, q.roomId, q.id);
  });
}

export async function cancelQuestion(questionId: string, reason: string, user: User) {
  await db.transaction(async (tx) => {
    const q = (await tx.select().from(questions).where(eq(questions.id, questionId)).limit(1))[0];
    if (!q) throw new Error("出題が見つかりません");
    await roomForHost(tx, q.roomId, user);
    if (["revealed", "cancelled"].includes(q.phase)) return;
    await tx.update(questions).set({ phase: "cancelled", cancelledAt: new Date(), cancelledBy: user.id, cancelReason: reason || "ホストによる中止" }).where(eq(questions.id, q.id));
    await bump(tx, q.roomId, q.id);
    await event(tx, q.roomId, user.id, "cancel_question", q.id, { reason });
  });
}

export async function closeRoom(roomId: string, user: User) {
  await db.transaction(async (tx) => {
    await roomForHost(tx, roomId, user);
    const active = await tx.select().from(questions).where(and(eq(questions.roomId, roomId), inArray(questions.phase, [...activePhases])));
    for (const q of active) await tx.update(questions).set({ phase: "cancelled", cancelledAt: new Date(), cancelledBy: user.id, cancelReason: "ルーム終了" }).where(eq(questions.id, q.id));
    await tx.update(rooms).set({ status: "closed", closedAt: new Date(), version: dsql`${rooms.version} + 1` }).where(eq(rooms.id, roomId));
    await event(tx, roomId, user.id, "close_room");
  });
}

export async function deleteRoom(roomId: string, user: User) {
  await db.transaction(async (tx) => {
    const room = await roomForHost(tx, roomId, user);
    const started = await tx.select({ id: questions.id }).from(questions).where(and(eq(questions.roomId, roomId), isNull(questions.deletedAt), dsql`${questions.startedAt} is not null`)).limit(1);
    if (started.length && user.role !== "admin") throw new Error("開始済みルームは管理者のみ削除できます");
    const now = new Date();
    await tx.update(questions).set({ deletedAt: now }).where(and(eq(questions.roomId, roomId), eq(questions.phase, "draft")));
    await tx.update(rooms).set({ deletedAt: now, deletedBy: user.id, status: room.status === "open" ? "closed" : room.status, closedAt: room.status === "open" ? now : room.closedAt, version: dsql`${rooms.version} + 1` }).where(eq(rooms.id, roomId));
    await event(tx, roomId, user.id, "delete_room");
  });
}

export async function transferHost(roomId: string, targetUserId: string, user: User) {
  await db.transaction(async (tx) => {
    await roomForHost(tx, roomId, user);
    const member = await tx.select().from(roomMembers).where(and(eq(roomMembers.roomId, roomId), eq(roomMembers.userId, targetUserId))).limit(1);
    if (!member.length) throw new Error("参加者を選んでください");
    await tx.update(rooms).set({ hostUserId: targetUserId, version: dsql`${rooms.version} + 1` }).where(eq(rooms.id, roomId));
    await event(tx, roomId, user.id, "transfer_host", undefined, { targetUserId });
  });
}

type TeamConfiguration = { name: string; userIds: string[] };

async function ensureTeamsCanChange(tx: DbTransaction, roomId: string, user: User) {
  await roomForHost(tx, roomId, user);
  // 進行中のワークは question_team_members のスナップショットを使うため、
  // 現在の team_members は安全に「次のワーク用」として再編できる。
  return tx.select({ userId: roomMembers.userId }).from(roomMembers).where(eq(roomMembers.roomId, roomId));
}

async function replaceTeamConfiguration(tx: DbTransaction, roomId: string, configuration: TeamConfiguration[]) {
  const members = await tx.select({ userId: roomMembers.userId }).from(roomMembers).where(eq(roomMembers.roomId, roomId));
  if (!configuration.length || configuration.some((team) => !team.name.trim() || !team.userIds.length)) {
    throw new Error("各チームに名前と1人以上のメンバーを設定してください");
  }
  const expected = new Set(members.map((member) => member.userId));
  const assigned = configuration.flatMap((team) => team.userIds);
  if (assigned.length !== expected.size || new Set(assigned).size !== assigned.length || assigned.some((id) => !expected.has(id))) {
    throw new Error("参加者全員を重複なく、いずれか1チームへ割り当ててください");
  }

  await tx.delete(teamMembers).where(eq(teamMembers.roomId, roomId));
  // 過去・進行中の question_team_members が参照する名前まで変えないよう、
  // 再編のたびに新しいチーム行を作成する。旧チームは履歴として保持する。
  const selectedTeams = await tx.insert(teams).values(configuration.map((team) => ({
    roomId, name: team.name.trim(),
  }))).returning();
  await tx.insert(teamMembers).values(configuration.flatMap((team, index) => team.userIds.map((userId) => ({
    roomId, userId, teamId: selectedTeams[index]!.id,
  }))));
}

export async function splitTeams(roomId: string, teamCount: number, user: User) {
  await db.transaction(async (tx) => {
    const members = await ensureTeamsCanChange(tx, roomId, user);
    if (teamCount < 1 || teamCount > members.length) throw new Error("チーム数を確認してください");
    const shuffled = [...members].sort(() => Math.random() - 0.5);
    const configuration = Array.from({ length: teamCount }, (_, index) => ({
      name: `チーム${index + 1}`,
      userIds: shuffled.filter((_, memberIndex) => memberIndex % teamCount === index).map((member) => member.userId),
    }));
    await replaceTeamConfiguration(tx, roomId, configuration);
    await bump(tx, roomId);
    await event(tx, roomId, user.id, "split_teams", undefined, { teamCount, method: "team_count" });
  });
}

export async function splitTeamsBySize(roomId: string, membersPerTeam: number, user: User) {
  await db.transaction(async (tx) => {
    const members = await ensureTeamsCanChange(tx, roomId, user);
    if (membersPerTeam < 1 || membersPerTeam > members.length) throw new Error("1チームの人数を確認してください");
    const teamCount = Math.ceil(members.length / membersPerTeam);
    const shuffled = [...members].sort(() => Math.random() - 0.5);
    const configuration = Array.from({ length: teamCount }, (_, index) => ({
      name: `チーム${index + 1}`,
      userIds: shuffled.slice(index * membersPerTeam, (index + 1) * membersPerTeam).map((member) => member.userId),
    }));
    await replaceTeamConfiguration(tx, roomId, configuration);
    await bump(tx, roomId);
    await event(tx, roomId, user.id, "split_teams", undefined, { membersPerTeam, method: "members_per_team" });
  });
}

export async function setTeams(roomId: string, configuration: TeamConfiguration[], user: User) {
  await db.transaction(async (tx) => {
    await ensureTeamsCanChange(tx, roomId, user);
    await replaceTeamConfiguration(tx, roomId, configuration);
    await bump(tx, roomId);
    await event(tx, roomId, user.id, "set_teams", undefined, { teamCount: configuration.length });
  });
}

export async function getRoomView(roomId: string, user: User) {
  await db.update(roomMembers).set({ lastSeenAt: new Date() }).where(and(eq(roomMembers.roomId, roomId), eq(roomMembers.userId, user.id)));
  const room = (await db.select().from(rooms).where(and(eq(rooms.id, roomId), isNull(rooms.deletedAt))).limit(1))[0];
  if (!room) throw new Error("ルームが見つかりません");
  const memberRows = await db.select({ id: users.id, name: users.displayName, lastSeenAt: roomMembers.lastSeenAt }).from(roomMembers).innerJoin(users, eq(users.id, roomMembers.userId)).where(eq(roomMembers.roomId, roomId)).orderBy(asc(roomMembers.joinedAt));
  const topicRows = await db.select().from(topics).where(and(eq(topics.isHidden, false), inArray(topics.type, ["choice2", "who_said"]))).orderBy(asc(topics.createdAt));
  const teamRows = await db.select({ id: teams.id, name: teams.name, userId: teamMembers.userId }).from(teams).innerJoin(teamMembers, eq(teamMembers.teamId, teams.id)).where(eq(teams.roomId, roomId)).orderBy(asc(teams.createdAt), asc(teamMembers.joinedAt));
  const queueRows = await db.select().from(questions).where(and(eq(questions.roomId, roomId), eq(questions.phase, "draft"), isNull(questions.deletedAt))).orderBy(asc(questions.queueOrder), asc(questions.createdAt));
  const current = (await db.select().from(questions).where(and(eq(questions.roomId, roomId), ne(questions.phase, "draft"), isNull(questions.deletedAt))).orderBy(dsql`${questions.startedAt} desc nulls last`, dsql`${questions.createdAt} desc`).limit(1))[0] ?? null;
  let question = null;
  if (current) question = await buildQuestionView(current, user, memberRows);
  return {
    room: { ...room, isHost: room.hostUserId === user.id || user.role === "admin" },
    me: { id: user.id, name: user.displayName, role: user.role },
    members: memberRows.map((m) => ({ ...m, online: Date.now() - new Date(m.lastSeenAt).getTime() < 30_000 })),
    teams: teamRows,
    topics: topicRows,
    queue: queueRows.map((item) => ({
      id: item.id, gameType: item.gameType, prompt: item.promptSnapshot, options: item.optionsSnapshot,
      targetUserId: item.targetUserId, targetName: item.targetUserId ? memberRows.find((member) => member.id === item.targetUserId)?.name : undefined,
      queueOrder: item.queueOrder, durationSeconds: item.durationSeconds,
    })),
    question,
  };
}

async function buildQuestionView(q: Question, user: User, members: { id: string; name: string }[]) {
  const isRevealed = q.phase === "revealed";
  const answerRows = await db.select().from(answers).where(eq(answers.questionId, q.id)).orderBy(asc(answers.version), asc(answers.createdAt));
  const participants = await db.select().from(questionParticipants).where(eq(questionParticipants.questionId, q.id));
  const name = new Map(members.map((m) => [m.id, m.name]));
  const submittedIds = new Set(answerRows.flatMap((a) => a.userId ? [a.userId] : []));
  const base: Record<string, unknown> = {
    id: q.id, gameType: q.gameType, phase: q.phase, prompt: q.promptSnapshot, options: q.optionsSnapshot,
    targetUserId: q.targetUserId, targetName: q.targetUserId ? name.get(q.targetUserId) : undefined,
    version: q.version, durationSeconds: q.durationSeconds, deadlineAt: q.deadlineAt, myAnswer: answerRows.find((a) => a.userId === user.id)?.content,
    submitted: participants.filter((p) => p.participationStatus === "submitted").length,
    pendingNames: participants.filter((p) => p.participationStatus === "pending").map((p) => name.get(p.userId)),
  };
  if (q.gameType === "choice2") {
    if (isRevealed) base.results = answerRows.map((a) => ({ choice: a.content.choice, userId: a.userId, userName: a.userId ? name.get(a.userId) : "" }));
  } else if (q.gameType === "who_said") {
    base.candidates = q.phase === "guessing" || q.phase === "closed" || isRevealed ? members.filter((m) => submittedIds.has(m.id)) : [];
    base.answers = answerRows.map((a) => whoSaidAnswerDto({ id: a.id, text: a.content.text, userId: a.userId }, isRevealed, a.userId ? name.get(a.userId) : ""));
    if (isRevealed) {
      const guesses = await db.select().from(whoSaidGuesses).where(eq(whoSaidGuesses.questionId, q.id));
      base.scores = members.map((m) => ({ userId: m.id, userName: m.name, score: guesses.filter((g) => g.voterUserId === m.id && answerRows.some((a) => a.id === g.targetAnswerId && a.userId === g.guessedUserId)).length }));
    }
  } else if (q.gameType === "liar") {
    const rows = await db.select().from(liarStatements).where(eq(liarStatements.questionId, q.id)).orderBy(asc(liarStatements.displayOrder));
    base.authorComplete = rows.length === 3;
    if (q.phase === "voting" || q.phase === "closed" || isRevealed) base.statements = rows.map((s) => liarStatementDto({ id: s.id, text: s.content, isLie: s.isLie }, isRevealed));
    if (isRevealed) {
      const votes = await db.select().from(liarVotes).where(eq(liarVotes.questionId, q.id));
      base.votes = votes.map((v) => ({ statementId: v.statementId, voterName: name.get(v.voterUserId) }));
    }
  } else {
    const snapshots = await db.select().from(questionTeamMembers).where(eq(questionTeamMembers.questionId, q.id));
    const myTeam = snapshots.find((m) => m.userId === user.id)?.teamId;
    const visible = isRevealed ? answerRows : answerRows.filter((a) => a.teamId === myTeam);
    const teamNames = new Map((await db.select().from(teams).where(eq(teams.roomId, q.roomId))).map((t) => [t.id, t.name]));
    const snapshotTeamIds = [...new Set(snapshots.map((snapshot) => snapshot.teamId))];
    const answeredTeamIds = new Set(answerRows.flatMap((answer) => answer.teamId ? [answer.teamId] : []));
    base.myTeamId = myTeam;
    base.myTeamName = myTeam ? teamNames.get(myTeam) : undefined;
    base.teamMembers = snapshots.map((snapshot) => ({
      teamId: snapshot.teamId, teamName: teamNames.get(snapshot.teamId) ?? "チーム", userId: snapshot.userId, userName: name.get(snapshot.userId) ?? "不明",
    }));
    base.submitted = answeredTeamIds.size;
    base.pendingNames = snapshotTeamIds.filter((teamId) => !answeredTeamIds.has(teamId)).map((teamId) => teamNames.get(teamId) ?? "チーム");
    base.teamAnswers = visible.map((a) => ({ teamId: a.teamId, teamName: a.teamId ? teamNames.get(a.teamId) : "", text: a.content.text, version: a.version, updatedBy: name.get(a.updatedBy), updatedAt: a.updatedAt }));
  }
  return base;
}
