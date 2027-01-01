import assert from "node:assert/strict";
import test from "node:test";
import {
  carryCourseResults,
  retainIncompatibleGrades,
} from "@/services/accreditation/carry-course-results";
import { planSchema, type Cycle } from "@/services/accreditation/schemas";

function plan(names: string[], id = "") {
  return planSchema.parse({
    name: "软件工程",
    source: "测试方案",
    version: "2025",
    confirmed: false,
    threshold: 0.6,
    requirements: ["工程知识"],
    courses: names.map((name) => ({
      name,
      goals: id ? [{ id, name: id }] : [],
    })),
    points: [
      {
        id: "1-1",
        description: "计算",
        supports: names.map((course) => ({
          course,
          weight: 1 / names.length,
          goals: [],
        })),
      },
    ],
  });
}
function empty(): Cycle {
  return {
    id: "2025",
    name: "2025级",
    locked: false,
    bindings: {},
    scores: {},
    submitted: {},
  };
}
function initial(): Cycle {
  return {
    ...empty(),
    retainedResults: [],
    scores: { 数据结构: { "OBJ-1": 0 }, 离散数学: { "OBJ-1": 0.88 } },
    submitted: { 数据结构: "old", 离散数学: "old" },
    authors: { 离散数学: "owner" },
  };
}
const old = plan(["数据结构", "离散数学"], "OBJ-1");
test("重传按唯一课程接续成绩，保留零分、作者和报送时间，不继承旧审核和目标映射", () => {
  const prev = initial(),
    next = empty(),
    draft = plan(["数据结构Ⅰ", "离散数学"]);
  carryCourseResults(prev, old, next, draft);
  assert.equal(next.scores["数据结构Ⅰ"]["OBJ-1"], 0);
  assert.equal(next.submitted["数据结构Ⅰ"], "old");
  assert.equal(next.authors?.["离散数学"], "owner");
  assert.deepEqual(next.retainedResults, []);
  assert.deepEqual(draft.courses[0].goals, old.courses[0].goals);
  assert.deepEqual(draft.courses[0].syllabusTargets, []);
  assert.deepEqual(draft.points[0].supports[0].goals, []);
  assert.deepEqual(prev, initial());
});
test("缺课、编号变化和分册歧义的原成绩单独留存，重传兼容方案可恢复", () => {
  for (const draft of [
    plan(["其他"]),
    plan(["数据结构", "离散数学"], "OBJ-2"),
    plan(["数据结构Ⅰ", "数据结构Ⅱ"]),
  ]) {
    const prev = initial(),
      next = empty();
    carryCourseResults(prev, old, next, draft);
    assert.deepEqual(next.scores, {});
    assert.equal(next.retainedResults?.length, 2);
    const restored = empty();
    carryCourseResults(next, draft, restored, plan(["数据结构", "离散数学"]));
    assert.deepEqual(restored.scores, prev.scores);
    assert.deepEqual(restored.submitted, prev.submitted);
  }
});
test("未启用保留策略的其他批次仍按原规则重置", () => {
  const prev = initial(),
    next = empty();
  delete prev.retainedResults;
  carryCourseResults(prev, old, next, plan(["数据结构", "离散数学"]));
  assert.deepEqual(next, empty());
});

test("同一编号的目标内容变动，仅隔离受影响的成绩并保留原始值", () => {
  const prev = initial();
  const changed = plan(["数据结构", "离散数学"], "OBJ-1");
  changed.courses[0].goals[0].name = "改用实验设计评价";
  const next = empty();
  carryCourseResults(prev, old, next, changed);
  assert.deepEqual(next.scores, { 离散数学: { "OBJ-1": 0.88 } });
  assert.equal(next.retainedResults?.[0].scores["OBJ-1"], 0);
  const course = changed.courses[1];
  retainIncompatibleGrades(next, changed, course, [
    { id: "OBJ-1", name: "ＯＢＪ-1。" },
  ]);
  assert.equal(next.scores["离散数学"]["OBJ-1"], 0.88);
  retainIncompatibleGrades(next, changed, course, [
    { id: "OBJ-1", name: "图论方法" },
  ]);
  assert.equal(next.submitted["离散数学"], undefined);
  assert.equal(next.retainedResults?.[1].author, "owner");
  assert.deepEqual(prev, initial());
});
