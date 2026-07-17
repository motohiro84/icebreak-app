import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Icebreak — チームの空気をほぐそう",
  description: "アイスブレイクとチームワークを一緒に楽しむWebアプリ",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="ja"><body>{children}</body></html>;
}
