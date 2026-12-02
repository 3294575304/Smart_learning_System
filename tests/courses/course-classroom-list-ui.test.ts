import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  AppRouterContext,
  type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";
import {
  CourseClassroomManager,
  parseClassroomCount,
} from "../../components/courses/course-classroom-manager";
import type { TeacherCourseClassroomView } from "../../services/courses/types";

Object.assign(globalThis, { React });
const router: AppRouterInstance = {
  back() {},
  forward() {},
  refresh() {},
  push() {},
  replace() {},
  prefetch() {},
};
const linked: TeacherCourseClassroomView = {
  id: "linked",
  name: "已关联测试班",
  description: null,
  status: "ACTIVE",
  allowStudentLeave: false,
  studentCount: 1,
  currentCourse: {
    id: "course-a",
    name: "Python",
    courseNo: "PY",
    term: "term",
    status: "ACTIVE",
  },
  createdAt: new Date(),
  updatedAt: new Date(),
};

function render(
  classrooms: TeacherCourseClassroomView[],
  courseStatus: "ACTIVE" | "ARCHIVED" = "ACTIVE",
) {
  return renderToStaticMarkup(
    React.createElement(
      AppRouterContext.Provider,
      { value: router },
      React.createElement(CourseClassroomManager, {
        courseId: "course-a",
        courseName: "Python",
        courseNo: "PY",
        term: "2026春",
        courseStatus,
        linkedClassrooms: classrooms,
      }),
    ),
  );
}

test("已有班级时提供新建班级按钮并保留既有班级管理入口", () => {
  const html = render([linked]);
  assert.equal((html.match(/已关联测试班/g) ?? []).length, 1);
  assert.match(html, /新建班级/u);
  assert.doesNotMatch(html, /要创建的班级个数|开始逐个创建/u);
  assert.match(html, /teacher\/classrooms\/linked/u);
  assert.match(html, /teaching-progress\?classroomId=linked/u);
  assert.match(html, /profiles\?classroomId=linked/u);
  assert.match(html, /students\?classroomId=linked/u);
  assert.match(html, /students\/import\?classroomId=linked/u);
  assert.doesNotMatch(html, /关联到此课程|解除关联/u);
});

test("尚无课程班级时直接展开一步式创建表单，不再要求先输入班级数量", () => {
  const html = render([]);
  assert.match(html, /暂无课程班级/u);
  assert.match(html, /创建课程班级/u);
  assert.match(html, /创建班级并绑定课程/u);
  assert.match(html, /id="new-course-classroom-name"/u);
  assert.doesNotMatch(html, /要创建的班级个数|开始逐个创建|关联到此课程/u);
});

test("已归档课程提供明确状态说明与返回课程工作区恢复入口", () => {
  const html = render([linked], "ARCHIVED");
  assert.match(html, /已归档/u);
  assert.match(html, /返回课程工作区/u);
  assert.doesNotMatch(html, /创建班级并绑定课程/u);
});

test("班级数量辅助校验仍只接受正安全整数", () => {
  assert.equal(parseClassroomCount("1"), 1);
  assert.equal(parseClassroomCount("10000"), 10000);
  for (const input of ["0", "-1", "1.5", "abc", "9007199254740992"]) {
    assert.equal(parseClassroomCount(input), null);
  }
});
