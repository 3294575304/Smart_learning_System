import type { Plan } from "./schemas";
import { isSingleGoal } from "./calculation.mjs";

type Course = Plan["courses"][number];
type Point = Plan["points"][number];

function inferGoal(point: Point, course: Course) {
  if (course.goals.length === 1) return course.goals[0];
  // 目标序号不是观测点编号。只采信目标说明中明确标注的编号。
  const matches = course.goals.filter((goal) =>
    Array.from(
      goal.name
        .normalize("NFKC")
        .matchAll(
          /(?:观测点|指标点|毕业要求)\s*(\d+)\s*[-.－—]\s*(\d+)(?!\d)/gu,
        ),
    ).some(([, req, index]) => req + "-" + index === point.id),
  );
  return matches.length === 1 ? matches[0] : undefined;
}

export function inspectMappings(plan: Plan) {
  const courses = new Map(plan.courses.map((c) => [c.name, c]));
  return plan.points.flatMap((point) =>
    point.supports.map((support) => {
      const course = courses.get(support.course);
      const valid = Boolean(
        course &&
        isSingleGoal(support.goals) &&
        course.goals.some((g) => g.id === support.goals[0].id),
      );
      const inferred =
        !support.goals.length && course ? inferGoal(point, course) : undefined;
      return { point, support, course, valid, inferred };
    }),
  );
}

// 仅填补空白。已配置或需要修正的权重必须留给用户核对。
export function syllabusGoals(course: Course, pointId: string, selectedId?: string) {
  const matches =
    course.syllabusTargets?.filter((t) =>
      t.points.includes(pointId) && (selectedId === undefined || t.id === selectedId)
    ) ?? [];
  if (matches.length !== 1) return [];
  const [target] = matches;
  const exact = course.goals.find((g) => g.id === target.id);
  const short = course.goals.find(
    (g) => g.id === target.id.replace(/^OBJ-/, ""),
  );
  const sameName = course.goals.filter(
    (g) => g.name === target.name && g.name.length > 5,
  );
  const match =
    exact ?? short ?? (sameName.length === 1 ? sameName[0] : undefined);
  return match ? [{ id: match.id, weight: 1 }] : [];
}

// Older drafts can have a saved syllabus but no report or goal list yet.
export function seedSyllabusGoals(course: Course) {
  if (
    !course.sourceCourseId &&
    !course.goals.length &&
    course.syllabusTargets?.length
  ) {
    course.goals = course.syllabusTargets.map(({ id, name }) => ({ id, name }));
  }
}

export function fillCertainMappings(plan: Plan) {
  for (const course of plan.courses) seedSyllabusGoals(course);
  const usingTables = plan.courses.some((c) => c.syllabusTargets !== undefined);
  for (const { point, support, inferred, course } of inspectMappings(plan)) {
    if (support.goals.length || !course?.goals.length) continue;
    if (usingTables) {
      support.goals = syllabusGoals(course, point.id);
      continue;
    }
    delete support.equalObjFallback;
    if (inferred) {
      support.goals = [{ id: inferred.id, weight: 1 }];
    }
  }
}
