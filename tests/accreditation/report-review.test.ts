import assert from "node:assert/strict";
import test from "node:test";
import {
  planSchema,
  reportObjectivesSchema,
  type Cycle,
} from "../../services/accreditation/schemas";
import {
  filterReports,
  initialReportSelection,
  matrixGoals,
  reportReviewRows,
  reviewObjectives,
  stageAttainments,
  validAttainment,
} from "../../services/accreditation/report-review";
import { reportProblems } from "../../services/accreditation/wizard-issues";

const goals = ["OBJ-1", "OBJ-2"].map((id) => ({ id, name: id }));
const plan = planSchema.parse({
  name: "软件工程",
  version: "2026",
  source: "方案",
  threshold: 0.7,
  confirmed: true,
  requirements: ["工程知识"],
  courses: [
    { name: "数学", goals },
    { name: "物理", goals: [{ id: "OBJ-10", name: "实验" }] },
    { name: "编程", goals: [] },
  ],
  points: [
    {
      id: "1-1",
      description: "应用",
      supports: [
        { course: "数学", weight: 1, goals: [{ id: "OBJ-1", weight: 1 }] },
      ],
    },
  ],
});
const cycle: Cycle = {
  id: "26",
  name: "2026级",
  locked: false,
  scores: { 数学: { "OBJ-1": 0, "OBJ-2": 1 }, 物理: { "OBJ-10": null } },
  submitted: { 数学: "已报送" },
  bindings: { 物理: { gradebookIds: ["g"], goalMap: {} } },
};
const draft = stageAttainments(
  [],
  undefined,
  "数学",
  [{ ...goals[1], score: 0.82, alpha: 0 }],
  "first",
  "人工核对",
)[0];

test("矩阵按编号对齐，区分零、未设置目标、空值和已绑定待同步课程", () => {
  const rows = reportReviewRows(plan, cycle, []);
  assert.deepEqual(matrixGoals(rows), ["OBJ-1", "OBJ-2", "OBJ-10"]);
  assert.deepEqual(
    rows.map((row) => row.status),
    ["done", "source", "optional"],
  );
  assert.deepEqual(
    rows[0].objectives.map((x) => x.score),
    [0, 1],
  );
  assert.equal(rows[1].bound, true);
  assert.ok(Number.isNaN(rows[1].objectives[0].score));
  assert.deepEqual(rows[2].objectives, []);
  for (const x of [NaN, Infinity, -1, null, undefined, 1.2])
    assert.equal(validAttainment(x), false);
});

test("新报告不复用旧值，补录后两种布局共用同一份草稿，正式数据保持不变", () => {
  const [row, ...rest] = reportReviewRows(plan, cycle, [draft]);
  assert.equal(rest.length, 2);
  assert.equal(row.status, "missing");
  assert.ok(Number.isNaN(row.objectives[0].score));
  assert.equal(row.objectives[1].score, 0.82);
  assert.equal(reportProblems([draft], plan, cycle, false)[0].goalId, "OBJ-1");
  const updated = stageAttainments(
    [draft],
    draft,
    row.name,
    [{ ...row.objectives[0], score: 0.6701 }, row.objectives[1]],
    "ignored",
    "补录",
  );
  assert.deepEqual(reportProblems(updated, plan, cycle, false), []);
  const rows = reportReviewRows(plan, cycle, updated);
  for (const layout of ["single", "matrix"] as const) {
    const result = filterReports(rows, {
      ...initialReportSelection,
      layout,
      filter: "pending",
      query: " 数 ",
    });
    assert.equal(result.items.length, 1);
    assert.deepEqual(
      result.selected.objectives.map((o) => o.score),
      [0.6701, 0.82],
    );
    assert.equal(result.counts.done, 0);
  }
  assert.equal(cycle.scores.数学["OBJ-1"], 0);
  assert.equal(draft.objectives.length, 1);
});

test("已确认新大纲可以缩减目标，未录入课程可从大纲初始化", () => {
  const targets = [{ ...goals[1], points: ["1-1"], evidence: "" }];
  const course = { ...plan.courses[0], syllabusTargets: targets };
  assert.deepEqual(reviewObjectives(course, cycle, draft), draft.objectives);
  assert.equal(
    reviewObjectives({ ...course, goals: [] }, cycle)[0].id,
    "OBJ-2",
  );
  assert.equal(
    reportObjectivesSchema.safeParse(draft.objectives).success,
    true,
  );
  assert.equal(
    reportObjectivesSchema.safeParse([{ ...draft.objectives[0], score: 1.01 }])
      .success,
    false,
  );
});

test("同名冲突与未匹配报告各自保留，可按文件名搜索和定位", () => {
  const rows = reportReviewRows(plan, cycle, [
    draft,
    { ...draft, localId: "second" },
    {
      ...draft,
      localId: "other",
      fileName: "test.CSV",
      matchedCourse: "",
      detectedCourseName: "无匹配",
    },
  ]);
  assert.equal(rows.filter((r) => r.duplicate).length, 2);
  const selected = filterReports(rows, {
    ...initialReportSelection,
    query: "test.csv",
  });
  assert.equal(selected.selected.draft?.localId, "other");
  assert.equal(selected.selected.course, undefined);
  assert.equal(selected.selected.status, "review");
  assert.equal(
    filterReports(rows, { ...initialReportSelection, key: "draft:second" })
      .selected.draft?.localId,
    "second",
  );
});

test("合并课程只向原始报告中对应的 OBJ 回写", () => {
  const first = { ...draft, localId: "a" },
    second = { ...draft, localId: "b" };
  const merged = {
    ...draft,
    objectives: goals.map((g) => ({ ...g, alpha: 0, score: 0.82 })),
    sources: ["a", "b"].map((localId) => ({
      localId,
      index: 0,
      originalCourse: localId,
      originalId: "OBJ-2",
    })),
  };
  const next = stageAttainments(
    [first, second],
    merged,
    "数学",
    [{ ...merged.objectives[1], score: 0.95 }, merged.objectives[0]],
    "id",
    "合并",
  );
  assert.deepEqual(
    next.map((x) => x.objectives[0].score),
    [0.82, 0.95],
  );
});
