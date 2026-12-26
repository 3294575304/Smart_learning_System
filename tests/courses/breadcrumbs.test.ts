import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { relative, sep } from "node:path";
import test from "node:test";

import { buildBreadcrumbs } from "../../components/dashboard/breadcrumbs";

const labels = {
  teacher: "教师工作台",
  courses: "课程管理",
  syllabus: "教学大纲",
};

test("教师和学生的设置页使用统一面包屑名称", () => {
  for (const path of ["/teacher/settings", "/student/settings"]) {
    assert.equal(buildBreadcrumbs(path).at(-1)?.label, "设置");
  }
});

test("历史班级面包屑链接带筛选返回班级管理", () => {
  const list = "/teacher/classrooms";
  const crumbs = buildBreadcrumbs(list, undefined, {
    view: "history",
    classroomListFilters: {
      keyword: " python ",
      status: "ACTIVE",
      courseId: "course-a",
    },
  });
  assert.deepEqual(crumbs.slice(1), [
    {
      href: `${list}?keyword=python&status=ACTIVE&courseId=course-a`,
      label: "班级管理",
      linkable: true,
    },
    {
      href: `${list}?view=history&keyword=python&status=ACTIVE&courseId=course-a`,
      label: "已删除班级",
      linkable: false,
    },
  ]);
  assert.equal(buildBreadcrumbs(list).at(-1)?.label, "班级管理");
});

test("新建与导入页面保留自己的名称，不被当作资源详情", () => {
  for (const [pathname, label] of [
    ["/teacher/questions/new", "新建题目"],
    ["/teacher/assignments/new", "创建作业"],
    ["/teacher/questions/import", "导入题目"],
  ]) {
    const leaf = buildBreadcrumbs(pathname).at(-1);
    assert.equal(leaf?.label, label);
    assert.equal(leaf?.linkable, false);
  }
});

test("课程功能页可通过课程管理详情面包屑返回课程详情", () => {
  const breadcrumbs = buildBreadcrumbs(
    "/teacher/courses/course-123/syllabus",
    labels,
  );

  assert.deepEqual(breadcrumbs, [
    { href: "/teacher", label: "教师工作台", linkable: true },
    { href: "/teacher/courses", label: "课程管理", linkable: true },
    {
      href: "/teacher/courses/course-123",
      label: "课程管理详情",
      linkable: true,
    },
    {
      href: "/teacher/courses/course-123/syllabus",
      label: "教学大纲",
      linkable: false,
    },
  ]);
});

test("课程详情本身仍是当前页且不可点击", () => {
  const breadcrumbs = buildBreadcrumbs("/teacher/courses/course-123", labels);

  assert.deepEqual(breadcrumbs.at(-1), {
    href: "/teacher/courses/course-123",
    label: "课程管理详情",
    linkable: false,
  });
});

test("作业提交页可通过动态面包屑返回真实作业详情", () => {
  const breadcrumbs = buildBreadcrumbs(
    "/teacher/assignments/assignment-123/submissions",
    {
      teacher: "教师工作台",
      assignments: "作业管理",
      submissions: "提交记录",
    },
  );

  assert.deepEqual(breadcrumbs[2], {
    href: "/teacher/assignments/assignment-123",
    label: "作业详情",
    linkable: true,
  });
  assert.equal(breadcrumbs.at(-1)?.label, "提交与批改");
});

test("考试四个页签同级，个人答卷的上一级保留考试列表筛选", () => {
  const session = "/teacher/exams/exam-a";
  const paper = `${session}/classes/assignment-a`;
  const examList = "status=ENDED&courseId=course-a";
  for (const [path, label] of [
    [paper, "查看试卷"],
    [`${paper}/submissions`, "答卷与批改"],
    [`${paper}/results`, "成绩统计"],
    [`${session}/monitor`, "监考与公布"],
  ]) {
    const crumbs = buildBreadcrumbs(path, undefined, { examList });
    assert.deepEqual(
      crumbs.map((item) => item.label),
      ["教师工作台", "考试管理", "考试场次", label],
    );
    assert.equal(crumbs[1].href, `/teacher/exams?${examList}`);
    assert.equal(
      crumbs[2].href,
      `${session}?examList=${encodeURIComponent(examList)}`,
    );
  }
  const personal = buildBreadcrumbs(`${paper}/submissions/submission-a`);
  assert.deepEqual(personal.slice(-2), [
    { href: `${paper}/submissions`, label: "答卷与批改", linkable: true },
    {
      href: `${paper}/submissions/submission-a`,
      label: "个人答卷详情",
      linkable: false,
    },
  ]);
});

test("学生课程画像返回带原班级与分析范围的课程画像", () => {
  const crumbs = buildBreadcrumbs(
    "/teacher/courses/course-a/students/student-a/profile",
    undefined,
    {
      profileScope: {
        classroomId: "class-a",
        from: "analytics",
        section: "knowledge",
      },
    },
  );
  assert.deepEqual(crumbs.at(-2), {
    href: "/teacher/courses/course-a/profiles?classroomId=class-a&from=analytics&section=knowledge",
    label: "课程画像",
    linkable: true,
  });
});

test("教师端所有实际页面的上级面包屑都可点击且存在对应页面", () => {
  const directory = "app/(protected)/teacher";
  const routes = readdirSync(directory, {
    recursive: true,
    withFileTypes: true,
  })
    .filter((entry) => entry.name === "page.tsx")
    .map((entry) =>
      [
        "/teacher",
        ...relative(directory, entry.parentPath).split(sep).filter(Boolean),
      ].join("/"),
    );
  assert.ok(routes.length > 30);
  const matchers = routes.map(
    (route) => new RegExp(`^${route.replace(/\[\w+\]/g, "[^/?#]+")}$`),
  );
  for (const route of routes) {
    const path = route.replace(/\[(\w+)\]/g, "sample-$1");
    const crumbs = buildBreadcrumbs(path);
    assert.equal(crumbs.at(-1)?.linkable, false, path);
    for (const item of crumbs.slice(0, -1)) {
      assert.ok(item.linkable, `${path} → ${item.label}`);
      assert.ok(
        matchers.some((pattern) => pattern.test(item.href.split(/[?#]/, 1)[0])),
        `${path} → ${item.href}`,
      );
    }
  }
});

test("从考试管理进入试卷时，导航返回考试列表", () => {
  const breadcrumbs = buildBreadcrumbs(
    "/teacher/assignments/assignment-123",
    undefined,
    { source: "exam" },
  );
  assert.deepEqual(breadcrumbs.slice(1), [
    { href: "/teacher/exams", label: "考试管理", linkable: true },
    {
      href: "/teacher/assignments/assignment-123",
      label: "试卷",
      linkable: false,
    },
  ]);
});

test("课程各功能页的所有上级面包屑指向真实管理入口", () => {
  for (const section of [
    "teaching-progress",
    "question-mapping",
    "content-coverage",
    "gradebook",
    "attendance",
    "knowledge-graph",
    "students",
    "profiles",
    "quality-report",
    "surveys",
    "assessment-scheme",
    "announcements",
  ]) {
    const crumbs = buildBreadcrumbs(`/teacher/courses/course-123/${section}`);
    assert.deepEqual(
      crumbs.slice(0, 3).map((crumb) => [crumb.href, crumb.linkable]),
      [
        ["/teacher", true],
        ["/teacher/courses", true],
        ["/teacher/courses/course-123", true],
      ],
    );
    assert.equal(crumbs.at(-1)?.linkable, false);
  }
});
test("学生课程画像通过课程学习中心返回，不生成不存在的课程根页", () => {
  const crumbs = buildBreadcrumbs("/student/courses/course-123/profile");
  assert.equal(crumbs[2]?.href, "/student/courses/course-123/learning-center");
  assert.equal(crumbs[2]?.linkable, true);
});

test("课程学习中心路径只显示主页、我的课程和当前页，链接不能重复", () => {
  const crumbs = buildBreadcrumbs(
    "/student/courses/course-123/learning-center",
  );
  assert.deepEqual(crumbs, [
    { href: "/student", label: "学习主页", linkable: true },
    { href: "/student/courses", label: "我的课程", linkable: true },
    {
      href: "/student/courses/course-123/learning-center",
      label: "课程学习中心",
      linkable: false,
    },
  ]);
  assert.equal(new Set(crumbs.map((item) => item.href)).size, crumbs.length);
});

test("学生作业明细的虚拟根指向真实查询入口，个人作答不误标整班成绩", () => {
  const crumbs = buildBreadcrumbs("/teacher/assignments/students/student-a");
  assert.equal(
    crumbs.find((item) => item.label === "学生作业查询")?.href,
    "/teacher/assignments?view=STUDENTS",
  );
  assert.equal(crumbs.at(-1)?.label, "学生作业明细");
  assert.ok(
    !crumbs.some(
      (item) => item.linkable && item.href === "/teacher/assignments/students",
    ),
  );
  assert.equal(
    buildBreadcrumbs("/teacher/assignments/task-a/results", undefined, {
      studentId: "student-a",
    }).at(-1)?.label,
    "个人作答",
  );
  assert.equal(
    buildBreadcrumbs("/teacher/assignments/task-a/results").at(-1)?.label,
    "成绩统计",
  );
});

test("作业管理页签切换保持顶部模块名称", () => {
  assert.deepEqual(
    buildBreadcrumbs("/teacher/assignments", undefined, { view: "STUDENTS" }),
    buildBreadcrumbs("/teacher/assignments"),
  );
});

test("三角色模块及补充功能使用明确的导航内容", () => {
  for (const [path, label] of [
    ["/admin/classrooms", "班级治理"],
    ["/admin/questions", "共享题库"],
    ["/admin/question-course-categories", "课程分类"],
    ["/student/course-grades", "课程总评"],
    ["/teacher/questions/ai", "AI出题"],
    ["/teacher/courses/course-a/random-picker", "随机选人"],
    ["/teacher/assignments/task-a/submissions/submission-a", "个人作答详情"],
    ["/notifications/notification-a", "通知中心详情"],
  ])
    assert.equal(buildBreadcrumbs(path).at(-1)?.label, label);
});
