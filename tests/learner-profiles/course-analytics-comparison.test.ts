import assert from "node:assert/strict";
import test from "node:test";
import { compareObjective } from "@/services/course-analytics/objective-comparison";

const objective = { code: "OBJ-1", title: "程序设计", thresholdIndex: 0.7 };
const prior = { ...objective, process: 0.6, formal: 0.8, blended: 0.7 };
test("首次开课和未参评目标不产生虚构差值", () => {
  assert.deepEqual(compareObjective(objective, 0.8, "formal"), {
    previous: null,
    delta: null,
    status: "已达标",
  });
  assert.deepEqual(compareObjective(objective, null, "process", [prior]), {
    previous: 0.6,
    delta: null,
    status: "待评价",
  });
});
test("目标改名、编码变化、历史重复与缺失均不做跨届比较", () => {
  for (const rows of [
    [{ ...prior, title: "新目标" }],
    [{ ...prior, code: "OBJ-2" }],
    [prior, prior],
    [{ ...prior, formal: null }],
  ]) {
    assert.equal(compareObjective(objective, 0.9, "formal", rows).delta, null);
  }
});
test("同口径变化与达标状态相互独立", () => {
  assert.deepEqual(compareObjective(objective, 0.65, "process", [prior]), {
    previous: 0.6,
    delta: 0.05,
    status: "未达标",
  });
  assert.deepEqual(compareObjective(objective, 0.7, "formal", [prior]), {
    previous: 0.8,
    delta: -0.1,
    status: "已达标",
  });
  assert.equal(compareObjective(objective, 0.7, "blended", [prior]).delta, 0);
  assert.equal(
    compareObjective(objective, 0, "process", [{ ...prior, process: 0 }]).delta,
    0,
  );
});
