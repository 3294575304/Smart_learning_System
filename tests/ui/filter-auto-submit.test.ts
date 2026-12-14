import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { getTeacherResultsFilterHref } from "../../components/assignment-results/overview-filters";

test("筛选选择项立即生效且服务端页面不直接绑定事件", async () => {
  const [
    control,
    assignments,
    assignmentFilters,
    results,
    notifications,
    resultsFilters,
  ] = await Promise.all([
    readFile(
      new URL(
        "../../components/filters/auto-submit-select.tsx",
        import.meta.url,
      ),
      "utf8",
    ),
    readFile(
      new URL(
        "../../app/(protected)/teacher/assignments/page.tsx",
        import.meta.url,
      ),
      "utf8",
    ),
    readFile(
      new URL(
        "../../components/assignments/assignment-list-filters.tsx",
        import.meta.url,
      ),
      "utf8",
    ),
    readFile(
      new URL(
        "../../app/(protected)/teacher/results/page.tsx",
        import.meta.url,
      ),
      "utf8",
    ),
    readFile(
      new URL(
        "../../components/notifications/notification-center.tsx",
        import.meta.url,
      ),
      "utf8",
    ),
    readFile(
      new URL(
        "../../components/assignment-results/overview-filters.tsx",
        import.meta.url,
      ),
      "utf8",
    ),
  ]);

  assert.match(control, /form\?\.requestSubmit\(\)/u);
  assert.match(assignments, /<AssignmentListBrowser/u);
  const assignmentBrowser = await readFile(
    new URL(
      "../../components/assignments/assignment-list-browser.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(assignmentBrowser, /<AssignmentListFilters/u);
  assert.deepEqual(
    [...assignmentFilters.matchAll(/<select[\s\S]*?\bname="([^"]+)"/gu)].map(
      (match) => match[1],
    ),
    ["courseId", "classroomId", "category", "status", "sort"],
  );
  assert.match(results, /<TeacherResultsFilters/u);
  assert.match(
    resultsFilters,
    /startTransition\(\(\) => router\.push\(href\)\)/u,
  );
  assert.doesNotMatch(resultsFilters, /window\.location\.assign/u);
  assert.doesNotMatch(assignments, /onChange=|应用筛选/u);
  assert.doesNotMatch(results, /onChange=|>\s*筛选\s*</u);
  assert.match(assignmentFilters, /aria-label="作业列表筛选"/u);
  assert.match(assignmentFilters, /className="tt-fbar"/u);
  assert.match(assignmentFilters, /type="submit"/u);
  assert.match(assignmentFilters, /className="tt-search"/u);
  assert.match(assignmentFilters, /RotateCcw/u);
  assert.match(assignmentBrowser, /window\.history\.replaceState/u);
  assert.doesNotMatch(assignments, /xl:col-start-5/u);
  assert.match(notifications, /applyFilter\("status"/u);
  assert.match(notifications, /applyFilter\("type"/u);
  assert.match(notifications, /applyFilter\(\s*"priority"/u);
  assert.doesNotMatch(notifications, /应用筛选/u);
});

test("学情分析即时切换班级，清理失效的班级并保留返回来源", () => {
  const classrooms = [
    {
      id: "class-a",
      name: "甲班",
      courseId: "course-a",
      status: "ACTIVE" as const,
      historicalAssignmentCount: 0,
    },
    {
      id: "class-b",
      name: "乙班",
      courseId: "course-a",
      status: "ACTIVE" as const,
      historicalAssignmentCount: 0,
    },
  ];
  const previous = new URLSearchParams({
    classroomId: "class-a",
    from: "course",
    fromCourseId: "c123456789",
    fromClassroomId: "c987654321",
    page: "3",
  });
  const filters = {
    courseId: "course-a",
    classroomId: "class-b",
    section: "ALL" as const,
  };
  const origin =
    "&from=course&fromCourseId=c123456789&fromClassroomId=c987654321";
  assert.equal(
    getTeacherResultsFilterHref(filters, classrooms, previous),
    `/teacher/results?courseId=course-a&section=ALL&classroomId=class-b${origin}`,
  );
  assert.equal(
    getTeacherResultsFilterHref(
      { ...filters, courseId: "course-b" },
      classrooms,
      previous,
    ),
    `/teacher/results?courseId=course-b&section=ALL&scopeChanged=1${origin}`,
  );
  assert.equal(
    getTeacherResultsFilterHref(
      { ...filters, section: "HISTORY" },
      classrooms,
      previous,
    ),
    `/teacher/results?courseId=course-a&section=HISTORY&scopeChanged=1${origin}`,
  );
  assert.equal(
    getTeacherResultsFilterHref({ section: "ALL" }, classrooms, previous),
    `/teacher/results?courseId=&section=ALL${origin}`,
  );
});
