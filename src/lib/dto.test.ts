import { describe, expect, it } from "vitest";
import { liarStatementDto, whoSaidAnswerDto } from "./dto";

describe("発表前DTO", () => {
  it("誰の回答？の作者情報を含めない", () => {
    const dto = whoSaidAnswerDto({ id: "answer-1", text: "回答", userId: "secret-user" }, false, "秘密の作者");
    expect(dto).toEqual({ id: "answer-1", text: "回答" });
    expect(JSON.stringify(dto)).not.toContain("secret-user");
    expect(JSON.stringify(dto)).not.toContain("author");
  });

  it("嘘つきの正解を含めない", () => {
    const dto = liarStatementDto({ id: "statement-1", text: "文", isLie: true }, false);
    expect(dto).toEqual({ id: "statement-1", text: "文" });
    expect(dto).not.toHaveProperty("isLie");
  });

  it("発表後だけ正解情報を返す", () => {
    expect(whoSaidAnswerDto({ id: "a", text: "回答", userId: "u" }, true, "山田")).toHaveProperty("authorId", "u");
    expect(liarStatementDto({ id: "s", text: "文", isLie: true }, true)).toHaveProperty("isLie", true);
  });
});
