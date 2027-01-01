import assert from "node:assert/strict";
import test from "node:test";
import { createPlan } from "@/services/accreditation/calculation.mjs";
import {
  pendingCourseNames,
  reviewCourseName,
} from "@/services/accreditation/course-name-actions";
import { syllabusGoals } from "@/services/accreditation/goal-matching";
import { combineReviewedSyllabi } from "@/services/accreditation/syllabus-aliases";
import {
  actionSchema,
  planSchema,
  type Cycle,
  type SyllabusEntry,
} from "@/services/accreditation/schemas";
import data from "@/services/accreditation/computer.json";

const from = "操作系统理课程设计",
  to = "操作系统课程设计";
const merge = { from, to, decision: "merge" } as const;
const records: SyllabusEntry[] = [from, to].map((course, i) => ({
  course,
  file: "大纲.docx",
  targets: [
    {
      id: "OBJ-1",
      name: i ? "答辩" : "设计实验",
      points: [i ? "9-1" : "4-2"],
      evidence: i ? "9-1" : "4-2",
    },
  ],
}));
function example() {
  const plan = planSchema.parse(createPlan(data));
  const cycle: Cycle = {
    id: "2027",
    name: "2027级",
    scores: {},
    submitted: {},
    bindings: {},
    locked: false,
    plan,
  };
  return { plan, cycle };
}

test("课名确认限定批次，拒绝附带替换矩阵、无效操作或重复确认", () => {
  const req = {
    action: "reviewCourseName",
    workspaceId: "a",
    revision: 1,
    reason: "按方案核对",
    ...merge,
  };
  assert.equal(actionSchema.safeParse(req).success, false);
  assert.equal(
    actionSchema.safeParse({ ...req, cycleId: "b", points: [] }).success,
    false,
  );
  assert.equal(actionSchema.safeParse({ ...req, cycleId: "b" }).success, true);
  const { plan, cycle } = example();
  const before = structuredClone(plan);
  reviewCourseName(plan, cycle, { ...merge, decision: "keep" });
  assert.equal(pendingCourseNames(plan, cycle).length, 0);
  assert.deepEqual(plan, before);
  assert.throws(() => reviewCourseName(plan, cycle, merge));
  reviewCourseName(plan, cycle, { ...merge, decision: "undo" });
  assert.equal(pendingCourseNames(plan, cycle).length, 1);
  assert.throws(() =>
    reviewCourseName(plan, cycle, { ...merge, from: "操作系统" }),
  );
  cycle.scores[to] = { "OBJ-1": 0.82 };
  assert.throws(() => reviewCourseName(plan, cycle, merge), /成绩/);
  assert.deepEqual(plan, before);
});

test("2027 级已关联正确大纲时仅补齐错名对应的一个 OBJ，撤销不改原有映射", () => {
  const { plan, cycle } = example();
  const c = plan.courses.find((c) => c.name === to);
  assert.ok(c);
  c.syllabusTargets = records.map((r, i) => ({
    ...r.targets[0],
    id: "OBJ-" + (i + 1),
  }));
  c.goals = c.syllabusTargets.map(({ id, name }) => ({ id, name }));
  const link = (id: string) =>
    plan.points.find((p) => p.id === id)?.supports.find((s) => s.course === to);
  const old = link("9-1");
  assert.ok(old);
  old.goals = [{ id: "OBJ-2", weight: 1 }];
  const before = structuredClone(plan);
  reviewCourseName(plan, cycle, merge);
  assert.deepEqual(link("4-2")?.goals, [{ id: "OBJ-1", weight: 1 }]);
  assert.deepEqual(link("9-1"), old);
  reviewCourseName(plan, cycle, { ...merge, decision: "undo" });
  assert.deepEqual(plan, before);
});

test("大纲分成两个同编号目标时仅在明确合并后重编号，保留原文；真正重复的大纲仍需核对", () => {
  const { plan, cycle } = example();
  assert.deepEqual(combineReviewedSyllabi(records, cycle), records);
  reviewCourseName(plan, cycle, merge);
  const result = combineReviewedSyllabi(records, cycle);
  assert.deepEqual(
    combineReviewedSyllabi([...records].reverse(), cycle),
    result,
  );
  assert.equal(result.length, 1);
  assert.equal(result[0].course, to);
  assert.deepEqual(
    result[0].targets.map((t) => [
      t.id,
      t.originalId,
      t.originalCourse,
      t.points[0],
    ]),
    [
      ["OBJ-1", "OBJ-1", from, "4-2"],
      ["OBJ-2", "OBJ-1", to, "9-1"],
    ],
  );
  assert.equal(records[1].targets[0].id, "OBJ-1");
  assert.equal(
    combineReviewedSyllabi([...records, records[1]], cycle).length,
    3,
  );
  const target = plan.courses.find((c) => c.name === to);
  assert.ok(target);
  target.syllabusUploadedAt = "2027-01-01";
  assert.throws(
    () => reviewCourseName(plan, cycle, { ...merge, decision: "undo" }),
    /已有变化/,
  );
  target.syllabusTargets = result[0].targets.map((t) => ({
    ...t,
    points: ["4-2"],
  }));
  target.goals = target.syllabusTargets;
  assert.deepEqual(syllabusGoals(target, "4-2"), []);
  assert.deepEqual(syllabusGoals(target, "4-2", "OBJ-2"), [
    { id: "OBJ-2", weight: 1 },
  ]);
  assert.deepEqual(syllabusGoals(target, "9-1", "OBJ-2"), []);
});
