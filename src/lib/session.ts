import "server-only";
import { cookies } from "next/headers";
import { getIronSession, type IronSession } from "iron-session";

export type SessionData = { userId?: string };

const password = process.env.SESSION_SECRET;
if (!password || password.length < 32) {
  if (process.env.NODE_ENV === "production") throw new Error("SESSION_SECRET は32文字以上で設定してください");
}

const options = {
  cookieName: "icebreak_session",
  password: password ?? "development-only-secret-change-me-123456",
  ttl: 60 * 60 * 24 * 30,
  cookieOptions: { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/" },
};

export async function getSession(): Promise<IronSession<SessionData>> {
  return getIronSession<SessionData>(await cookies(), options);
}
