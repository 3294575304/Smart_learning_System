import assert from "node:assert/strict";
import test from "node:test";
import {
  summarizeRadar,
  readRadarMetrics,
  readStudentRadarMetrics,
} from "../../services/learner-profiles/radar";
import { prisma } from "../../lib/prisma";
test("缺少评分留空，真实零分保留", () => {
  const none = summarizeRadar([], 0, 0, []);
  assert.deepEqual([none.score, none.timely, none.obj], [null, null, null]);
  const zero = summarizeRadar([{ earned: 0, max: 10 }], 1, 0, [
    { code: "OBJ1", value: 0 },
  ]);
  assert.deepEqual([zero.score, zero.timely, zero.obj], [0, 0, 0]);
});
test("按满分加权汇总作业，OBJ 按目标等权", () => {
  const result = summarizeRadar(
    [
      { earned: 5, max: 10 },
      { earned: 90, max: 90 },
    ],
    3,
    2,
    [
      { code: "A", value: 70 },
      { code: "B", value: 90 },
    ],
  );
  assert.deepEqual([result.score, result.timely, result.obj], [95, 66.67, 80]);
});
test("作业排除考试和未公布成绩，重交不重复计分", async (t) => {
  const sub = {
    id: "s",
    submittedAt: new Date(1),
    status: "PUBLISHED",
    score: 6,
    maxScore: 10,
    answers: [],
  };
  const task = {
    id: "a",
    title: "作业",
    classroomId: "c",
    category: "COURSE_ASSIGNMENT",
    dueAt: new Date(2),
    courseObjectives: [{ objectiveCode: "OBJ1", weight: 1 }],
    submissions: [sub, { ...sub, score: 10 }],
  };
  function stub(
    model: { findMany: unknown },
    key: "findMany",
    fn: () => Promise<unknown[]>,
  ) {
    const original = model[key];
    model[key] = fn;
    t.after(() => {
      model[key] = original;
    });
  }
  stub(prisma.assignment, "findMany", async () => [
    task,
    {
      ...task,
      id: "b",
      examSessionId: "exam",
      submissions: [{ ...sub, id: "exam", score: 10 }],
    },
    { ...task, id: "c", submissions: [{ ...sub, status: "GRADED" }] },
    { ...task, id: "d", submissions: [] },
  ]);
  stub(prisma.questionCourseObjective, "findMany", async () => []);
  stub(prisma.conceptObjectiveLink, "findMany", async () => []);
  const result = await readRadarMetrics("t", "c", "s");
  assert.deepEqual([result.score, result.timely, result.obj], [60, 66.67, 80]);
  const student = await readStudentRadarMetrics("s", "c", "room");
  assert.deepEqual(
    [student.score, student.timely, student.obj, student.objectives],
    [60, 66.67, null, []],
  );
});
