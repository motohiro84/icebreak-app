import "server-only";
import { asc } from "drizzle-orm";
import { db } from "@/db/client";
import {
  answers, liarStatements, liarVotes, questions, rooms, teams, users, whoSaidGuesses,
} from "@/db/schema";

export type AnalysisValue = string | number | boolean | null;
export type AnalysisRow = Record<string, AnalysisValue>;
export type AnalysisKey = "rooms" | "questions" | "answers" | "guesses" | "votes" | "work";
export type AnalysisData = Record<AnalysisKey, AnalysisRow[]>;

const jst = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
});

function date(value: Date | null) {
  return value ? jst.format(value) : "";
}

function content(value: { choice?: "a" | "b"; text?: string }) {
  return value.text ?? value.choice ?? "";
}

export async function getAnalysisData(): Promise<AnalysisData> {
  const [userRows, roomRows, questionRows, answerRows, teamRows, guessRows, statementRows, voteRows] = await Promise.all([
    db.select().from(users).orderBy(asc(users.displayName)),
    db.select().from(rooms).orderBy(asc(rooms.createdAt)),
    db.select().from(questions).orderBy(asc(questions.createdAt)),
    db.select().from(answers).orderBy(asc(answers.createdAt)),
    db.select().from(teams).orderBy(asc(teams.createdAt)),
    db.select().from(whoSaidGuesses).orderBy(asc(whoSaidGuesses.createdAt)),
    db.select().from(liarStatements).orderBy(asc(liarStatements.createdAt)),
    db.select().from(liarVotes).orderBy(asc(liarVotes.createdAt)),
  ]);

  const userName = new Map(userRows.map((row) => [row.id, row.displayName]));
  const roomMap = new Map(roomRows.map((row) => [row.id, row]));
  const teamName = new Map(teamRows.map((row) => [row.id, row.name]));
  const validRooms = roomRows.filter((row) => !row.deletedAt);
  const validRoomIds = new Set(validRooms.map((row) => row.id));
  const validQuestions = questionRows.filter((row) => validRoomIds.has(row.roomId) && !row.deletedAt && row.phase !== "cancelled");
  const validQuestionIds = new Set(validQuestions.map((row) => row.id));
  const questionMap = new Map(validQuestions.map((row) => [row.id, row]));
  const validAnswers = answerRows.filter((row) => validQuestionIds.has(row.questionId));
  const answerMap = new Map(validAnswers.map((row) => [row.id, row]));
  const statementMap = new Map(statementRows.filter((row) => validQuestionIds.has(row.questionId)).map((row) => [row.id, row]));

  return {
    rooms: validRooms.map((row) => ({
      "ルームID": row.id, "ルーム名": row.title, "状態": row.status,
      "ホスト": userName.get(row.hostUserId) ?? "", "作成者": userName.get(row.createdBy) ?? "",
      "公開日時": date(row.openedAt), "終了日時": date(row.closedAt), "期限": date(row.expiresAt), "作成日時": date(row.createdAt),
    })),
    questions: validQuestions.map((row) => ({
      "出題ID": row.id, "ルーム名": roomMap.get(row.roomId)?.title ?? "", "ゲーム": row.gameType,
      "お題": row.promptSnapshot, "状態": row.phase, "主役": row.targetUserId ? userName.get(row.targetUserId) ?? "" : "",
      "開始日時": date(row.startedAt), "発表日時": date(row.revealedAt),
    })),
    answers: validAnswers.filter((row) => row.userId !== null).map((row) => ({
      "回答ID": row.id, "ルーム名": roomMap.get(questionMap.get(row.questionId)?.roomId ?? "")?.title ?? "",
      "ゲーム": questionMap.get(row.questionId)?.gameType ?? "", "お題": questionMap.get(row.questionId)?.promptSnapshot ?? "",
      "回答者": row.userId ? userName.get(row.userId) ?? "" : "", "回答": content(row.content),
      "更新者": userName.get(row.updatedBy) ?? "", "更新日時": date(row.updatedAt),
    })),
    guesses: guessRows.filter((row) => validQuestionIds.has(row.questionId)).map((row) => {
      const answer = answerMap.get(row.targetAnswerId);
      const question = questionMap.get(row.questionId);
      return {
        "ルーム名": roomMap.get(question?.roomId ?? "")?.title ?? "", "お題": question?.promptSnapshot ?? "",
        "推理した人": userName.get(row.voterUserId) ?? "", "対象回答": answer ? content(answer.content) : "",
        "推理した作者": userName.get(row.guessedUserId) ?? "", "正解作者": answer?.userId ? userName.get(answer.userId) ?? "" : "",
        "正解": answer?.userId === row.guessedUserId, "更新日時": date(row.updatedAt),
      };
    }),
    votes: voteRows.filter((row) => validQuestionIds.has(row.questionId)).map((row) => {
      const statement = statementMap.get(row.statementId);
      const question = questionMap.get(row.questionId);
      return {
        "ルーム名": roomMap.get(question?.roomId ?? "")?.title ?? "", "お題": question?.promptSnapshot ?? "",
        "投票者": userName.get(row.voterUserId) ?? "", "投票した文": statement?.content ?? "",
        "嘘だった": statement?.isLie ?? false, "更新日時": date(row.updatedAt),
      };
    }),
    work: validAnswers.filter((row) => row.teamId !== null).map((row) => {
      const question = questionMap.get(row.questionId);
      return {
        "ルーム名": roomMap.get(question?.roomId ?? "")?.title ?? "", "お題": question?.promptSnapshot ?? "",
        "チーム": row.teamId ? teamName.get(row.teamId) ?? "" : "", "回答": content(row.content),
        "最終更新者": userName.get(row.updatedBy) ?? "", "版": row.version, "更新日時": date(row.updatedAt),
      };
    }),
  };
}
