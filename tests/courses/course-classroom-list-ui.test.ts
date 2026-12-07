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
const courseId = "cmcourse0000000000000001";
const linked: TeacherCourseClassroomView = {
  id: "cmclass00000000000000001",
  name: "已关联测试班",
  description: null,
  status: "ACTIVE",
  allowStudentLeave: false,
  studentCount: 1,
  currentCourse: {
    id: courseId,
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
        courseId,
        courseName: "Python",
        courseNo: "PY",
        term: "2026春",
        courseStatus,
        linkedClassrooms: classrooms,
      }),
    ),
  );
}

test("已有班级卡片收口为统一双键底栏、移除学生画像并携带返回课程班级来源", () => {
  const html = render([linked]);
  assert.equal((html.match(/已关联测试班/g) ?? []).length, 1);
  assert.match(html, /新建班级/u);
  assert.doesNotMatch(html, /要创建的班级个数|开始逐个创建/u);
  assert.match(
    html,
    new RegExp(
      `teacher/classrooms/${linked.id}\\?from=course-subpage&amp;fromCourseId=${courseId}&amp;fromSubpage=classrooms`,
      "u",
    ),
  );
  assert.match(
    html,
    new RegExp(
      `teacher/courses/${courseId}/students\\?classroomId=${linked.id}&amp;from=course-subpage&amp;fromCourseId=${courseId}&amp;fromSubpage=classrooms`,
      "u",
    ),
  );
  assert.match(html, /管理名单/u);
  assert.match(html, /管理 \/ 确认结课/u);
  assert.doesNotMatch(html, /学生画像|profiles\?classroomId=/u);
  assert.doesNotMatch(html, /尚无学生成员|立即导入/u);
  assert.doesNotMatch(html, /关联到此课程|解除关联/u);
});

test("0 人新建空班在正文展示轻引导导入条并保持统一双键底栏", () => {
  const emptyClassroom: TeacherCourseClassroomView = {
    ...linked,
    id: "cmclass00000000000000002",
    name: "计科3班",
    studentCount: 0,
  };
  const html = render([emptyClassroom]);
  assert.match(html, /尚无学生成员/u);
  assert.match(html, /立即导入/u);
  assert.match(html, /管理名单/u);
  assert.match(html, /管理 \/ 确认结课/u);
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
