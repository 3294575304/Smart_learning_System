import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { ProfileDirectory } from "@/components/courses/course-profiles-workspace";

Object.assign(globalThis, { React });
function render(query: string) {
  const router = {
    back() {},
    forward() {},
    push() {},
    replace() {},
    refresh() {},
    prefetch() {},
  };
  const directory = Array.from({ length: 30 }, (_, i) => ({
    student: { id: String(i), displayName: "学生" + i, studentNo: String(i) },
    classroomIds: i === 0 ? ["a", "b"] : [i % 2 ? "a" : "b"],
    evidenceState: i % 2 ? "CONCLUSIVE" : "NO_EVIDENCE",
    summary: "摘要",
    revisionNumber: 1,
    conclusiveConceptCount: 0,
    conclusiveAverageMastery: null,
  }));
  return renderToStaticMarkup(
    React.createElement(
      AppRouterContext.Provider,
      { value: router },
      React.createElement(
        SearchParamsContext.Provider,
        { value: new URLSearchParams(query) },
        React.createElement(ProfileDirectory, {
          directory,
          courseId: "course",
          classrooms: [
            { id: "a", name: "甲" },
            { id: "b", name: "乙" },
          ],
        }),
      ),
    ),
  );
}

test("画像目录按学生去重后筛选班级、证据与跨页关键词", () => {
  assert.match(render(""), /共 30 名学生/u);
  assert.match(render("classroomId=a"), /共 16 名学生/u);
  assert.match(
    render("classroomId=a&evidenceState=NO_EVIDENCE"),
    /共 1 名学生/u,
  );
  assert.match(render("classroomId=b&keyword=28"), /学生28/u);
  assert.doesNotMatch(render("classroomId=a&keyword=28"), /学生28/u);
});
test("画像目录分页保留筛选，超出页数时回到最后一页", () => {
  const html = render("classroomId=b&page=9");
  assert.match(html, /第 2 \/ 2 页/u);
  assert.match(html, /学生28/u);
  assert.doesNotMatch(html, /学生12/u);
  assert.match(html, /classroomId=b&amp;page=1/u);
});
