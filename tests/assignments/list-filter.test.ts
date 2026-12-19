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

test("作业概览按完整目录计算分类占比和关联教学班，并保留历史范围", () => {
  const query = assignmentListQuerySchema.parse({ section: "HISTORY" });
  const render = (records: AssignmentFilterItem[]) =>
    renderToStaticMarkup(
      React.createElement(AssignmentOverview, {
        items: records,
        query,
        pendingHref: assignmentListHref({ ...query, pendingOnly: true }),
      }),
    );
  const html = render(items);
  for (const category of ["COURSE_ASSIGNMENT", "COURSE_EXPERIMENT", "PRACTICE"])
    assert.ok(html.includes("category=" + category));
  assert.match(html, /96\.2%/u);
  assert.match(html, /关联教学班<\/dt><dd[^>]*>2</u);
  assert.match(html, /section=HISTORY.*pendingOnly=1/u);
  assert.match(html, /text-white!">智能组卷与整卷自动配分/u);
  assert.match(render([]), /暂无历史作业/u);
  assert.doesNotMatch(render([]), /NaN|Infinity/u);
});
