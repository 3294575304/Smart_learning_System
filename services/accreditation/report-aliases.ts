import { matchCourseName, matchImportedCourseName } from "./helpers";
import type { Cycle, Plan } from "./schemas";

export type ReportSource = {
  localId: string;
  index: number;
  originalCourse: string;
  originalId: string;
};

export type BatchReportItem = {
  localId: string;
  fileName: string;
  detectedCourseName: string;
  usedAI: boolean;
  matchedCourse: string;
  summary: string;
  saved: boolean;
  objectives: { id: string; name: string; alpha: number; score: number }[];
  // Preview only. Never send this provenance as part of a grade.
  sources?: ReportSource[];
  mergeIssue?: string;
};

export function reportCourseNames(plan: Plan, cycle: Cycle) {
  const names = plan.courses.map((course) => course.name);
  const aliases = new Map<string, string>();
  for (const review of cycle.courseNameReviews ?? []) {
    if (
      review.action === "merge" &&
      names.includes(review.to) &&
      !names.includes(review.from)
    )
      aliases.set(review.from, review.to);
  }
  const originals = [...names, ...aliases.keys()];
  return {
    originals,
    aliases,
    match(raw: string, fileName = "") {
      const name = matchImportedCourseName(raw, originals, fileName).matched;
      return name ? (aliases.get(name) ?? name) : "";
    },
  };
}

/** Only an explicit name decision and a saved syllabus can disambiguate
 * repeated OBJ numbers. Never select a score by file order or by similarity. */
export function combineReviewedReports(
  rows: BatchReportItem[],
  plan: Plan,
  cycle: Cycle,
): BatchReportItem[] {
  const { aliases, originals } = reportCourseNames(plan, cycle);
  if (!aliases.size || !rows.length) return rows;
  const destinations = new Set(aliases.values());
  const groups = new Map<string, BatchReportItem[]>();
  for (const row of rows) {
    if (row.saved) continue;
    const name = aliases.get(row.matchedCourse) ?? row.matchedCourse;
    if (!destinations.has(name)) continue;
    const group = groups.get(name) ?? [];
    group.push(row);
    groups.set(name, group);
  }
  const replacements = new Map<string, BatchReportItem[]>();
  for (const [name, group] of groups) {
    const targets =
      plan.courses.find((c) => c.name === name)?.syllabusTargets ?? [];
    const first = group[0];
    const problem = (message: string) => {
      for (const row of group) {
        replacements.set(row.localId, [
          { ...row, matchedCourse: name, mergeIssue: message },
        ]);
      }
    };
    const originalName = (raw: string) =>
      matchCourseName(raw, originals).matched;
    // A report already keyed by the current course and complete current OBJ
    // set needs no renumbering (including re-imports of an exported report).
    if (
      group.length === 1 &&
      originalName(first.detectedCourseName) === name &&
      targets.length &&
      targets.length === first.objectives.length &&
      targets.every((t) => first.objectives.some((o) => o.id === t.id)) &&
      new Set(first.objectives.map((o) => o.id)).size === targets.length
    )
      continue;

    const key = (course: string, id: string) => {
      const original = originalName(course);
      if (!original || (aliases.get(original) ?? original) !== name) return;
      return JSON.stringify([original, id]);
    };
    const links = new Map<string, (typeof targets)[number]>();
    for (const target of targets) {
      if (!target.originalCourse || !target.originalId) break;
      const pair = key(target.originalCourse, target.originalId);
      if (!pair || links.has(pair)) break;
      links.set(pair, target);
    }
    if (
      !targets.length ||
      links.size !== targets.length ||
      new Set(targets.map((t) => t.id)).size !== targets.length
    ) {
      problem("请先在第二步核对并保存合并大纲的原课名和 OBJ 编号。");
      continue;
    }
    const values = new Map<
      string,
      { source: ReportSource; objective: BatchReportItem["objectives"][number] }
    >();
    let issue = "";
    for (const row of group) {
      for (const [index, obj] of row.objectives.entries()) {
        const pair = key(row.detectedCourseName, obj.id);
        const target = pair && links.get(pair);
        if (!target) {
          issue = "原课名或 OBJ 编号与已保存的大纲不一致，请核对原报告。";
          break;
        }
        if (values.has(target.id)) {
          issue = "同一原课程目标有多条成绩，请核对后移除重复报告。";
          break;
        }
        values.set(target.id, {
          source: {
            localId: row.localId,
            index,
            originalCourse: row.detectedCourseName,
            originalId: obj.id,
          },
          objective: { ...obj, id: target.id, name: target.name },
        });
      }
      if (issue) break;
    }
    if (issue || values.size !== targets.length) {
      const missing = targets
        .filter((t) => !values.has(t.id))
        .map((t) => "《" + t.originalCourse + "》" + t.originalId);
      problem(
        issue || "缺少 " + missing.join("、") + "，请一并上传合并前的报告。",
      );
      continue;
    }
    const ordered = targets.map((t) => values.get(t.id)!);
    for (const row of group) replacements.set(row.localId, []);
    replacements.set(first.localId, [
      {
        ...first,
        matchedCourse: name,
        detectedCourseName: name,
        fileName: [...new Set(group.map((r) => r.fileName))].join("、"),
        usedAI: group.some((r) => r.usedAI),
        objectives: ordered.map((v) => v.objective),
        sources: ordered.map((v) => v.source),
      },
    ]);
  }
  return rows.flatMap((row) => replacements.get(row.localId) ?? [row]);
}

export function reportSourceIds(items: BatchReportItem[]) {
  return new Set(
    items.flatMap(
      (item) => item.sources?.map((s) => s.localId) ?? [item.localId],
    ),
  );
}

export function editReportScore(
  rows: BatchReportItem[],
  item: BatchReportItem,
  index: number,
  score: number,
) {
  const source = item.sources?.[index];
  return rows.map((row) =>
    row.localId !== (source?.localId ?? item.localId)
      ? row
      : {
          ...row,
          objectives: row.objectives.map((obj, i) =>
            i === (source?.index ?? index) ? { ...obj, score } : obj,
          ),
        },
  );
}
