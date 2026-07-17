import { describe, expect, it } from "vitest";
import { assertUserUpdateAllowed } from "./roles";

const admin = { id: "admin-1", role: "admin" as const };
const operator = { id: "operator-1", role: "operator" as const };
const adminTarget = { id: "admin-2", displayName: "管理者B", role: "admin" as const };
const memberTarget = { id: "member-1", displayName: "一般A", role: "member" as const };

describe("ロール変更権限", () => {
  it("運用担当は管理者を変更できない", () => {
    expect(() => assertUserUpdateAllowed(operator, adminTarget, { role: "member", confirmation: "管理者B" }, 2)).toThrow("管理者を変更できません");
  });
  it("運用担当は一般メンバーの有効状態を変更できる", () => {
    expect(() => assertUserUpdateAllowed(operator, memberTarget, { isActive: false }, 1)).not.toThrow();
  });
  it("ロール変更には管理者と表示名確認が必要", () => {
    expect(() => assertUserUpdateAllowed(admin, memberTarget, { role: "operator", confirmation: "不一致" }, 1)).toThrow("表示名が一致しません");
    expect(() => assertUserUpdateAllowed(admin, memberTarget, { role: "operator", confirmation: "一般A" }, 1)).not.toThrow();
  });
  it("最後の管理者は降格できない", () => {
    expect(() => assertUserUpdateAllowed(admin, adminTarget, { role: "member", confirmation: "管理者B" }, 1)).toThrow("最後の有効な管理者");
  });
  it("自分自身を降格・無効化できない", () => {
    expect(() => assertUserUpdateAllowed(admin, { ...adminTarget, id: admin.id }, { role: "member", confirmation: "管理者B" }, 2)).toThrow("自分自身");
  });
});
