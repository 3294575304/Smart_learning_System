import { readAllowedParam, readTextParam } from "./list-filter";
import { analyticsSearchParams } from "./analytics-origin";

const SAFE_CUID_PATTERN = /^c[a-z0-9]{8,40}$/i;

export const COURSE_SUBPAGE_LABELS = {
  syllabus: "返回教学大纲",
  "assessment-scheme": "返回考核方案",
  classrooms: "返回课程班级",
  students: "返回学生名单",
  gradebook: "返回形成性评价数据",
  attendance: "返回出勤台账",
  profiles: "返回课程画像",
  surveys: "返回结课问卷",
  "quality-report": "返回教学质量报告",
  "question-mapping": "返回题目关联",
  "content-coverage": "返回内容覆盖检查",
  "knowledge-graph": "返回知识图谱",
  "objective-map": "返回知识点目标映射",
  "check-in": "返回课堂签到",
  announcements: "返回课程通知",
  "random-picker": "返回随机选人",
} as const;

export type CourseSubpageKey = keyof typeof COURSE_SUBPAGE_LABELS;

function isCourseSubpageKey(value?: string | null): value is CourseSubpageKey {
  return Boolean(value && value in COURSE_SUBPAGE_LABELS);
}

export type TeacherReturnOriginInput =
  | { type: "workbench"; courseId?: string | null }
  | { type: "courses"; keyword?: string; status?: string; term?: string }
  | {
      type: "gradebook-detail";
      courseId: string;
      gradebookId: string;
      classroomId?: string | null;
    }
  | { type: "course"; courseId: string; classroomId?: string | null }
  | {
      type: "course-subpage";
      courseId: string;
      subpage: CourseSubpageKey;
      classroomId?: string | null;
    }
  | { type: "classroom"; classroomId: string }
  | { type: "classrooms" };

export interface ResolvedTeacherReturnOrigin {
  type:
    | "analytics"
    | "workbench"
    | "courses"
    | "gradebook-detail"
    | "course"
    | "course-subpage"
    | "classroom"
    | "classrooms";
  href: string;
  label: string;
}

function firstParam(value?: string | string[] | null): string | undefined {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && typeof value[0] === "string") return value[0];
  return undefined;
}

function safeCuid(value?: string | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  return SAFE_CUID_PATTERN.test(trimmed) ? trimmed : null;
}

/**
 * 为教师端跨模块跳转链接附带受控来源标记（白名单 + CUID 校验），
 * 使目标页统一使用 TeacherBackLink 返回真实入口（工作台 / 班级详情 / 班级管理）。
 */
export function withTeacherReturnOrigin(
  href: string,
  origin: TeacherReturnOriginInput,
): string {
  const url = new URL(href, "http://localhost");
  url.searchParams.set("from", origin.type);
  if (origin.type === "courses") {
    if (origin.keyword) url.searchParams.set("fromKeyword", origin.keyword);
    if (origin.status) url.searchParams.set("fromStatus", origin.status);
    if (origin.term) url.searchParams.set("fromTerm", origin.term);
  } else if (origin.type === "workbench") {
    const courseId = safeCuid(origin.courseId);
    if (courseId) {
      url.searchParams.set("fromCourseId", courseId);
    }
  } else if (origin.type === "course") {
    const courseId = safeCuid(origin.courseId);
    if (courseId) {
      url.searchParams.set("fromCourseId", courseId);
    }
    const classroomId = safeCuid(origin.classroomId);
    if (classroomId) {
      url.searchParams.set("fromClassroomId", classroomId);
    }
  } else if (origin.type === "course-subpage") {
    const courseId = safeCuid(origin.courseId);
    if (courseId) {
      url.searchParams.set("fromCourseId", courseId);
    }
    url.searchParams.set("fromSubpage", origin.subpage);
    const classroomId = safeCuid(origin.classroomId);
    if (classroomId) {
      url.searchParams.set("fromClassroomId", classroomId);
    }
  } else if (origin.type === "gradebook-detail") {
    const courseId = safeCuid(origin.courseId);
    const gradebookId = safeCuid(origin.gradebookId);
    if (courseId) {
      url.searchParams.set("fromCourseId", courseId);
    }
    if (gradebookId) {
      url.searchParams.set("fromGradebookId", gradebookId);
    }
    const classroomId = safeCuid(origin.classroomId);
    if (classroomId) {
      url.searchParams.set("fromClassroomId", classroomId);
    }
  } else if (origin.type === "classroom") {
    const classroomId = safeCuid(origin.classroomId);
    if (classroomId) {
      url.searchParams.set("fromClassroomId", classroomId);
    }
  }
  return `${url.pathname}${url.search}${url.hash}`;
}

export function resolveTeacherReturnOrigin(
  searchParams: Record<string, string | string[] | undefined>,
): ResolvedTeacherReturnOrigin | null {
  const from = firstParam(searchParams.from);
  if (from === "analytics") {
    const courseId = safeCuid(firstParam(searchParams.courseId));
    if (!courseId) return null;
    const section = firstParam(searchParams.section);
    const params = analyticsSearchParams({
      courseId,
      classroomId: safeCuid(firstParam(searchParams.classroomId)),
      section: section === "CURRENT" || section === "HISTORY" ? section : null,
    });
    if (firstParam(searchParams.analyticsTab) === "task")
      params.set("tab", "task");
    const mode = firstParam(searchParams.mode);
    if (mode === "process" || mode === "formal") params.set("mode", mode);
    const objective = firstParam(searchParams.obj);
    if (objective && objective.length <= 100) params.set("obj", objective);
    return {
      type: "analytics",
      href: `/teacher/results?${params}`,
      label: "返回学情分析",
    };
  }
  if (from === "workbench") {
    const courseId = safeCuid(firstParam(searchParams.fromCourseId));
    return {
      type: "workbench",
      href: courseId
        ? `/teacher?courseId=${encodeURIComponent(courseId)}`
        : "/teacher",
      label: "返回工作台",
    };
  }
  if (from === "courses") {
    const filters = new URLSearchParams();
    const keyword = readTextParam(firstParam(searchParams.fromKeyword));
    const status = readAllowedParam(firstParam(searchParams.fromStatus), [
      "ALL",
      "ACTIVE",
      "ARCHIVED",
    ]);
    const term = readTextParam(firstParam(searchParams.fromTerm), 40);
    if (keyword) filters.set("keyword", keyword);
    if (status) filters.set("status", status);
    if (term) filters.set("term", term);
    return {
      type: "courses",
      href: filters.size ? `/teacher/courses?${filters}` : "/teacher/courses",
      label: "返回我的课程",
    };
  }
  if (from === "gradebook-detail") {
    const courseId = safeCuid(firstParam(searchParams.fromCourseId));
    const gradebookId = safeCuid(firstParam(searchParams.fromGradebookId));
    if (!courseId || !gradebookId) {
      return {
        type: "courses",
        href: "/teacher/courses",
        label: "返回课程列表",
      };
    }
    const classroomId = safeCuid(firstParam(searchParams.fromClassroomId));
    const baseHref = `/teacher/courses/${encodeURIComponent(courseId)}/gradebook/${encodeURIComponent(gradebookId)}`;
    return {
      type: "gradebook-detail",
      href: classroomId
        ? `${baseHref}?classroomId=${encodeURIComponent(classroomId)}`
        : baseHref,
      label: "返回形成性评价数据",
    };
  }
  if (from === "course") {
    const courseId = safeCuid(firstParam(searchParams.fromCourseId));
    if (!courseId) {
      return {
        type: "course",
        href: "/teacher/courses",
        label: "返回课程列表",
      };
    }
    const classroomId = safeCuid(firstParam(searchParams.fromClassroomId));
    return {
      type: "course",
      href: classroomId
        ? `/teacher/courses/${encodeURIComponent(courseId)}?classroomId=${encodeURIComponent(classroomId)}`
        : `/teacher/courses/${encodeURIComponent(courseId)}`,
      label: "返回课程详情",
    };
  }
  if (from === "course-subpage") {
    const courseId = safeCuid(firstParam(searchParams.fromCourseId));
    const subpage = firstParam(searchParams.fromSubpage);
    if (!courseId || !isCourseSubpageKey(subpage)) {
      return {
        type: "courses",
        href: "/teacher/courses",
        label: "返回课程列表",
      };
    }
    const classroomId = safeCuid(firstParam(searchParams.fromClassroomId));
    const baseHref = `/teacher/courses/${encodeURIComponent(courseId)}/${subpage}`;
    return {
      type: "course-subpage",
      href: classroomId
        ? `${baseHref}?classroomId=${encodeURIComponent(classroomId)}`
        : baseHref,
      label: COURSE_SUBPAGE_LABELS[subpage],
    };
  }
  if (from === "classroom") {
    const classroomId = safeCuid(firstParam(searchParams.fromClassroomId));
    if (!classroomId) {
      return {
        type: "classrooms",
        href: "/teacher/classrooms",
        label: "返回班级管理",
      };
    }
    return {
      type: "classroom",
      href: `/teacher/classrooms/${encodeURIComponent(classroomId)}`,
      label: "返回班级详情",
    };
  }
  if (from === "classrooms") {
    return {
      type: "classrooms",
      href: "/teacher/classrooms",
      label: "返回班级管理",
    };
  }
  return null;
}
