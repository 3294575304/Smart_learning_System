import type { CorrectionResponse, Cycle, Plan, ReturnIssue } from "./schemas";

// Indices are local to the immutable issue list of a single submitted version.
export function correctionRows(cycle: Cycle) {
  const review = cycle.attainment;
  if (cycle.phase !== "已退回" || !review?.returnIssues) return [];
  return review.returnIssues.map((issue, index) => {
    const response = review.corrections?.find((r) => r.index === index);
    const saved =
      issue.step === 3 &&
      issue.course &&
      review.correctedCourses?.includes(issue.course);
    return {
      issue,
      index,
      response,
      status: response?.status ?? (saved ? "已保存" : "待处理"),
    };
  });
}

export function correctionStats(cycle: Cycle) {
  const rows = correctionRows(cycle);
  const pending = rows.filter((r) => r.status === "待处理");
  return {
    total: rows.length,
    done: rows.length - pending.length,
    next: pending[0],
  };
}

export function setCorrection(
  cycle: Cycle,
  index: number,
  by: string,
  reason?: string,
) {
  const review = cycle.attainment;
  if (cycle.phase !== "已退回" || !review?.returnIssues?.[index]) return;
  const entry: CorrectionResponse = {
    index,
    by,
    at: new Date().toISOString(),
    status: reason ? "已说明" : "已保存",
    reason,
  };
  review.corrections = [
    ...(review.corrections ?? []).filter((r) => r.index !== index),
    entry,
  ];
}

export function correctionTargetValid(plan: Plan, issue: ReturnIssue) {
  if (issue.course && !plan.courses.some((c) => c.name === issue.course))
    return false;
  const point = issue.pointId
    ? plan.points.find((p) => p.id === issue.pointId)
    : undefined;
  if (
    issue.pointId &&
    (!point ||
      (issue.course && !point.supports.some((s) => s.course === issue.course)))
  )
    return false;
  if (issue.step === 4) return !!point;
  if (issue.step === 2 || issue.step === 3) return !!issue.course;
  return false;
}

export const correctionKeys = [
  "issue",
  "reviewVersion",
  "course",
  "pointId",
  "review",
] as const;

// Compare only the material cited in the opinion, including an explicit
// re-upload of that course. A neighbouring course edit cannot resolve it.
export function correctionEvidence(
  plan: Plan,
  cycle: Cycle,
  issue: ReturnIssue,
) {
  const course = issue.course;
  if (issue.step === 2 && course) {
    const c = plan.courses.find((c) => c.name === course);
    return JSON.stringify([
      c?.syllabusUploadedAt,
      c?.syllabusName,
      c?.syllabusTargets,
    ]);
  }
  if (issue.step === 3 && course)
    return JSON.stringify([
      cycle.submitted[course],
      cycle.scores[course],
      cycle.bindings?.[course],
    ]);
  if (issue.step === 4) {
    const supports = plan.points.find((p) => p.id === issue.pointId)?.supports;
    return JSON.stringify(
      course ? supports?.find((s) => s.course === course) : supports,
    );
  }
}
export function correctionLink(
  cycle: Cycle,
  index = correctionStats(cycle).next?.index,
) {
  const review = cycle.attainment;
  const issue = index === undefined ? undefined : review?.returnIssues?.[index];
  if (cycle.phase !== "已退回" || !review) return { step: "5" };
  const pointId =
    issue?.pointId ??
    (!review.returnIssues?.length ? review.returnPoint : undefined);
  return {
    step: String(issue?.step ?? (pointId ? 4 : 5)),
    reviewVersion: String(review.version),
    issue: issue ? String(index) : undefined,
    review: pointId ? "point" : "corrections",
    pointId,
    course: issue?.course,
  };
}

// Reject links belonging to a previous submission. Older links identify the
// issue by its location only, so ambiguity must lead to the list.
export function readCorrectionTarget(
  cycle: Cycle,
  query: Pick<URLSearchParams, "get">,
) {
  const version = query.get("reviewVersion"),
    id = query.get("issue");
  const course = query.get("course"),
    pointId = query.get("pointId");
  const legacy = query.get("review") === "point";
  if (version === null && id === null && !legacy && !course && !pointId)
    return undefined;
  const review = cycle.attainment;
  if (
    cycle.phase !== "已退回" ||
    !review ||
    (version !== null && version !== String(review.version))
  )
    return "stale" as const;
  const rows = correctionRows(cycle);
  if (
    !rows.length &&
    legacy &&
    review.returnPoint &&
    (!pointId || pointId === review.returnPoint)
  )
    return {
      step: 4 as const,
      pointId: review.returnPoint,
      reason: cycle.reportReturnReason || "退回补正",
    };
  if (!course && !pointId && id === null && !legacy) return undefined;
  const step = Number(query.get("step"));
  const matching = rows.filter(
    ({ issue, index }) =>
      (id === null || String(index) === id) &&
      (!step || issue.step === step) &&
      (!course || issue.course === course) &&
      (!pointId || issue.pointId === pointId) &&
      (!legacy ||
        !!pointId ||
        !!course ||
        issue.pointId === review.returnPoint),
  );
  return matching.length === 1 ? matching[0].issue : ("stale" as const);
}
