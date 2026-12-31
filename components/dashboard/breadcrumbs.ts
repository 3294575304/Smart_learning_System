import { managementIdentity } from "@/components/notifications/navigation";
import {
  getDashboardPageTitle,
  getSegmentLabels,
  getStudentPageLabel,
  SEGMENT_LABELS,
} from "./navigation";
import { keepAnalyticsOrigin } from "@/lib/analytics-origin";
import { withClassroomQuery } from "@/lib/course-classroom";
import {
  isTeacherClassroomHistory,
  readTeacherClassroomListFilters,
  teacherClassroomListHref,
  type TeacherClassroomFilters,
} from "@/lib/teacher-classroom-list-route";
import { examWorkspaceHref } from "@/services/exams/classroom-navigation";

export interface BreadcrumbItem {
  href: string;
  label: string;
  linkable: boolean;
}

function trail(...nodes: [href: string, label: string][]): BreadcrumbItem[] {
  return nodes.map(([href, label], index) => ({
    href,
    label,
    linkable: index < nodes.length - 1,
  }));
}

export function buildBreadcrumbs(
  pathname: string,
  segmentLabels: Readonly<Record<string, string>> = SEGMENT_LABELS,
  context?: {
    studentId?: string | null;
    view?: string | null;
    studentQueryHref?: string;
    source?: string | null;
    classroomListFilters?: TeacherClassroomFilters;
    examList?: string;
    profileScope?: {
      classroomId: string | null;
      from: string | null;
      section: string | null;
    };
    /** 当前考试/记录/报告所处的课程与教学班，用于让面包屑继承筛选上下文。 */
    studentScope?: { courseId?: string | null; classroomId?: string | null };
    /** 从考试报告进入完整答卷时，把报告补成真实父级。 */
    reportCrumb?: { href: string; label: string } | null;
    /** 院级或专业级认证管理员视角，用于统一面包屑与侧栏文案。 */
    accreditationScope?: "college" | "major" | null;
    notificationQuery?: string;
    batchQuery?: string;
  },
): BreadcrumbItem[] {
  const segments = pathname.split("/").filter(Boolean);
  const labels = getSegmentLabels(pathname, segmentLabels);

  if (
    (segments[0] === "notifications" || pathname === "/teacher/settings") &&
    context?.notificationQuery &&
    context.accreditationScope
  ) {
    const identity = managementIdentity(context.accreditationScope, context.batchQuery);
    const root: [string, string] = [identity.home, identity.label];
    if (pathname === "/teacher/settings")
      return trail(root, [pathname + context.notificationQuery, "账号设置"]);
    const center: [string, string] = [
      "/notifications" + context.notificationQuery,
      "通知中心",
    ];
    return segments[1]
      ? trail(root, center, [pathname, "通知中心详情"])
      : trail(root, center);
  }

  if (segments[0] === "admin" && segments[1] === "governance") {
    const root: [string, string] = ["/admin", labels.admin ?? "校级驾驶舱"];
    const leaf = segments[2];
    return leaf
      ? trail(root, [pathname, labels[leaf] ?? leaf])
      : trail(root);
  }

  if (segments[0] === "admin" && segments[1] === "accreditation") {
    const schoolRoot: [string, string] = [
      "/admin",
      labels.admin ?? "校级驾驶舱",
    ];
    const workRoot: [string, string] = [
      "/admin/accreditation/home" + (context?.batchQuery ?? ""),
      "单专业穿透核查",
    ];
    return segments[2] && segments[2] !== "home"
      ? trail(schoolRoot, workRoot, [
          pathname,
          getDashboardPageTitle(pathname, []),
        ])
      : trail(schoolRoot, workRoot);
  }

  if (segments[0] === "teacher" && segments[1] === "accreditation") {
    const identity = managementIdentity(context?.accreditationScope ?? "major", context?.batchQuery);
    const root: [string, string] = [identity.home, identity.label];
    return segments[2] && segments[2] !== "home"
      ? trail(root, [
          pathname,
          getDashboardPageTitle(pathname, [], {
            accreditationScope: context?.accreditationScope,
          }),
        ])
      : trail(root);
  }

  if (segments[0] === "teacher") {
    const root: [string, string] = ["/teacher", labels.teacher ?? "教师工作台"];
    if (segments[1] === "exams") {
      const examList = context?.examList;
      const list: [string, string] = [
        examList ? `/teacher/exams?${examList}` : "/teacher/exams",
        "考试管理",
      ];
      const examId = segments[2];
      if (!examId) return trail(root, list);
      if (examId === "drafts") {
        const drafts: [string, string] = ["/teacher/exams/drafts", "试卷草稿箱"];
        return segments[3]
          ? trail(root, list, drafts, [pathname, "审核试卷草稿"])
          : trail(root, list, drafts);
      }
      if (examId === "new" || examId === "import")
        return trail(root, list, [pathname, labels[examId]]);

      const session: [string, string] = [
        examWorkspaceHref(`/teacher/exams/${examId}`, examList),
        "考试场次",
      ];
      if (!segments[3]) return trail(root, list, session);
      if (segments[3] === "monitor" || segments[3] === "analysis")
        return trail(root, list, session, [
          pathname,
          segments[3] === "monitor" ? "监考与公布" : "场次分析",
        ]);

      const submissions = `/teacher/exams/${examId}/classes/${segments[4]}/submissions`;
      if (segments[6])
        return trail(
          root,
          list,
          session,
          [examWorkspaceHref(submissions, examList), "答卷与批改"],
          [pathname, "个人答卷详情"],
        );
      return trail(root, list, session, [
        pathname,
        segments[5] === "results"
          ? "成绩统计"
          : segments[5] === "submissions"
            ? "答卷与批改"
            : "查看试卷",
      ]);
    }

    if (pathname === "/teacher/quality-reports/standalone")
      return trail(root, [pathname, "独立教学质量报告"]);

    if (
      /^\/teacher\/courses\/[^/]+\/students\/[^/]+\/profile$/.test(pathname)
    ) {
      const course = `/teacher/courses/${segments[2]}`;
      const scope = context?.profileScope;
      return trail(
        root,
        ["/teacher/courses", labels.courses],
        [course, "课程管理详情"],
        [
          keepAnalyticsOrigin(
            withClassroomQuery(`${course}/profiles`, scope?.classroomId),
            scope,
          ),
          "课程画像",
        ],
        [pathname, "学生课程画像"],
      );
    }
  }

  if (isTeacherClassroomHistory(pathname, context?.view)) {
    const filters =
      context?.classroomListFilters ?? readTeacherClassroomListFilters({});
    return [
      {
        href: "/teacher",
        label: labels.teacher ?? "教师工作台",
        linkable: true,
      },
      {
        href: teacherClassroomListHref(filters),
        label: labels.classrooms ?? "班级管理",
        linkable: true,
      },
      {
        href: teacherClassroomListHref(filters, true),
        label: "已删除班级",
        linkable: false,
      },
    ];
  }

  const items = segments
    .map((segment, index) => {
      const href = `/${segments.slice(0, index + 1).join("/")}`;
      const isTeacherCourseDetail =
        index === 2 &&
        segments[0] === "teacher" &&
        segments[1] === "courses" &&
        !labels[segment];
      const hasChildPage = index < segments.length - 1;
      const isResourceDetail =
        !labels[segment] &&
        ((index === 2 &&
          segments[0] === "teacher" &&
          ["assignments", "classrooms", "questions"].includes(segments[1])) ||
          (index === 2 &&
            segments[0] === "student" &&
            [
              "assignments",
              "attendance",
              "recommendations",
              "wrong-questions",
              "exams",
            ].includes(segments[1])) ||
          (index === 4 &&
            segments[0] === "teacher" &&
            segments[1] === "courses" &&
            ["gradebook", "surveys"].includes(segments[3])));
      const isStudentCourse =
        index === 2 && segments[0] === "student" && segments[1] === "courses";
      const isTeacherAssignment =
        index === 2 &&
        segments[0] === "teacher" &&
        segments[1] === "assignments" &&
        !labels[segment];

      const isStudentVirtualRoot =
        segments[0] === "student" &&
        index === 1 &&
        ["practice", "question-favorites", "submissions"].includes(segment);
      const isTeacherStudentRoot =
        segments[0] === "teacher" &&
        segments[1] === "assignments" &&
        segments[2] === "students";
      const targetHref =
        context?.source === "exam" &&
        segments[0] === "teacher" &&
        segments[1] === "assignments" &&
        index === 1
          ? "/teacher/exams"
          : isTeacherStudentRoot && index === 2
            ? (context?.studentQueryHref ??
              "/teacher/assignments?view=STUDENTS")
            : isStudentVirtualRoot
              ? segment === "submissions"
                ? context?.source === "exam" && pathname.endsWith("/result")
                  ? "/student/exams"
                  : pathname.endsWith("/result")
                    ? "/student/assignments?view=records"
                    : "/student/assignments"
                : segment === "question-favorites"
                  ? "/student/wrong-questions?view=favorites"
                  : "/student/recommendations"
              : isStudentCourse
                ? `${href}/learning-center`
                : href;
      return {
        href: targetHref,
        label:
          (index === 4 &&
          segments[0] === "teacher" &&
          segments[1] === "assignments" &&
          segments[3] === "submissions"
            ? "个人作答详情"
            : undefined) ??
          getStudentPageLabel(
            isStudentVirtualRoot ? targetHref.split("?")[0] : href,
          ) ??
          (context?.source === "exam" &&
          segments[0] === "teacher" &&
          segments[1] === "assignments" &&
          index === 1
            ? "考试管理"
            : context?.source === "exam" &&
                segments[0] === "teacher" &&
                segments[1] === "assignments" &&
                index === 2
              ? "试卷"
              : isTeacherStudentRoot && index === 2
                ? "学生作业查询"
                : isTeacherStudentRoot && index === 3
                  ? "学生作业明细"
                  : segments[0] === "teacher" &&
                      segments[1] === "assignments" &&
                      segment === "results" &&
                      context?.studentId
                    ? "个人作答"
                    : isTeacherCourseDetail
                      ? "课程管理详情"
                      : isStudentCourse
                        ? "课程学习中心"
                        : isTeacherAssignment
                          ? "作业详情"
                          : isResourceDetail
                            ? `${labels[segments[index - 1]] ?? "资源"}详情`
                            : (labels[segment] ??
                              (index > 0 && labels[segments[index - 1]]
                                ? `${labels[segments[index - 1]]}详情`
                                : "详情"))),
        linkable:
          hasChildPage &&
          targetHref !== pathname &&
          (isTeacherCourseDetail ||
            isStudentCourse ||
            isResourceDetail ||
            Boolean(labels[segment])),
      };
    })
    .filter(
      (item, index, items) =>
        !(
          segments[0] === "student" &&
          ["submissions", "exams"].includes(segments[1]) &&
          index === 2
        ) && !items.slice(index + 1).some((next) => next.href === item.href),
    );

  const isStudentExamList =
    segments[0] === "student" && segments[1] === "exams";
  const isStudentSubmission =
    segments[0] === "student" && segments[1] === "submissions";

  if (isStudentExamList && items[1]) {
    const scope = context?.studentScope;
    const params = new URLSearchParams();
    if (scope?.courseId) params.set("courseId", scope.courseId);
    if (scope?.classroomId) params.set("classroomId", scope.classroomId);
    if (params.size)
      items[1] = {
        ...items[1],
        href: `${items[1].href.split("?")[0]}?${params}`,
      };
  }

  if (isStudentSubmission && context?.reportCrumb && items.length > 1) {
    const current = items[items.length - 1];
    items.splice(items.length - 1, 0, {
      href: context.reportCrumb.href,
      label: context.reportCrumb.label,
      linkable: true,
    });
    if (context.source === "exam" && current.label === "提交结果")
      items[items.length - 1] = { ...current, label: "完整答卷" };
  }

  const activityLabels: Record<string, string> = {
    "/student/exams": "课程考试",
    "/student/assignments": "课程作业",
    "/student/attendance": "课堂签到",
    "/student/surveys": "课程问卷",
  };
  const activity = items[1];
  const activityLabel = activity && activityLabels[activity.href.split("?")[0]];
  if (segments[0] === "student" && activityLabel) {
    items[1] = { ...activity, label: activityLabel };
    items.splice(1, 0, {
      href: "/student/tasks",
      label: "学习任务",
      linkable: true,
    });
  }
  return items;
}
