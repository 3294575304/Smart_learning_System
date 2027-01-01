import type { Cycle, State } from "./schemas";
import type { Report } from "./calculation.mjs";
import { courseProgress, publicationChecks } from "./helpers";
import { archivePaused, submissionIssues } from "./attainment-review";
import { inspectMappings } from "./goal-matching";

export type ApprovalEntry = {
  id: string;
  actorId: string;
  version?: number | null;
  role?: string | null;
  createdAt: Date;
  label: string;
  reason: string;
  courses: string[] | null;
  issues?: NonNullable<Cycle["attainment"]>["returnIssues"] | null;
};

export function preparation(
  state: State,
  cycle: Cycle,
  missingMappings: number,
) {
  const { received, complete } = courseProgress(state, cycle);
  const syllabus = state.courses.filter(
    (c) => c.syllabusTargets?.length,
  ).length;
  const file = state.source.replace(/（认证申请书表格结构化解析）$/u, "");
  const application =
    /申请书/u.test(state.source) &&
    (!/培养方案/u.test(file) || /申请书/u.test(file)) &&
    received > 0;
  const prepared: [boolean, boolean, boolean] = [
    !!state.points.length &&
      (!!cycle.copiedFromCycleId ||
        /\.(pdf|docx?)($|[（(])/iu.test(state.source) ||
        !!syllabus ||
        received > 0 ||
        state.confirmed),
    (syllabus > 0 && syllabus === state.courses.length) ||
      (application && !missingMappings),
    complete,
  ];
  return prepared;
}

export function reviewBlock(
  course: State["courses"][number],
  cycle: Cycle,
  actor: string,
  problems: string[],
) {
  if (!cycle.submitted[course.name]) return "待报送";
  if (actor && (course.teacherId === actor || cycle.authors?.[course.name] === actor))
    return "需其他管理员复核";
  if (
    cycle.exceptions?.some(
      (e) => e.course === course.name && !cycle.checks?.[e.key]?.confirmed,
    )
  )
    return "特殊学籍待核对";
  if (problems.some((p) => p.startsWith(course.name + "：")))
    return "成绩来源待核对";
  if (
    cycle.collaborations?.some(
      (c) =>
        c.course === course.name && ["待本院确认", "待审批"].includes(c.status),
    )
  )
    return "跨院协作待确认";
  return "";
}

export function requiredCourses(state: Pick<State, "points">) {
  return [
    ...new Set(state.points.flatMap((p) => p.supports.map((s) => s.course))),
  ];
}

export function approvalFlow(
  state: State,
  cycle: Cycle,
  report: Report,
  statuses: Record<string, string>,
  problems: string[],
) {
  const checks = publicationChecks(state, cycle, report, statuses, problems);
  const required = requiredCourses(state);
  const reviewed = required.filter((n) => statuses[n] === "通过").length;
  const returned = required.filter((n) => statuses[n] === "退回");
  const historical = cycle.phase === "历史补录";
  const archived = cycle.locked && !historical;
  const published = archived || cycle.phase === "已发布";
  const submitted = cycle.phase === "院级审核";
  const review = cycle.attainment;
  const approved =
    published ||
    !!(
      state.confirmed &&
      state.approval?.status === "已通过" &&
      state.approval.submittedBy
    );
  const reviewCount = published
    ? state.requirements.length
    : submitted
      ? (review?.confirmed.length ?? 0)
      : 0;
  const reviewDone =
    published ||
    (submitted &&
      !!review?.acceptedAt &&
      reviewCount === state.requirements.length);
  const completed = historical
    ? 0
    : archived
      ? 4
      : published
        ? 3
        : reviewDone
          ? 2
          : submitted
            ? 1
            : 0;
  const issues = submissionIssues(state, cycle, report, problems, statuses);
  const canSubmit =
    !historical &&
    !submitted &&
    !published &&
    !cycle.archivedReport &&
    !issues.length;
  const reportReturned = cycle.phase === "已退回";
  const fraction = reviewed + "/" + required.length;
  const stage = historical
    ? "历史补录"
    : archived
      ? "已归档"
      : published
        ? archivePaused(cycle)
          ? "已发布 · 暂缓归档"
          : "已发布 · 待学院归档"
        : submitted
          ? reviewDone
            ? "复核完成 · 待发布"
            : review?.acceptedAt
              ? "学院复核中"
              : "已提交 · 待受理"
          : reportReturned
            ? "已退回补正"
            : review?.withdrawn
              ? "已撤回 · 待提交"
              : canSubmit
                ? "待专业提交"
                : "资料准备中";
  const dataPercent = Math.round(
    (preparation(
      state,
      cycle,
      inspectMappings(state).filter((r) => !r.valid).length,
    ).filter(Boolean).length *
      100) /
      3,
  );
  return {
    checks,
    issues,
    reviewCount,
    required,
    reviewed,
    returned,
    historical,
    approved,
    archived,
    published,
    submitted,
    reviewDone,
    completed,
    canSubmit,
    reportReturned,
    stage,
    fraction,
    dataPercent,
    percent: historical ? 0 : completed * 25,
  };
}
