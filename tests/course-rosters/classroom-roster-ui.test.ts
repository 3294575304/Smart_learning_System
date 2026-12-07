import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { CourseRosterManager } from "../../components/courses/course-roster-manager";

Object.assign(globalThis, { React });

const data = {
  course: { id: "course-a", name: "测试课程" },
  classrooms: [
    { id: "class-a", name: "一班", status: "ACTIVE" as const },
    { id: "class-b", name: "二班", status: "ACTIVE" as const },
  ],
  editableClassrooms: [
    { id: "class-a", name: "一班", status: "ACTIVE" as const },
    { id: "class-b", name: "二班", status: "ACTIVE" as const },
  ],
  counts: { active: 0, pending: 0, removed: 0 },
  total: 0,
  page: 1,
  pages: 1,
  items: [],
};
function render(lockedClassroomId?: string) {
  return renderToStaticMarkup(
    React.createElement(
      AppRouterContext.Provider,
      {
        value: {
          back() {},
          forward() {},
          refresh() {},
          push() {},
          replace() {},
          prefetch() {},
        },
      },
      React.createElement(CourseRosterManager, {
        courseId: "course-a",
        initialData: data,
        lockedClassroomId,
      }),
    ),
  );
}
test("课程名单保留跨班筛选，班级管理锁定当前班级并保留完整名单操作", () => {
  assert.match(render(), /aria-label="班级范围"/);
  const locked = render("class-a");
  assert.doesNotMatch(locked, /aria-label="班级范围"|全部课程班级/);
  assert.match(locked, /待认领/);
  assert.match(locked, /已移出/);
  assert.match(locked, /添加学生/);
  assert.match(locked, /搜索姓名或学号/);
  assert.match(locked, /disabled=""[^>]*>重置筛选/);
});

test("名单默认看在读及待认领，并可单独筛选待认领或已移出", () => {
  for (const html of [render(), render("class-a")]) {
    const status = html.match(
      /<select\b[^>]*aria-label="名单状态"[^>]*>(.*?)<\/select>/u,
    )?.[1];
    assert.ok(status);
    assert.match(
      status,
      /value="ACTIVE" selected="">当前名单（在读及待认领）/u,
    );
    assert.match(status, /value="PENDING">待认领/u);
    assert.match(status, /value="REMOVED">已移出/u);
    assert.doesNotMatch(status, /value="ALL"|全部记录/u);
  }
});

test("班级人员名单展示左侧连续序号，跨页自动累加", () => {
  const page2Data = {
    ...data,
    total: 22,
    page: 2,
    pages: 2,
    items: [
      {
        kind: "MEMBER" as const,
        id: "m-21",
        classroomId: "class-a",
        classroomName: "一班",
        canManage: true,
        canEdit: true,
        name: "林书瑶",
        studentNo: "202583300001",
        status: "ACTIVE" as const,
        updatedAt: "2026-12-06T00:00:00.000Z",
        identityUpdatedAt: "2026-12-06T00:00:00.000Z",
      },
      {
        kind: "MEMBER" as const,
        id: "m-22",
        classroomId: "class-a",
        classroomName: "一班",
        canManage: true,
        canEdit: true,
        name: "夏子明",
        studentNo: "202583300002",
        status: "ACTIVE" as const,
        updatedAt: "2026-12-06T00:00:00.000Z",
        identityUpdatedAt: "2026-12-06T00:00:00.000Z",
      },
    ],
  };
  const html = renderToStaticMarkup(
    React.createElement(
      AppRouterContext.Provider,
      {
        value: {
          back() {},
          forward() {},
          refresh() {},
          push() {},
          replace() {},
          prefetch() {},
        },
      },
      React.createElement(CourseRosterManager, {
        courseId: "course-a",
        initialData: page2Data,
      }),
    ),
  );
  assert.match(html, />序号<\/th>/u);
  assert.match(html, />21<\/td>/u);
  assert.match(html, />22<\/td>/u);
});

test("名单导入预览与单班详情表格均展示从 1 开始的序号，未映射班级列时展示导入班级", async () => {
  const [wizard, classroomDetail] = await Promise.all([
    readFile("components/courses/course-roster-import-wizard.tsx", "utf8"),
    readFile(
      "app/(protected)/teacher/classrooms/[classroomId]/page.tsx",
      "utf8",
    ),
  ]);
  assert.match(wizard, />序号<\/th>/u);
  assert.match(wizard, /hasSourceClassName \? "名单班级" : "导入班级"/u);
  assert.match(wizard, /row\.className \|\| targetClassroomName \|\| "—"/u);
  assert.match(wizard, /源文件第 \$\{row\.rowNumber\} 行/u);
  assert.match(classroomDetail, />[\s\n]*序号[\s\n]*<\/th>/u);
});
