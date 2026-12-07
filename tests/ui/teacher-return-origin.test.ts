import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  resolveTeacherReturnOrigin,
  withTeacherReturnOrigin,
} from "@/lib/teacher-return-origin";

test("教师端跨模块来源返回构造与解析：支持工作台、班级详情与班级管理并拒绝伪造参数", () => {
  const courseId = "ccourse00000000000000001";
  const classroomId = "cclass000000000000000001";

  const fromWorkbench = withTeacherReturnOrigin(
    `/teacher/assignments?courseId=${courseId}`,
    { type: "workbench", courseId },
  );
  assert.equal(
    fromWorkbench,
    `/teacher/assignments?courseId=${courseId}&from=workbench&fromCourseId=${courseId}`,
  );
  assert.deepEqual(
    resolveTeacherReturnOrigin({ from: "workbench", fromCourseId: courseId }),
    {
      type: "workbench",
      href: `/teacher?courseId=${courseId}`,
      label: "返回工作台",
    },
  );

  const fromClassroom = withTeacherReturnOrigin(
    `/teacher/courses/${courseId}?classroomId=${classroomId}`,
    { type: "classroom", classroomId },
  );
  assert.equal(
    fromClassroom,
    `/teacher/courses/${courseId}?classroomId=${classroomId}&from=classroom&fromClassroomId=${classroomId}`,
  );
  assert.deepEqual(
    resolveTeacherReturnOrigin({
      from: "classroom",
      fromClassroomId: classroomId,
    }),
    {
      type: "classroom",
      href: `/teacher/classrooms/${classroomId}`,
      label: "返回班级详情",
    },
  );

  const fromCourse = withTeacherReturnOrigin(
    `/teacher/classrooms/${classroomId}`,
    { type: "course", courseId, classroomId },
  );
  assert.equal(
    fromCourse,
    `/teacher/classrooms/${classroomId}?from=course&fromCourseId=${courseId}&fromClassroomId=${classroomId}`,
  );
  assert.deepEqual(
    resolveTeacherReturnOrigin({
      from: "course",
      fromCourseId: courseId,
      fromClassroomId: classroomId,
    }),
    {
      type: "course",
      href: `/teacher/courses/${courseId}?classroomId=${classroomId}`,
      label: "返回课程详情",
    },
  );
  assert.deepEqual(
    resolveTeacherReturnOrigin({
      from: "course",
      fromCourseId: "//evil.example",
    }),
    {
      type: "course",
      href: "/teacher/courses",
      label: "返回课程列表",
    },
  );

  assert.deepEqual(resolveTeacherReturnOrigin({ from: "courses" }), {
    type: "courses",
    href: "/teacher/courses",
    label: "返回我的课程",
  });

  assert.deepEqual(resolveTeacherReturnOrigin({ from: "classrooms" }), {
    type: "classrooms",
    href: "/teacher/classrooms",
    label: "返回班级管理",
  });

  assert.deepEqual(
    resolveTeacherReturnOrigin({
      from: "course-subpage",
      fromCourseId: courseId,
      fromSubpage: "classrooms",
    }),
    {
      type: "course-subpage",
      href: `/teacher/courses/${courseId}/classrooms`,
      label: "返回课程班级",
    },
  );

  // 伪造非法 ID 或未知来源时安全回退，不产生开放重定向
  assert.deepEqual(
    resolveTeacherReturnOrigin({
      from: "classroom",
      fromClassroomId: "//evil.example",
    }),
    {
      type: "classrooms",
      href: "/teacher/classrooms",
      label: "返回班级管理",
    },
  );
  assert.deepEqual(
    resolveTeacherReturnOrigin({
      from: "workbench",
      fromCourseId: "https://evil.example",
    }),
    {
      type: "workbench",
      href: "/teacher",
      label: "返回工作台",
    },
  );
  assert.equal(
    resolveTeacherReturnOrigin({ from: "https://evil.example" }),
    null,
  );
});

test("班级详情未关联课程空白态与全教师端统一 TeacherBackLink 覆盖校验", async () => {
  const [
    classroomDetail,
    classroomList,
    teacherHome,
    workspaceCards,
    assignmentsPage,
    classroomsPage,
    questionsPage,
    examsPage,
    resultsPage,
    courseDetail,
    settingsPage,
    standaloneReport,
  ] = await Promise.all([
    readFile(
      "app/(protected)/teacher/classrooms/[classroomId]/page.tsx",
      "utf8",
    ),
    readFile("components/classrooms/teacher-classroom-list.tsx", "utf8"),
    readFile("app/(protected)/teacher/page.tsx", "utf8"),
    readFile("components/dashboard/teacher-workspace-cards.tsx", "utf8"),
    readFile("app/(protected)/teacher/assignments/page.tsx", "utf8"),
    readFile("app/(protected)/teacher/classrooms/page.tsx", "utf8"),
    readFile("app/(protected)/teacher/questions/page.tsx", "utf8"),
    readFile("app/(protected)/teacher/exams/page.tsx", "utf8"),
    readFile("app/(protected)/teacher/results/page.tsx", "utf8"),
    readFile("app/(protected)/teacher/courses/[courseId]/page.tsx", "utf8"),
    readFile("app/(protected)/teacher/settings/page.tsx", "utf8"),
    readFile(
      "app/(protected)/teacher/quality-reports/standalone/page.tsx",
      "utf8",
    ),
  ]);

  // 班级详情：未关联课程提示严格基于 !rawCourse（不再误判 !roster），并对未绑定入口提供显式禁用空白态
  assert.match(
    classroomDetail,
    /!rawCourse && classroom\.status === "ACTIVE"/u,
  );
  assert.match(classroomDetail, /aria-disabled="true"/u);
  assert.match(classroomDetail, /需关联课程/u);
  assert.match(classroomDetail, /withTeacherReturnOrigin/u);
  assert.match(classroomList, /withTeacherReturnOrigin/u);
  assert.match(teacherHome, /withTeacherReturnOrigin/u);
  assert.match(workspaceCards, /withTeacherReturnOrigin/u);

  for (const pageSource of [
    assignmentsPage,
    classroomsPage,
    questionsPage,
    examsPage,
    resultsPage,
    courseDetail,
  ]) {
    assert.match(pageSource, /resolveTeacherReturnOrigin/u);
    assert.match(pageSource, /<TeacherBackLink/u);
  }

  // 独立设置页与独立质量报告页统一补齐右侧返回工作台入口
  assert.match(settingsPage, /<TeacherBackLink href="\/teacher">返回工作台/u);
  assert.match(
    standaloneReport,
    /<TeacherBackLink href="\/teacher">返回工作台/u,
  );
});

test("课程子功能双向返回来源：支持白名单子页与班级上下文并拒绝非法 subpage", () => {
  const courseId = "ccourse00000000000000001";
  const classroomId = "cclass000000000000000001";

  const href = withTeacherReturnOrigin(
    `/teacher/courses/${courseId}/gradebook?classroomId=${classroomId}`,
    {
      type: "course-subpage",
      courseId,
      subpage: "quality-report",
      classroomId,
    },
  );
  assert.equal(
    href,
    `/teacher/courses/${courseId}/gradebook?classroomId=${classroomId}&from=course-subpage&fromCourseId=${courseId}&fromSubpage=quality-report&fromClassroomId=${classroomId}`,
  );

  assert.deepEqual(
    resolveTeacherReturnOrigin({
      from: "course-subpage",
      fromCourseId: courseId,
      fromSubpage: "quality-report",
      fromClassroomId: classroomId,
    }),
    {
      type: "course-subpage",
      href: `/teacher/courses/${courseId}/quality-report?classroomId=${classroomId}`,
      label: "返回教学质量报告",
    },
  );

  assert.deepEqual(
    resolveTeacherReturnOrigin({
      from: "course-subpage",
      fromCourseId: courseId,
      fromSubpage: "../evil",
    }),
    {
      type: "courses",
      href: "/teacher/courses",
      label: "返回课程列表",
    },
  );
});
