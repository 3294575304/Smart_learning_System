import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { renderWithRouter } from "../helpers/render-with-router";
import { StudentCourseFilters } from "../../components/courses/student-course-filters";
import {
  activeMembership,
  activeCourse,
  formatStudentTerm,
} from "../../services/courses/active-enrollment";
Object.assign(globalThis, { React });
test("课程、教学班和本人入班状态均需有效", () => {
  const course = activeCourse("s");
  assert.equal(course.status, "ACTIVE");
  assert.equal(course.classrooms.some.status, "ACTIVE");
  assert.deepEqual(course.classrooms.some.memberships.some, {
    studentId: "s",
    status: "ACTIVE",
  });
  const member = activeMembership("s", "p");
  assert.equal(member.classroom.courseId, "p");
  assert.equal(member.classroom.course.is.status, "ACTIVE");
  assert.equal(member.status, "ACTIVE");
  assert.equal(member.classroom.status, "ACTIVE");
});
test("学期格式兼容旧文本", () => {
  assert.equal(formatStudentTerm("2026-2027-2"), "2026–2027 学年第2学期");
  assert.equal(formatStudentTerm("春季"), "春季");
});
test("已加入的每个教学班直接平铺展示卡片，可按编号检索", () => {
  const courses = ["1", "2", "3"].map((id) => ({
    id,
    courseId: "py",
    courseName: "Python",
    classroomName: id + "班",
    searchText: ["PYTHON-22026", id + "班"],
    ratio: null,
    readOnly: false,
    card: React.createElement("article", null, "进度" + id),
  }));
  const html = renderWithRouter(
    React.createElement(
      SearchParamsContext.Provider,
      { value: new URLSearchParams("q=PYTHON-22026") },
      React.createElement(StudentCourseFilters, { courses }),
    ),
  );
  assert.equal(html.split("<article").length - 1, 3);
  for (const id of ["1", "2", "3"]) assert.ok(html.includes("进度" + id));
});
