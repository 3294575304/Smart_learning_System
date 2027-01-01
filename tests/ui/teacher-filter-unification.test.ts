import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  AppRouterContext,
  type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";

import { TeacherResultsFilters } from "@/components/assignment-results/overview-filters";
import { AssignmentListFilters } from "@/components/assignments/assignment-list-filters";
import { AssignmentManagementTabs } from "@/components/assignments/management-tabs";
import { StudentAssignmentFilters } from "@/components/assignments/student-filters";
import { ClassroomStatusBadge } from "@/components/classrooms/classroom-status-badge";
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

test("历史和学生作业查询都能通过明确的链接返回当前作业", () => {
  const courseId = "ccourse00000000000000001";
  for (const source of [
    { view: "ASSIGNMENTS", section: "HISTORY" },
    { view: "STUDENTS", section: "ALL" },
  ] as const) {
    const html = renderWithRouter(
      React.createElement(AssignmentManagementTabs, {
        ...source,
        courseId,
        classroomId: "cclass000000000000000001",
      }),
    );
    const current = html.match(
      /<a[^>]*href="([^"]+)"[^>]*>(?:(?!<\/a>).)*?<span>当前作业<\/span><\/a>/u,
    );
    assert.ok(current);
    const url = new URL(current[1].replaceAll("&amp;", "&"), "http://local");
    assert.equal(url.pathname, "/teacher/assignments");
    assert.deepEqual(Object.fromEntries(url.searchParams), {
      section: "CURRENT",
      courseId,
    });
    assert.doesNotMatch(current[0], /aria-current/u);
  }
});

test("作业分区链接保留排序与关键词并清除已失效的班级、状态和页码", () => {
  const listQuery = assignmentListQuerySchema.parse({
    courseId: "ccourse00000000000000001",
    classroomId: "cclass00000000000000001",
    keyword: "实验",
    sort: "DUE_ASC",
    page: 3,
    pageSize: 10,
    status: "IN_PROGRESS",
    pendingOnly: "1",
  });
  const html = renderWithRouter(
    React.createElement(AssignmentManagementTabs, {
      view: "ASSIGNMENTS",
      section: "CURRENT",
      listQuery,
      courseId: listQuery.courseId,
    }),
  );
  const history = [...html.matchAll(/href="([^"]+)"/gu)]
    .map(
      ([, href]) =>
        new URL(href.replaceAll("&amp;", "&"), "https://example.test"),
    )
    .find((url) => url.searchParams.get("section") === "HISTORY");
  assert.ok(history);
  assert.deepEqual(Object.fromEntries(history.searchParams), {
    section: "HISTORY",
    courseId: listQuery.courseId,
    keyword: "实验",
    page: "1",
    pageSize: "10",
    sort: "DUE_ASC",
  });
});

test("作业管理筛选条统一采用 tt-fbar，合并课程并支持空选项禁用与条件重置", () => {
  const emptyOptions = renderWithRouter(
    React.createElement(AssignmentListFilters, {
      onNavigate: () => {},
      query: assignmentListQuerySchema.parse({}),
      courses: [],
      classrooms: [],
      allClassrooms: [],
      statusOptions: ["DRAFT", "PUBLISHED"],
      notice: false,
      pendingToggleHref: "/teacher/assignments?section=CURRENT&pendingOnly=1",
      resetHref: "/teacher/assignments?section=CURRENT",
    }),
  );
  assert.match(emptyOptions, /class="tt-fbar"/u);
  assert.match(emptyOptions, /class="tt-search"/u);
  assert.match(emptyOptions, /暂无可选课程/u);
  assert.match(emptyOptions, /暂无可选班级/u);
  const sort = emptyOptions.match(
    /<select[^>]*name="sort"[^>]*>(.*?)<\/select>/u,
  )?.[1];
  assert.ok(sort);
  assert.deepEqual(
    [...sort.matchAll(/value="([^"]+)"/gu)].map(([, value]) => value),
    ["CREATED_DESC", "PUBLISHED_DESC", "DUE_ASC", "DUE_DESC"],
  );
  assert.match(sort, /value="CREATED_DESC" selected/u);
  assert.doesNotMatch(emptyOptions, />重置<\/a>/u);
  assert.match(emptyOptions, /pendingOnly=1"[^>]*>.*仅看待批改<\/a>/u);

  const filtered = renderWithRouter(
    React.createElement(AssignmentListFilters, {
      onNavigate: () => {},
      query: assignmentListQuerySchema.parse({
        keyword: "实验",
        courseId: "ccourse00000000000000001",
        pendingOnly: "1",
        sort: "DUE_DESC",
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
      pendingToggleHref:
        "/teacher/assignments?section=CURRENT&courseId=ccourse00000000000000001",
      resetHref: "/teacher/assignments?section=CURRENT",
    }),
  );
  assert.match(filtered, /aria-label="清除搜索关键词"/u);
  assert.match(filtered, /value="DUE_DESC" selected/u);
  assert.match(
    filtered,
    /href="\/teacher\/assignments\?section=CURRENT"[^>]*>.*重置<\/a>/u,
  );
  assert.match(
    filtered,
    /courseId=ccourse00000000000000001"[^>]*>.*关闭待批改筛选<\/a>/u,
  );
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
      onNavigate: () => {},
      courses: [],
      classrooms: [],
      scope: {},
      archivedCourseSelected: false,
      archivedClassroomSelected: false,
    }),
  );
  assert.match(empty, /class="tt-fbar"/u);
  assert.match(empty, /class="tt-search[^"]*" role="search"/u);
  assert.match(empty, /暂无可选课程/u);
  assert.match(empty, /暂无可选教学班/u);
  assert.doesNotMatch(empty, />重置<\/button>/u);
  assert.doesNotMatch(empty, /全部本人课程/u);

  const active = renderWithRouter(
    React.createElement(ExamListFilters, {
      onNavigate: () => {},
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
    }),
  );
  assert.match(filtersHtml, /class="tt-fbar-card"/u);
  assert.match(filtersHtml, /暂无可选课程/u);
  assert.doesNotMatch(filtersHtml, /aria-label="课程分类"|全部课程分类/u);
  assert.match(filtersHtml, /aria-label="题型快捷筛选"[^>]*role="tablist"/u);
  assert.match(filtersHtml, /aria-label="课程"/u);
  assert.match(filtersHtml, /role="tab"/u);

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
    readFile("components/assignments/assignment-list-browser.tsx", "utf8"),
    readFile("components/exams/exam-list-browser.tsx", "utf8"),
  ]);

  for (const source of pages) {
    assert.match(source, /w-full min-w-0 space-y-5/u);
    assert.doesNotMatch(source, /max-w-6xl/u);
  }
});

test("第一期收口：状态徽标统一采用 StatusBadge，工作台/学情/详情页头与返回入口收敛", async () => {
  const activeBadge = renderToStaticMarkup(
    React.createElement(ClassroomStatusBadge, { status: "ACTIVE" }),
  );
  assert.match(activeBadge, /授课中/u);
  assert.match(activeBadge, /aria-hidden="true"/u);
  assert.match(activeBadge, /bg-success-soft/u);
  assert.doesNotMatch(activeBadge, /rounded-full/u);

  const [home, results, classroomDetail, courseDetail, assignments, exams] =
    await Promise.all([
      readFile("app/(protected)/teacher/page.tsx", "utf8"),
      readFile("app/(protected)/teacher/results/page.tsx", "utf8"),
      readFile(
        "app/(protected)/teacher/classrooms/[classroomId]/page.tsx",
        "utf8",
      ),
      readFile("app/(protected)/teacher/courses/[courseId]/page.tsx", "utf8"),
      readFile("app/(protected)/teacher/assignments/page.tsx", "utf8"),
      readFile("components/exams/exam-list-browser.tsx", "utf8"),
    ]);

  assert.match(home, /className="tt-btn"/u);
  assert.match(home, /withTeacherReturnOrigin\(base/u);
  assert.match(results, /className="tt-phead/u);
  assert.match(results, /<TeacherBackLink/u);
  assert.match(results, /<EmptyState/u);
  assert.match(classroomDetail, /tt-hero-card/u);
  assert.match(classroomDetail, /<ClassroomSettingsDialog/u);
  assert.match(classroomDetail, /<CopyJoinCodeButton/u);
  assert.match(classroomDetail, /<ClassroomCourseBindTrigger/u);
  assert.match(courseDetail, /<StatusBadge/u);
  const assignmentCard = await readFile(
    "components/assignments/assignment-list-card.tsx",
    "utf8",
  );
  assert.match(assignmentCard, /<StatusBadge/u);
  assert.match(assignmentCard, /直接任务/u);
  assert.match(assignmentCard, /待批改/u);
  assert.match(assignments, /<AssignmentListCard/u);
  assert.doesNotMatch(assignments, /key=\{JSON\.stringify/u);
  assert.match(exams, /<StatusBadge/u);
  assert.doesNotMatch(assignments, /text-gray-500/u);
  assert.doesNotMatch(exams, /border-sky-100/u);
});

test("第二、三期收口：学情筛选软刷新、一级页边界齐全、CSS 冗余清理与宽表/折叠统一", async () => {
  const resultsEmpty = renderWithRouter(
    React.createElement(TeacherResultsFilters, {
      courses: [],
      classrooms: [],
      query: { section: "ALL", page: 1, pageSize: 5 },
      scopeChanged: false,
    }),
  );
  assert.match(resultsEmpty, /aria-label="切换分析课程"/u);
  assert.match(resultsEmpty, /暂无可选课程/u);
  assert.doesNotMatch(resultsEmpty, /name="classroomId"/u);
  assert.doesNotMatch(resultsEmpty, />重置<\/button>/u);

  for (const route of [
    "courses",
    "classrooms",
    "questions",
    "assignments",
    "exams",
    "results",
    "settings",
  ]) {
    await access(`app/(protected)/teacher/${route}/loading.tsx`);
    await access(`app/(protected)/teacher/${route}/error.tsx`);
  }

  const [
    themeCss,
    appearanceCss,
    aiPage,
    importPage,
    studentView,
    roster,
    attendance,
    resultsPage,
    classroomDetail,
  ] = await Promise.all([
    readFile("app/teacher-theme.css", "utf8"),
    readFile("app/teacher-appearance.css", "utf8"),
    readFile("components/questions/ai-question-page.tsx", "utf8"),
    readFile("app/(protected)/teacher/questions/import/page.tsx", "utf8"),
    readFile("components/assignments/student-query-view.tsx", "utf8"),
    readFile("components/courses/course-roster-manager.tsx", "utf8"),
    readFile("components/courses/attendance-workspace.tsx", "utf8"),
    readFile("app/(protected)/teacher/results/page.tsx", "utf8"),
    readFile(
      "app/(protected)/teacher/classrooms/[classroomId]/page.tsx",
      "utf8",
    ),
  ]);

  assert.doesNotMatch(themeCss, /#c73e44|\.tt-badge-ok|搜索与筛选/u);
  assert.match(appearanceCss, /\.tt-sticky-table/u);
  assert.match(aiPage, /w-full min-w-0 space-y-5/u);
  assert.match(importPage, /w-full min-w-0 space-y-5/u);
  assert.match(studentView, /tt-sticky-table/u);
  assert.match(roster, /tt-sticky-table/u);
  assert.match(attendance, /tt-sticky-table/u);
  assert.match(resultsPage, /<TeacherCourseAnalyticsView/u);
  assert.match(classroomDetail, /<ClassroomSettingsDialog/u);
  const [classroomControls, classroomSettings] = await Promise.all([
    readFile("components/classrooms/teacher-classroom-controls.tsx", "utf8"),
    readFile("components/classrooms/classroom-settings-dialog.tsx", "utf8"),
  ]);
  assert.doesNotMatch(classroomControls, /window\.confirm/u);
  assert.match(classroomControls, /<ConfirmDialog/u);
  assert.match(
    classroomSettings,
    /基础信息[\s\S]*邀请码与结课[\s\S]*删除班级/u,
  );
  assert.doesNotMatch(classroomSettings, /overflow-y-auto/u);
});

test("第四期收口：精致层次令牌、语义渐变头、暖感空态、子页规范与软返回落地", async () => {
  for (const boundary of [
    "app/(protected)/teacher/courses/[courseId]/loading.tsx",
    "app/(protected)/teacher/courses/[courseId]/error.tsx",
    "app/(protected)/teacher/assignments/new/loading.tsx",
    "app/(protected)/teacher/exams/new/loading.tsx",
    "app/(protected)/teacher/exams/import/loading.tsx",
  ]) {
    await access(boundary);
  }

  const [
    appearanceCss,
    emptyState,
    backLink,
    aiPage,
    importPage,
    assignmentNew,
    checkIn,
    randomPicker,
    profiles,
    profilesWorkspace,
    examNew,
    examImport,
  ] = await Promise.all([
    readFile("app/teacher-appearance.css", "utf8"),
    readFile("components/dashboard/empty-state.tsx", "utf8"),
    readFile("components/dashboard/teacher-back-link.tsx", "utf8"),
    readFile("components/questions/ai-question-page.tsx", "utf8"),
    readFile("app/(protected)/teacher/questions/import/page.tsx", "utf8"),
    readFile("app/(protected)/teacher/assignments/new/page.tsx", "utf8"),
    readFile(
      "app/(protected)/teacher/courses/[courseId]/check-in/page.tsx",
      "utf8",
    ),
    readFile(
      "app/(protected)/teacher/courses/[courseId]/random-picker/page.tsx",
      "utf8",
    ),
    readFile(
      "app/(protected)/teacher/courses/[courseId]/profiles/page.tsx",
      "utf8",
    ),
    readFile("components/courses/course-profiles-workspace.tsx", "utf8"),
    readFile("app/(protected)/teacher/exams/new/layout.tsx", "utf8"),
    readFile("app/(protected)/teacher/exams/import/page.tsx", "utf8"),
  ]);

  assert.match(appearanceCss, /--radius:\s*10px/u);
  assert.match(appearanceCss, /\.tt-hero-card/u);
  assert.match(appearanceCss, /\.tt-empty-card/u);
  assert.match(appearanceCss, /\.tt-empty-halo/u);
  assert.match(appearanceCss, /box-shadow:\s*var\(--shadow-card\)/u);

  assert.match(emptyState, /tt-empty-card/u);
  assert.match(emptyState, /tt-empty-halo/u);

  assert.match(backLink, /from "next\/link"/u);
  assert.match(backLink, /<NavigationLink/u);
  assert.match(backLink, /reloadDocument \? "a" : Link/u);

  assert.match(aiPage, /tt-hero-card tt-hero-ai/u);
  assert.doesNotMatch(aiPage, /blur-3xl/u);
  assert.match(importPage, /tt-hero-card tt-hero-import/u);
  assert.doesNotMatch(importPage, /blur-3xl/u);

  assert.match(assignmentNew, /<PageHeader/u);
  assert.match(assignmentNew, /<EmptyState/u);
  assert.match(checkIn, /<EmptyState/u);
  assert.match(randomPicker, /<EmptyState/u);
  assert.match(profiles, /<PageHeader/u);
  assert.match(profilesWorkspace, /<EmptyState/u);
  assert.match(profilesWorkspace, /<StatusBadge/u);
  assert.match(examNew, /<PageHeader/u);
  assert.match(examImport, /<PageHeader/u);
});

test("第五期收口：既有页面全面同步 10px/8px 令牌、题库与作业考试语义色条、分段样式与分页复用", async () => {
  const [
    themeCss,
    appearanceCss,
    questionCss,
    coursesCss,
    questionsPage,
    questionList,
    assignmentsTabs,
    classroomTabs,
    pageIndex,
    workspaceCss,
  ] = await Promise.all([
    readFile("app/teacher-theme.css", "utf8"),
    readFile("app/teacher-appearance.css", "utf8"),
    readFile("app/question-cards.css", "utf8"),
    readFile("app/teacher-courses.css", "utf8"),
    readFile("components/questions/question-bank-browser.tsx", "utf8"),
    readFile("components/questions/question-list.tsx", "utf8"),
    readFile("components/assignments/management-tabs.tsx", "utf8"),
    readFile(
      "components/classrooms/teacher-classroom-list-navigation.tsx",
      "utf8",
    ),
    readFile("components/dashboard/page-index.tsx", "utf8"),
    readFile("components/dashboard/teacher-workspace.module.css", "utf8"),
  ]);

  assert.doesNotMatch(themeCss, /border-radius:\s*5px/u);
  assert.match(appearanceCss, /\.tt-btn-ai/u);
  assert.match(appearanceCss, /\.tt-seg-tabs/u);
  assert.match(appearanceCss, /\.tt-underline-tabs/u);
  assert.match(appearanceCss, /--radius:\s*10px/u);
  assert.match(
    appearanceCss,
    /\.workspace-search-field\s*\{[^}]*border-radius:\s*4px/u,
  );
  assert.match(questionCss, /\.tq-card\s*\{[^}]*border-radius:\s*12px/u);
  assert.match(questionCss, /\.tq-card::before/u);
  assert.match(questionCss, /\.tq-tag-plain/u);
  assert.match(coursesCss, /\.tc-course-scope\s*\{[^}]*border-radius:\s*12px/u);

  assert.match(questionsPage, /teacher\/questions\/ai/u);
  assert.match(questionsPage, /<PageIndex/u);
  assert.match(questionList, /question\.type/u);
  assert.match(assignmentsTabs, /<Link\b/u);
  assert.match(assignmentsTabs, /from "next\/link"/u);
  assert.match(assignmentsTabs, /tt-seg-tabs/u);
  assert.match(classroomTabs, /tt-seg-tabs/u);
  assert.doesNotMatch(pageIndex, /border-gray-200|ring-blue-500/u);
  assert.match(workspaceCss, /\.heading::before/u);
  assert.match(workspaceCss, /\.card\s*\{[^}]*border-radius:\s*14px/u);
});

test("作业与考试详情闭环统一：四 Tab 共用工作区头卡、分段导航去重、状态与空态收口", async () => {
  const [
    headerComp,
    headerModel,
    navComp,
    paperPage,
    submissionsPage,
    resultsPage,
    monitorPage,
    examSummary,
    examMonitorPanel,
    examResultManagement,
  ] = await Promise.all([
    readFile("components/assignments/assessment-workspace-header.tsx", "utf8"),
    readFile("components/assignments/assessment-header-model.tsx", "utf8"),
    readFile("components/assignments/teacher-assignment-nav.tsx", "utf8"),
    readFile("components/assignment-results/teacher-paper-page.tsx", "utf8"),
    readFile(
      "components/assignment-results/teacher-submissions-page.tsx",
      "utf8",
    ),
    readFile("components/assignment-results/teacher-results-page.tsx", "utf8"),
    readFile("app/(protected)/teacher/exams/[examId]/monitor/page.tsx", "utf8"),
    readFile("components/exams/exam-workspace-summary.tsx", "utf8"),
    readFile("components/exams/exam-monitor-panel.tsx", "utf8"),
    readFile("components/exams/exam-result-management.tsx", "utf8"),
  ]);

  assert.match(headerComp, /tt-hero-card/u);
  assert.match(headerComp, /tt-hero-assignment/u);
  assert.match(headerComp, /tt-hero-exam/u);

  assert.match(headerModel, /buildAssessmentWorkspaceHeaderProps/u);
  assert.match(headerModel, /<StatusBadge/u);
  assert.match(headerModel, /切换教学班：/u);

  assert.match(navComp, /tt-seg-tabs/u);
  assert.match(navComp, /tt-seg-tab/u);
  assert.match(navComp, /min-h-10/u);
  assert.match(navComp, /当前考试导航/u);
  assert.match(navComp, /当前作业导航/u);
  assert.doesNotMatch(navComp, /lg:ms-auto/u);
  assert.ok(
    navComp.indexOf("<nav") < navComp.indexOf("{hint ?"),
    "主切换栏必须固定在左侧、辅助说明在右侧",
  );

  for (const source of [
    paperPage,
    submissionsPage,
    resultsPage,
    monitorPage,
    examSummary,
  ]) {
    assert.match(source, /<AssessmentWorkspaceHeader/u);
  }

  // 四 Tab 必须全部走同一套页头构造器，不在头卡内塞入仅单 Tab 才有的可变说明或延期控制条
  for (const tabSource of [
    paperPage,
    submissionsPage,
    resultsPage,
    monitorPage,
  ]) {
    assert.match(tabSource, /buildAssessmentWorkspaceHeaderProps/u);
    assert.doesNotMatch(tabSource, /description=\{headerDescription\}/u);
    assert.doesNotMatch(tabSource, /footer=\{headerFooter\}/u);
  }

  assert.doesNotMatch(paperPage, /<ExamPaperSummary/u);
  assert.match(paperPage, /<EmptyState/u);

  assert.match(submissionsPage, /<EmptyState/u);
  assert.match(submissionsPage, /<StatusBadge/u);
  assert.match(submissionsPage, /tt-sticky-table/u);
  assert.match(submissionsPage, /layout="bar"/u);
  assert.doesNotMatch(submissionsPage, /bg-gray-50|ring-blue-500/u);

  assert.match(resultsPage, /<EmptyState/u);
  assert.match(resultsPage, /tt-sticky-table/u);
  assert.match(resultsPage, /layout="bar"/u);
  assert.doesNotMatch(resultsPage, /bg-gray-100|ring-blue-500/u);

  assert.match(examSummary, /<StatusBadge/u);
  assert.match(examSummary, /tt-sticky-table/u);
  assert.match(examSummary, /tt-btn-line/u);
  assert.doesNotMatch(examSummary, /<TeacherAssignmentNav/u);
  assert.ok(
    examSummary.indexOf("查看试卷") < examSummary.indexOf("答卷与批改") &&
      examSummary.indexOf("答卷与批改") < examSummary.indexOf("成绩统计") &&
      examSummary.indexOf("成绩统计") < examSummary.indexOf("监考与公布"),
    "考试详情页教学班入口顺序应与子页四 Tab 导航保持一致",
  );

  assert.match(monitorPage, /hint=/u);
  assert.match(examMonitorPanel, /bg-card\b.*rounded-xl/u);
  assert.match(examMonitorPanel, /tt-seg-tabs|SegmentedTabs/u);
  assert.match(examMonitorPanel, /tt-sticky-table/u);
  assert.match(examMonitorPanel, /tt-btn-line/u);
  assert.match(examMonitorPanel, /<StatusBadge/u);
  assert.match(examMonitorPanel, /<EmptyState/u);
  assert.match(
    examResultManagement,
    /(bg-card|bg-white)\b.*rounded-xl|rounded-xl\b.*(bg-card|bg-white)/u,
  );
  assert.match(examResultManagement, /tt-btn-line/u);

  const [questionActions, questionDetail, questionPage] = await Promise.all([
    readFile("components/questions/question-actions.tsx", "utf8"),
    readFile("app/(protected)/teacher/questions/[questionId]/page.tsx", "utf8"),
    readFile("app/(protected)/teacher/questions/page.tsx", "utf8"),
  ]);
  assert.match(questionActions, /<ConfirmDialog/u);
  assert.doesNotMatch(
    questionActions,
    /window\.confirm|window\.alert|border-gray-200|ring-blue-500/u,
  );
  assert.match(questionDetail, /<QuestionDetailWorkbench/u);
  const questionWorkbench = await readFile(
    "components/questions/question-detail-workbench.tsx",
    "utf8",
  );
  assert.match(questionWorkbench, /<header className="rounded-xl border/u);
  assert.match(questionWorkbench, /课程目标/u);
  assert.doesNotMatch(questionDetail, /text-gray-500/u);
  assert.doesNotMatch(
    questionPage,
    /<QuestionFilters[^>]*key=\{JSON\.stringify/u,
  );
});

test("哑光去 3D 高光统一与课程建设三类引导小消息框及四子页步骤条落地", async () => {
  const [
    appearanceCss,
    coursesCss,
    workspaceCards,
    guideControls,
    setupChecklist,
    classroomsPage,
    syllabusPage,
    graphPage,
    assessmentPage,
  ] = await Promise.all([
    readFile("app/teacher-appearance.css", "utf8"),
    readFile("app/teacher-courses.css", "utf8"),
    readFile("components/dashboard/teacher-workspace-cards.tsx", "utf8"),
    readFile("components/courses/course-setup-guide-controls.tsx", "utf8"),
    readFile("components/courses/course-setup-checklist.tsx", "utf8"),
    readFile(
      "app/(protected)/teacher/courses/[courseId]/classrooms/page.tsx",
      "utf8",
    ),
    readFile(
      "app/(protected)/teacher/courses/[courseId]/syllabus/page.tsx",
      "utf8",
    ),
    readFile(
      "app/(protected)/teacher/courses/[courseId]/knowledge-graph/page.tsx",
      "utf8",
    ),
    readFile(
      "app/(protected)/teacher/courses/[courseId]/assessment-scheme/page.tsx",
      "utf8",
    ),
  ]);

  assert.doesNotMatch(
    appearanceCss,
    /inset 0 1px 0|linear-gradient\(180deg|linear-gradient\(145deg/u,
  );
  assert.doesNotMatch(coursesCss, /linear-gradient\(145deg/u);
  assert.doesNotMatch(workspaceCards, /linear-gradient\(145deg/u);
  assert.match(appearanceCss, /\.tt-guide-popover/u);
  assert.match(appearanceCss, /\.tt-guide-toast/u);

  assert.match(guideControls, /CourseSetupNextStepPopover/u);
  assert.match(guideControls, /CourseSetupBlockedHint/u);
  assert.match(guideControls, /CourseSetupCompletionToast/u);
  assert.match(guideControls, /CourseSetupSubpageStepper/u);
  assert.match(setupChecklist, /CourseSetupNextStepPopover/u);
  assert.match(setupChecklist, /CourseSetupBlockedHint/u);

  for (const page of [
    classroomsPage,
    syllabusPage,
    graphPage,
    assessmentPage,
  ]) {
    assert.match(page, /<CourseSetupSubpageStepper/u);
  }

  const [onboardingComp, courseDetailPage] = await Promise.all([
    readFile("components/courses/course-empty-onboarding.tsx", "utf8"),
    readFile("app/(protected)/teacher/courses/[courseId]/page.tsx", "utf8"),
  ]);
  assert.match(onboardingComp, /tt-onboarding-hero/u);
  assert.match(onboardingComp, /tt-onboarding-spotlight/u);
  assert.match(onboardingComp, /开课后可用功能导览/u);
  assert.doesNotMatch(onboardingComp, /解锁/u);
  assert.doesNotMatch(guideControls, /解锁/u);
  assert.doesNotMatch(setupChecklist, /解锁/u);
  assert.match(courseDetailPage, /needsInitialOnboarding/u);
  assert.match(courseDetailPage, /<CourseEmptyOnboarding/u);
});

test("班级跳转作业自动带课程与分区、0作业授课班级保留在筛选下拉中且空态给出明确原因与引导", async () => {
  const [
    classroomList,
    classroomDetail,
    assignmentsPage,
    studentView,
    examsPage,
    resultsPage,
    gradebooksWorkspace,
    attendanceWorkspace,
  ] = await Promise.all([
    readFile("components/classrooms/teacher-classroom-list.tsx", "utf8"),
    readFile(
      "app/(protected)/teacher/classrooms/[classroomId]/page.tsx",
      "utf8",
    ),
    readFile("app/(protected)/teacher/assignments/page.tsx", "utf8"),
    readFile("components/assignments/student-query-view.tsx", "utf8"),
    readFile("components/exams/exam-list-browser.tsx", "utf8"),
    readFile("app/(protected)/teacher/results/page.tsx", "utf8"),
    readFile("components/courses/course-gradebooks-workspace.tsx", "utf8"),
    readFile("components/courses/attendance-workspace.tsx", "utf8"),
  ]);

  assert.match(classroomList, /courseId:\s*classroom\.course\.id/u);
  assert.match(
    classroomList,
    /effectivelyActive\s*\?\s*"CURRENT"\s*:\s*"HISTORY"/u,
  );
  assert.match(classroomDetail, /courseId:\s*activeLinkedCourse\.id/u);

  assert.match(assignmentsPage, /effectiveCourseId/u);
  assert.match(assignmentsPage, /item\.status === "ACTIVE"/u);
  assert.match(assignmentsPage, /尚未布置作业/u);
  assert.match(assignmentsPage, /为该班级创建作业/u);
  assert.match(assignmentsPage, /已结课，暂无当前作业/u);

  const courseEmptyClassroomSelect = renderWithRouter(
    React.createElement(AssignmentListFilters, {
      onNavigate: () => {},
      query: assignmentListQuerySchema.parse({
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
      notice: false,
      pendingToggleHref: "/teacher/assignments?section=CURRENT&pendingOnly=1",
      resetHref: "/teacher/assignments?section=CURRENT",
    }),
  );
  assert.match(courseEmptyClassroomSelect, /该课程暂无班级/u);

  const scopedQuestionEmpty = renderToStaticMarkup(
    React.createElement(QuestionList, {
      items: [],
      hasFilters: true,
      scopeLabel: "Python 程序设计",
    }),
  );
  assert.match(scopedQuestionEmpty, /「Python 程序设计」暂无题目/u);
  assert.match(scopedQuestionEmpty, /创建题目/u);
  assert.match(scopedQuestionEmpty, /AI 出题/u);

  assert.match(studentView, /暂无在读学生/u);
  assert.match(studentView, /管理班级名单/u);
  assert.match(examsPage, /暂无考试安排/u);
  assert.match(examsPage, /暂无教学班/u);
  assert.match(resultsPage, /preferences\.defaultCourseId/u);
  assert.match(resultsPage, /当前班级未关联课程/u);
  assert.match(gradebooksWorkspace, /<EmptyState/u);
  assert.match(attendanceWorkspace, /<EmptyState/u);
});
