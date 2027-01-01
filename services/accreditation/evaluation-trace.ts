import {
  matchedRequirements,
  resultSide,
  storedChoices,
} from "./cohort-results";
import { normalizeCourseName } from "./helpers";
import { requirementTitle } from "./requirement-comparison";
import type { Cycle, Plan, State } from "./schemas";

export const traceGroups = [
  "全部变更",
  "培养方案",
  "支撑关系",
  "支撑权重",
  "OBJ 映射",
] as const;
export const traceFields = {
  version: 1,
  threshold: 1,
  formula: 1,
  requirement: 1,
  point: 1,
  support: 2,
  weight: 3,
  obj: 4,
} as const;
export type TraceField = keyof typeof traceFields;
export type TracePlan = Pick<
  Plan,
  "version" | "threshold" | "requirements" | "points"
> & { formula?: string };
export type TraceValue = {
  value: string | number | null;
  original?: string;
  address: string;
};
export type TraceRow = {
  field: TraceField;
  title: string;
  context: string;
  left: TraceValue | null;
  right: TraceValue | null;
  status: "新增" | "移除" | "已调整" | "未变化" | "资料不全" | "待核对";
  note?: string;
};
export type TraceEvent = {
  id: string;
  actor: string;
  action: string;
  reason: string;
  time: string;
  cycleId: string | null;
  subject: string;
  label: string;
};
export type TraceProof = { eventId: string; row: TraceRow };
export const isChange = (row: TraceRow) =>
  ["新增", "移除", "已调整"].includes(row.status);
const clean = (v: string) =>
  v
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s+/gu, "")
    .replace(/[。.;；]+$/u, "");
const pointText = (v: string) =>
  v.replace(/^\s*\d+[-－.]\d+(?:\s+|[、.:：．]\s*)/u, "").trim();
const address = (kind: TraceField, id = "", course = "") =>
  JSON.stringify([kind, id, normalizeCourseName(course)]);
function value(
  kind: TraceField,
  n: string | number | null,
  id = "",
  course = "",
  original?: string,
): TraceValue {
  return { address: address(kind, id, course), value: n, original };
}
function same(a: string | number, b: string | number) {
  if (typeof a === "number" && typeof b === "number")
    return Math.abs(a - b) < 1e-9;
  return clean(String(a)) === clean(String(b));
}
function transition(
  a: TraceValue | null,
  b: TraceValue | null,
): TraceRow["status"] {
  if (a?.value === null || b?.value === null) return "资料不全";
  if (!a) return "新增";
  if (!b) return "移除";
  return same(a.value, b.value) ? "未变化" : "已调整";
}
export function traceText(
  field: TraceField,
  item: TraceValue | null,
  full = false,
) {
  if (!item) return "—";
  if (item.value === null) return "缺失";
  if (typeof item.value === "number")
    return field === "weight"
      ? numberPercent(item.value) + "%"
      : item.value.toFixed(4);
  if (full) return item.original || item.value;
  const s = item.value;
  return Array.from(s).length > 18
    ? Array.from(s).slice(0, 17).join("") + "…"
    : s;
}
const numberPercent = (n: number) => Number((n * 100).toFixed(6));
export function traceDelta(row: TraceRow) {
  const x = row.left?.value,
    y = row.right?.value;
  if (row.status !== "已调整" || typeof x !== "number" || typeof y !== "number")
    return null;
  const magnitude = Math.abs(y - x);
  const display =
    row.field === "weight"
      ? numberPercent(magnitude) + " 个百分点"
      : magnitude.toFixed(4);
  return {
    up: y > x,
    text:
      row.field === "threshold" && magnitude < 0.00005
        ? "< 0.0001"
        : row.field === "weight" && numberPercent(magnitude) === 0
          ? "< 0.000001 个百分点"
          : display,
  };
}
export function traceMatch(row: TraceRow, term: string) {
  const q = clean(term);
  return (
    !q ||
    [
      row.title,
      row.context,
      row.note,
      traceGroups[traceFields[row.field]],
      ...[row.left, row.right].flatMap((v) => [
        v?.original,
        traceText(row.field, v),
      ]),
    ].some((v) => v && clean(v).includes(q))
  );
}
type Support = TracePlan["points"][number]["supports"][number];
function objText(s: Support) {
  if (!s.goals.length || s.equalObjFallback) return null;
  return [...s.goals]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map(
      (g) =>
        g.id +
        (s.goals.length === 1 && g.weight === 1
          ? ""
          : " (" + numberPercent(g.weight) + "%)"),
    )
    .join("、");
}
function supportValue(point: string, s: Support) {
  const weight =
    s.level === "待核对" ? "权重待核对" : numberPercent(s.weight) + "%";
  return value(
    "support",
    (objText(s) ?? "OBJ 待核对") + " · " + weight,
    point,
    s.course,
  );
}
type Pair = { left: number[]; right: number[]; uncertain?: string };
function index<T>(items: T[], key: (item: T) => string) {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const group = groups.get(k);
    if (group) group.push(item);
    else groups.set(k, [item]);
  }
  return groups;
}
function describeRequirement(raw: string) {
  const title = requirementTitle(raw);
  const normalized = raw.normalize("NFKC");
  const at = normalized.indexOf(title);
  const body =
    at < 0
      ? ""
      : normalized
          .slice(at + title.length)
          .replace(/^\s*:\s*/u, "")
          .trim();
  return { title, body };
}
// null 表示某一侧不存在该条关系，value 为 null 表示关系存在但资料缺失。
export function tracePlanChanges(a: TracePlan, b: TracePlan, pairs?: Pair[]) {
  const rows: TraceRow[] = [];
  function add(
    field: TraceField,
    title: string,
    context: string,
    left: TraceValue | null,
    right: TraceValue | null,
    note?: string,
    status = transition(left, right),
  ) {
    rows.push({ field, title, context, left, right, status, note });
  }
  add(
    "threshold",
    "毕业要求达标阈值",
    "培养方案",
    value("threshold", a.threshold),
    value("threshold", b.threshold),
  );
  add(
    "version",
    "培养方案版本",
    "培养方案",
    value("version", a.version),
    value("version", b.version),
  );
  if (a.formula || b.formula)
    add(
      "formula",
      "计算公式",
      "培养方案",
      value("formula", a.formula ?? null),
      value("formula", b.formula ?? null),
    );
  const leftPoints = index(a.points, (p) => p.id.split("-")[0]),
    rightPoints = index(b.points, (p) => p.id.split("-")[0]);
  const plainPairs: Pair[] = Array.from(
    { length: Math.max(a.requirements.length, b.requirements.length) },
    (_, i) => ({
      left: i < a.requirements.length ? [i + 1] : [],
      right: i < b.requirements.length ? [i + 1] : [],
    }),
  );
  for (const pair of pairs ?? plainPairs) {
    const li = pair.left[0],
      ri = pair.right[0];
    const raw = (plan: TracePlan, ids: number[]) =>
      ids
        .map((id) => plan.requirements[id - 1])
        .filter(Boolean)
        .join(" / ");
    const l = raw(a, pair.left),
      r = raw(b, pair.right);
    const L = describeRequirement(l),
      R = describeRequirement(r);
    const req = R.title || L.title;
    const reqValue = (id: number, title: string, text: string) =>
      text ? value("requirement", title, String(id), "", text) : null;
    const lv = reqValue(li, L.title, l),
      rv = reqValue(ri, R.title, r);
    const descChanged = !!L.body && !!R.body && clean(L.body) !== clean(R.body);
    const reqLabel =
      "毕业要求 " +
      (pair.left.join("、") || pair.right.join("、")) +
      (li && ri && li !== ri ? " → " + pair.right.join("、") : "");
    if (pair.uncertain) {
      add(
        "requirement",
        "毕业要求对应关系",
        reqLabel,
        lv,
        rv,
        pair.uncertain +
          "。请在历届对比中核对对应关系，暂不统计下属指标点和课程变更。",
        "待核对",
      );
      continue;
    }
    add(
      "requirement",
      req,
      reqLabel,
      lv,
      rv,
      descChanged
        ? "毕业要求原文有调整。"
        : l && r && !!L.body !== !!R.body
          ? "一侧仅保留简称，缺少的描述不作为变化。"
          : undefined,
      descChanged ? "已调整" : transition(lv, rv),
    );
    if (!li || !ri) continue;
    const ps = leftPoints.get(String(li)) ?? [],
      qs = rightPoints.get(String(ri)) ?? [];
    const code = (id: string) => id.split("-")[1];
    // 在已经对应的毕业要求内优先用唯一原文对齐重排的指标点，再按局部编号核对原文修订。
    const texts = (p: TracePlan["points"][number]) =>
      clean(pointText(p.description));
    const lt = index(ps, texts),
      rt = index(qs, texts);
    const paired = new Map<string, TracePlan["points"][number]>(),
      used = new Set<string>();
    for (const p of ps) {
      const t = texts(p),
        matches = rt.get(t);
      if (t && lt.get(t)?.length === 1 && matches?.length === 1) {
        paired.set(p.id, matches[0]);
        used.add(matches[0].id);
      }
    }
    for (const p of ps) {
      if (paired.has(p.id)) continue;
      const match = qs.find(
        (q) => !used.has(q.id) && code(q.id) === code(p.id),
      );
      if (match) {
        paired.set(p.id, match);
        used.add(match.id);
      }
    }
    function point(
      p?: TracePlan["points"][number],
      q?: TracePlan["points"][number],
    ) {
      const id = p && q && p.id !== q.id ? p.id + " → " + q.id : (q ?? p)?.id;
      const context = id + " · " + req;
      const pointValue = (it?: TracePlan["points"][number]) =>
        it
          ? value(
              "point",
              pointText(it.description) || null,
              it.id,
              "",
              it.description,
            )
          : null;
      add("point", "指标点原文", context, pointValue(p), pointValue(q));
      if (!p || !q) return;
      const byName = (s: Support) => normalizeCourseName(s.course);
      const first = index(p.supports, byName),
        second = index(q.supports, byName);
      for (const course of new Set([...first.keys(), ...second.keys()])) {
        const from = first.get(course),
          to = second.get(course),
          x = from?.[0],
          y = to?.[0],
          name = y?.course ?? x?.course ?? course;
        const supportL = x ? supportValue(p.id, x) : null,
          supportR = y ? supportValue(q.id, y) : null;
        if ((from?.length ?? 0) > 1 || (to?.length ?? 0) > 1) {
          add(
            "support",
            name,
            context,
            supportL,
            supportR,
            "课程名称重复，无法唯一对应。",
            "待核对",
          );
          continue;
        }
        if (!x || !y) {
          add("support", name, context, supportL, supportR);
          continue;
        }
        add(
          "support",
          name,
          context,
          supportL,
          supportR,
          "两版均有该课程支撑，权重和 OBJ 映射分别核对。",
          "未变化",
        );
        const w = (s: Support, k: string) =>
          value("weight", s.level === "待核对" ? null : s.weight, k, s.course);
        add("weight", name, context, w(x, p.id), w(y, q.id));
        add(
          "obj",
          name,
          context,
          value("obj", objText(x), p.id, x.course),
          value("obj", objText(y), q.id, y.course),
        );
      }
    }
    for (const p of ps) point(p, paired.get(p.id));
    for (const q of qs) if (!used.has(q.id)) point(undefined, q);
  }
  return rows;
}

export function traceStatus(c: Cycle) {
  if (c.phase === "历史补录") return "仅汇总";
  if (c.locked) return "已归档";
  if (c.archivedReport || c.phase === "已发布") return "已发布";
  if (c.phase === "院级审核") return "院级审核";
  return "实时试算";
}
export function traceSide(state: State, cycle: Cycle) {
  if (
    cycle.phase === "历史补录" ||
    (!cycle.snapshot &&
      (cycle.locked || cycle.archivedReport || cycle.phase === "已发布"))
  )
    return null;
  const side = resultSide(state, cycle);
  return side.plan
    ? { ...side, plan: side.plan, formula: cycle.snapshot?.formula }
    : null;
}
export function traceComparison(state: State, base: Cycle, target: Cycle) {
  const left = traceSide(state, base),
    right = traceSide(state, target);
  if (!left || !right) return [];
  const pairs = matchedRequirements(
    left,
    right,
    storedChoices(state, left, right),
  );
  return tracePlanChanges(
    { ...left.plan, formula: left.formula },
    { ...right.plan, formula: right.formula },
    pairs.map((m) => ({
      left: m.left.map((i) => i.id),
      right: m.right.map((i) => i.id),
      uncertain:
        m.kind === "split" || m.kind === "pending" ? m.reason : undefined,
    })),
  );
}
export const actionLabels: Record<string, string> = {
  saveComparisonMapping: "跨届毕业要求核对",
  cooperate: "跨院协作申请",
  resolveCooperation: "跨院协作处理",
  verifyStudent: "特殊学籍核对",
  remind: "教师催报",
  review: "课程数据补正",
  decision: "历史方案审批",
  workflow: "报告流转",
  importScores: "批量导入",
  task: "改进分派",
  feedback: "改进反馈",
  accept: "验收",
  manual: "手工报送",
  managers: "专业授权",
  archive: "归档",
  export: "导出",
  plan: "培养方案修订",
  mapping: "逐指标核定 OBJ",
  batchEqualizeZeroWeights: "0 权重观测点一键均分初值",
  emergencyIntervention: "校级应急干预开关",
  nudge: "校级合规督办",
  finalizePlan: "历史方案送审或撤回",
  importSyllabi: "批量关联大纲目标与指标点",
  syncCourseSyllabus: "教学大纲与课程来源维护",
  patchPoint: "观测点权重局部修订",
  reviewPoints: "评价数据核对",
  reviewCourseName: "课程名称核对",
  patchCourseObj: "单课 OBJ 增量保存",
  patchCourseObjBatch: "批量合并保存课程 OBJ",
  binding: "正式结果绑定",
  cycle: "新建评价",
  inspectStudentExceptions: "查阅学籍异常",
  restoreReferenceReport: "恢复参考报告",
  supervision: "改进督办",
  archiveHistoricalCycle: "补录历史归档届次",
};

export function sameEvidence(row: TraceRow, event: TraceRow, reverse: boolean) {
  if (!isChange(row) || !isChange(event) || row.field !== event.field)
    return false;
  const a = reverse ? event.right : event.left,
    b = reverse ? event.left : event.right;
  function equal(x: TraceValue | null, y: TraceValue | null) {
    if (!x || !y) return x === y;
    if (x.value == null || y.value == null || !same(x.value, y.value))
      return false;
    return (
      row.field !== "requirement" ||
      clean(x.original ?? "") === clean(y.original ?? "")
    );
  }
  return equal(row.left, a) && equal(row.right, b);
}
export function traceContext(row: TraceRow) {
  return row.context === "培养方案"
    ? row.context
    : row.context + " · " + traceGroups[traceFields[row.field]];
}
export function traceDefault(cycles: Cycle[], selected: string) {
  const target = cycles.find((c) => c.id === selected) ?? cycles[0];
  const others = cycles.filter((c) => c.id !== target?.id);
  const base =
    others.find((c) => c.snapshot?.plan) ??
    others.find(
      (c) => !c.archivedReport && !c.locked && c.phase !== "历史补录",
    ) ??
    others[0];
  return { base: base?.id ?? "", target: target?.id ?? "" };
}
