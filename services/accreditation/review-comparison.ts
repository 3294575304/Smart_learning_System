import { z } from "zod";
import type { ApprovalEntry } from "./approval-flow";
import { planSchema, type Plan } from "./schemas";

export type ReviewKind = "plan" | "report";
export function reviewPairs(entries: ApprovalEntry[]) {
  const pairs: {
    kind: ReviewKind;
    before: ApprovalEntry;
    after: ApprovalEntry;
    returned?: ApprovalEntry;
    from: number;
    to: number;
  }[] = [];
  for (const kind of ["plan", "report"] as const) {
    let prior: ApprovalEntry | undefined, returned: ApprovalEntry | undefined;
    let ordinal = 0;
    for (const entry of [...entries].reverse()) {
      const submitted =
        kind === "plan"
          ? entry.label === "方案送审"
          : [
              "报告送审",
              "提交毕业要求达成度审核",
              "重新提交毕业要求达成度审核",
            ].includes(entry.label);
      if (submitted) {
        if (prior)
          pairs.push({
            kind,
            before: prior,
            after: entry,
            returned,
            from: ordinal,
            to: ordinal + 1,
          });
        ordinal++;
        prior = entry;
        returned = undefined;
      } else if (
        kind === "plan"
          ? entry.label === "方案退回"
          : /^(退回补正|退回达成度|报告退回|课程及报告退回)/.test(entry.label)
      ) {
        returned = entry;
      }
    }
  }
  return pairs.sort(
    (a, b) => +new Date(b.after.createdAt) - +new Date(a.after.createdAt),
  );
}

const results = z.record(
  z.string(),
  z.record(z.string(), z.number().finite().nullable()),
);
const snapshot = z.object({
  cycleId: z.string(),
  reviewScores: results.optional(),
  after: z
    .object({ cycles: z.array(z.object({ id: z.string() }).passthrough()) })
    .passthrough(),
});
const batch = z.object({
  plan: planSchema.optional(),
  scores: results.optional(),
  bindings: z.record(z.string(), z.unknown()).optional(),
});
type Cell = { group: string; item: string; value: string; unknown?: boolean };
type CompareRow = {
  group: string;
  item: string;
  before: string;
  after: string;
  status: "新增" | "移除" | "修改" | "未变" | "无法对比";
};
function flatten(
  plan: Plan,
  scores: z.infer<typeof results> | undefined,
  unresolved: Set<string>,
) {
  const cells = new Map<string, Cell>();
  function add(group: string, ids: string[], value: string, unknown = false) {
    const key = JSON.stringify([group, ...ids]);
    if (cells.has(key))
      return cells.set(key, {
        group,
        item: ids.join(" · "),
        value: "重复标识",
        unknown: true,
      });
    cells.set(key, { group, item: ids.join(" · "), value, unknown });
  }
  const percent = (v: number) => Number((v * 100).toFixed(10)) + "%";
  add("方案", ["培养方案版本"], plan.version);
  add("方案", ["达标阈值"], String(plan.threshold));
  add("方案", ["来源文件"], plan.source || "无");
  plan.requirements.forEach((r, i) => add("毕业要求", ["GR" + (i + 1)], r));
  for (const p of plan.points) {
    add("指标点", [p.id], p.description || "无描述");
    for (const s of p.supports) {
      const id = [p.id, s.course];
      add("课程权重 W", id, percent(s.weight));
      if (s.level) add("支撑等级", id, s.level);
      if (!s.goals.length) add("目标分配", id, "均等综合");
      for (const g of s.goals)
        add("目标权重 α", [...id, g.id], percent(g.weight));
    }
  }
  for (const c of plan.courses) {
    add("课程", [c.name], c.syllabusName || "已列入");
    for (const g of c.goals) {
      const id = [c.name, g.id];
      add("课程目标", id, g.name);
      const score = scores?.[c.name]?.[g.id];
      const missing = !scores || unresolved.has(c.name);
      add(
        "OBJ 成绩",
        id,
        missing ? "未留存" : score == null ? "未出分" : String(score),
        missing,
      );
    }
    for (const t of c.syllabusTargets ?? [])
      add(
        "大纲映射",
        [c.name, t.id],
        [t.name, ...[...t.points].sort()].join(" · "),
      );
  }
  return cells;
}

// Read only the requested cohort from its immutable submission. A current gradebook
// cannot reconstruct a bound score that was never captured at submission time.
function read(raw: unknown, cycleId: string) {
  const parsed = snapshot.safeParse(raw);
  if (!parsed.success || parsed.data.cycleId !== cycleId) return;
  const { after, reviewScores } = parsed.data;
  const matches = after.cycles.filter((c) => c.id === cycleId);
  if (matches.length !== 1) return;
  const item = batch.safeParse(matches[0]);
  if (!item.success) return;
  const plan = item.data.plan ?? planSchema.safeParse(after).data;
  if (!plan) return;
  return flatten(
    plan,
    reviewScores ?? item.data.scores,
    new Set(reviewScores ? [] : Object.keys(item.data.bindings ?? {})),
  );
}
export function compareSubmissions(
  before: unknown,
  after: unknown,
  cycleId: string,
) {
  const a = read(before, cycleId),
    b = read(after, cycleId);
  const rows: CompareRow[] = [];
  if (!a || !b) return { available: false, rows };
  for (const id of new Set([...a.keys(), ...b.keys()])) {
    const x = a.get(id),
      y = b.get(id);
    const cell = y ?? x;
    if (!cell) continue;
    const status =
      x?.unknown || y?.unknown
        ? "无法对比"
        : !x
          ? "新增"
          : !y
            ? "移除"
            : x.value === y.value
              ? "未变"
              : "修改";
    rows.push({
      group: cell.group,
      item: cell.item,
      before: x?.value ?? "—",
      after: y?.value ?? "—",
      status,
    });
  }
  return { available: true, rows };
}
export type ReviewDiff = ReturnType<typeof compareSubmissions>;
