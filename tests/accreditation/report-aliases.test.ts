import assert from "node:assert/strict";
import test from "node:test";
import { createPlan, evaluate } from "@/services/accreditation/calculation.mjs";
import seed from "@/services/accreditation/computer.json";
import { reviewCourseName } from "@/services/accreditation/course-name-actions";
import { combineReviewedSyllabi } from "@/services/accreditation/syllabus-aliases";
import { fillCertainMappings } from "@/services/accreditation/goal-matching";
import { planSchema, type Cycle } from "@/services/accreditation/schemas";
import {
  stageReports,
  reportCoverage,
} from "@/services/accreditation/course-merge";
import {
  combineReviewedReports,
  editReportScore,
  reportCourseNames,
  reportSourceIds,
  type BatchReportItem,
} from "@/services/accreditation/report-aliases";
import {
  evaluationProblems,
  reportProblems,
  issueHits,
  issueLabel,
  messageProblems,
} from "@/services/accreditation/wizard-issues";

const from = "操作系统理课程设计";
const to = "操作系统课程设计";

function fixture() {
  const plan = planSchema.parse(createPlan(seed));
  const cycle: Cycle = {
    id: "2027",
    name: "2027级",
    plan,
    locked: false,
    scores: {},
    bindings: {},
    submitted: {},
  };
  const syllabi = plan.courses.map(({ name }) => ({
    course: name,
    file: "教学大纲.docx",
    targets: plan.points
      .filter((p) => p.supports.some((s) => s.course === name))
      .map((p, i) => ({
        id: "OBJ-" + (i + 1),
        name: "目标" + (i + 1),
        points: [p.id],
        evidence: p.id,
      })),
  }));
  reviewCourseName(plan, cycle, { from, to, decision: "merge" });
  for (const item of combineReviewedSyllabi(syllabi, cycle)) {
    const c = plan.courses.find((c) => c.name === item.course);
    assert.ok(c);
    c.syllabusTargets = item.targets;
  }
  fillCertainMappings(plan);
  const names = reportCourseNames(plan, cycle);
  const raw: BatchReportItem[] = syllabi.map(({ course, targets }, i) => ({
    localId: "row-" + i,
    detectedCourseName: course,
    matchedCourse: names.match(course),
    fileName: "成绩.xlsx",
    saved: false,
    summary: "",
    usedAI: false,
    objectives: targets.map((t, j) => ({
      id: t.id,
      name: t.name,
      alpha: 0,
      score:
        course === from ? 0.818 : course === to ? 0.864 : (i * 10 + j) / 1000,
    })),
  }));
  const pair = raw.filter((r) => r.matchedCourse === to);
  const combine = (rows: BatchReportItem[]) =>
    combineReviewedReports(rows, plan, cycle);
  return { plan, cycle, raw, pair, combine };
}

function reviewedFixture() {
  const data = fixture();
  // 原始材料还包含独立的支撑等级和权重错误，先确认这些权重再模拟只缺报告。
  for (const point of data.plan.points) {
    const total = point.supports.reduce((sum, s) => sum + s.weight, 0);
    for (const support of point.supports) {
      support.weight /= total;
      delete support.level;
    }
  }
  return data;
}
test("54 门课程的 114 条支撑关系不会生成 114 条缺交或待同步问题", () => {
  const { plan, cycle } = reviewedFixture();
  const report = () => evaluate({ ...plan, cycles: [cycle] }, cycle.id);
  assert.equal(plan.courses.length, 54);
  assert.equal(report().points.flatMap((p) => p.details).length, 114);
  assert.deepEqual(evaluationProblems(plan, report(), cycle), []);
  assert.deepEqual(evaluationProblems(plan, report()), []);
  const name = plan.courses[0].name;
  cycle.bindings[name] = { gradebookIds: ["a"], goalMap: {} };
  assert.deepEqual(evaluationProblems(plan, report(), cycle), []);
  const message = name + "：正式台账已变更";
  assert.deepEqual(
    evaluationProblems(plan, report(), cycle, new Set(), [
      message,
      message,
    ]).map((i) => i.field),
    ["source"],
  );
  const p = plan.points[0];
  p.supports[0].weight /= 2;
  const weights = evaluationProblems(plan, report(), cycle);
  assert.equal(issueHits(weights, plan, p.supports[1].course).length, 1);
  assert.equal(issueHits(weights, plan, "指标点 " + p.id).length, 1);
  assert.equal(
    issueHits([{ ...weights[0], pointId: "11-1" }], plan, "1-1").length,
    0,
  );
  for (const support of p.supports) {
    support.weight = 0;
    support.level = "待核对";
  }
  p.supports[0].goals = [];
  assert.deepEqual(
    evaluationProblems(plan, report(), cycle).map((i) => i.field),
    ["weight", "mapping"],
  );
});

test("报送后缺分按课程和 OBJ 合并，保留全部关联定位。草稿、平台成绩与真实零分分开处理", () => {
  const { plan, cycle, raw } = reviewedFixture();
  const [course] = plan.courses;
  const [first, second] = plan.points.filter((p) =>
    p.supports.some((s) => s.course === course.name),
  );
  const support = second.supports.find((s) => s.course === course.name);
  assert.ok(support);
  support.goals = [{ id: "OBJ-1", weight: 1 }];
  cycle.submitted[course.name] = "submitted";
  const scores = Object.fromEntries(course.goals.map((g) => [g.id, 0]));
  cycle.scores[course.name] = scores;
  const issues = (pending?: Set<string>) =>
    evaluationProblems(
      plan,
      evaluate({ ...plan, cycles: [cycle] }, cycle.id),
      cycle,
      pending,
    );
  assert.deepEqual(issues(), []);
  delete scores["OBJ-1"];
  const missing = issues();
  assert.equal(missing.length, 1);
  assert.deepEqual(missing[0].relatedPoints, [first.id, second.id]);
  assert.equal(missing[0].step, 3);
  assert.equal(missing[0].field, "score");
  assert.equal(issueHits(missing, plan, second.id).length, 1);
  assert.equal(issueHits(missing, plan, "obj-1").length, 1);
  assert.equal(issueHits(missing, plan, "完全无关").length, 0);
  assert.deepEqual(issues(new Set([course.name])), []);
  const row = structuredClone(raw[0]);
  row.objectives[0].score = 1.1;
  const draft = reportProblems([row], plan, cycle, false);
  assert.equal(draft.length, 1);
  assert.deepEqual(draft[0].relatedPoints, [first.id, second.id]);
  cycle.bindings[course.name] = { gradebookIds: ["one"], goalMap: {} };
  assert.deepEqual(
    issues().map((i) => i.field),
    ["source"],
  );
});

test("55 条原始课程记录按原课名和原编号对应 54 门、114 个独立成绩，顺序和重传不影响结果", () => {
  const { plan, cycle, raw, combine } = fixture();
  const before = structuredClone(raw);
  const scores = new Map(
    raw.flatMap((row) =>
      row.objectives.map(
        (o) => [row.detectedCourseName + o.id, o.score] as const,
      ),
    ),
  );
  const rows = combine(
    stageReports([], [...raw, ...raw].reverse(), "replace", new Set()).rows,
  );
  assert.equal(raw.length, 55);
  assert.equal(rows.length, 54);
  assert.equal(scores.size, 114);
  assert.deepEqual(reportProblems(rows, plan, cycle, false), []);
  for (const row of rows) {
    const c = plan.courses.find((c) => c.name === row.matchedCourse)!;
    for (const obj of row.objectives) {
      const t = c.syllabusTargets!.find((t) => t.id === obj.id)!;
      const key = (t.originalCourse ?? c.name) + (t.originalId ?? obj.id);
      assert.equal(obj.score, scores.get(key));
      assert.ok(scores.delete(key));
    }
  }
  assert.equal(scores.size, 0);
  assert.deepEqual(raw, before);
  const missing = reportCoverage(
    plan.courses,
    cycle,
    rows.filter((r) => r.matchedCourse !== to),
  ).missing;
  assert.deepEqual(
    combine(stageReports([], raw, "fill", missing).rows)[0].objectives.map(
      (o) => o.score,
    ),
    [0.818, 0.864],
  );
});

test("合并后的改分、单课保存与移除只针对对应源记录，已经归并的完整报告不二次编号", () => {
  const { pair, combine } = fixture();
  const [row] = combine(pair);
  assert.deepEqual(
    row.objectives.map((o) => [o.id, o.score]),
    [
      ["OBJ-1", 0.818],
      ["OBJ-2", 0.864],
    ],
  );
  const edited = editReportScore(pair, row, 1, 0);
  assert.equal(
    edited.find((r) => r.detectedCourseName === to)!.objectives[0].score,
    0,
  );
  assert.deepEqual(
    combine(edited)[0].objectives.map((o) => o.score),
    [0.818, 0],
  );
  assert.deepEqual(reportSourceIds([row]), new Set(pair.map((r) => r.localId)));
  const ready = { ...row, sources: undefined };
  assert.deepEqual(combine([ready]), [ready]);
});

test("不跨批次猜测、不覆盖冲突成绩，不完整或大纲未保存时阻止保存", () => {
  const { plan, cycle, pair, combine } = fixture();
  assert.deepEqual(
    combineReviewedReports(pair, plan, { ...cycle, courseNameReviews: [] }),
    pair,
  );
  const dup = {
    ...pair[0],
    localId: "duplicate",
    objectives: [{ ...pair[0].objectives[0], score: 0.2 }],
  };
  const conflicts = combine([...pair, dup]);
  assert.equal(conflicts.length, 3);
  assert.ok(conflicts.every((row) => row.mergeIssue));
  assert.ok(reportProblems(combine([pair[0]]), plan, cycle, false).length);
  const targets = plan.courses.find((c) => c.name === to)!.syllabusTargets!;
  targets[0].originalCourse = targets[1].originalCourse;
  assert.ok(combine(pair).every((r) => r.mergeIssue));
  targets.length = 0;
  assert.ok(combine(pair).every((r) => r.mergeIssue));
});

test("逐项定位越界成绩、未匹配记录、权重和缺失映射，指标点 1-1 不误命中 11-1", () => {
  const { plan, cycle, pair, combine } = fixture();
  const [row] = combine(pair);
  const issues = reportProblems(
    [
      { ...row, objectives: row.objectives.map((o) => ({ ...o, score: 1.1 })) },
      {
        ...pair[0],
        matchedCourse: "",
        localId: "bad",
        detectedCourseName: "无此课程",
      },
    ],
    plan,
    cycle,
    false,
  );
  assert.deepEqual(
    issues.map((i) => [i.goalId, i.pointId]),
    [
      ["OBJ-1", "4-2"],
      ["OBJ-2", "9-1"],
      [undefined, undefined],
    ],
  );
  assert.match(
    issueLabel(issues[0], plan),
    /毕业要求 4 .*指标点 4-2.*操作系统课程设计.*OBJ-1/,
  );
  assert.equal(issues[2].rowId, "bad");
  const badPoint = plan.points.find((p) => p.id === "4-2")!;
  badPoint.supports.find((s) => s.course === to)!.goals = [];
  badPoint.supports[0].weight = 0;
  const problems = evaluationProblems(
    plan,
    evaluate({ ...plan, cycles: [cycle] }, cycle.id),
  );
  assert.ok(problems.some((i) => i.field === "weight" && i.pointId === "4-2"));
  assert.ok(
    problems.some(
      (i) => i.field === "mapping" && i.course === to && i.pointId === "4-2",
    ),
  );
  assert.deepEqual(
    messageProblems("指标点 11-1 权重异常", 4, plan).map((i) => i.pointId),
    ["11-1"],
  );
});
