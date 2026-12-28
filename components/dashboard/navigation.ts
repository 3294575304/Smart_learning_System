import type { Role } from "@prisma/client";
import {
  BarChart3,
  Bell,
  BookOpenCheck,
  BrainCircuit,
  ClipboardCheck,
  ClipboardList,
  FolderTree,
  Home,
  MapPinned,
  Library,
  Megaphone,
  NotebookPen,
  School,
  ScrollText,
  Settings,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import type { ComponentType } from "react";

export interface NavigationItem {
  href: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  relatedPaths?: string[];
}

export interface NavigationGroup {
  label?: string;
  items: NavigationItem[];
}

export const NAVIGATION: Record<Role, NavigationGroup[]> = {
  SUPER_ADMIN: [
    {
      label: "总览",
      items: [
        { href: "/super-admin", label: "超级管理员工作台", icon: ShieldCheck },
        {
          href: "/super-admin/schools",
          label: "合作学校和管理员",
          icon: School,
        },
        {
          href: "/super-admin/showcase",
          label: "系统应用情况",
          icon: MapPinned,
        },
        {
          href: "/super-admin/development-logs",
          label: "系统开发日志",
          icon: NotebookPen,
        },
      ],
    },
  ],
  ADMIN: [
    {
      label: "总览",
      items: [{ href: "/admin", label: "平台概览", icon: ShieldCheck }],
    },
    {
      label: "教学与资源治理",
      items: [
        { href: "/admin/users", label: "用户管理", icon: Users },
        { href: "/admin/questions", label: "共享题库", icon: Library },
        {
          href: "/admin/question-course-categories",
          label: "课程分类",
          icon: FolderTree,
          relatedPaths: ["/admin/course-templates"],
        },
        { href: "/admin/classrooms", label: "班级治理", icon: School },
        {
          href: "/admin/accreditation",
          label: "工程教育认证",
          icon: ShieldCheck,
        },
      ],
    },
    {
      label: "平台运维",
      items: [
        { href: "/admin/audit-logs", label: "审计日志", icon: ScrollText },
        { href: "/admin/announcements", label: "系统公告", icon: Megaphone },
        { href: "/admin/system-config", label: "系统配置", icon: Settings },
      ],
    },
  ],
  TEACHER: [
    {
      label: "总览",
      items: [{ href: "/teacher", label: "工作台", icon: Home }],
    },
    {
      label: "教学管理",
      items: [
        { href: "/teacher/courses", label: "课程管理", icon: BookOpenCheck },
        { href: "/teacher/classrooms", label: "班级管理", icon: School },
        { href: "/teacher/questions", label: "题库管理", icon: BookOpenCheck },
      ],
    },
    {
      label: "考核与分析",
      items: [
        {
          href: "/teacher/assignments",
          label: "作业管理",
          icon: ClipboardList,
        },
        { href: "/teacher/exams", label: "考试管理", icon: ClipboardCheck },
        { href: "/teacher/results", label: "学情分析", icon: BarChart3 },
        {
          href: "/teacher/accreditation",
          label: "工程教育认证",
          icon: ShieldCheck,
        },
      ],
    },
  ],
  STUDENT: [
    {
      label: "总览",
      items: [
        {
          href: "/student",
          label: "学习主页",
          icon: Home,
          relatedPaths: ["/student/search"],
        },
        { href: "/student/analytics", label: "学习分析", icon: BrainCircuit },
      ],
    },
    {
      label: "课程学习",
      items: [
        {
          href: "/student/courses",
          label: "我的课程",
          icon: Library,
          relatedPaths: ["/student/course-grades", "/student/results"],
        },
        {
          href: "/student/tasks",
          label: "学习任务",
          icon: ClipboardCheck,
          relatedPaths: [
            "/student/assignments",
            "/student/attendance",
            "/student/surveys",
            "/student/exams",
          ],
        },
      ],
    },
    {
      label: "练习巩固",
      items: [
        {
          href: "/student/wrong-questions",
          label: "我的题库",
          relatedPaths: ["/student/question-favorites"],
          icon: NotebookPen,
        },
        {
          href: "/student/recommendations",
          label: "自主练习",
          icon: Sparkles,
          relatedPaths: ["/student/practice"],
        },
      ],
    },
  ],
};

export const STUDENT_FOOTER_NAVIGATION: NavigationGroup[] = [
  {
    items: [
      { href: "/notifications", label: "通知", icon: Bell },
      { href: "/student/settings", label: "设置", icon: Settings },
    ],
  },
];

export const TEACHER_FOOTER_NAVIGATION: NavigationGroup[] = [
  { items: [{ href: "/teacher/settings", label: "设置", icon: Settings }] },
];

export const SEGMENT_LABELS: Readonly<Record<string, string>> = {
  "super-admin": "超级管理员工作台",
  schools: "合作学校和管理员",
  "new-school": "添加合作学校",
  "new-admin": "新建高校管理员",
  showcase: "系统应用情况",
  "development-logs": "系统开发日志",
  admin: "平台概览",
  users: "用户管理",
  "audit-logs": "审计日志",
  "system-config": "系统配置",
  announcements: "系统公告",
  "course-templates": "课程模板",
  "question-course-categories": "课程分类",
  "random-picker": "随机选人",
  ai: "AI出题",
  profile: "学生画像",
  "change-initial-password": "修改初始密码",
  courses: "课程管理",
  syllabus: "教学大纲",
  "assessment-scheme": "考核方案",
  gradebook: "形成性评价数据",
  attendance: "出勤台账",
  "check-in": "课堂签到",
  "quality-report": "教学质量报告",
  profiles: "课程画像",
  "knowledge-graph": "知识图谱",
  "question-mapping": "题目知识点映射",
  "objective-map": "知识点—目标映射",
  "content-coverage": "内容覆盖检查",
  "teaching-progress": "教学进度",
  "outcome-attainment": "课程目标达成度",
  students: "学生名单",
  import: "导入",
  teacher: "教师工作台",
  student: "学习主页",
  classrooms: "班级管理",
  classes: "班级管理",
  questions: "题库管理",
  assignments: "作业管理",
  exams: "考试管理",
  surveys: "课程问卷",
  submissions: "提交记录",
  results: "学情分析",
  result: "提交结果",
  "wrong-questions": "我的错题",
  analytics: "学情分析",
  recommendations: "推荐练习",
  notifications: "通知中心",
  settings: "设置",
  practice: "练习",
  answer: "在线答题",
  new: "新建",
  edit: "编辑",
};

const STUDENT_SEGMENT_LABELS: Readonly<Record<string, string>> = {
  ...Object.fromEntries(
    NAVIGATION.STUDENT.flatMap((group) =>
      group.items.map((item) => [item.href.split("/").at(-1), item.label]),
    ),
  ),
  "course-grades": "课程总评",
  search: "搜索结果",
  "question-favorites": "我的收藏",
  submissions: "我的作答",
  practice: "练习",
  assignments: "我的作业",
  results: "课程总评",
  attendance: "签到与出勤",
  surveys: "课程问卷",
  tasks: "学习任务",
  exams: "我的考试",
  "learning-center": "课程学习中心",
  profile: "我的课程画像",
};

export function getSegmentLabels(
  pathname: string,
  labels: Readonly<Record<string, string>> = SEGMENT_LABELS,
): Readonly<Record<string, string>> {
  if (pathname === "/teacher/exams/import")
    return { ...labels, import: "上传试卷" };
  if (
    pathname === "/teacher/exams/new" ||
    pathname.startsWith("/teacher/exams/new/")
  )
    return {
      ...labels,
      new: "新建考试",
      questions: "试卷选题",
      review: "核对并发布",
    };
  if (pathname === "/teacher/assignments/new")
    return { ...labels, new: "创建作业" };
  if (pathname === "/teacher/questions/new")
    return { ...labels, new: "新建题目" };
  if (pathname === "/teacher/questions/import")
    return { ...labels, import: "导入题目" };
  if (
    /^\/teacher\/(?:classrooms\/[^/]+|courses\/[^/]+\/students)\/import$/.test(
      pathname,
    )
  )
    return { ...labels, import: "批量导入名单" };
  if (/^\/teacher\/assignments\/[^/]+\/submissions(?:\/[^/]+)?$/.test(pathname))
    return { ...labels, submissions: "提交与批改" };
  if (/^\/teacher\/exams\/[^/]+\/monitor$/.test(pathname))
    return { ...labels, monitor: "监考与公布" };
  if (/^\/teacher\/assignments\/[^/]+\/results$/.test(pathname))
    return { ...labels, results: "成绩统计" };
  // 教师课程通知与管理员「系统公告」同名段，按路径区分标题。
  if (/^\/teacher\/courses\/[^/]+\/announcements$/.test(pathname))
    return { ...labels, announcements: "课程通知" };
  if (pathname === "/admin" || pathname.startsWith("/admin/"))
    return { ...labels, classrooms: "班级治理", questions: "共享题库" };
  return pathname === "/student" || pathname.startsWith("/student/")
    ? { ...labels, ...STUDENT_SEGMENT_LABELS }
    : labels;
}

function isCurrentPath(pathname: string, href: string): boolean {
  if (
    href === "/teacher" ||
    href === "/student" ||
    href === "/admin" ||
    href === "/super-admin"
  ) {
    return pathname === href;
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function isNavigationItemActive(
  pathname: string,
  item: NavigationItem,
): boolean {
  if (pathname.startsWith("/student/submissions/")) {
    return item.href === "/student/tasks";
  }
  return [item.href, ...(item.relatedPaths ?? [])].some((href) =>
    isCurrentPath(pathname, href),
  );
}

/** Student page titles and breadcrumb leaves share the same resource names. */
export function getStudentPageLabel(pathname: string): string | undefined {
  const path = pathname.replace(/\/$/, "");
  if (path !== "/student" && !path.startsWith("/student/")) return undefined;
  const detailRoutes: Array<[RegExp, string]> = [
    [/^\/student\/assignments\/[^/]+$/, "作业详情"],
    [/^\/student\/attendance\/[^/]+$/, "签到详情"],
    [/^\/student\/exams\/[^/]+\/report$/, "我的考试报告"],
    [/^\/student\/exams\/[^/]+\/record$/, "考试记录"],
    [/^\/student\/surveys\/[^/]+$/, "问卷详情"],
    [/^\/student\/wrong-questions\/[^/]+$/, "错题详情"],
    [/^\/student\/question-favorites\/[^/]+$/, "收藏题目详情"],
    [/^\/student\/practice\/[^/]+$/, "练习记录"],
    [/^\/student\/recommendations\/[^/]+$/, "练习详情"],
    [/^\/student\/recommendations\/[^/]+\/practice$/, "练习作答"],
    [/^\/student\/submissions\/[^/]+\/answer$/, "在线答题"],
    [/^\/student\/submissions\/[^/]+\/result$/, "提交结果"],
  ];
  return (
    detailRoutes.find(([pattern]) => pattern.test(path))?.[1] ??
    getSegmentLabels(path)[path.split("/").at(-1) ?? ""]
  );
}

export function getDashboardPageTitle(
  pathname: string,
  groups: NavigationGroup[],
  context?: { studentId?: string | null; view?: string | null },
): string {
  if (/^\/teacher\/assignments\/[^/]+\/submissions\/[^/]+$/.test(pathname))
    return "个人作答详情";
  if (/^\/(admin|teacher)\/accreditation(?:\/|$)/.test(pathname)) {
    return (
      accreditationLabels[pathname.split("/").at(-1) ?? ""] ?? "工程教育认证"
    );
  }
  const studentLabel = getStudentPageLabel(pathname);
  if (studentLabel) return studentLabel;
  if (/^\/teacher\/assignments\/students\/[^/]+$/.test(pathname))
    return "学生作业明细";
  if (
    /^\/teacher\/assignments\/[^/]+\/results$/.test(pathname) &&
    context?.studentId
  )
    return "个人作答";
  const labels = getSegmentLabels(pathname);
  const exactLabel = labels[pathname.split("/").filter(Boolean).at(-1) ?? ""];
  if (exactLabel) return exactLabel;

  const match = groups
    .flatMap((group) => group.items)
    .sort((left, right) => right.href.length - left.href.length)
    .find((item) => isNavigationItemActive(pathname, item));
  if (!match) return "页面详情";
  const relatedPath = match.relatedPaths?.find((href) =>
    isCurrentPath(pathname, href),
  );
  const relatedLabel = relatedPath
    ? labels[relatedPath.split("/").filter(Boolean).at(-1) ?? ""]
    : undefined;
  return relatedLabel ?? match.label;
}

const accreditationLabels: Record<string, string> = {
  permissions: "学院与专业管理",
  plan: "培养方案管理",
  instances: "专业实例",
  points: "指标点管理",
  courses: "课程结果汇总",
  overview: "毕业要求达成度",
  audit: "评价记录与追溯",
};

export function filterAccreditationNavigation(
  groups: NavigationGroup[],
  canManage: boolean,
  managementOnly = false,
): NavigationGroup[] {
  const schoolAdmin = groups.some((group) =>
    group.items.some((item) => item.href === "/admin/accreditation"),
  );
  if (!schoolAdmin && !(canManage && managementOnly)) {
    if (canManage) return groups;
    return groups.map((group) => ({
      ...group,
      items: group.items.filter(
        (item) => item.href !== "/teacher/accreditation",
      ),
    }));
  }
  const base = schoolAdmin ? "/admin/accreditation" : "/teacher/accreditation";
  const entry = (
    section: string,
    icon: NavigationItem["icon"],
  ): NavigationItem => ({
    label: accreditationLabels[section],
    href: base + "/" + section,
    icon,
  });
  const existing = schoolAdmin
    ? groups.map((group) => ({
        ...group,
        items: group.items.filter((item) => item.href !== base),
      }))
    : [];
  return [
    ...existing,
    {
      label: "基础管理",
      items: [entry("permissions", School), entry("plan", Library)],
    },
    {
      label: "专业评价",
      items: [
        entry("instances", FolderTree),
        entry("points", MapPinned),
        entry("courses", ClipboardList),
        entry("overview", BarChart3),
      ],
    },
    { label: "评价管理", items: [entry("audit", ScrollText)] },
  ];
}
