import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AssignmentOverview } from "@/components/assignments/assignment-overview";
import assert from "node:assert/strict";
import test from "node:test";
import { assignmentListQuerySchema } from "@/services/assignments/schemas";
import {
  assignmentListHref,
  filterAssignmentItems,
  type AssignmentFilterItem,
} from "@/services/assignments/list-filter";

const items: AssignmentFilterItem[] = Array.from(
  { length: 26 },
  (_, index) => ({
    id: String(index).padStart(2, "0"),
    title: index === 25 ? "末页实验" : `练习 ${index}`,
    category: index === 25 ? "COURSE_EXPERIMENT" : "PRACTICE",
    courseId: "course-a",
    classroomId: index === 25 ? "class-b" : "class-a",
    status: "PUBLISHED",
    displayStatus: "EXPIRED",
    createdAt: index,
    publishedAt: index === 25 ? null : index,
    dueAt: index === 25 ? null : index,
    hasPendingSubmission: index === 25,
  }),
);

test("local category filtering finds assignments outside the first page and supports clearing", () => {
  const query = assignmentListQuerySchema.parse({
    category: "COURSE_EXPERIMENT",
  });
  assert.deepEqual(
    filterAssignmentItems(items, query).map((item) => item.id),
    ["25"],
  );
  assert.equal(
    filterAssignmentItems(items, { ...query, category: undefined }).length,
    26,
  );
  assert.equal(items[0].id, "00");
});

test("local filters combine keyword, course, classroom, published status and pending submissions", () => {
  const query = {
    ...assignmentListQuerySchema.parse({
      pendingOnly: "1",
      status: "PUBLISHED",
      keyword: "末页",
    }),
    courseId: "course-a",
    classroomId: "class-b",
  };
  assert.equal(filterAssignmentItems(items, query).length, 1);
  assert.equal(
    filterAssignmentItems(items, { ...query, courseId: "course-b" }).length,
    0,
  );
  assert.equal(
    filterAssignmentItems(items, { ...query, status: "IN_PROGRESS" }).length,
    0,
  );
  const stalePending = {
    ...items[25],
    status: "DRAFT",
    displayStatus: "DRAFT" as const,
  };
  assert.equal(
    filterAssignmentItems([stalePending], { ...query, status: undefined })
      .length,
    0,
  );
});

test("local sorting follows PostgreSQL null ordering and descending ID tie breaks", () => {
  const query = assignmentListQuerySchema.parse({ sort: "DUE_ASC" });
  assert.equal(filterAssignmentItems(items, query).at(-1)?.id, "25");
  assert.equal(
    filterAssignmentItems(items, { ...query, sort: "DUE_DESC" })[0].id,
    "25",
  );
  const tied = [
    { ...items[0], id: "a" },
    { ...items[0], id: "b" },
  ];
  assert.deepEqual(
    filterAssignmentItems(tied, query).map((item) => item.id),
    ["b", "a"],
  );
});

test("local filter URL preserves filter values and pagination after a reload", () => {
  const query = assignmentListQuerySchema.parse({
    category: "PRACTICE",
    page: 2,
    pageSize: 10,
    pendingOnly: "1",
    keyword: "练习",
  });
  const url = new URL(assignmentListHref(query), "http://localhost");
  assert.deepEqual(
    assignmentListQuerySchema.parse(Object.fromEntries(url.searchParams)),
    query,
  );
});

test("作业工作台从完整目录进入原列表，待批改与时间状态独立统计", () => {
  Object.assign(globalThis, { React });
  const query = assignmentListQuerySchema.parse({});
  const render = (rows: AssignmentFilterItem[]) =>
    renderToStaticMarkup(
      React.createElement(AssignmentOverview, { items: rows, query }),
    );
  const html = render(items);
  for (const key of ["COURSE_ASSIGNMENT", "COURSE_EXPERIMENT", "PRACTICE"])
    assert.ok(html.includes("category=" + key));
  assert.ok(html.includes("96.2%"));
  assert.ok(html.includes("pendingOnly=1"));
  assert.ok(html.includes("status=EXPIRED"));
  assert.ok(!html.includes("section=HISTORY"));
  assert.ok(!html.includes("view=STUDENTS"));
  assert.ok(html.replace(/<[^>]*>/g, "").includes("待批改 1 份"));
  assert.match(html, /去批改/);
  assert.match(render([]), /当前无待批改作业/);
  assert.doesNotMatch(render([]), /去批改|pendingOnly=1/);
  assert.doesNotMatch(render([]), /NaN|Infinity/);
});

test("教师主导航仅传递课程范围，不带入其他模块的筛选", async () => {
  const { teacherModuleHref: href } =
    await import("@/lib/teacher-workbench-course");
  assert.equal(
    href("/teacher/questions", "/teacher", "c1"),
    "/teacher/questions?courseId=c1&view=workbench",
  );
  assert.equal(
    href("/teacher/exams", "/teacher/courses/c2/students", "c1"),
    "/teacher/exams?courseId=c2",
  );
  assert.equal(
    href("/teacher/results", "/teacher/questions", null),
    "/teacher/results",
  );
  assert.equal(
    href("/teacher/classrooms", "/teacher", "c1"),
    "/teacher/classrooms",
  );
});
