export type Role = "admin" | "operator" | "member";

type Actor = { id: string; role: Role };
type Target = { id: string; displayName: string; role: Role };
type Update = { role?: Role; isActive?: boolean; confirmation?: string };

export function assertUserUpdateAllowed(actor: Actor, target: Target, update: Update, activeAdminCount: number) {
  if (target.id === actor.id && (update.role !== undefined || update.isActive === false)) {
    throw new Error("自分自身のロール変更・無効化はできません");
  }
  if (target.role === "admin" && actor.role !== "admin") {
    throw new Error("運用担当は管理者を変更できません");
  }
  if (update.role !== undefined) {
    if (actor.role !== "admin") throw new Error("ロールを変更できるのは管理者だけです");
    if (update.confirmation !== target.displayName) throw new Error("確認用の表示名が一致しません");
    if (target.role === "admin" && update.role !== "admin" && activeAdminCount <= 1) {
      throw new Error("最後の有効な管理者は降格できません");
    }
  }
  if (update.isActive === false && target.role === "admin" && update.confirmation !== target.displayName) {
    throw new Error("管理者の無効化には表示名の確認が必要です");
  }
}
