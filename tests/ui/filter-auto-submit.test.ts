import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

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
  assert.match(assignments, /<AssignmentListFilters/u);
  assert.deepEqual(
    [...assignmentFilters.matchAll(/<select[\s\S]*?\bname="([^"]+)"/gu)].map(
      (match) => match[1],
    ),
    ["courseId", "classroomId", "category", "status", "sort"],
  );
  assert.match(results, /<TeacherResultsFilters/u);
  assert.match(resultsFilters, /form\.requestSubmit\(\)/u);
  assert.doesNotMatch(assignments, /onChange=|应用筛选/u);
  assert.doesNotMatch(results, /onChange=|>\s*筛选\s*</u);
  assert.match(assignmentFilters, /aria-label="作业列表筛选"/u);
  assert.match(assignmentFilters, /className="tt-fbar"/u);
  assert.match(assignmentFilters, /type="submit"/u);
  assert.match(assignmentFilters, /className="tt-search"/u);
  assert.match(assignmentFilters, /RotateCcw/u);
  assert.match(assignmentFilters, /router\.replace/u);
  assert.doesNotMatch(assignments, /xl:col-start-5/u);
  assert.match(notifications, /applyFilter\("status"/u);
  assert.match(notifications, /applyFilter\("type"/u);
  assert.match(notifications, /applyFilter\(\s*"priority"/u);
  assert.doesNotMatch(notifications, /应用筛选/u);
});
