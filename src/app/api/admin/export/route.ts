import { getAnalysisData, type AnalysisKey, type AnalysisRow } from "@/lib/admin-data";
import { requireApiUser } from "@/lib/auth";

const keys: AnalysisKey[] = ["rooms", "questions", "answers", "guesses", "votes", "work"];

function csv(rows: AnalysisRow[]) {
  if (!rows.length) return "\uFEFF";
  const columns = Object.keys(rows[0]!);
  const escape = (value: unknown) => `"${String(value ?? "").replaceAll('"', '""')}"`;
  return "\uFEFF" + [
    columns.map(escape).join(","),
    ...rows.map((row) => columns.map((column) => escape(row[column])).join(",")),
  ].join("\r\n");
}

export async function GET(req: Request) {
  const me = await requireApiUser();
  if (me.role === "member") return new Response("Forbidden", { status: 403 });
  const requested = new URL(req.url).searchParams.get("type");
  if (!requested || !keys.includes(requested as AnalysisKey)) return new Response("Unknown export type", { status: 400 });
  const data = await getAnalysisData();
  return new Response(csv(data[requested as AnalysisKey]), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="icebreak-${requested}.csv"`,
    },
  });
}
