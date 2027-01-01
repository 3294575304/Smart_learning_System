import { normalizeCourseName } from "./helpers";
import type { Plan } from "./schemas";

type ReviewPlan = Pick<Plan, "courses" | "points"> & {
  extractedCourseScores?: ReadonlyArray<{ courseName: string }>;
};
type Course = Plan["courses"][number];
export type CourseNameRef = {
  pointId: string;
  weight: number;
  originalWeight?: number;
  page?: number;
};
export type CourseNameCandidate = {
  from: string;
  to: string;
  fromRefs: CourseNameRef[];
  toRefs: CourseNameRef[];
  conflict?: string;
};
export type CourseNameDecision = {
  from: string;
  to: string;
  action: "merge" | "keep";
};

// Course sections, phases and language variants are meaningful, even when just
// one character differs. Formatting is normalized only for comparison.
function variant(name: string) {
  return [
    name.match(/[^\p{Script=Han}]+/gu)?.join("|") ?? "",
    name
      .match(
        /[零一二三四五六七八九十甲乙丙丁]+|[初中高][级阶]|[上下中][册篇部卷段]?$/gu,
      )
      ?.join("|") ?? "",
    name.match(/^大学.语/u)?.[0] ?? "",
  ].join("/");
}

// Compare Unicode code points in linear time, stopping at the second edit.
function near(a: string[], b: string[]) {
  if (a.length > b.length) return near(b, a);
  if (a.length < 3 || b.length - a.length > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (i === b.length) return true;
  if (b.length < 4) return false;
  const shift = b.length - a.length;
  for (let j = i + 1; j < b.length; j++)
    if (b[j] !== a[j - shift]) return false;
  return true;
}

function protectedSource(c: Course) {
  return !!(
    c.teacherId ||
    c.sourceCourseId ||
    c.teacher.trim() ||
    c.syllabusName ||
    c.syllabusTargets?.length ||
    c.syllabusUploadedAt ||
    c.syllabusSummary ||
    c.goals.length
  );
}

export function findCourseNameCandidates(
  plan: ReviewPlan,
): CourseNameCandidate[] {
  const refs = new Map<string, CourseNameRef[]>();
  const linked = new Set(plan.extractedCourseScores?.map((c) => c.courseName));
  for (const p of plan.points) {
    for (const s of p.supports) {
      const list = refs.get(s.course) ?? [];
      list.push({
        pointId: p.id,
        weight: s.weight,
        originalWeight: s.originalWeight,
        page: s.page ?? p.page,
      });
      refs.set(s.course, list);
      if (s.goals.length) linked.add(s.course);
    }
  }
  const names = new Set(plan.courses.map((c) => normalizeCourseName(c.name)));
  const courses = plan.courses.map((c) => {
    const key = normalizeCourseName(c.name);
    const stem = key.replace(
      /(?:课程设计|课程实验|项目实践|课程实践|课设)$/u,
      "",
    );
    return {
      name: c.name,
      chars: Array.from(key),
      variant: variant(key),
      refs: refs.get(c.name) ?? [],
      protected: protectedSource(c) || linked.has(c.name),
      // "操作系统" in the same catalog supports "操作系统课程设计" as a spelling.
      stemKnown: stem !== key && names.has(stem),
    };
  });
  // Prefer preserving attached evidence, then a known base course, then the
  // most frequent spelling. A tie only affects the proposed direction.
  courses.sort(
    (a, b) =>
      Number(b.protected) - Number(a.protected) ||
      Number(b.stemKnown) - Number(a.stemKnown) ||
      b.refs.length - a.refs.length ||
      a.chars.length - b.chars.length,
  );
  const candidates: CourseNameCandidate[] = [];
  for (const [i, to] of courses.entries()) {
    for (let j = i + 1; j < courses.length; j++) {
      const from = courses[j];
      if (
        from.name === to.name ||
        from.variant !== to.variant ||
        !near(from.chars, to.chars)
      )
        continue;
      const same = from.refs.find((r) =>
        to.refs.some((t) => r.pointId === t.pointId),
      );
      const conflict = same
        ? "指标点 " + same.pointId + " 同时包含两门课程，不能合并或相加权重。"
        : from.protected
          ? "两门课程均有关联资料，请先核对原文及课程数据。"
          : undefined;
      candidates.push({
        from: from.name,
        to: to.name,
        fromRefs: from.refs,
        toRefs: to.refs,
        conflict,
      });
    }
  }
  return candidates;
}

function pair(a: string, b: string) {
  return JSON.stringify(a < b ? [a, b] : [b, a]);
}

// Only explicitly confirmed spellings are redirected. Never group by point,
// recompute weights, or fold together the two courses' goals/grades.
export function applyCourseNameDecisions<T extends ReviewPlan>(
  plan: T,
  decisions: readonly CourseNameDecision[],
): T {
  const courses = new Map(plan.courses.map((c) => [c.name, c]));
  if (courses.size !== plan.courses.length)
    throw new Error("课程名称已重复，请先核对培养方案。");
  const candidates = new Map(
    findCourseNameCandidates(plan).map((c) => [pair(c.from, c.to), c]),
  );
  const seen = new Set<string>();
  const redirect = new Map<string, string>();
  for (const { from, to, action } of decisions) {
    const key = pair(from, to);
    const candidate = candidates.get(key);
    const source = courses.get(from);
    const target = courses.get(to);
    if (!source || !target || !candidate || !["keep", "merge"].includes(action))
      throw new Error("课程名称或确认选项无效，请重新核对。");
    if (seen.has(key)) throw new Error("请勿重复确认同一组课程。");
    seen.add(key);
    if (action === "keep") continue;
    if (candidate.conflict) throw new Error(candidate.conflict);
    if (redirect.has(from)) throw new Error("同一课程不能合并至多个名称。");
    if (
      protectedSource(source) ||
      plan.extractedCourseScores?.some((c) => c.courseName === from) ||
      plan.points.some((p) =>
        p.supports.some((s) => s.course === from && s.goals.length),
      ) ||
      (source.category && source.category !== target.category)
    )
      throw new Error(
        "“" +
          from +
          "”已有教师、大纲、关联课程、目标、成绩或分类信息，不可移除。",
      );
    redirect.set(from, to);
  }
  for (const to of redirect.values())
    if (redirect.has(to))
      throw new Error("不支持链式合并，请直接选择最终标准名。");
  const resolve = (name: string) => redirect.get(name) ?? name;
  for (const d of decisions)
    if (d.action === "keep" && resolve(d.from) === resolve(d.to))
      throw new Error("保留两门的选择与其他合并操作冲突。");
  const result = structuredClone(plan);
  if (!redirect.size) return result;
  result.courses = result.courses.filter((c) => !redirect.has(c.name));
  for (const p of result.points) {
    const used = new Set<string>();
    for (const s of p.supports) {
      const name = resolve(s.course);
      if (used.has(name))
        throw new Error(
          "合并后指标点 " + p.id + " 出现重复支撑课程，请保留两门并核对原文。",
        );
      used.add(name);
      s.course = name;
    }
  }
  return result;
}
