import assert from "node:assert/strict";
import test from "node:test";
import type { ParsedTrainingPlanResult } from "@/services/accreditation/ai-parser";
import {
  createPlan,
  validatePlan,
} from "@/services/accreditation/calculation.mjs";
import {
  findCourseNameCandidates,
  applyCourseNameDecisions,
} from "@/services/accreditation/course-name-review";
import { planSchema, type Plan } from "@/services/accreditation/schemas";
import seed from "@/services/accreditation/seed.json";

const from = "操作系统理课程设计",
  to = "操作系统课程设计";
const merge = { from, to, action: "merge" } as const;
function make(names: string[]): Plan {
  const p = createPlan(seed);
  return planSchema.parse({
    ...p,
    courses: names.map((name) => ({ name, goals: [] })),
    points: names.map((course, i) => ({
      id: "1-" + (i + 1),
      description: "支撑说明",
      page: i + 1,
      supports: [{ course, weight: 1, originalWeight: 0.9, goals: [] }],
    })),
  });
}

test("55 门基准只有一个建议，合并后保留 114 条原始支撑、页码、权重与独立操作系统", () => {
  const plan = planSchema.parse(createPlan(seed));
  const before = structuredClone(plan);
  const list = findCourseNameCandidates(plan);
  assert.equal(list.length, 1);
  const candidate = list[0];
  assert.equal(candidate.from, from);
  assert.equal(candidate.to, to);
  assert.equal(candidate.conflict, undefined);
  assert.deepEqual(candidate.fromRefs, [
    { pointId: "4-2", weight: 0.2, originalWeight: 0.2, page: 17 },
  ]);
  assert.deepEqual(candidate.toRefs, [
    { pointId: "9-1", weight: 0.3, originalWeight: 0.3, page: 19 },
  ]);
  const result = applyCourseNameDecisions(plan, [merge]);
  assert.equal(result.courses.length, 54);
  assert.equal(result.courses.filter((c) => c.name === "操作系统").length, 1);
  assert.equal(result.courses.filter((c) => c.name === to).length, 1);
  assert.equal(result.points.flatMap((p) => p.supports).length, 114);
  assert.deepEqual(
    result.points,
    before.points.map((p) => ({
      ...p,
      supports: p.supports.map((s) =>
        s.course === from ? { ...s, course: to } : s,
      ),
    })),
  );
  assert.deepEqual(plan, before);
  assert.deepEqual(findCourseNameCandidates(result), []);
  validatePlan(result);
});

test("未决定或选择保留不会改写课程，支持指定反向标准名，兼容第一步解析结果", () => {
  const p = createPlan(seed);
  const parsed: ParsedTrainingPlanResult = {
    usedAI: false,
    source: p.source,
    requirements: p.requirements,
    courses: p.courses,
    points: p.points.map((pt) => ({
      ...pt,
      supports: pt.supports.map((s) => ({ ...s, originalWeight: s.weight })),
    })),
    anomalies: ["5-3 权重合计 0.9"],
    extractedCourseScores: [],
  };
  assert.deepEqual(applyCourseNameDecisions(parsed, []), parsed);
  assert.deepEqual(
    applyCourseNameDecisions(parsed, [{ ...merge, action: "keep" }]),
    parsed,
  );
  const reversed = applyCourseNameDecisions(parsed, [
    { from: to, to: from, action: "merge" },
  ]);
  assert.deepEqual(reversed.anomalies, parsed.anomalies);
  assert.equal(reversed.courses.length, 54);
  assert.ok(!reversed.courses.some((c) => c.name === to));
  assert.equal(
    reversed.points.flatMap((p) => p.supports).filter((s) => s.course === from)
      .length,
    2,
  );
});

test("可发现单字增删替换，保护序号、阶段、语言、上下册、单独课程与不同专业符号", () => {
  for (const [a, b] of [
    [to, "操作系统课程设"],
    [to, "操作系统课成设计"],
    [from, to],
    ["错作系统课程设计", to],
  ]) {
    assert.equal(
      findCourseNameCandidates(make([a, b])).length,
      1,
      a + " / " + b,
    );
  }
  for (const [a, b] of [
    ["高等数学Ⅰ", "高等数学Ⅱ"],
    ["高等数学", "高等数学（1）"],
    ["大学英语一", "大学英语二"],
    ["高等数学（上）", "高等数学（下）"],
    ["计算机原理A", "计算机原理B"],
    ["大学英语", "大学日语"],
    ["操作系统", to],
    ["网络课程设计", "网络课程实验"],
    ["编程语言C", "编程语言C#"],
  ]) {
    assert.equal(
      findCourseNameCandidates(make([a, b])).length,
      0,
      a + " / " + b,
    );
  }
});

test("同点合并一律拒绝，不能把重复支撑权重求和或丢掉其中一条", () => {
  const p = make([from, to]);
  p.points[0].supports.push(...p.points.pop()!.supports);
  p.points[0].supports.forEach((s) => (s.weight = 0.5));
  const before = structuredClone(p);
  assert.match(findCourseNameCandidates(p)[0].conflict ?? "", /1-1/);
  assert.throws(() => applyCourseNameDecisions(p, [merge]), /1-1/);
  assert.deepEqual(
    applyCourseNameDecisions(p, [{ ...merge, action: "keep" }]),
    before,
  );
  assert.deepEqual(p, before);
});

test("拒绝伪造、链式、矛盾和多条决定产生的间接同点冲突", () => {
  const third = "操作系统课程设技";
  const p = make([from, to, third, "操作系统"]);
  assert.throws(
    () => applyCourseNameDecisions(p, [{ ...merge, to: "操作系统" }]),
    /无效/,
  );
  assert.throws(
    () => applyCourseNameDecisions(p, [merge, { ...merge, action: "keep" }]),
    /重复/,
  );
  assert.throws(
    () =>
      applyCourseNameDecisions(p, [
        merge,
        { from: to, to: third, action: "merge" },
      ]),
    /链式/,
  );
  p.points[0].supports.push(...p.points.splice(2, 1)[0].supports);
  const before = structuredClone(p);
  assert.throws(
    () => applyCourseNameDecisions(p, [merge, { ...merge, from: third }]),
    /1-1/,
  );
  assert.deepEqual(p, before);
});

test("保留目标课程元数据；错误名上有附属数据时不能静默丢弃", () => {
  const p = make([from, to]);
  const metadata = {
    teacher: "教师甲",
    teacherId: "teacher",
    sourceCourseId: "course",
    syllabusName: "原始大纲.docx",
    goals: [{ id: "OBJ-1", name: "分析" }],
  };
  Object.assign(p.courses[1], metadata);
  const result = applyCourseNameDecisions(p, [merge]);
  assert.deepEqual(result.courses, [p.courses[1]]);
  assert.throws(
    () => applyCourseNameDecisions(p, [{ ...merge, from: to, to: from }]),
    /不可移除/,
  );
  for (const [key, val] of Object.entries(metadata)) {
    const source = make([from, to]);
    Object.assign(source.courses[0], { [key]: val });
    assert.throws(() => applyCourseNameDecisions(source, [merge]), /不可移除/);
  }
  const existing = make([from, to]);
  assert.throws(
    () =>
      applyCourseNameDecisions(
        { ...existing, extractedCourseScores: [{ courseName: from }] },
        [merge],
      ),
    /不可移除/,
  );
  existing.points[0].supports[0].goals = [{ id: "OBJ-1", weight: 1 }];
  assert.throws(() => applyCourseNameDecisions(existing, [merge]), /不可移除/);
});
