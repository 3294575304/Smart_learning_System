import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  AppRouterContext,
  type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";

import { AssignmentListFilters } from "@/components/assignments/assignment-list-filters";
import { StudentAssignmentFilters } from "@/components/assignments/student-filters";
import { TeacherCourseList } from "@/components/courses/teacher-course-list";
import { ExamListFilters } from "@/components/exams/exam-list-filters";
import { QuestionFilters } from "@/components/questions/question-filters";
import { QuestionList } from "@/components/questions/question-list";
import { assignmentListQuerySchema } from "@/services/assignments/schemas";
import { teacherStudentQuerySchema } from "@/services/assignments/student-query";
import { questionListQuerySchema } from "@/services/questions/schemas";

Object.assign(globalThis, { React });

const router: AppRouterInstance = {
  back() {},
  forward() {},
  refresh() {},
  push() {},
  replace() {},
  prefetch() {},
};

function renderWithRouter(element: React.ReactNode) {
  return renderToStaticMarkup(
    React.createElement(AppRouterContext.Provider, { value: router }, element),
  );
}

test("作业管理筛选条统一采用 tt-fbar，合并课程并支持空选项禁用与条件重置", () => {
  const emptyOptions = renderWithRouter(
    React.createElement(AssignmentListFilters, {
      query: assignmentListQuerySchema.parse({}),
      courses: [],
      classrooms: [],
      allClassrooms: [],
      statusOptions: ["DRAFT", "PUBLISHED"],
      notice: false,
    }),
  );
  assert.match(emptyOptions, /class="tt-fbar"/u);
  assert.match(emptyOptions, /class="tt-search"/u);
  assert.match(emptyOptions, /暂无可选课程/u);
  assert.match(emptyOptions, /暂无可选班级/u);
  assert.doesNotMatch(emptyOptions, />重置<\/button>/u);

  const filtered = renderWithRouter(
    React.createElement(AssignmentListFilters, {
      query: assignmentListQuerySchema.parse({
        keyword: "实验",
        courseId: "ccourse00000000000000001",
      }),
      courses: [
        {
          id: "ccourse00000000000000001",
          name: "Python 程序设计",
          term: "2026-2027-1",
        },
      ],
      classrooms: [],
      allClassrooms: [],
      statusOptions: ["DRAFT", "PUBLISHED"],
      notice: true,
    }),
  );
  assert.match(filtered, /aria-label="清除搜索关键词"/u);
  assert.match(filtered, />重置<\/button>/u);
  assert.match(filtered, /原班级不属于所选课程或教学范围/u);
  assert.ok(
    filtered.indexOf('name="courseId"') <
      filtered.indexOf('name="classroomId"'),
  );
});

test("学生作业查询筛选条合并课程与班级，无选项时明确置灰提示", () => {
  const empty = renderWithRouter(
    React.createElement(StudentAssignmentFilters, {
      query: teacherStudentQuerySchema.parse({ view: "STUDENTS" }),
      courses: [],
      classrooms: [],
      notice: false,
    }),
  );
  assert.match(empty, /class="tt-fbar"/u);
  assert.match(empty, /暂无可选课程/u);
  assert.match(empty, /暂无可选班级/u);
  assert.doesNotMatch(empty, />重置<\/button>/u);

  const active = renderWithRouter(
    React.createElement(StudentAssignmentFilters, {
      query: teacherStudentQuerySchema.parse({
        view: "STUDENTS",
        studentKeyword: "2026001",
      }),
      courses: [
        {
          id: "ccourse00000000000000001",
          name: "Python 程序设计",
          term: "2026-2027-1",
        },
      ],
      classrooms: [],
      notice: false,
    }),
  );
  assert.match(active, /全部课程/u);
  assert.match(active, />重置<\/button>/u);
});

test("考试管理筛选条收编至统一 tt-fbar 单行卡片，无筛选时隐藏重置", () => {
  const empty = renderWithRouter(
    React.createElement(ExamListFilters, {
      courses: [],
      classrooms: [],
      scope: {},
      archivedCourseSelected: false,
      archivedClassroomSelected: false,
    }),
  );
  assert.match(empty, /class="tt-fbar"/u);
  assert.match(empty, /class="tt-search"/u);
  assert.match(empty, /暂无可选课程/u);
  assert.match(empty, /暂无可选教学班/u);
  assert.doesNotMatch(empty, />重置<\/button>/u);
  assert.doesNotMatch(empty, /全部本人课程/u);

  const active = renderWithRouter(
    React.createElement(ExamListFilters, {
      courses: [
        {
          id: "ccourse00000000000000001",
          name: "Python 程序设计",
          term: "2026-2027-1",
          courseNo: "PY-01",
        },
      ],
      classrooms: [
        {
          id: "cclass000000000000000001",
          name: "计科 1 班",
          courseId: "ccourse00000000000000001",
        },
      ],
      scope: { keyword: "期中" },
      archivedCourseSelected: false,
      archivedClassroomSelected: false,
    }),
  );
  assert.match(active, /全部课程/u);
  assert.match(active, /全部教学班/u);
  assert.match(active, /aria-label="清除搜索关键词"/u);
  assert.match(active, />重置<\/button>/u);
});

test("题库管理筛选条与空态区分无数据与筛选无匹配", () => {
  const filtersHtml = renderWithRouter(
    React.createElement(QuestionFilters, {
      query: questionListQuerySchema.parse({}),
      courses: [],
      categories: [],
    }),
  );
  assert.match(filtersHtml, /class="tt-fbar-card"/u);
  assert.match(filtersHtml, /暂无可选课程/u);
  assert.match(filtersHtml, /暂无可选分类/u);
  assert.ok(
    filtersHtml.indexOf('aria-label="课程"') <
      filtersHtml.indexOf('aria-label="课程分类"'),
  );

  const emptyNoData = renderToStaticMarkup(
    React.createElement(QuestionList, { items: [], hasFilters: false }),
  );
  assert.match(emptyNoData, /暂无题目/u);
  assert.match(emptyNoData, /创建题目/u);
  assert.match(emptyNoData, /批量导入/u);

  const emptyFiltered = renderToStaticMarkup(
    React.createElement(QuestionList, { items: [], hasFilters: true }),
  );
  assert.match(emptyFiltered, /没有符合条件的题目/u);
  assert.match(emptyFiltered, /清除筛选条件/u);
});

test("课程管理无课程时统一呈现全宽空态，不再孤立渲染 1/3 宽创建卡片", () => {
  const html = renderToStaticMarkup(
    React.createElement(TeacherCourseList, {
      initialCourses: [],
      createEntry: React.createElement("span", null, "卡片入口"),
      emptyAction: React.createElement(
        "button",
        { type: "button" },
        "创建课程",
      ),
    }),
  );
  assert.match(html, /暂无课程/u);
  assert.match(html, /创建课程/u);
  assert.doesNotMatch(html, /卡片入口/u);
});

test("五个管理模块统一全宽布局与纵向间距，班级管理不再被 max-w-6xl 收窄", async () => {
  const pages = await Promise.all([
    readFile("app/(protected)/teacher/courses/page.tsx", "utf8"),
    readFile("app/(protected)/teacher/classrooms/page.tsx", "utf8"),
    readFile("app/(protected)/teacher/questions/page.tsx", "utf8"),
    readFile("app/(protected)/teacher/assignments/page.tsx", "utf8"),
    readFile("app/(protected)/teacher/exams/page.tsx", "utf8"),
  ]);

  for (const source of pages) {
    assert.match(source, /w-full min-w-0 space-y-5/u);
    assert.doesNotMatch(source, /max-w-6xl/u);
  }
});
