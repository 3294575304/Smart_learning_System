import assert from "node:assert/strict";
import test from "node:test";
import { figureSection } from "../../components/quality-reports/figure-section";

test("审核稿按目标编码定位，缺图和模板顺序变化不影响后续章节", () => {
  const codes = ["OBJ-2.1", "OBJ-1.1", "OBJ-4"];
  assert.equal(figureSection("report:distribution", "", true, codes), 0);
  assert.equal(figureSection("report:summary", "", true, codes), 1);
  assert.equal(figureSection("report:comparison", "", true, codes), 7);
  assert.equal(figureSection("report:outcome:OBJ-4", "", true, codes), 4);
  assert.equal(figureSection("report:outcome:OBJ-3", "", false, codes), -1);
  assert.equal(figureSection("", "图4 课程目标2达成情况分布", false, codes), 3);
  assert.equal(
    figureSection("", "图5 课程目标2.1达成情况分布", true, codes),
    2,
  );
  assert.equal(figureSection("", "图1 总评成绩分布图", false, codes), 0);
  assert.equal(figureSection("", "图2 课程目标达成度计算值", false, codes), 1);
  assert.equal(figureSection("", "", true, codes), -1);
});

test("后台进度分段返回时逐点推进，只有成功才允许走到满格", async () => {
  const { reportTickDelay } =
    await import("../../components/quality-reports/use-report-progress");
  for (let value = 0; value < 98; value++) {
    assert.ok((reportTickDelay(value, 10, false, true) ?? 0) > 0);
  }
  assert.equal(reportTickDelay(98, 10, false, true), null);
  assert.equal(reportTickDelay(98, 100, true, true), 16);
  assert.equal(reportTickDelay(12, 90, false), 45);
  assert.equal(reportTickDelay(39, 12, false), null);
  assert.equal(reportTickDelay(89, 40, false), null);
  assert.equal(reportTickDelay(98, 100, false), null);
  assert.equal(reportTickDelay(99, 90, true), 16);
  assert.equal(reportTickDelay(100, 100, true), 300);
});
