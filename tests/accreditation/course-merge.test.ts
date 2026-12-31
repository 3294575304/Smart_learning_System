import test from "node:test";
import assert from "node:assert/strict";
import {
  mergeDraftCourses,
  mergeReports,
  reportCoverage,
  stageReports,
} from "../../services/accreditation/course-merge";
import { planSchema, type Cycle } from "../../services/accreditation/schemas";

const a = "计算机程序设计实践 (C++)",
  b = "计算机程序设计实践（C++）";
function fixture() {
  const names = [a, b, ...Array.from({ length: 54 }, (_, i) => "课程" + i)];
  const plan = planSchema.parse({
    name: "计算机",
    source: "培养方案",
    confirmed: false,
    threshold: 0.65,
    version: "2026",
    requirements: ["一", "二", "三", "四", "五", "六"],
    courses: names.map((name) => ({
      name,
      goals: [{ name: "实践", id: "OBJ-1" }],
    })),
    points: Array.from({ length: 114 }, (_, i) => ({
      id: i === 0 ? "3-2" : i === 1 ? "6-2" : "1-" + i,
      description: "观测点",
      supports: [
        {
          course: i < 2 ? names[i] : names[2 + (i % 54)],
          weight: 1,
          goals: [{ id: "OBJ-1", weight: 1 }],
        },
      ],
    })),
  });
  const cycle: Cycle = {
    id: "1",
    name: "测试",
    locked: false,
    bindings: {},
    submitted: { [b]: "2026" },
    scores: { [b]: { "OBJ-1": 0.836 } },
  };
  return { plan, cycle };
}
test("56 条合并为 55 门，114 条支撑及全部权重、原成绩、提交时间均保留", () => {
  const { plan, cycle } = fixture();
  const before = structuredClone(cycle);
  const expected = structuredClone(plan.points);
  expected[0].supports[0].course = b;
  assert.equal(mergeDraftCourses(plan, cycle).get(a), b);
  assert.equal(plan.courses.length, 55);
  assert.deepEqual(plan.points, expected);
  assert.deepEqual(cycle, before);
  assert.equal(mergeDraftCourses(plan, cycle).size, 0);
});
test("不同成绩、正式绑定或同一观测点的两条支撑不能被覆盖", () => {
  for (const scenario of ["scores", "binding", "point"]) {
    const { plan, cycle } = fixture();
    if (scenario === "scores") cycle.scores[a] = { "OBJ-1": 0.7 };
    if (scenario === "binding")
      cycle.bindings[a] = { gradebookIds: ["book"], goalMap: {} };
    if (scenario === "point")
      plan.points[0].supports.push(plan.points[1].supports[0]);
    const before = structuredClone({ plan, cycle });
    assert.equal(mergeDraftCourses(plan, cycle).size, 0);
    assert.deepEqual({ plan, cycle }, before);
  }
});
test("报告按目标编号和成绩去重，忽略旧报告的分配比例", () => {
  const row = {
    saved: false,
    matchedCourse: a,
    detectedCourseName: a,
    objectives: [
      { id: "OBJ-1", score: 0.836, alpha: 0.35 },
      { id: "OBJ-2", score: 0.8, alpha: 0.65 },
    ],
  };
  const other = {
    ...row,
    detectedCourseName: b,
    objectives: [...row.objectives].reverse(),
  };
  assert.equal(mergeReports([row, other]).length, 1);
  const legacy = structuredClone(other);
  legacy.objectives[0].alpha = 0.25;
  assert.equal(mergeReports([row, legacy]).length, 1);
  for (const changed of [{ score: 0.7 }, { id: "OBJ-3" }]) {
    const conflict = structuredClone(other);
    Object.assign(conflict.objectives[0], changed);
    assert.equal(mergeReports([row, conflict]).length, 2);
  }
});

function report(name: string, score = 0.8) {
  return {
    saved: false,
    matchedCourse: name,
    detectedCourseName: name,
    objectives: [{ id: "OBJ-1", score }],
  };
}

test("重新上传 55 门直接替换原 8 条草稿，多次重传不累加，空结果保留原列表", () => {
  const rows = Array.from({ length: 55 }, (_, i) => report("课程" + i));
  const draft = rows.slice(0, 8).map((r) => report(r.matchedCourse, 0.4));
  const next = stageReports(draft, rows, "replace", new Set());
  assert.deepEqual(next.rows, rows);
  assert.deepEqual(
    stageReports(next.rows, rows, "replace", new Set()).rows,
    rows,
  );
  assert.equal(stageReports(draft, [], "replace", new Set()).rows, draft);
});

test("只有存在实际缺口才补传，已报送、已绑定和已识别的课程不覆盖", () => {
  const courses = ["甲", "乙", "丙", "丁"].map((name) => ({ name }));
  const cycle = {
    submitted: { 甲: "yes" },
    bindings: { 乙: { gradebookIds: ["a"], goalMap: {} } },
  };
  const draft = [report("丙", 0.9)];
  assert.equal(
    reportCoverage(courses, { submitted: {}, bindings: {} }, []).canFill,
    false,
  );
  const { missing, canFill } = reportCoverage(courses, cycle, draft);
  assert.equal(canFill, true);
  assert.deepEqual([...missing], ["丁"]);
  const next = stageReports(
    draft,
    [...courses.map((c) => report(c.name)), report("")],
    "fill",
    missing,
  );
  assert.deepEqual(next.rows, [...draft, report("丁")]);
  assert.equal(next.unmatchedSkipped, 1);
  assert.equal(next.added, 1);
  assert.equal(reportCoverage(courses, cycle, next.rows).canFill, false);
});
test("新文件内同分去重，异分只算一门并待核对，未匹配记录单列", () => {
  const rows = [
    report("人机交互"),
    report("人机交互"),
    report("人机交互", 0.7),
    report(""),
  ];
  const staged = stageReports([], rows, "replace", new Set());
  assert.equal(staged.rows.length, 3);
  const counts = reportCoverage(
    [{ name: "人机交互" }, { name: "人机交互项目实践" }],
    { submitted: {}, bindings: {} },
    staged.rows,
  );
  assert.equal(counts.pending, 1);
  assert.equal(counts.conflicts, 1);
  assert.equal(counts.unmatched, 1);
  assert.deepEqual([...counts.missing], ["人机交互项目实践"]);
});
