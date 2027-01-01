import type { Cycle, Plan, PointReviewEdit } from "./schemas";
import { evaluate, isSingleGoal, type Report } from "./calculation.mjs";
import { AccreditationError } from "./errors";
import { inspectMappings } from "./goal-matching";
import { requirementTitle } from "./requirement-comparison";

type Support = Plan["points"][number]["supports"][number];
export type DraftEdit = Omit<PointReviewEdit, "weight"> & { percent?: string };
export type ReviewFilter = "all" | "pending" | "low" | "weight" | "mapping";
export type ReviewSelection = {
  filter: ReviewFilter;
  query: string;
  requirement: number;
  pointId?: string;
};

export function percentage(weight: number) {
  return String(Number((weight * 100).toPrecision(12)));
}

export function equalWeights(count: number) {
  return Array.from(
    { length: count },
    (_, i) => (Math.floor(10000 / count) + (i < 10000 % count ? 1 : 0)) / 10000,
  );
}

export function invalidPercent(raw: string) {
  return (
    !raw.trim() ||
    !Number.isFinite(Number(raw)) ||
    Number(raw) < 0 ||
    Number(raw) > 100
  );
}

// 编辑只针对本届方案已有的支撑关系，不能创建课程或写入成绩。
export function applyPointReview(plan: Plan, edits: PointReviewEdit[]) {
  const changes = new Map<string, Map<string, PointReviewEdit>>();
  const courses = new Map(plan.courses.map((c) => [c.name, c]));
  const affected = new Set<string>();
  const invalidWeights: string[] = [];
  for (const edit of edits) {
    const updates =
      changes.get(edit.pointId) ?? new Map<string, PointReviewEdit>();
    if (updates.has(edit.course))
      throw new AccreditationError("同一指标点的课程不可重复修改");
    const course = courses.get(edit.course);
    if (!course) throw new AccreditationError("支撑课程不存在");
    if (
      edit.goalId !== undefined &&
      !course.goals.some((g) => g.id === edit.goalId)
    )
      throw new AccreditationError("请选择本课程已定义的一个 OBJ");
    updates.set(edit.course, edit);
    changes.set(edit.pointId, updates);
  }
  const points = plan.points.map((point) => {
    const updates = changes.get(point.id);
    if (!updates) return point;
    let checkedWeight = false;
    const supports = point.supports.map((s) => {
      const edit = updates.get(s.course);
      if (!edit) return s;
      updates.delete(s.course);
      const next = { ...s };
      if (edit.weight !== undefined) {
        checkedWeight = true;
        next.originalWeight ??= s.weight;
        next.weight = edit.weight;
        if (next.level === "待核对") delete next.level;
      }
      if (edit.goalId !== undefined) {
        next.goals = [{ id: edit.goalId, weight: 1 }];
        delete next.equalObjFallback;
      }
      affected.add(s.course);
      return next;
    });
    if (updates.size)
      throw new AccreditationError("该指标点没有对应的支撑课程");
    if (
      checkedWeight &&
      Math.abs(supports.reduce((v, s) => v + s.weight, 0) - 1) > 1e-6
    )
      invalidWeights.push(point.id);
    changes.delete(point.id);
    return { ...point, supports };
  });
  if (changes.size) throw new AccreditationError("指标点不存在，请刷新后重试");
  return { points, affected, invalidWeights };
}

export function updateDraft(
  draft: DraftEdit[],
  pointId: string,
  support: Support,
  update: Pick<DraftEdit, "percent" | "goalId">,
) {
  const matches = (d: DraftEdit) =>
    d.pointId === pointId && d.course === support.course;
  const next = {
    pointId,
    course: support.course,
    ...draft.find(matches),
    ...update,
  };
  if (next.percent === percentage(support.weight) && support.level !== "待核对")
    delete next.percent;
  if (isSingleGoal(support.goals) && next.goalId === support.goals[0].id)
    delete next.goalId;
  const others = draft.filter((d) => !matches(d));
  return next.goalId !== undefined || next.percent !== undefined
    ? [...others, next]
    : others;
}

export function reviewPreview(
  plan: Plan,
  cycle: Cycle,
  saved: Report,
  draft: DraftEdit[],
) {
  const invalid = new Set<string>();
  const edits: PointReviewEdit[] = draft.map(({ percent, ...entry }) => {
    if (percent === undefined) return entry;
    if (invalidPercent(percent)) invalid.add(entry.pointId);
    return {
      ...entry,
      weight: invalidPercent(percent)
        ? 0
        : Number((Number(percent) / 100).toPrecision(15)),
    };
  });
  // 已发布的结果直接读取快照。试算必须覆盖 cycle.plan，否则引擎会优先读取旧映射。
  if (!edits.length)
    return { points: plan.points, report: saved, edits, invalid };
  const { points, invalidWeights } = applyPointReview(plan, edits);
  const trial = { ...plan, points };
  const report = evaluate(
    { ...trial, cycles: [{ ...cycle, plan: trial }] },
    cycle.id,
  );
  for (const id of invalidWeights) invalid.add(id);
  return { points, report, edits, invalid };
}

export function matchesReview(
  point: Plan["points"][number],
  requirement: string,
  query: string,
) {
  const normalize = (s: string) =>
    s.normalize("NFKC").toLowerCase().replace(/\s+/g, "");
  const q = normalize(query).replace(/^(\d+)\.(\d+)$/, "$1-$2");
  if (/^\d+-\d+$/.test(q)) return point.id === q;
  return (
    !q ||
    [
      requirement,
      point.id,
      point.description,
      ...point.supports.map((s) => s.course),
    ].some((v) => normalize(v).includes(q))
  );
}

// 不按序号套用固定名称。不同培养方案的要求可能重排、合并或改名。
function reviewTitle(name: string) {
  const title = requirementTitle(
    name
      .normalize("NFKC")
      .replace(/^\s*毕业要求\s*[一二三四五六七八九十]*\s*[:、.]\s*/u, "")
      .replace(/^\s*(?:\(\d+\)|\d+(?=\p{Script=Han}))\s*/u, ""),
  );
  // 附表中标题和正文也可能以换行、句号或空格分隔。保留标题里的斜杠和空格。
  const label =
    title
      .replace(/^\(([^()]+)\)$/u, "$1")
      .replace(/\(待上传本专业培养方案.*$/u, "")
      .split(
        /[\r\n。]|(?:\s+|[—–]+)(?=能够|具备|掌握|理解|熟悉|运用|具有|能将|了解)/u,
        1,
      )[0]
      .trim() || title;
  const chars = Array.from(label);
  return chars.length > 16 ? chars.slice(0, 15).join("") + "…" : label;
}

export function reviewGroups(
  plan: Plan,
  preview: ReturnType<typeof reviewPreview>,
  selection: ReviewSelection,
) {
  const { points, report, invalid } = preview;
  const mappings = new Map(
    inspectMappings({ ...plan, points }).map((row) => [
      reviewKey(row.point.id, row.support.course),
      row,
    ]),
  );
  const results = new Map(report.points.map((result) => [result.id, result]));
  const all = points
    .flatMap((point) => {
      const result = results.get(point.id);
      if (!result) return [];
      const weight =
        invalid.has(point.id) ||
        Math.abs(result.sum - 1) > 1e-6 ||
        point.supports.some((s) => s.level === "待核对");
      // 历史快照可能按原有多目标公式出分，不用现行单选规则将它标为缺失。
      const mapping =
        result.value == null &&
        point.supports.some(
          (s) => !mappings.get(reviewKey(point.id, s.course))?.valid,
        );
      const pending = weight || mapping || result.value == null;
      return [
        {
          point,
          result,
          req: Number(point.id.split("-")[0]),
          all: true,
          weight,
          mapping,
          pending,
          low:
            result.value != null && !pending && result.value < plan.threshold,
        },
      ];
    })
    .sort((a, b) =>
      a.point.id.localeCompare(b.point.id, "en", { numeric: true }),
    );

  const groups = report.requirements.flatMap((req) => {
    const members = all.filter((item) => item.req === req.id);
    // 修好当前筛选出的异常后，保留当前项至保存或主动切换，避免编辑中跳到下一项。
    const visible = members.filter((item) => {
      const editing =
        item.point.id === selection.pointId &&
        preview.edits.some((edit) => edit.pointId === item.point.id);
      return (
        (editing || item[selection.filter]) &&
        matchesReview(item.point, req.name, selection.query)
      );
    });
    if (!visible.length) return [];
    const courses = new Set(
      members.flatMap((item) => item.point.supports.map((s) => s.course)),
    );
    return [
      {
        req,
        title: reviewTitle(req.name),
        members,
        visible,
        courseCount: courses.size,
      },
    ];
  });
  const group =
    groups.find((g) => g.req.id === selection.requirement) ?? groups[0];
  const visible = groups.flatMap((g) => g.visible);
  const active =
    group &&
    (group.visible.find((item) => item.point.id === selection.pointId) ??
      group.visible.find((item) => item.pending) ??
      group.visible.find((item) => group.req.minimum.includes(item.point.id)) ??
      group.visible.reduce((a, b) =>
        (a.result.value ?? Infinity) <= (b.result.value ?? Infinity) ? a : b,
      ));
  return { all, groups, group, active, visible, mappings };
}

export function reviewKey(pointId: string, course: string) {
  return pointId + "::" + course;
}
