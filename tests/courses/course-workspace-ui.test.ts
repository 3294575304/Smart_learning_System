import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";
import { SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CourseWorkspaceNavigation } from "../../components/courses/course-workspace-navigation";
import { CourseSetupChecklist } from "../../components/courses/course-setup-checklist";
import { CourseDetailDisclosure } from "../../components/courses/course-detail-disclosure";
import {
  buildCourseSetupProgress,
  type CourseSetupInput,
} from "../../services/courses/setup-progress";

Object.assign(globalThis, { React });

function setupProgress(overrides: Partial<CourseSetupInput> = {}) {
  return buildCourseSetupProgress({
    courseId: "course-a",
    status: "ACTIVE",
    activeClassroomCount: 1,
    activeStudentCount: 0,
    syllabus: { id: "file-a", versionNumber: 1, parseStatus: "SUCCEEDED" },
    publishedSyllabus: {
      id: "syllabus-a",
      syllabusId: "file-a",
      versionNumber: 1,
      graphDraftStatus: "SUCCEEDED",
    },
    graph: {
      id: "graph-a",
      sourceSyllabusStructureId: "syllabus-a",
      versionNumber: 1,
    },
    assessment: {
      sourcePublishedSyllabusStructureId: "syllabus-a",
      versionNumber: 1,
    },
    ...overrides,
  });
}

function renderSetup(overrides: Partial<CourseSetupInput> = {}) {
  const progress = setupProgress(overrides);
  return (
    renderToStaticMarkup(
      React.createElement(CourseSetupChecklist, {
        courseId: "course-a",
        progress,
        section: "construction",
      }),
    ) +
    renderToStaticMarkup(
      React.createElement(CourseSetupChecklist, {
        courseId: "course-a",
        progress: setupProgress(),
        section: "questions",
      }),
    )
  );
}

function constructionEntries(html: string) {
  const detailsStart = html.indexOf('id="course-construction-details"');
  const slice = detailsStart >= 0 ? html.slice(detailsStart) : html;
  const paths: Record<string, string> = {
    "/classrooms": "classrooms",
    "/syllabus": "syllabus",
    "/knowledge-graph": "graph",
    "/assessment-scheme": "assessment",
  };
  return [
    ...slice.matchAll(
      /<a\b[^>]*href="\/teacher\/courses\/course-a(\/classrooms|\/syllabus|\/knowledge-graph|\/assessment-scheme)"/g,
    ),
  ].map((match) => paths[match[1]]);
}

test("从单班进入课程后，清除班级参数可切回全部班级", () => {
  const navigation = React.createElement(CourseWorkspaceNavigation, {
    courseId: "course-a",
    initialClassroomId: "class-a",
    classrooms: [
      { id: "class-a", name: "一班" },
      { id: "class-b", name: "二班" },
    ],
  });
  const renderScope = (search: string) =>
    renderToStaticMarkup(
      React.createElement(
        SearchParamsContext.Provider,
        { value: new URLSearchParams(search) },
        navigation,
      ),
    );

  assert.match(renderScope("classroomId=class-a"), /当前作用于：一班/u);
  assert.match(renderScope("classroomId=class-b"), /当前作用于：二班/u);
  const allHtml = renderScope("from=courses");
  assert.match(allHtml, /当前作用于：全部班级（全课汇总）/u);
  assert.match(allHtml, /aria-label="全课班级总览"/u);
  const rosterHref = allHtml.match(
    /href="([^"]*\/course-a\/students\?[^"/]*)"/u,
  );
  assert.ok(rosterHref);
  assert.doesNotMatch(rosterHref[1], /classroomId=/iu);
});

test("方案 H3 + A：多班默认「全部班级」汇总视图 + 右侧课堂活动目标班防呆，切单班时精准聚焦单班与速览", () => {
  const twoClassrooms = [
    {
      id: "class-b",
      name: "Python 二班",
      studentCount: 48,
      joinCode: "K8M2P9QA",
    },
    {
      id: "class-a",
      name: "Python 一班",
      studentCount: 42,
      joinCode: "A1B2C3D4",
    },
  ];

  // 1. 多班无 classroomId 时默认选中「全部班级」
  const allHtml = renderToStaticMarkup(
    React.createElement(CourseWorkspaceNavigation, {
      courseId: "course-a",
      classrooms: twoClassrooms,
      totalStudentCount: 88,
    }),
  );
  assert.match(allHtml, /aria-label="授课班级切换"/u);
  assert.match(
    allHtml,
    /aria-pressed="true"[\s\S]*?全部班级[\s\S]*?2班 · 88人/u,
  );
  assert.match(allHtml, /当前作用于：全部班级（全课汇总）/u);
  assert.match(allHtml, /aria-label="全课班级总览"/u);
  assert.match(allHtml, /批量导入名单/u);
  assert.match(allHtml, /管理全部班级/u);
  assert.match(allHtml, /aria-label="课堂活动目标班级"/u);
  const allLinks = [...allHtml.matchAll(/href="([^"]+)"/g)].map(
    (match) => new URL(match[1].replaceAll("&amp;", "&"), "http://localhost"),
  );
  // 评价分析、教学管理与发布考试在「全部班级」下均不锁死 classroomId
  for (const pathname of [
    "/teacher/results",
    "/teacher/courses/course-a/surveys",
    "/teacher/courses/course-a/quality-report",
    "/teacher/courses/course-a/students",
    "/teacher/courses/course-a/gradebook",
    "/teacher/courses/course-a/attendance",
    "/teacher/courses/course-a/profiles",
    "/teacher/exams/new",
  ]) {
    const match = allLinks.find((url) => url.pathname === pathname);
    assert.ok(match, `应包含入口 ${pathname}`);
    assert.equal(
      match.searchParams.get("classroomId"),
      null,
      `全部班级下 ${pathname} 不应锁定单班 classroomId`,
    );
  }
  // 强单班实时课堂活动仍携带右侧目标上课班级 class-b
  for (const pathname of [
    "/teacher/courses/course-a/check-in",
    "/teacher/assignments/new",
    "/teacher/courses/course-a/announcements",
    "/teacher/courses/course-a/random-picker",
  ]) {
    const match = allLinks.find((url) => url.pathname === pathname);
    assert.ok(match, `应包含课堂活动入口 ${pathname}`);
    assert.equal(match.searchParams.get("classroomId"), "class-b");
  }

  // 2. 选中具体班级（initialClassroomId = class-b）时聚焦单班并展示当前班级速览
  const html = renderToStaticMarkup(
    React.createElement(CourseWorkspaceNavigation, {
      courseId: "course-a",
      initialClassroomId: "class-b",
      classrooms: twoClassrooms,
    }),
  );
  assert.match(html, /aria-label="授课班级切换"/u);
  assert.match(html, /aria-pressed="false"[\s\S]*?全部班级/u);
  assert.match(html, /aria-pressed="true"[\s\S]*?Python 二班[\s\S]*?当前选中/u);
  assert.match(html, /aria-pressed="false"[\s\S]*?Python 一班/u);
  assert.match(html, /当前作用于：Python 二班/u);
  assert.match(html, /aria-label="当前班级速览"/u);
  assert.match(html, /加入码 K8M2P9QA/u);
  assert.match(html, /导入本班名单/u);
  assert.match(html, /进入班级详情/u);
  assert.doesNotMatch(html, /本班教学进度/u);
  assert.doesNotMatch(html, /min-h-\[156px\]/u);
  assert.match(html, /sm:grid-cols-2/u);
  assert.match(html, /aria-label="课堂活动"/u);
  assert.doesNotMatch(html, /aria-label="课堂活动目标班级"/u);
  const links = [...html.matchAll(/href="([^"]+)"/g)].map(
    (match) => new URL(match[1].replaceAll("&amp;", "&"), "http://localhost"),
  );
  // 11 个班级入口 + 全课程学情分析 + 3 个课程级题库入口 + 1 个班级管理入口 + 2 个班级速览快捷入口（导入名单、班级详情）
  assert.equal(links.length, 18);
  const analyticsLink = links.find(
    (url) => url.pathname === "/teacher/results",
  );
  assert.ok(analyticsLink);
  assert.equal(analyticsLink.searchParams.get("classroomId"), null);
  const selectedHtml = renderToStaticMarkup(
    React.createElement(CourseWorkspaceNavigation, {
      courseId: "ccourse0000000001",
      initialClassroomId: "cclass0000000002",
      classrooms: twoClassrooms.map((item) =>
        item.id === "class-b" ? { ...item, id: "cclass0000000002" } : item,
      ),
    }),
  );
  const selectedLink = [...selectedHtml.matchAll(/href="([^"]+)"/g)]
    .map(
      (match) => new URL(match[1].replaceAll("&amp;", "&"), "http://localhost"),
    )
    .find((url) => url.pathname === "/teacher/results");
  assert.ok(selectedLink);
  assert.equal(selectedLink.searchParams.get("classroomId"), null);
  assert.equal(
    selectedLink.searchParams.get("fromClassroomId"),
    "cclass0000000002",
  );
  const classroomScopedLinks = links.filter(
    (url) =>
      url.pathname !== "/teacher/results" &&
      url.pathname !== "/teacher/courses/course-a/classrooms" &&
      url.pathname !== "/teacher/courses/course-a/question-mapping" &&
      url.pathname !== "/teacher/questions" &&
      url.pathname !== "/teacher/courses/course-a/content-coverage" &&
      url.pathname !== "/teacher/courses/course-a/students/import" &&
      url.pathname !== "/teacher/classrooms/class-b",
  );
  assert.equal(classroomScopedLinks.length, 11);
  assert.ok(
    classroomScopedLinks.every(
      (url) => url.searchParams.get("classroomId") === "class-b",
    ),
  );
  assert.ok(
    links.some(
      (url) =>
        url.pathname === "/teacher/courses/course-a/students/import" &&
        url.searchParams.get("classroomId") === "class-b" &&
        url.searchParams.get("from") === "course",
    ),
  );
  assert.ok(
    links.some(
      (url) =>
        url.pathname === "/teacher/classrooms/class-b" &&
        url.searchParams.get("from") === "course",
    ),
  );

  // 3. 单班课程自动隐藏「全部班级」胶囊，无冗余项
  const singleHtml = renderToStaticMarkup(
    React.createElement(CourseWorkspaceNavigation, {
      courseId: "course-a",
      classrooms: [twoClassrooms[0]],
    }),
  );
  assert.doesNotMatch(singleHtml, /全部班级/u);
  assert.match(singleHtml, /当前作用于：Python 二班/u);
  assert.ok(
    links.some(
      (url) =>
        url.pathname === "/teacher/results" &&
        url.searchParams.get("courseId") === "course-a",
    ),
  );
  assert.match(
    html,
    /教学管理[\s\S]*评价分析[\s\S]*题目与题库[\s\S]*课堂活动/u,
  );
  assert.ok(
    links.some((url) => url.pathname === "/teacher/courses/course-a/check-in"),
  );
  assert.ok(links.some((url) => url.pathname === "/teacher/assignments/new"));
  assert.match(html, /课程任务[\s\S]*发布作业[\s\S]*发布考试[\s\S]*课程通知/u);
  assert.equal(
    links
      .find((url) => url.pathname === "/teacher/exams/new")
      ?.searchParams.get("courseId"),
    "course-a",
  );
  assert.equal(
    links
      .find((url) => url.pathname === "/teacher/exams/new")
      ?.searchParams.get("fromCourseId"),
    "course-a",
  );
  assert.ok(
    links.some(
      (url) => url.pathname === "/teacher/courses/course-a/random-picker",
    ),
  );
  assert.ok(
    links.some(
      (url) => url.pathname === "/teacher/courses/course-a/announcements",
    ),
  );
  assert.ok(
    links.some(
      (url) => url.pathname === "/teacher/courses/course-a/question-mapping",
    ),
  );
  assert.ok(
    links.some(
      (url) =>
        url.pathname === "/teacher/questions" &&
        url.searchParams.get("courseId") === "course-a" &&
        url.searchParams.get("from") === "course",
    ),
  );
  assert.ok(
    links.some(
      (url) => url.pathname === "/teacher/courses/course-a/content-coverage",
    ),
  );
});

test("课程建设集中在原清单，四个工作台分类不重复提供建设入口", async () => {
  const html = renderToStaticMarkup(
    React.createElement(CourseWorkspaceNavigation, {
      courseId: "course-a",
      classrooms: [],
    }),
  );
  assert.match(html, /aria-selected="true"[^>]*>教学管理/u);
  assert.equal((html.match(/role="tab"/g) ?? []).length, 3);
  assert.match(html, /aria-label="课程功能"/u);
  assert.doesNotMatch(html, /课程建设/u);
  assert.match(html, /id="course-workspace-评价分析"[^>]*hidden/u);
  assert.match(html, /id="course-workspace-题目与题库"[^>]*hidden/u);
  const construction = renderToStaticMarkup(
    React.createElement(CourseSetupChecklist, {
      courseId: "course-a",
      progress: {
        steps: [],
        totalCount: 0,
        completedCount: 0,
        percentage: 0,
        nextStep: null,
        needsInitialOnboarding: false,
        archived: true,
        activeStudentCount: 0,
      },
      section: "construction",
    }),
  );
  assert.match(construction, /课程建设/u);
  assert.match(construction, /课程已归档/u);
  const entryPaths = [
    ...(html + construction).matchAll(
      /href="\/teacher\/courses\/course-a\/([a-z-]+)(?:\?[^"]*)?(?:#[^"]*)?"/g,
    ),
  ].map((match) => match[1]);
  const paths = [...new Set(entryPaths)];
  // 5 个课堂活动未建班兜底入口 + 1 个「创建课程班级」虚线卡片
  assert.equal(
    (html.match(/href="\/teacher\/courses\/course-a\/classrooms"/g) ?? [])
      .length,
    6,
  );
  for (const path of [
    "syllabus",
    "knowledge-graph",
    "assessment-scheme",
    "question-mapping",
    "content-coverage",
  ]) {
    assert.equal(
      entryPaths.filter((entryPath) => entryPath === path).length,
      1,
      `${path}应只有一个入口`,
    );
  }
  assert.doesNotMatch(
    construction,
    /课程信息与模板|教学进度|核对学生名单与认领/u,
  );
  assert.match(
    html,
    /href="\/teacher\/questions\?courseId=course-a&amp;view=workbench&amp;from=course"[\s\S]*题库管理/u,
  );
  assert.ok(
    html.includes("题目关联") &&
      html.indexOf("题库管理") < html.indexOf("题目关联"),
  );
  assert.match(html, /请先创建课程班级/u);
  assert.doesNotMatch(html, /href="\/teacher\/assignments\/new"/u);
  const analyticsLink = [...html.matchAll(/href="([^"]+)"/g)]
    .map((match) => new URL(match[1], "http://localhost"))
    .find((url) => url.pathname === "/teacher/results");
  assert.equal(analyticsLink?.searchParams.get("courseId"), "course-a");
  for (const path of paths)
    await access(`app/(protected)/teacher/courses/[courseId]/${path}/page.tsx`);
});
test("大纲上传与审核共用卡片状态，五态清晰且下一步引导可直接跳转", () => {
  const step = {
    id: "syllabus",
    title: "教学大纲",
    state: "attention" as const,
    detail: "本次解析失败，请查看诊断并重试。",
    href: "/teacher/courses/course-a/syllabus",
    action: "查看诊断并重试",
  };
  const html = renderToStaticMarkup(
    React.createElement(CourseSetupChecklist, {
      courseId: "course-a",
      progress: {
        steps: [step],
        totalCount: 4,
        completedCount: 1,
        percentage: 25,
        nextStep: step,
        needsInitialOnboarding: true,
        archived: false,
        activeStudentCount: 0,
      },
      section: "construction",
    }),
  );
  assert.match(html, /教学大纲/u);
  assert.match(html, /已完成/u);
  assert.match(html, /需处理/u);
  assert.match(html, /本次解析失败，请查看诊断并重试。/u);
  assert.match(html, /下一步：教学大纲/u);
  assert.match(html, /aria-label="当前步骤引导"/u);
  assert.match(html, /aria-valuenow="1"/u);
  assert.match(html, /aria-valuemax="4"/u);
  assert.match(html, /role="progressbar"/u);
  assert.match(
    html,
    /href="\/teacher\/courses\/course-a\/syllabus"[^>]*>[\s\S]*?教学大纲[\s\S]*?需处理/u,
  );
  assert.match(
    html,
    /href="\/teacher\/courses\/course-a\/syllabus"[^>]*>[\s\S]*?查看诊断并重试/u,
  );
  assert.doesNotMatch(html, /展开详情|收起详情/u);
  assert.doesNotMatch(
    html,
    /href="\/teacher\/courses\/course-a\/question-mapping"/u,
  );
  assert.doesNotMatch(
    html,
    /href="\/teacher\/courses\/course-a\/teaching-progress"/u,
  );
});

test("课程准备进度随完成情况变化，消除双层套娃折叠并完整展示五态与摘要", () => {
  const empty = renderSetup({
    activeClassroomCount: 0,
    syllabus: null,
    publishedSyllabus: null,
    graph: null,
    assessment: null,
  });
  const partial = renderSetup({
    syllabus: null,
    publishedSyllabus: null,
    graph: null,
    assessment: null,
  });
  const complete = renderSetup();
  for (const [html, count] of [
    [empty, 0],
    [partial, 1],
  ] as const) {
    assert.match(html, new RegExp(`已完成 ${count} \\/ 4 项基础准备`, "u"));
    assert.match(html, /aria-valuenow="[01]"/u);
    assert.match(html, /bg-brand/u);
    assert.match(html, /<details id="course-construction-details" open=""/u);
    assert.match(html, /需先发布大纲/u);
    assert.match(html, /查看前置条件/u);
  }
  assert.match(complete, /已完成 4 \/ 4 项基础准备/u);
  assert.doesNotMatch(complete, /role="progressbar"/u);
  assert.match(complete, /<details id="course-construction-details" class=/u);
  assert.match(complete, /开课班级 1/u);
  assert.match(complete, /大纲 v1/u);
  assert.match(complete, /图谱 v1/u);
  assert.match(complete, /考核方案 v1/u);
  for (const html of [empty, partial, complete]) {
    assert.equal((html.match(/<details\b/g) ?? []).length, 1);
    assert.doesNotMatch(html, /id="course-completed-setup-details"/u);
    const toolSection = html.indexOf(
      'aria-labelledby="course-question-tools-title"',
    );
    assert.equal((html.slice(toolSection).match(/<a\b/g) ?? []).length, 3);
    assert.doesNotMatch(html, /展开详情|收起详情|data-setup-entry/u);
  }
  assert.deepEqual(constructionEntries(empty), [
    "syllabus",
    "classrooms",
    "assessment",
    "graph",
  ]);
  assert.deepEqual(constructionEntries(partial), [
    "syllabus",
    "classrooms",
    "assessment",
    "graph",
  ]);
  assert.deepEqual(constructionEntries(complete), [
    "syllabus",
    "classrooms",
    "assessment",
    "graph",
  ]);
  for (const [path, title] of [
    ["/classrooms", "创建课程班级"],
    ["/syllabus", "教学大纲"],
    ["/knowledge-graph", "知识图谱"],
    ["/assessment-scheme", "考核方案"],
  ]) {
    const card = [
      ...complete.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>[\s\S]*?<\/a>/g),
    ].find((match) => match[1] === `/teacher/courses/course-a${path}`)?.[0];
    assert.ok(card, `${title}入口应保留直接链接`);
    assert.match(card, new RegExp(title, "u"));
    assert.match(card, /已完成/u);
  }
});

test("准备项保持固定顺序，状态回退后展开并提示处理", () => {
  const graphPending = renderSetup({ graph: null });
  assert.deepEqual(constructionEntries(graphPending), [
    "syllabus",
    "classrooms",
    "assessment",
    "graph",
  ]);
  assert.match(graphPending, /待开始/u);

  const syllabusNeedsReview = renderSetup({
    syllabus: { id: "file-b", versionNumber: 2, parseStatus: "SUCCEEDED" },
  });
  assert.deepEqual(constructionEntries(syllabusNeedsReview), [
    "syllabus",
    "classrooms",
    "assessment",
    "graph",
  ]);
  assert.match(
    syllabusNeedsReview,
    /<details id="course-construction-details" open=""/u,
  );
  assert.match(syllabusNeedsReview, /正式第 1 版继续生效/u);
  assert.match(syllabusNeedsReview, /需处理/u);
});

test("题目入口独立于准备区域并始终可见，班级操作进入独立页面", () => {
  for (const html of [
    renderSetup({
      activeClassroomCount: 0,
      syllabus: null,
      publishedSyllabus: null,
      graph: null,
      assessment: null,
    }),
    renderSetup(),
  ]) {
    const toolsStart = html.indexOf(
      'aria-labelledby="course-question-tools-title"',
    );
    assert.ok(toolsStart > 0);
    const preparation = html.slice(0, toolsStart);
    const tools = html.slice(toolsStart);
    assert.doesNotMatch(
      preparation,
      /href="[^"]*(?:question-mapping|\/teacher\/questions|\/content-coverage)/u,
    );
    assert.match(
      tools,
      /href="\/teacher\/courses\/course-a\/question-mapping"/u,
    );
    assert.match(
      tools,
      /href="\/teacher\/questions\?courseId=course-a&amp;view=workbench"/u,
    );
    assert.match(
      tools,
      /id="course-content-coverage"[^>]*href="\/teacher\/courses\/course-a\/content-coverage"/u,
    );
    assert.match(
      preparation,
      /href="\/teacher\/courses\/course-a\/classrooms"/u,
    );
  }
});
test("授课班级卡片默认收起", () => {
  const html = renderToStaticMarkup(
    React.createElement(
      CourseDetailDisclosure,
      {
        id: "course-classrooms",
        title: "授课班级",
        summary: "2 个班级",
        revealOnHash: false,
      },
      "管理内容",
    ),
  );
  assert.match(html, /<details id="course-classrooms"/u);
  assert.doesNotMatch(html, /<details[^>]*\bopen/u);
  assert.match(html, /展开管理/u);
});

test("方案 D 建设清单位于日常功能上方，移除底部双层折叠并通过顶部弹窗提供课程设置", async () => {
  const [courseDetail, settingsDialog, workspaceNav] = await Promise.all([
    readFile("app/(protected)/teacher/courses/[courseId]/page.tsx", "utf8"),
    readFile("components/courses/course-settings-dialog.tsx", "utf8"),
    readFile("components/courses/course-workspace-navigation.tsx", "utf8"),
  ]);
  assert.match(courseDetail, /<CourseSettingsDialog/u);
  assert.doesNotMatch(courseDetail, /<CourseDetailDisclosure/u);
  assert.match(settingsDialog, /id="course-basics"/u);
  assert.match(settingsDialog, /<CourseForm/u);
  assert.doesNotMatch(
    courseDetail,
    /\b(?:CourseContentCoverage|getTeacherCourseContentCoverage)\b/u,
  );
  assert.ok(
    courseDetail.indexOf("<CourseSetupChecklist") <
      courseDetail.indexOf("<CourseWorkspaceNavigation"),
  );
  assert.match(courseDetail, /tt-hero-card/u);
  assert.match(workspaceNav, /id="course-classrooms"/u);
  assert.ok(
    workspaceNav.includes("href={`/teacher/courses/${courseId}/classrooms`}"),
  );
  assert.match(workspaceNav, /xl:items-stretch/u);
  assert.match(workspaceNav, /aria-label="课程功能"/u);
  const dashboard = await readFile(
    "components/dashboard/teacher-workspace-cards.tsx",
    "utf8",
  );
  assert.doesNotMatch(dashboard, /CourseStartGuide|开课指南/u);
  assert.match(dashboard, /当前暂无/u);
  assert.ok(dashboard.includes("href: `${base}/classrooms`"));
  for (const path of ["classrooms", "students", "teaching-progress"]) {
    await access(`app/(protected)/teacher/courses/[courseId]/${path}/page.tsx`);
  }
});

test("方案 D 三处精修：多班收敛（>6 班默认展示 5 张并确保选中班可见）、设置弹窗保存闭环、清理旧两栏死样式", async () => {
  const manyClassrooms = Array.from({ length: 8 }, (_, index) => ({
    id: `cls-${index + 1}`,
    name: `平行班 ${index + 1}`,
    studentCount: 30 + index,
  }));
  const html = renderToStaticMarkup(
    React.createElement(CourseWorkspaceNavigation, {
      courseId: "course-a",
      initialClassroomId: "cls-8",
      classrooms: manyClassrooms,
    }),
  );
  // 8 个班默认展示 1 个「全部班级」+ 5 个折叠班级胶囊 + 展开按钮 + 快速切换下拉，且第 8 班被选中时保证可见
  assert.equal((html.match(/aria-pressed="/g) ?? []).length, 6);
  assert.match(html, /展开全部 8 个班/u);
  assert.match(html, /aria-pressed="true"[\s\S]*?平行班 8[\s\S]*?当前选中/u);
  assert.match(html, /aria-label="选择课程关联班级"/u);
  assert.match(html, /全部班级（8 个班）/u);

  const [settingsDialog, courseForm, coursesCss] = await Promise.all([
    readFile("components/courses/course-settings-dialog.tsx", "utf8"),
    readFile("components/courses/course-form.tsx", "utf8"),
    readFile("app/teacher-courses.css", "utf8"),
  ]);
  assert.match(courseForm, /onSaved\?: \(\) => void/u);
  assert.match(settingsDialog, /onSaved=\{\(\) => \{/u);
  assert.match(settingsDialog, /课程基础信息已保存/u);
  assert.doesNotMatch(
    coursesCss,
    /\.tc-workspace-layout|\.tc-workspace-support|\.tc-workspace-main/u,
  );
});

test("课程设置与管理弹窗升级：双 Tab 结构（基础信息/删除课程）、高频字段置顶、单模板收敛与统一控件样式", async () => {
  const [settingsDialog, courseForm, catalogSelect] = await Promise.all([
    readFile("components/courses/course-settings-dialog.tsx", "utf8"),
    readFile("components/courses/course-form.tsx", "utf8"),
    readFile("components/courses/course-catalog-select.tsx", "utf8"),
  ]);

  // 弹窗复用统一 EditorDialog，提供「基础信息 / 删除课程」双 Tab 与二次确认删课闭环
  assert.match(settingsDialog, /<EditorDialog/u);
  assert.match(settingsDialog, /title="课程设置与管理"/u);
  assert.match(settingsDialog, /label: "基础信息"/u);
  assert.match(settingsDialog, /label: "删除课程", danger: true/u);
  assert.match(settingsDialog, /删除课程\.\.\./u);
  assert.match(settingsDialog, /确认删除课程/u);
  assert.match(settingsDialog, /method: "DELETE"/u);
  assert.match(settingsDialog, /router\.push\("\/teacher\/courses"\)/u);

  // 编辑表单：高频「基本信息」排在「目录归属与模板」之前，带只读目录同步标记、单模板收敛与脏状态保存栏
  const editSection = courseForm.slice(
    courseForm.indexOf("function EditCourseForm"),
  );
  assert.ok(editSection.indexOf("基本信息") > 0);
  assert.ok(
    editSection.indexOf("基本信息") < editSection.indexOf("目录归属与模板"),
  );
  assert.match(courseForm, /目录同步/u);
  assert.match(editSection, /const hasTemplateChoice = templates\.length > 1/u);
  assert.match(editSection, /本校当前仅 1 套模板/u);
  assert.match(editSection, /有未保存的修改/u);
  assert.match(editSection, /disabled=\{isSubmitting \|\| !isDirty\}/u);
  assert.match(editSection, /onCancel/u);

  // 课程目录选择器样式与表单输入框统一（8px 圆角、40px 高度、slate-200 边框）
  assert.match(catalogSelect, /min-h-10/u);
  assert.match(catalogSelect, /rounded-\[8px\]/u);
  assert.match(catalogSelect, /border-slate-200/u);
});

test("课程卡片的质量报告入口指向现有报告页面", async () => {
  const source = await readFile(
    "components/courses/teacher-course-list.tsx",
    "utf8",
  );
  assert.ok(source.includes(`/teacher/courses/\${course.id}/quality-report\``));
  await access(
    "app/(protected)/teacher/courses/[courseId]/quality-report/page.tsx",
  );
});

test("课程归档联动结课、归档前班级管理核对引导与全链路已归档课程防线校验", async () => {
  const [
    settingsDialog,
    courseList,
    courseService,
    classroomService,
    registrationService,
    classroomDetail,
    classroomList,
    classroomForm,
    classroomControls,
  ] = await Promise.all([
    readFile("components/courses/course-settings-dialog.tsx", "utf8"),
    readFile("components/courses/teacher-course-list.tsx", "utf8"),
    readFile("services/courses/service.ts", "utf8"),
    readFile("services/classrooms/service.ts", "utf8"),
    readFile("services/auth/registration.ts", "utf8"),
    readFile(
      "app/(protected)/teacher/classrooms/[classroomId]/page.tsx",
      "utf8",
    ),
    readFile("components/classrooms/teacher-classroom-list.tsx", "utf8"),
    readFile("components/classrooms/classroom-form.tsx", "utf8"),
    readFile("components/classrooms/teacher-classroom-controls.tsx", "utf8"),
  ]);

  // 两处删课入口在存在授课中班级时，均展示归档前核对提醒 + 前往班级管理核对链接 + 勾选确认门槛
  for (const source of [settingsDialog, courseList]) {
    assert.match(source, /归档前请先核对授课中班级/u);
    assert.match(source, /前往班级管理核对/u);
    assert.match(source, /\/teacher\/classrooms\?courseId=/u);
    assert.match(source, /verifiedClassrooms/u);
  }

  // 后端课程归档事务自动联动结课名下 ACTIVE 班级、停用邀请码与清理进行中批处理/补交/待认领预分配
  assert.match(courseService, /status: ClassroomStatus\.COMPLETED/u);
  assert.match(courseService, /joinCodeExpiresAt: deletedAt/u);
  assert.match(courseService, /autoCompletedClassroomCount/u);
  // 旧 link/unlink 课程接口同步补齐教学数据锁与 ACTIVE 状态校验
  assert.match(courseService, /hasCourseBoundClassroomActivity/u);

  // 班级写操作与学生认领均对已归档课程进行二次纵深防御
  assert.match(classroomService, /所属课程已归档，班级已停止新学生加入/u);
  assert.match(classroomService, /所属课程已归档，不能重新生成邀请码/u);
  assert.match(registrationService, /CourseStatus\.ARCHIVED/u);
  assert.match(registrationService, /ClassroomStatus\.ACTIVE/u);

  // 班级列表、详情页与设置弹窗对已归档课程和已结课班级展示准确状态与提示
  assert.match(classroomList, /原课程已归档，已停止入班/u);
  assert.match(classroomDetail, /原关联课程「.*」已归档，本班已自动结课/u);
  assert.match(classroomDetail, /本班已停止新学生加入，历史无在读学生记录/u);
  assert.match(classroomForm, /（已归档）/u);
  assert.match(classroomControls, /原关联课程已归档/u);
});

test("15 个子模块三波次落地回归：统一返回闭环、4 处真实 Bug 清零、P0 重塑与零 window.confirm", async () => {
  const [
    surveysList,
    surveyEditor,
    announcements,
    roster,
    cancelBtn,
    examsPage,
    attendance,
    checkIn,
    picker,
    pickerCss,
    mappingPanel,
    mappingPage,
    gradebookWs,
    gradebooksWs,
    profilesPage,
    assignmentForm,
    coverageComp,
    questionsWs,
  ] = await Promise.all([
    readFile("components/course-surveys/survey-list-workspace.tsx", "utf8"),
    readFile("components/course-surveys/survey-editor.tsx", "utf8"),
    readFile("components/courses/course-announcement-manager.tsx", "utf8"),
    readFile("components/courses/course-roster-manager.tsx", "utf8"),
    readFile("components/exams/cancel-button.tsx", "utf8"),
    readFile("components/exams/exam-list-browser.tsx", "utf8"),
    readFile("components/courses/attendance-workspace.tsx", "utf8"),
    readFile("components/courses/course-check-in-workspace.tsx", "utf8"),
    readFile("components/courses/random-student-picker.tsx", "utf8"),
    readFile("components/courses/random-student-picker.module.css", "utf8"),
    readFile("components/question-mapping/batch-mapping-panel.tsx", "utf8"),
    readFile(
      "app/(protected)/teacher/courses/[courseId]/question-mapping/page.tsx",
      "utf8",
    ),
    readFile("components/courses/gradebook-workspace.tsx", "utf8"),
    readFile("components/courses/course-gradebooks-workspace.tsx", "utf8"),
    readFile(
      "app/(protected)/teacher/courses/[courseId]/profiles/page.tsx",
      "utf8",
    ),
    readFile("components/assignments/assignment-form.tsx", "utf8"),
    readFile("components/courses/course-content-coverage.tsx", "utf8"),
    readFile("components/questions/question-list-workspace.tsx", "utf8"),
  ]);

  // 1. 零原生 window.confirm 残留（本次覆盖的全部 5 个教师端组件）
  for (const source of [
    surveyEditor,
    announcements,
    cancelBtn,
    checkIn,
    gradebookWs,
  ]) {
    assert.doesNotMatch(source, /window\.confirm/u);
    assert.match(source, /<ConfirmDialog/u);
  }

  // 2. 4 处真实 Bug 清零验证
  assert.doesNotMatch(surveysList, /defaultValue="Python 程序设计/u);
  assert.match(surveysList, /EditorDialog/u);
  assert.match(announcements, /展开全文/u);
  assert.match(announcements, /上一页/u);
  assert.match(announcements, /下一页/u);
  assert.doesNotMatch(
    examsPage,
    /overflow-hidden rounded-xl border border-slate-200 p-4 pl-5/u,
  );
  assert.match(roster, /resolvedImportHref/u);

  // 3. P0 模块重塑核心特性
  assert.match(attendance, /<EditorDialog/u);
  assert.match(attendance, /发起课堂签到/u);
  assert.doesNotMatch(attendance, /setData\(null\)/u);
  assert.doesNotMatch(pickerCss, /#f5eddc/i);
  assert.match(picker, /sessionStorage/u);
  assert.match(picker, /event\.code !== "Space"/u);
  assert.match(mappingPage, /getLatestActiveQuestionMappingBatch/u);
  assert.doesNotMatch(mappingPanel, /主 Concept|次 Concept/u);
  assert.match(mappingPanel, /主知识点/u);
  assert.match(checkIn, /defaultStartsAt/u);
  assert.match(checkIn, /切换课堂签到班级/u);

  // 4. P1/P2 统一打磨特性
  assert.match(gradebooksWs, /当前形成性评价数据/u);
  assert.match(gradebooksWs, /历史归档形成性评价数据/u);
  assert.match(gradebooksWs, /筛选形成性评价数据版本/u);
  assert.doesNotMatch(gradebooksWs, /<details/u);
  assert.match(profilesPage, /<PageIndex/u);
  assert.match(assignmentForm, /selectedByType/u);
  assert.match(assignmentForm, /beforeunload/u);
  assert.match(coverageComp, /hideHeading/u);
  assert.match(questionsWs, /selectedIds=\{effectiveSelectedIds\}/u);
});

test("A-D 组全量推进回归：宽幅弹窗审核、SSR 预载、跨页后端检索、批量操作与邻近页面零 window.confirm", async () => {
  const [
    qualityReport,
    gradebookPage,
    gradebooksWs,
    assignmentForm,
    profilesService,
    profilesWs,
    announcementsService,
    announcementsMgr,
    attendancePage,
    attendanceWs,
    examsPage,
    checkInWs,
    coverageComp,
    coverageList,
    questionsWs,
    questionDetail,
    mappingService,
    mappingRoute,
    mappingPanel,
    rosterMgr,
    picker,
    surveyEditor,
    paperDraftEditor,
    kpQuestionPanel,
    programmingActions,
    removeStudentBtn,
    courseTemplateActions,
  ] = await Promise.all([
    readFile("components/quality-reports/quality-report-workspace.tsx", "utf8"),
    readFile(
      "app/(protected)/teacher/courses/[courseId]/gradebook/page.tsx",
      "utf8",
    ),
    readFile("components/courses/course-gradebooks-workspace.tsx", "utf8"),
    readFile("components/assignments/assignment-form.tsx", "utf8"),
    readFile("services/learner-profiles/service.ts", "utf8"),
    readFile("components/courses/course-profiles-workspace.tsx", "utf8"),
    readFile("services/course-announcements/service.ts", "utf8"),
    readFile("components/courses/course-announcement-manager.tsx", "utf8"),
    readFile(
      "app/(protected)/teacher/courses/[courseId]/attendance/page.tsx",
      "utf8",
    ),
    readFile("components/courses/attendance-workspace.tsx", "utf8"),
    readFile("components/exams/exam-list-browser.tsx", "utf8"),
    readFile("components/courses/course-check-in-workspace.tsx", "utf8"),
    readFile("components/courses/course-content-coverage.tsx", "utf8"),
    readFile("components/courses/course-coverage-point-list.tsx", "utf8"),
    readFile("components/questions/question-list-workspace.tsx", "utf8"),
    readFile("app/(protected)/teacher/questions/[questionId]/page.tsx", "utf8"),
    readFile("services/question-mapping/service.ts", "utf8"),
    readFile(
      "app/api/teacher/question-mapping-batches/[batchId]/route.ts",
      "utf8",
    ),
    readFile("components/question-mapping/batch-mapping-panel.tsx", "utf8"),
    readFile("components/courses/course-roster-manager.tsx", "utf8"),
    readFile("components/courses/random-student-picker.tsx", "utf8"),
    readFile("components/course-surveys/survey-editor.tsx", "utf8"),
    readFile("components/exams/paper-draft-editor.tsx", "utf8"),
    readFile("components/courses/knowledge-point-question-panel.tsx", "utf8"),
    readFile(
      "components/assignment-results/programming-attempt-actions.tsx",
      "utf8",
    ),
    readFile("components/classrooms/remove-student-button.tsx", "utf8"),
    readFile("components/courses/course-template-actions.tsx", "utf8"),
  ]);

  // A 组：质量报告宽幅弹窗审核、成绩台账 SSR 预载 + 班级下拉、发布作业 Tab 化选题
  assert.match(qualityReport, /<EditorDialog/u);
  assert.match(qualityReport, /reviewingReport/u);
  assert.match(gradebookPage, /getTeacherCourseGradebookDirectory/u);
  assert.match(gradebookPage, /initialData=/u);
  assert.match(gradebooksWs, /aria-label="按班级筛选形成性评价数据"/u);
  assert.match(assignmentForm, /role="tablist"|<SegmentedTabs/u);
  assert.match(assignmentForm, /questionTab/u);

  // B 组：画像与通知跨页后端检索、出勤 SSR + 筛选分页、考试分页、签到名单搜索、覆盖自检章节筛选
  assert.match(profilesService, /keyword/u);
  assert.match(profilesService, /evidenceState/u);
  assert.match(profilesWs, /router\.replace/u);
  assert.match(announcementsService, /keyword/u);
  assert.match(announcementsMgr, /keyword/u);
  assert.match(attendancePage, /getTeacherCourseAttendance/u);
  assert.match(attendancePage, /initialData=/u);
  assert.match(attendanceWs, /sessionKeyword/u);
  assert.match(examsPage, /<PageIndex/u);
  assert.match(checkInWs, /rosterKeyword/u);
  assert.match(coverageComp, /<CoveragePointList/u);
  assert.match(coverageList, /chapterFilter/u);

  // C 组：题库批量归档 + 详情返筛、题目关联放弃批次、名单批量移出与数字页码、随机选人已答标记与提示音
  assert.match(questionsWs, /批量归档/u);
  assert.match(questionsWs, /returnQuery/u);
  assert.match(questionDetail, /returnQuery/u);
  assert.match(mappingService, /dismissQuestionMappingBatch/u);
  assert.match(mappingRoute, /export async function DELETE/u);
  assert.match(mappingPanel, /放弃本次批次/u);
  assert.match(rosterMgr, /批量移出/u);
  assert.match(picker, /soundEnabled/u);
  assert.match(picker, /已答/u);

  // D 组：视觉令牌统一与邻近教师端组件零 window.confirm / prompt / alert
  assert.match(surveyEditor, /<StatusBadge/u);
  assert.doesNotMatch(surveyEditor, /text-gray-/u);
  for (const source of [
    paperDraftEditor,
    kpQuestionPanel,
    programmingActions,
    removeStudentBtn,
    courseTemplateActions,
  ]) {
    assert.doesNotMatch(
      source,
      /window\.confirm|window\.prompt|window\.alert/u,
    );
    assert.match(source, /<ConfirmDialog/u);
  }
});
