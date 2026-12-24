import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { CourseStatus } from "@prisma/client";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { TeacherCourseList } from "../../components/courses/teacher-course-list";
import type { TeacherCourseListItem } from "../../services/courses/types";

import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";

Object.assign(globalThis, { React });

function renderCourseList(list: React.ReactElement) {
  const router = {
    back() {},
    forward() {},
    refresh() {},
    push() {},
    replace() {},
    prefetch() {},
  };
  return renderToStaticMarkup(
    React.createElement(AppRouterContext.Provider, { value: router }, list),
  );
}

const course: TeacherCourseListItem = {
  id: "course-delete-ui",
  questionCategoryId: "ccategory00000000000000001",
  questionCategoryName: "Python 程序设计",
  template: {
    id: "template-delete-ui",
    code: "python-programming-v1",
    name: "Python 程序设计",
    description: null,
    version: "1.0",
    isBuiltin: true,
    coverKey: "engineering",
  },
  courseNo: "PY-DELETE-01",
  term: "2026-2027-1",
  name: "学生正式导入测试草稿",
  description: "用于课程归档交互测试",
  status: CourseStatus.DRAFT,
  publishedAt: null,
  archivedAt: null,
  classroomCount: 0,
  activeClassroomCount: 0,
  activeStudentCount: 0,
  createdAt: new Date("2026-07-31T00:00:00.000Z"),
  updatedAt: new Date("2026-07-31T00:00:00.000Z"),
};

test("课程卡片的详情链接与归档按钮使用独立交互区域", () => {
  const markup = renderCourseList(
    React.createElement(TeacherCourseList, {
      initialCourses: [course],
      initialFilters: { keyword: "", status: "", term: "" },
    }),
  );

  assert.match(markup, /学生正式导入测试草稿/u);
  assert.match(markup, /PY-DELETE-01/u);
  assert.match(markup, /归档课程“学生正式导入测试草稿”/u);
  assert.match(markup, /<dialog\b(?![^>]*\bopen\b)[^>]*>/u);
  assert.match(markup, /href="\/teacher\/courses\/course-delete-ui"/u);
  const links = [...markup.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gu)];
  assert.equal(
    links.filter(([link]) =>
      link.includes('href="/teacher/courses/course-delete-ui"'),
    ).length,
    2,
  );
  assert.doesNotMatch(markup, /管理教学班/u);
  assert.equal(
    links.every((link) => !link[1]?.includes("<button")),
    true,
  );
});

test("归档确认说明历史数据保留并提供 loading、防重复提交和即时更新", async () => {
  const source = await readFile(
    new URL(
      "../../components/courses/teacher-course-list.tsx",
      import.meta.url,
    ),
    "utf8",
  );

  assert.match(source, /确认归档课程/u);
  assert.match(source, /<EditorDialog\s+open=\{dialogOpen\}/u);
  assert.match(source, /课程号：\{course\.courseNo\}/u);
  assert.match(source, /历史班级、作业、成绩和其他教学数据会完整保留/u);
  assert.match(source, /当前不提供恢复入口/u);
  assert.match(source, /if \(isDeleting\) return/u);
  assert.match(source, /disabled=\{isDeleting\}/u);
  assert.match(source, /归档中\.\.\./u);
  assert.match(source, /setCourses\(\(items\) =>/u);
  assert.match(source, /历史教学数据已保留/u);
  assert.match(source, /setError\(result\.error\)/u);
  assert.match(source, /aria-live="polite"/u);
});

test("归档筛选显示历史班级入口，不提供课程管理操作", () => {
  const markup = renderCourseList(
    React.createElement(TeacherCourseList, {
      initialCourses: [
        { ...course, status: CourseStatus.ACTIVE, name: "本学年" },
        {
          ...course,
          id: "previous",
          status: CourseStatus.ARCHIVED,
          name: "往届 Python",
          term: "2025-2026-2",
          libraryClassrooms: [
            { id: "prior-class", name: "python1班（2025级）" },
          ],
        },
      ],
      initialFilters: { keyword: "", term: "", status: "ARCHIVED" },
    }),
  );
  assert.match(markup, /往届 Python/);
  assert.match(markup, /2025-2026-2/);
  assert.match(markup, /href="\/teacher\/classrooms\/prior-class"/);
  assert.match(markup, /href="\/teacher\/courses\/previous\/quality-report"/);
  assert.doesNotMatch(markup, /归档课程“往届 Python”|本学年|courses\/previous"/);
});

test("多班级归档课程使用统一四层卡片骨架并收敛为历史班级菜单", () => {
  const markup = renderCourseList(
    React.createElement(TeacherCourseList, {
      initialFilters: { keyword: "", status: "ARCHIVED", term: "" },
      initialCourses: [
        { ...course, status: CourseStatus.ACTIVE, name: "本学年 Python" },
        {
          ...course,
          id: "previous-multi",
          courseNo: "PY-2024",
          status: CourseStatus.ARCHIVED,
          name: "往届多班 Python",
          term: "2024-2025-2",
          classroomCount: 3,
          activeClassroomCount: 0,
          activeStudentCount: 152,
          libraryClassrooms: [
            { id: "c1", name: "python1班", studentCount: 52 },
            { id: "c2", name: "python2班", studentCount: 50 },
            { id: "c3", name: "python3班", studentCount: 50 },
          ],
        },
      ],
    }),
  );

  assert.match(markup, /PY-2024/);
  assert.match(markup, /已归档/);
  assert.match(markup, /结课班级/);
  assert.match(markup, /查看历史班级（3）/);
  assert.match(markup, /历史教学质量报告/);
});
