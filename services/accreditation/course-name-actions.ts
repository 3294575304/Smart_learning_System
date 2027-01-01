import {
  applyCourseNameDecisions,
  findCourseNameCandidates,
  type CourseNameCandidate,
} from "./course-name-review";
import { AccreditationError } from "./errors";
import { syllabusGoals } from "./goal-matching";
import type { Cycle, Plan } from "./schemas";

type Course = Plan["courses"][number];
export type NameReviewRecord = CourseNameCandidate & {
  action: "merge" | "keep";
  removed?: {
    index: number;
    course: Course;
    uploadedAt?: string;
    mapped: (string | null)[];
  };
};
export type NameReviewInput = {
  from: string;
  to: string;
  decision: "merge" | "keep" | "undo";
};

function samePair(
  a: { from: string; to: string },
  b: { from: string; to: string },
) {
  return (
    (a.from === b.from && a.to === b.to) || (a.from === b.to && a.to === b.from)
  );
}

export function pendingCourseNames(plan: Plan, cycle: Cycle) {
  const reviewed = cycle.courseNameReviews ?? [];
  return findCourseNameCandidates(plan).filter(
    (pair) => !reviewed.some((r) => samePair(r, pair)),
  );
}

function assertNoResults(cycle: Cycle, names: string[]) {
  if (
    names.some(
      (n) =>
        cycle.submitted[n] ||
        Object.keys(cycle.scores[n] ?? {}).length ||
        cycle.authors?.[n] ||
        cycle.reviews?.[n] ||
        cycle.bindings?.[n],
    ) ||
    [
      cycle.tasks,
      cycle.collaborations,
      cycle.retainedResults,
      cycle.cohort,
      cycle.exceptions,
    ].some((rows) => rows?.some((item) => names.includes(item.course)))
  ) {
    throw new AccreditationError(
      "课程已有成绩、审核、任务或绑定记录，不能直接合并或撤销。",
      409,
    );
  }
}

/** Apply against the authoritative batch plan. Never accept replacement points or grades from the browser. */
export function reviewCourseName(
  plan: Plan,
  cycle: Cycle,
  input: NameReviewInput,
) {
  const { from, to, decision } = input;
  const records = cycle.courseNameReviews ?? [];
  const previous = records.find((r) => samePair(r, input));
  if (decision === "undo") {
    if (!previous || previous.from !== from || previous.to !== to)
      throw new AccreditationError(
        "未找到对应的课程确认记录，请刷新后重试。",
        409,
      );
    if (previous.action === "merge") {
      const removed = previous.removed;
      const target = plan.courses.find((c) => c.name === to);
      assertNoResults(cycle, [from, to]);
      if (
        !removed ||
        !target ||
        plan.courses.some((c) => c.name === from) ||
        target.syllabusUploadedAt !== removed.uploadedAt
      )
        throw new AccreditationError(
          "合并后课程或大纲已有变化，不能直接撤销。",
          409,
        );
      const supports = previous.fromRefs.map((ref, i) => {
        const row = plan.points
          .find((p) => p.id === ref.pointId)
          ?.supports.find((s) => s.course === to);
        const mapped = removed.mapped[i];
        if (
          !row ||
          row.weight !== ref.weight ||
          row.goals.length !== (mapped ? 1 : 0) ||
          (mapped && row.goals[0]?.id !== mapped)
        )
          throw new AccreditationError(
            "合并后支撑关系已有变化，不能直接撤销。",
            409,
          );
        return row;
      });
      plan.courses.splice(removed.index, 0, removed.course);
      for (const support of supports) {
        support.course = from;
        support.goals = [];
      }
    }
    cycle.courseNameReviews = records.filter((r) => r !== previous);
    return previous.action;
  }
  if (previous)
    throw new AccreditationError("这组课程已确认，请刷新后重试。", 409);
  const candidate = findCourseNameCandidates(plan).find((r) =>
    samePair(r, input),
  );
  if (!candidate)
    throw new AccreditationError("未找到匹配的疑似重复课程，请重新核对。");
  const index = plan.courses.findIndex((c) => c.name === from);
  const record: NameReviewRecord = {
    from,
    to,
    action: decision,
    fromRefs: candidate.from === from ? candidate.fromRefs : candidate.toRefs,
    toRefs: candidate.to === to ? candidate.toRefs : candidate.fromRefs,
  };
  if (decision === "merge") {
    assertNoResults(cycle, [from, to]);
    if (records.some((r) => r.action === "merge" && r.to === from))
      throw new AccreditationError(
        "此课程已接收其他课名，需先撤销前一次合并。",
        409,
      );
    let updated: Plan;
    try {
      updated = applyCourseNameDecisions(plan, [
        { from, to, action: decision },
      ]);
    } catch (error) {
      throw new AccreditationError(
        error instanceof Error ? error.message : "无法合并这两门课程。",
      );
    }
    const target = updated.courses.find((c) => c.name === to);
    if (!target) throw new AccreditationError("未找到保留的课程。");
    const mapped = record.fromRefs.map((ref) => {
      const support = updated.points
        .find((p) => p.id === ref.pointId)
        ?.supports.find((s) => s.course === to);
      if (!support) throw new AccreditationError("合并后支撑关系不完整。");
      support.goals = syllabusGoals(target, ref.pointId);
      return support.goals[0]?.id ?? null;
    });
    record.removed = {
      index,
      course: plan.courses[index],
      uploadedAt: target.syllabusUploadedAt,
      mapped,
    };
    plan.courses = updated.courses;
    plan.points = updated.points;
  }
  cycle.courseNameReviews = [...records, record];
  return decision;
}
