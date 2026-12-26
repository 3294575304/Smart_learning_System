import test from "node:test";
import assert from "node:assert/strict";
import { restoreCreationMemory } from "@/components/assignments/creation-memory";

const draft = {
  fields: {
    title: "未",
    description: "章节练习",
    publishedAt: "2030-01-01T00:00",
    dueAt: "2099-01-03T00:00",
    allowResubmission: true,
    autoPublishOnGraded: false,
  },
  courseId: "c",
  classroomIds: ["a", "b"],
  kind: "task",
  task: { prompt: "求均值", referenceAnswer: "参考", points: 50 },
  allowAttachments: true,
  files: [{ id: "resource", name: "实验.pdf", sizeBytes: 1024 }],
  questions: [
    { id: "q2", points: 7 },
    { id: "q1", points: 13 },
  ],
  objectives: ["OBJ-1"],
  step: 3,
  tab: "selected",
  autoOrganize: false,
  defaultHundredPoints: false,
  targetPoints: 20,
  scoreMode: "custom",
  typedScore: null,
};
const classes = ["a", "b"].map((id) => ({
  id,
  courseId: "c",
  questionCategoryId: "cat",
}));
const questions = ["q1", "q2"].map((id) => ({
  id,
  questionCategoryId: "cat",
  title: "最新" + id,
}));
const objectives = { c: [{ code: "OBJ-1" }] };
test("未填完的作业恢复班级、顺序、分值、附件，重新核对后才能发布", () => {
  const value = restoreCreationMemory(
    JSON.stringify(draft),
    classes,
    questions,
    objectives,
  );
  assert.ok(value);
  assert.deepEqual(value.classroomIds, ["a", "b"]);
  assert.deepEqual(
    value.selected.map((q) => [q.title, q.points]),
    [
      ["最新q2", 7],
      ["最新q1", 13],
    ],
  );
  assert.equal(value.resumeStep, 2);
  assert.deepEqual(value.files, draft.files);
  assert.deepEqual(value.task, draft.task);
  assert.equal(value.fields.autoPublishOnGraded, false);
});
test("不恢复已失效课程、班级、跨分类题目和旧目标", () => {
  const raw = JSON.stringify(draft);
  assert.equal(restoreCreationMemory(raw, [], questions, objectives), null);
  const value = restoreCreationMemory(
    raw,
    classes.slice(0, 1),
    [questions[0], { ...questions[1], questionCategoryId: "other" }],
    {},
  );
  assert.ok(value?.changed);
  assert.equal(value.resumeStep, 1);
  assert.deepEqual(value.classroomIds, ["a"]);
  assert.deepEqual(
    value.selected.map((q) => q.id),
    ["q1"],
  );
  assert.deepEqual(value.objectives, []);
});
test("截止时间已过时，保留内容并返回作业安排", () => {
  const value = restoreCreationMemory(
    JSON.stringify({
      ...draft,
      fields: { ...draft.fields, dueAt: "2020-01-01T00:00" },
    }),
    classes,
    questions,
    objectives,
  );
  assert.equal(value?.resumeStep, 1);
  assert.equal(value?.expired, true);
  assert.equal(value?.selected.length, 2);
  assert.equal(
    restoreCreationMemory("{}", classes, questions, objectives),
    null,
  );
});
