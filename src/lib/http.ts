import { NextResponse } from "next/server";
import { ZodError } from "zod";

export function apiError(error: unknown) {
  if (error instanceof Response) return error;
  if (error instanceof ZodError) return NextResponse.json({ error: error.issues[0]?.message ?? "入力を確認してください" }, { status: 400 });
  const message = error instanceof Error ? error.message : "処理に失敗しました";
  console.error(error);
  return NextResponse.json({ error: message }, { status: message.includes("権限") ? 403 : 400 });
}
