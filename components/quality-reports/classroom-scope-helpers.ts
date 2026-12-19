export type ClassroomGradebookState = "PUBLISHED" | "DRAFT" | "NONE";

export interface MinimalClassroom {
  id: string;
  name: string;
}

export interface MinimalGradebook {
  id: string;
  classroom: { id: string; name: string };
  currentPublication: {
    id: string;
    versionNumber: number;
    publishedAt?: string | null;
  } | null;
}

export interface MinimalSurvey {
  id: string;
  title: string;
  classroomId: string;
}

export interface MinimalReport {
  id: string;
  versionNumber: number;
  classroomVersionNumber?: number;
  status: "QUEUED" | "PROCESSING" | "SUCCEEDED" | "FAILED";
  reviewStatus: "PENDING_REVIEW" | "APPROVED";
  classroom: { id: string | null; name: string } | null;
  createdAt: string;
}

export interface ClassroomReportOverview {
  classroomId: string;
  classroomName: string;
  gradebookState: ClassroomGradebookState;
  gradebookId: string | null;
  publishedVersion: number | null;
  publishedAt: string | null;
  surveyCount: number;
  latestReport: MinimalReport | null;
}

/**
 * 汇总每个教学班的形成性评价数据状态、结课问卷数与最新报告，供分班切换栏与全部班级总览表共用。
 */
export function buildClassroomReportOverviews(
  classrooms: MinimalClassroom[],
  gradebooks: MinimalGradebook[],
  surveys: MinimalSurvey[],
  reports: MinimalReport[],
): ClassroomReportOverview[] {
  const allClassrooms = Array.from(
    new Map(
      [...classrooms, ...gradebooks.map((item) => item.classroom)].map(
        (item) => [item.id, item],
      ),
    ).values(),
  );

  return allClassrooms.map((classroom) => {
    const classGradebooks = gradebooks.filter(
      (item) => item.classroom.id === classroom.id,
    );
    const published = classGradebooks.find((item) => item.currentPublication);
    const draft = classGradebooks[0];

    const gradebookState: ClassroomGradebookState = published
      ? "PUBLISHED"
      : draft
        ? "DRAFT"
        : "NONE";

    const surveyCount = surveys.filter(
      (item) => item.classroomId === classroom.id,
    ).length;

    const latestReport =
      reports
        .filter((item) => item.classroom?.id === classroom.id)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;

    return {
      classroomId: classroom.id,
      classroomName: classroom.name,
      gradebookState,
      gradebookId: published?.id ?? draft?.id ?? null,
      publishedVersion: published?.currentPublication?.versionNumber ?? null,
      publishedAt: published?.currentPublication?.publishedAt ?? null,
      surveyCount,
      latestReport,
    };
  });
}

/**
 * 确定页面初始激活的分班上下文：
 * - 若 URL 指定了 classroomId，严格锁定该班（绝不偷偷落到别的班）；
 * - 若 URL 指定了 initialGradebookId，锁定该形成性评价数据所属班；
 * - 若课程仅有 1 个教学班，直接进入该班；
 * - 否则进入「ALL（全部教学班总览）」，由教师明确选择班级。
 */
export function resolveInitialActiveClassroom(
  classroomId: string | undefined,
  initialGradebookId: string | undefined,
  overviews: ClassroomReportOverview[],
): string {
  if (
    classroomId &&
    overviews.some((item) => item.classroomId === classroomId)
  ) {
    return classroomId;
  }
  if (initialGradebookId) {
    const matched = overviews.find(
      (item) => item.gradebookId === initialGradebookId,
    );
    if (matched) return matched.classroomId;
  }
  if (overviews.length === 1) {
    return overviews[0].classroomId;
  }
  return "ALL";
}

/**
 * 严格按指定班级解析已发布形成性评价数据；若该班无已发布形成性评价数据返回空字符串，杜绝跨班混选。
 */
export function resolveClassroomPublishedGradebookId(
  activeClassroomId: string,
  gradebooks: MinimalGradebook[],
): string {
  if (!activeClassroomId || activeClassroomId === "ALL") return "";
  const matched = gradebooks.find(
    (item) =>
      item.classroom.id === activeClassroomId &&
      Boolean(item.currentPublication),
  );
  return matched?.id ?? "";
}

/**
 * 按指定班级解析可用形成性评价数据（优先已发布版本，若尚未发布则返回当前草稿形成性评价数据）。
 */
export function resolveClassroomActiveGradebookId(
  activeClassroomId: string,
  gradebooks: MinimalGradebook[],
): string {
  if (!activeClassroomId || activeClassroomId === "ALL") return "";
  const published = gradebooks.find(
    (item) =>
      item.classroom.id === activeClassroomId &&
      Boolean(item.currentPublication),
  );
  if (published) return published.id;
  return (
    gradebooks.find((item) => item.classroom.id === activeClassroomId)?.id ?? ""
  );
}
