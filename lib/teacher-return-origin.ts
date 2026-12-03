const SAFE_CUID_PATTERN = /^c[a-z0-9]{8,40}$/i;

export type TeacherReturnOriginInput =
  | { type: "workbench"; courseId?: string | null }
  | { type: "courses" }
  | { type: "course"; courseId: string; classroomId?: string | null }
  | { type: "classroom"; classroomId: string }
  | { type: "classrooms" };

export interface ResolvedTeacherReturnOrigin {
  type: "workbench" | "courses" | "course" | "classroom" | "classrooms";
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
  if (origin.type === "workbench") {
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
    return {
      type: "courses",
      href: "/teacher/courses",
      label: "返回我的课程",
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
