import assert from "node:assert/strict";
import test from "node:test";
import {
  filterExamItems,
  filterExamDrafts,
  examListStatus,
  type ExamListItem,
  type ExamDraftListItem,
} from "@/services/exams/list-filter";

const now = new Date("2026-12-09T10:00:00Z").getTime();
const exams: ExamListItem[] = Array.from({ length: 16 }, (_, index) => ({
  id: String(index),
  title: index === 15 ? "C++ 实验考试" : `考试 ${index}`,
  type: index === 15 ? "REGULAR" : "FINAL",
  courseId: index === 15 ? "course-b" : "course-a",
  course: { name: "课程" },
  startsAt: new Date(now + 1000),
  endsAt: new Date(now + 2000),
  cancelledAt: null,
  assignments: [
    {
      id: `assignment-${index}`,
      classroom: { id: index === 15 ? "class-b" : "class-a", name: "教学班" },
    },
  ],
}));

test("local exam filtering includes sessions beyond the first fifteen and combines all facets", () => {
  const scope = {
    keyword: "c++",
    courseId: "course-b",
    classroomId: "class-b",
    status: "UPCOMING" as const,
    type: "REGULAR" as const,
  };
  assert.deepEqual(
    filterExamItems(exams, scope, now).map((item) => item.id),
    ["15"],
  );
  assert.equal(
    filterExamItems(exams, { ...scope, courseId: "course-a" }, now).length,
    0,
  );
  assert.equal(filterExamItems(exams, {}, now).length, 16);
  assert.equal(exams.length, 16);
});

test("exam state filters match start and end boundaries and prioritize cancellation", () => {
  const exam = {
    ...exams[0],
    startsAt: new Date(now),
    endsAt: new Date(now + 1000),
  };
  assert.equal(examListStatus(exam, now - 1), "UPCOMING");
  assert.equal(examListStatus(exam, now), "IN_PROGRESS");
  assert.equal(examListStatus(exam, now + 1000), "ENDED");
  assert.equal(
    examListStatus({ ...exam, cancelledAt: new Date(now) }, now - 1),
    "CANCELLED",
  );
});

test("multi-class sessions match any selected class while unrelated classes remain excluded", () => {
  const exam = {
    ...exams[0],
    assignments: [
      ...exams[0].assignments,
      { id: "other", classroom: { id: "class-b", name: "B班" } },
    ],
  };
  assert.equal(
    filterExamItems([exam], { classroomId: "class-b" }, now).length,
    1,
  );
  assert.equal(
    filterExamItems([exam], { classroomId: "class-c" }, now).length,
    0,
  );
});

test("draft filtering covers the full catalog and keeps the existing course/class-only behavior", () => {
  const drafts: ExamDraftListItem[] = Array.from(
    { length: 51 },
    (_, index) => ({
      id: String(index),
      title: "草稿",
      sourceFileName: "paper.pdf",
      status: "READY",
      courseId: index === 50 ? "course-b" : "course-a",
      classroomIds: index === 50 ? ["class-b"] : [],
      _count: { questions: 3 },
    }),
  );
  const scope = {
    courseId: "course-b",
    classroomId: "class-b",
    keyword: "其他标题",
    status: "CANCELLED" as const,
    type: "MIDTERM" as const,
  };
  assert.deepEqual(
    filterExamDrafts(drafts, scope).map((item) => item.id),
    ["50"],
  );
  assert.equal(filterExamDrafts(drafts, { classroomId: "class-a" }).length, 0);
});
