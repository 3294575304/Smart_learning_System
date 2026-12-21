import assert from "node:assert/strict";
import test from "node:test";
import { sourcePages } from "../../services/wrong-questions/source-pages";
import { wrongQuestionListQuerySchema } from "../../services/wrong-questions/schemas";
import {
  retainReviewOrigin,
  wrongQuestionFilterUrl,
} from "../../services/wrong-questions/filter-url";
import { reviewReturnUrl } from "../../services/review/navigation";
import { practiceListReturnUrl } from "../../services/practice-sets/navigation";
test("按来源聚合时保持组内时间顺序，正常组不跨页", () => {
  const rows = ["A", "B", "A", "C", "A", "B"].map((source, i) => ({
    source,
    id: String(i),
  }));
  assert.deepEqual(sourcePages(rows, 3), [
    ["0", "2", "4"],
    ["1", "5", "3"],
  ]);
  assert.deepEqual(sourcePages([], 12), []);
});
test("超过50题的来源分批且不漏题", () => {
  const rows = Array.from({ length: 103 }, (_, i) => ({
    id: String(i),
    source: "one",
  }));
  const pages = sourcePages(rows, 12);
  assert.deepEqual(
    pages.map((p) => p.length),
    [50, 50, 3],
  );
  assert.deepEqual(
    pages.flat(),
    rows.map((r) => r.id),
  );
});
test("四种来源可组合筛选，分页重置并保留主页来源和卡片定位", () => {
  for (const source of ["exam", "assignment", "recommended", "practice"]) {
    const query = wrongQuestionListQuerySchema.parse({
      source,
      group: "source",
      page: 4,
      isMastered: "false",
    });
    const href = retainReviewOrigin(
      wrongQuestionFilterUrl(query, "type", "SINGLE_CHOICE", "循环"),
      "/student/wrong-questions?returnTo=%2Fstudent",
    );
    const target = new URL(
      reviewReturnUrl(href + "#wrong-c123456789"),
      "https://localhost",
    );
    assert.equal(target.searchParams.get("source"), source);
    assert.equal(target.searchParams.get("group"), "source");
    assert.equal(target.searchParams.get("page"), "1");
    assert.equal(target.searchParams.get("returnTo"), "/student");
    assert.equal(target.hash, "#wrong-c123456789");
  }
  assert.equal(
    wrongQuestionListQuerySchema.safeParse({ source: "external" }).success,
    false,
  );
});
test("练习详情保留分区、筛选和卡片锚点，外部返回地址被移除", () => {
  const target = new URL(
    practiceListReturnUrl(
      "/student/recommendations?section=HISTORY&page=3&keyword=python&returnTo=%2Fstudent#set-c123",
    ),
    "https://localhost",
  );
  assert.equal(target.searchParams.get("page"), "3");
  assert.equal(target.searchParams.get("keyword"), "python");
  assert.equal(target.searchParams.get("returnTo"), "/student");
  assert.equal(target.hash, "#set-c123");
  assert.ok(
    !practiceListReturnUrl(
      "/student/recommendations?returnTo=https://outside.example",
    ).includes("outside"),
  );
});
