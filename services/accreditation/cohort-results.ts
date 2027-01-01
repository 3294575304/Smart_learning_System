import { evaluate, type Report } from "./calculation.mjs";
import { awaitingPlan } from "./evaluation-cycles";
import { formatAttainment, resolveCyclePlan } from "./helpers";
import {
  compareRequirements,
  type ComparisonRow,
} from "./requirement-comparison";
import type { Action, Cycle, State } from "./schemas";
import { AccreditationError } from "./errors";

export const comparisonLabels = {
  direct: "可直接对比",
  refer: "仅供参考",
  pending: "待核对",
  split: "拆分或合并",
  absent: "无对应项",
} as const;

export type Requirement = Report["requirements"][number];

export function cohortInfo(state: State, cycle: Cycle) {
  const source = cycle.sourceVersions;
  const imported =
    source &&
    typeof source === "object" &&
    "planVersion" in source &&
    typeof source.planVersion === "string"
      ? source.planVersion
      : null;
  const historical = cycle.phase === "历史补录";
  const plan = cycle.snapshot?.plan ?? resolveCyclePlan(state, cycle);
  const blank = !historical && !cycle.archivedReport && awaitingPlan(plan);
  return {
    id: cycle.id,
    name: cycle.name,
    version:
      (historical ? imported : null) ||
      cycle.snapshot?.plan.version ||
      cycle.planVersion ||
      plan.version,
    threshold: plan.threshold,
    plan: historical || blank ? null : plan,
    blank,
    status: historical
      ? "历史补录"
      : cycle.locked
        ? "已归档"
        : cycle.phase === "已发布"
          ? "已发布"
          : blank
            ? "待上传方案"
            : "试算",
  };
}

export type CohortInfo = ReturnType<typeof cohortInfo>;
export type ResultSide = CohortInfo & { report: Report };
export function resultSide(
  state: State,
  cycle: Cycle,
  report?: Report,
): ResultSide {
  const info = cohortInfo(state, cycle);
  // 冻结届次只读原报告。早期只有方案快照的批次按原快照取数，不借用当前届次的方案。
  const frozen = cycle.snapshot?.plan;
  const input = frozen
    ? { ...state, cycles: [{ ...cycle, plan: frozen }] }
    : state;
  return {
    ...info,
    report: cycle.archivedReport ?? report ?? evaluate(input, cycle.id),
  };
}

export type MappingChoice = { left: number | null; right: number | null };
export function pairKey(left: CohortInfo, right: CohortInfo) {
  const identity = (side: CohortInfo) => [
    side.id,
    side.version,
    side.plan?.requirements ?? null,
  ];
  return JSON.stringify(
    left.id < right.id
      ? [identity(left), identity(right)]
      : [identity(right), identity(left)],
  );
}
// 固定按届次 ID 排序存储，交换时连同明确标记的“无对应项”一起反转。
export function orientChoices(choices: MappingChoice[], reverse: boolean) {
  return reverse
    ? choices.map(({ left, right }) => ({ left: right, right: left }))
    : choices;
}
export function chooseMapping(
  previous: MappingChoice[],
  choice: MappingChoice,
) {
  return [
    ...previous.filter(
      (c) =>
        (choice.left == null || c.left !== choice.left) &&
        (choice.right == null || c.right !== choice.right),
    ),
    choice,
  ];
}
export function matchedRequirements(
  left: ResultSide,
  right: ResultSide,
  choices: MappingChoice[],
) {
  const decisions: Record<number, number | null> = {};
  const excluded: number[] = [];
  for (const choice of choices) {
    if (choice.left !== null) decisions[choice.left] = choice.right;
    else if (choice.right !== null) excluded.push(choice.right);
  }
  return compareRequirements(left, right, decisions, excluded);
}

function requirementName(side: ResultSide, id: number | null) {
  return id === null
    ? null
    : side.report.requirements.find((r) => r.id === id)?.name;
}

export function storedChoices(
  state: Pick<State, "comparisonMappings">,
  left: ResultSide,
  right: ResultSide,
): MappingChoice[] {
  const reverse = left.id > right.id;
  const [first, second] = reverse ? [right, left] : [left, right];
  const pair = state.comparisonMappings?.find(
    (m) =>
      m.firstId === first.id &&
      m.secondId === second.id &&
      m.firstVersion === first.version &&
      m.secondVersion === second.version,
  );
  if (!pair) return [];
  // 同一版本重新上传后，编号被复用或名称改变的要求不能沿用旧决定。
  const valid = pair.choices.filter(
    (c) =>
      requirementName(first, c.left) === c.leftName &&
      requirementName(second, c.right) === c.rightName,
  );
  return orientChoices(
    valid.map(({ left, right }) => ({ left, right })),
    reverse,
  );
}

type MappingRow = Pick<ComparisonRow, "left" | "right"> & {
  kind: ComparisonRow["kind"] | "single";
};

// 并排展示已有分数与计算差值分开处理。待核对和拆分项不能借用另一届的分数。
export function comparisonBarValue(row: MappingRow | undefined) {
  if (
    !row ||
    (row.kind !== "direct" && row.kind !== "refer") ||
    row.left.length !== 1 ||
    row.right.length !== 1
  )
    return null;
  const value = row.right[0].value;
  return Number.isFinite(value) ? value : null;
}

export function reservedRequirements(rows: MappingRow[], current: MappingRow) {
  return new Set(
    rows
      .filter(
        (row) =>
          row !== current && row.kind !== "absent" && row.kind !== "pending",
      )
      .flatMap((row) => row.right.map((r) => r.id)),
  );
}

export function applyComparisonMapping(
  state: State,
  input: Extract<Action, { action: "saveComparisonMapping" }>,
) {
  const {
    cycleId,
    comparisonCycleId,
    requirementId,
    comparisonRequirementId,
    reset,
  } = input;
  if (cycleId === comparisonCycleId)
    throw new AccreditationError("请选择两个不同届次");
  const side = (id: string) => {
    const cycle = state.cycles.find((c) => c.id === id);
    if (!cycle) throw new AccreditationError("评价届次不存在", 404);
    if (cohortInfo(state, cycle).blank)
      throw new AccreditationError("该届尚未上传培养方案");
    return resultSide(state, cycle);
  };
  const left = side(cycleId),
    right = side(comparisonCycleId);
  if (
    requirementName(left, requirementId) === undefined ||
    requirementName(right, comparisonRequirementId) === undefined
  )
    throw new AccreditationError("毕业要求不存在，请重新选择");

  const previous = storedChoices(state, left, right);
  const rows = matchedRequirements(left, right, previous);
  const row = rows.find((r) =>
    r.left.some((item) => item.id === requirementId),
  );
  if (!row || row.kind === "split")
    throw new AccreditationError("拆分或合并的毕业要求不能直接对应");
  if (
    !reset &&
    comparisonRequirementId !== null &&
    reservedRequirements(rows, row).has(comparisonRequirementId)
  )
    throw new AccreditationError(
      "该项已关联其他毕业要求，请先解除原对应关系",
      409,
    );

  const next = reset
    ? previous.filter((c) => c.left !== requirementId)
    : chooseMapping(previous, {
        left: requirementId,
        right: comparisonRequirementId,
      });
  const reverse = left.id > right.id;
  const [first, second] = reverse ? [right, left] : [left, right];
  const remaining = (state.comparisonMappings ?? []).filter(
    (m) => m.firstId !== first.id || m.secondId !== second.id,
  );
  if (next.length)
    remaining.push({
      firstId: first.id,
      secondId: second.id,
      firstVersion: first.version,
      secondVersion: second.version,
      choices: orientChoices(next, reverse).map((c) => ({
        ...c,
        leftName: requirementName(first, c.left) ?? null,
        rightName: requirementName(second, c.right) ?? null,
      })),
    });
  if (remaining.length) state.comparisonMappings = remaining;
  else delete state.comparisonMappings;
}

export function scoreState(value: number | null, threshold: number) {
  return value === null ? "待完成" : value >= threshold ? "达标" : "未达标";
}
export function distanceToThreshold(value: number | null, threshold: number) {
  if (value === null) return "—";
  const distance = value - threshold;
  if (distance === 0) return "恰好达标";
  return (
    (distance > 0 ? "高出 " : "还差 ") + formatAttainment(Math.abs(distance))
  );
}
export function comparisonDelta(delta: number | null) {
  return delta === null
    ? "—"
    : delta === 0
      ? "持平"
      : (delta > 0 ? "高 " : "低 ") + formatAttainment(Math.abs(delta));
}
export function comparisonStats(pairs: ComparisonRow[]) {
  const values = pairs.flatMap((r) =>
    r.kind === "direct" && r.delta !== null ? [r.delta] : [],
  );
  return {
    compared: values.length,
    higher: values.filter((x) => x > 0).length,
    mean: values.length
      ? values.reduce((a, b) => a + b, 0) / values.length
      : null,
  };
}
export type ComparisonExport = { cycle: Cycle; choices: MappingChoice[] };
export function comparisonExportRows(
  major: string,
  left: ResultSide,
  right: ResultSide,
  choices: MappingChoice[],
) {
  const label = (side: ResultSide) =>
    [side.name, side.version, side.status, "达标线 " + side.threshold].join(
      " · ",
    );
  const cells = (side: ResultSide, items: Requirement[]) => [
    items.map((r) => r.id + " " + r.name).join("；"),
    items.map((r) => formatAttainment(r.value)).join("；"),
    items.map((r) => scoreState(r.value, side.threshold)).join("；"),
  ];
  return [
    ["专业", major, "评价届次", label(left), "对比届次", label(right)],
    ...[left, right]
      .filter((s) => s.status === "历史补录")
      .map((s) => [s.name + "为历史补录，达标线仅作参考"]),
    [
      left.name + "毕业要求",
      "达成度",
      "达标情况",
      right.name + "毕业要求",
      "达成度",
      "达标情况",
      "对应关系",
      "说明",
      "差值（" + left.name + " − " + right.name + "）",
    ],
    ...matchedRequirements(left, right, choices).map((r) => [
      ...cells(left, r.left),
      ...cells(right, r.right),
      comparisonLabels[r.kind],
      r.reason,
      r.delta === null ? null : Number(r.delta.toFixed(4)),
    ]),
  ];
}
