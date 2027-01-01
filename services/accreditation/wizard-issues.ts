import { isSingleGoal } from "./calculation.mjs";
import { requiredCourses } from "./course-scope";
import type { BatchReportItem } from "./report-aliases";
import type { Cycle, Plan } from "./schemas";
import type { Report } from "./calculation.mjs";

export type WizardIssue = {
  step: 1 | 2 | 3 | 4 | 5;
  message: string;
  course?: string;
  pointId?: string;
  relatedPoints?: string[];
  requirement?: number;
  goalId?: string;
  rowId?: string;
  file?: string;
  field?: "upload" | "weight" | "mapping" | "score" | "source" | "name";
};

export function issueLabel(issue: WizardIssue, plan: Plan) {
  const n = issue.requirement ?? Number(issue.pointId?.split("-")[0]);
  return (
    [
      n && "毕业要求 " + n + " " + (plan.requirements[n - 1] ?? ""),
      issue.pointId && "指标点 " + issue.pointId,
      issue.course,
      issue.goalId,
      issue.file,
    ]
      .filter(Boolean)
      .join(" · ") || "第 " + issue.step + " 步"
  );
}

// Older API responses only carry text. Resolve unambiguous names and IDs in
// the active plan; never guess a row from a partial name or a number alone.
export function messageProblems(
  message: string,
  step: WizardIssue["step"],
  plan: Plan,
): WizardIssue[] {
  if (!message) return [];
  const points: string[] = message.match(/(?<![\d-])\d+-\d+(?![\d-])/g) ?? [];
  const named = plan.courses
    .map((c) => c.name)
    .filter((n) => message.includes(n));
  const courses = named.filter(
    (n) => !named.some((other) => other !== n && other.includes(n)),
  );
  const locations: WizardIssue[] = [];
  for (const point of plan.points.filter((p) => points.includes(p.id))) {
    const relevant = courses.filter((n) =>
      point.supports.some((s) => s.course === n),
    );
    const dest = step === 2 || step === 3 ? step : 4;
    for (const course of relevant.length ? relevant : [undefined]) {
      locations.push({ step: dest, pointId: point.id, course, message });
    }
  }
  for (const course of courses.filter(
    (n) => !locations.some((l) => l.course === n),
  )) {
    locations.push({ step: step === 5 ? 3 : step, course, message });
  }
  return locations.length
    ? locations
    : [{ step, message, field: step <= 3 ? "upload" : undefined }];
}

export function reportProblems(
  rows: BatchReportItem[],
  plan: Plan,
  cycle: Cycle,
  locked: boolean,
) {
  const issues: WizardIssue[] = [];
  const counts = new Map<string, number>();
  for (const item of rows)
    counts.set(item.matchedCourse, (counts.get(item.matchedCourse) ?? 0) + 1);
  for (const item of rows) {
    const name = item.matchedCourse;
    const course = plan.courses.find((c) => c.name === name);
    function add(message: string, goalId?: string) {
      const points = goalId
        ? plan.points.filter((pt) =>
            pt.supports.some(
              (s) => s.course === name && s.goals.some((g) => g.id === goalId),
            ),
          )
        : [];
      const target = {
        step: 3 as const,
        course: name || item.detectedCourseName,
        file: item.fileName,
        rowId: item.localId,
        goalId,
        message,
        field: goalId ? ("score" as const) : ("name" as const),
      };
      issues.push({
        ...target,
        pointId: points[0]?.id,
        relatedPoints: points.map((point) => point.id),
      });
    }
    if (!course) add("未匹配到方案课程，请指定课程或移除记录。");
    else if (item.mergeIssue)
      add(item.detectedCourseName + " · " + item.mergeIssue);
    else if ((counts.get(name) ?? 0) > 1)
      add("同一课程存在多份结果，请核对后保留正确的记录。");
    if (cycle.bindings?.[name]) add("已绑定平台成绩，请保留原成绩或核对绑定。");
    const ids = new Set<string>();
    for (const obj of item.objectives) {
      if (!Number.isFinite(obj.score) || obj.score < 0 || obj.score > 1)
        add("达成度须在 0 到 1 之间。", obj.id);
      if (ids.has(obj.id)) add("目标编号重复，请核对原报告。", obj.id);
      ids.add(obj.id);
    }
    if (!course || item.mergeIssue || !course.goals.length) continue;
    const exact = (goals: { id: string }[]) =>
      goals.length === item.objectives.length &&
      goals.every((g) => ids.has(g.id));
    if (exact(course.goals)) continue;
    const targets = course.syllabusTargets ?? [];
    if (!locked && !course.sourceCourseId && exact(targets)) continue;
    const required =
      !locked && !course.sourceCourseId && targets.length
        ? targets
        : course.goals;
    for (const goal of required)
      if (!ids.has(goal.id))
        add("报告缺少该目标的成绩，请核对大纲和原报告。", goal.id);
    for (const id of ids)
      if (!required.some((t) => t.id === id))
        add("报告目标与当前课程不一致，请核对编号。", id);
  }
  return uniqueIssues(issues);
}

// 同一条原始记录可能支撑多个指标点。保留所有关联位置，只列一个可操作的问题。
export function uniqueIssues(issues: WizardIssue[]) {
  const unique = new Map<string, WizardIssue>();
  for (const item of issues) {
    const key = JSON.stringify([
      item.step,
      item.field,
      item.rowId,
      item.course,
      item.goalId,
      item.pointId,
      item.requirement,
      item.file,
      item.message,
    ]);
    if (!unique.has(key)) unique.set(key, item);
  }
  return [...unique.values()];
}

export function evaluationProblems(
  plan: Plan,
  report: Report,
  cycle?: Cycle,
  pending: ReadonlySet<string> = new Set(),
  sources: string[] = [],
): WizardIssue[] {
  const issues: WizardIssue[] = [];
  const courses = new Map(plan.courses.map((c) => [c.name, c]));
  const required = new Set(requiredCourses(plan));
  const sourceErrors = new Set<string>();
  for (const message of new Set(sources)) {
    const name = message.split("：")[0];
    const course = courses.has(name) ? name : undefined;
    if (course) sourceErrors.add(course);
    issues.push({
      step: 3,
      field: "source",
      course,
      message: course ? message.slice(name.length + 1) : message,
    });
  }
  for (const req of report.requirements) {
    if (!req.points.length)
      issues.push({
        step: 1,
        requirement: req.id,
        field: "upload",
        message: "没有指标点，请核对培养方案。",
      });
  }

  const badScores = new Map<string, WizardIssue>();
  function addScore(course: string, goalId?: string, pointId?: string) {
    if (pending.has(course) || sourceErrors.has(course)) return;
    const bound = !!cycle?.bindings?.[course];
    const key = JSON.stringify([course, bound ? null : goalId]);
    let issue = badScores.get(key);
    if (!issue) {
      issue = {
        step: 3,
        field: bound ? "source" : "score",
        course,
        pointId,
        goalId: bound ? undefined : goalId,
        relatedPoints: [],
        message: bound
          ? "平台成绩不完整，请核对成绩来源。"
          : goalId
            ? "达成度缺失或超出 0 到 1 的范围。"
            : "缺少课程目标和成绩。",
      };
      badScores.set(key, issue);
    }
    if (pointId) issue.relatedPoints?.push(pointId);
  }
  for (const pt of report.points) {
    const point = plan.points.find((p) => p.id === pt.id);
    if (!point || !point.supports.length) {
      issues.push({
        step: 1,
        pointId: pt.id,
        field: "upload",
        message: "没有支撑课程，请核对培养方案。",
      });
      continue;
    }
    // 合计和支撑等级都由同一组权重控件处理，一个指标点只计一次。
    const unconfirmed = point.supports.find((s) => s.level === "待核对");
    const sumError = Math.abs(pt.sum - 1) > 1e-6;
    if (sumError || unconfirmed) {
      issues.push({
        step: 4,
        pointId: pt.id,
        field: "weight",
        course: (unconfirmed ?? point.supports.find((s) => s.weight === 0))
          ?.course,
        message:
          [
            sumError &&
              "权重合计 " + Number((pt.sum * 100).toFixed(2)) + "%，应为 100%",
            unconfirmed && "支撑等级待确认",
          ]
            .filter(Boolean)
            .join("，") + "。",
      });
    }
    for (const detail of pt.details) {
      const support = point.supports.find((s) => s.course === detail.course);
      const course = courses.get(detail.course);
      if (!support || !course) continue;
      const submitted = cycle
        ? !!cycle.submitted[detail.course]
        : !detail.errors.includes("教师尚未提交");
      const goal = support.goals[0]?.id;
      // 尚未建立目标时无法在第四步选 OBJ。由报送入口负责，避免衍生出一批不可操作的映射问题。
      if (!course.goals.length) {
        if (submitted) addScore(course.name, undefined, pt.id);
        continue;
      }
      if (
        !isSingleGoal(support.goals) ||
        !course.goals.some((g) => g.id === goal)
      ) {
        // 旧版多目标快照沿用原公式，已出分的支撑关系无需改成单目标。
        if (detail.value == null)
          issues.push({
            step: 4,
            pointId: pt.id,
            course: course.name,
            field: "mapping",
            message:
              support.goals.length > 1
                ? "多个 OBJ 待核对，请选择一个。"
                : "请选择对应的课程目标。",
          });
      } else if (submitted && detail.errors.includes("课程目标达成度缺失")) {
        addScore(course.name, goal, pt.id);
      }
    }
  }
  // 报告完整性还检查未映射到指标点的课程目标。零分是有效成绩。
  if (cycle)
    for (const name of required) {
      if (!cycle.submitted[name]) continue;
      for (const g of courses.get(name)?.goals ?? []) {
        const v = cycle.scores[name]?.[g.id];
        if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 1)
          addScore(name, g.id);
      }
    }
  return [...issues, ...badScores.values()];
}

export const issueCategories = {
  weight: "权重异常",
  mapping: "OBJ 映射",
  score: "成绩异常",
  source: "成绩来源",
  name: "课程匹配",
  upload: "材料问题",
  other: "其他",
};
export function issueHits(issues: WizardIssue[], plan: Plan, query: string) {
  const q = query.trim().normalize("NFKC").toLowerCase();
  if (!q) return issues;
  const pointId = /^(?:指标点\s*)?(\d+-\d+)$/u.exec(q)?.[1];
  return issues.filter((issue) => {
    if (pointId)
      return (
        issue.pointId === pointId || issue.relatedPoints?.includes(pointId)
      );
    const related = (issue.relatedPoints ?? []).map((id) => {
      const n = Number(id.split("-")[0]);
      return (
        "毕业要求 " +
        n +
        " " +
        (plan.requirements[n - 1] ?? "") +
        " 指标点 " +
        id
      );
    });
    const supportNames =
      issue.field === "weight" && !issue.course
        ? plan.points
            .find((p) => p.id === issue.pointId)
            ?.supports.map((s) => s.course)
        : [];
    return [
      issueLabel(issue, plan),
      issue.message,
      issueCategories[issue.field ?? "other"],
      ...related,
      ...(supportNames ?? []),
    ]
      .join(" ")
      .normalize("NFKC")
      .toLowerCase()
      .includes(q);
  });
}
