"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  AlertCircle,
  SlidersHorizontal,
  RotateCcw,
  Save,
  Search,
  Undo2,
} from "lucide-react";
import { adminConfirm } from "@/components/ui/admin-dialog";
import type {
  Cycle,
  Plan,
  PointReviewEdit,
} from "@/services/accreditation/schemas";
import type { Report } from "@/services/accreditation/calculation.mjs";
import { formatAttainment } from "@/services/accreditation/helpers";
import { inspectMappings } from "@/services/accreditation/goal-matching";
import {
  selectedGoal,
  type SupportRow,
} from "@/services/accreditation/alpha-matrix";
import {
  equalWeights,
  invalidPercent,
  reviewGroups,
  reviewKey,
  percentage,
  reviewPreview,
  updateDraft,
  type DraftEdit,
  type ReviewFilter,
  type ReviewSelection,
} from "@/services/accreditation/point-review";
import { GoalSelect } from "./goal-select";
import { ObjectiveLink } from "./objective-detail";

type Point = Plan["points"][number];
type Result = Report["points"][number];
type ReviewProps = {
  plan: Plan;
  cycle: Cycle;
  report: Report;
  busy: boolean;
  locked: boolean;
  selection: ReviewSelection;
  onSelection: (selection: ReviewSelection) => void;
  onDirty: (dirty: boolean) => void;
  onSave: (edits: PointReviewEdit[]) => Promise<boolean>;
};
const compact =
  "inline-flex min-h-8 items-center justify-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-sky-800 hover:bg-sky-50 focus-visible:ring-2 focus-visible:ring-sky-500 disabled:cursor-not-allowed disabled:opacity-45";
const outline = compact + " border border-slate-200 bg-white";
const primary = compact + " bg-sky-700 text-white! hover:bg-sky-800!";
const field =
  "rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-800 focus:border-sky-600 focus:ring-2 focus:ring-sky-100 focus:outline-none";
const cell =
  "block min-w-0 text-left align-middle text-xs wrap-anywhere @lg:table-cell @lg:px-2.5 @lg:py-3";
const label = "mb-1 block text-[11px] font-normal text-slate-600 @lg:hidden";
const fmt = (n: number | null | undefined) => formatAttainment(n, 4, "—");
const filters: [ReviewFilter, string][] = [
  ["all", "全部"],
  ["pending", "待核对"],
  ["low", "未达标"],
];
function contribution(d: Result["details"][number]) {
  return d.value == null ? null : d.weight * d.value;
}
function status(score: number | null, threshold: number) {
  return score == null ? (
    <span className="text-amber-800">待核对</span>
  ) : score < threshold ? (
    <span className="text-amber-800">未达标</span>
  ) : (
    <span className="inline-flex items-center gap-1 text-emerald-700">
      <Check className="size-3.5" />
      达标
    </span>
  );
}

type Item = ReturnType<typeof reviewGroups>["all"][number];
type Group = ReturnType<typeof reviewGroups>["groups"][number];
const palette = [
  "bg-sky-600",
  "bg-teal-500",
  "bg-indigo-400",
  "bg-amber-500",
  "bg-cyan-500",
  "bg-slate-500",
];

function itemHint(item: Item) {
  if (item.weight) return "权重待核对";
  if (item.mapping) return "OBJ 待补";
  if (item.result.value === null) return "待补成绩";
  return "";
}
function scoreOf(group: Group, invalid: Set<string>) {
  return group.req.points.some((id) => invalid.has(id))
    ? null
    : group.req.value;
}
function ReviewDirectory({
  groups,
  current,
  select,
  invalid,
  changed,
  threshold,
}: {
  groups: Group[];
  current: Group;
  select: (id: number) => void;
  invalid: Set<string>;
  changed: Set<string>;
  threshold: number;
}) {
  return (
    <>
      <aside
        className="hidden self-start rounded-xl border border-slate-200 bg-white p-2 @min-[46rem]:block"
        aria-label="毕业要求目录"
      >
        <div className="mb-1.5 flex items-center justify-between border-b border-slate-100 px-2 py-2.5 text-xs text-slate-600">
          <strong className="text-sm text-slate-900">毕业要求</strong>达成度
        </div>
        {groups.map((group) => {
          const { req, members } = group;
          const pending = members.find((item) => item.pending);
          const score = scoreOf(group, invalid);
          const low = score !== null && score < threshold;
          return (
            <button
              type="button"
              key={req.id}
              aria-pressed={current.req.id === req.id}
              onClick={() => select(req.id)}
              className={
                "flex w-full items-center gap-2 rounded-lg px-2 py-3 text-left text-[13px] tabular-nums focus-visible:ring-2 focus-visible:ring-sky-500 " +
                (current.req.id === req.id
                  ? "bg-sky-50 font-semibold text-sky-800"
                  : "text-slate-800 hover:bg-slate-50")
              }
            >
              <span className="text-xs text-slate-500">
                {String(req.id).padStart(2, "0")}
              </span>
              <span className="min-w-0 flex-1 wrap-anywhere">
                {req.name}
                {members.some((item) => changed.has(item.point.id)) && (
                  <span className="ml-1 text-[11px] text-sky-700">已改</span>
                )}
              </span>
              <span
                className={
                  "flex shrink-0 items-center gap-1 text-xs font-medium " +
                  (pending || low ? "text-amber-800" : "")
                }
              >
                {pending ? itemHint(pending) : fmt(score)}
                {low && !pending && (
                  <>
                    <AlertCircle className="size-3.5" />
                    <span className="sr-only">未达标</span>
                  </>
                )}
              </span>
            </button>
          );
        })}
      </aside>
      <div className="min-w-0 @min-[46rem]:hidden">
        <select
          className={field + " w-full py-2 text-sm font-semibold"}
          value={current.req.id}
          aria-label="选择毕业要求"
          onChange={(e) => select(Number(e.target.value))}
        >
          {groups.map((group) => {
            const { req, members } = group;
            const issue = members.find((item) => item.pending);
            return (
              <option key={req.id} value={req.id}>
                毕业要求 {req.id}　{req.name} ·{" "}
                {issue ? itemHint(issue) : fmt(scoreOf(group, invalid))}
              </option>
            );
          })}
        </select>
      </div>
    </>
  );
}

function Contributions({ item, invalid }: { item: Item; invalid: boolean }) {
  const { result, point } = item;
  const total = result.value;
  if (invalid || total === null) {
    const diff = 1 - result.sum;
    const issues = invalid
      ? ["请输入 0 到 100 之间的支撑权重。"]
      : [
          ...(Math.abs(diff) > 1e-6
            ? [
                "权重合计 " +
                  percentage(result.sum) +
                  "%，请" +
                  (diff > 0 ? "补足" : "减少") +
                  percentage(Math.abs(diff)) +
                  " 个百分点。",
              ]
            : []),
          ...result.details.flatMap((d) =>
            [...new Set(d.errors)].map((error) => d.course + " · " + error),
          ),
        ];
    return (
      <div
        className="space-y-1 rounded-lg bg-amber-50 p-3 text-xs leading-5 text-amber-900"
        role="status"
      >
        {issues.length
          ? issues.map((issue) => <p key={issue}>{issue}</p>)
          : "该指标点暂未出分，请核对支撑课程、目标映射及成绩。"}
      </div>
    );
  }
  const parts = result.details.map((d) => ({ ...d, amount: contribution(d) }));
  return (
    <div className="space-y-2">
      <details key={point.id} className="group">
        <summary className="flex min-h-8 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-slate-900 focus-visible:ring-2 focus-visible:ring-sky-500">
          各课程贡献占比
          <span className="inline-flex items-center gap-1 font-medium text-sky-700">
            计算明细
            <ChevronDown className="size-4 group-open:rotate-180" />
          </span>
        </summary>
        <div className="my-2 rounded-lg bg-slate-50 px-3 py-2 text-xs leading-6 text-slate-700">
          <p className="font-medium tabular-nums">
            {parts
              .map((d) => fmt(d.value) + " × " + percentage(d.weight) + "%")
              .join(" ＋ ")}{" "}
            = <strong>{fmt(total)}</strong>
          </p>
          <p>
            按原始精度加权求和，结果保留四位小数。毕业要求达成度取所属指标点的最低值。
          </p>
        </div>
      </details>
      {total > 0 ? (
        <>
          <div
            aria-hidden
            className="flex h-2.5 gap-0.5 overflow-hidden rounded"
          >
            {parts.map(
              (d, i) =>
                d.amount !== null &&
                d.amount > 0 && (
                  <span
                    key={d.course}
                    className={"rounded-xs " + palette[i % palette.length]}
                    style={{ flexGrow: (100 * d.amount) / total, flexBasis: 0 }}
                  />
                ),
            )}
          </div>
          <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-slate-600">
            {parts.map((d, i) => (
              <li
                key={d.course}
                className="inline-flex min-w-0 items-center gap-1.5 wrap-anywhere"
              >
                <span
                  className={
                    "size-2.5 shrink-0 rounded-xs " +
                    palette[i % palette.length]
                  }
                  aria-hidden
                />
                {d.course}
                <strong className="whitespace-nowrap text-slate-900 tabular-nums">
                  {d.amount === null
                    ? "—"
                    : ((d.amount / total) * 100).toFixed(1) + "%"}
                </strong>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="text-xs text-slate-600">
          指标点得分为 0，暂无可分配的贡献占比。
        </p>
      )}
    </div>
  );
}

export function PointReviewTable({
  plan,
  cycle,
  report,
  busy,
  locked,
  selection,
  onSelection,
  onDirty,
  onSave,
}: ReviewProps) {
  const [draft, setDraft] = useState<DraftEdit[]>([]);
  const [feedback, setFeedback] = useState("");

  const [saving, setSaving] = useState(false);
  const history = useRef<DraftEdit[][]>([]);
  const typing = useRef("");
  const dirty = draft.length > 0;
  const disabled = busy || locked || saving;
  const root = useRef<HTMLDivElement>(null);
  const { query, filter } = selection;
  useEffect(() => {
    onDirty(dirty);
    if (!dirty) return;
    const leave = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", leave);
    return () => {
      onDirty(false);
      window.removeEventListener("beforeunload", leave);
    };
  }, [dirty, onDirty]);

  const preview = useMemo(
    () => reviewPreview(plan, cycle, report, draft),
    [plan, cycle, report, draft],
  );
  const draftValues = new Map(
    draft.map((d) => [reviewKey(d.pointId, d.course), d.percent]),
  );
  const invalidInputs = new Set(
    draft
      .filter((d) => d.percent !== undefined && invalidPercent(d.percent))
      .map((d) => d.pointId),
  );
  const changed = new Set(draft.map((d) => d.pointId));
  const {
    all,
    groups,
    group,
    active,
    visible,
    mappings: byKey,
  } = reviewGroups(plan, preview, selection);
  const firstInvalid = preview.invalid.values().next().value;
  const index = visible.findIndex((x) => x.point.id === active?.point.id);
  const invalidScore = active && invalidInputs.has(active.point.id);
  const reqValue = group ? scoreOf(group, invalidInputs) : null;
  const balanced =
    active && !invalidScore && Math.abs(active.result.sum - 1) <= 1e-6;
  function choosePoint(item: Item, scroll = false) {
    onSelection({
      ...selection,
      requirement: item.req,
      pointId: item.point.id,
    });
    if (scroll) root.current?.scrollIntoView({ block: "start" });
  }
  function record(next: DraftEdit[], key?: string) {
    if (!key || typing.current !== key)
      history.current = [...history.current.slice(-39), draft];
    typing.current = key ?? "";
    if (!next.length) history.current = [];
    if (active && active.point.id !== selection.pointId) choosePoint(active);
    setDraft(next);
    setFeedback("");
  }
  function update(
    row: SupportRow,
    change: Pick<DraftEdit, "percent" | "goalId">,
  ) {
    const { point, support } = row;
    record(
      updateDraft(draft, point.id, support, change),
      change.percent !== undefined
        ? reviewKey(point.id, support.course)
        : undefined,
    );
  }
  function distribute(point: Point, confirmOnly = false) {
    const weights = equalWeights(point.supports.length);
    const original = plan.points.find((p) => p.id === point.id);
    if (!original) return;
    record(
      original.supports.reduce(
        (acc, s, i) =>
          updateDraft(acc, point.id, s, {
            percent: percentage(
              confirmOnly ? point.supports[i].weight : weights[i],
            ),
          }),
        draft,
      ),
    );
  }
  function clear() {
    setDraft([]);
    history.current = [];
    typing.current = "";
    setFeedback("");
  }
  async function save() {
    if (disabled || !dirty || firstInvalid) return;
    setSaving(true);
    try {
      if (await onSave(preview.edits)) {
        clear();
        setFeedback("已保存核对结果，达成度已更新。");
      } else setFeedback("保存失败，修改仍保留在表内。请查看页面提示后重试。");
    } finally {
      setSaving(false);
    }
  }
  const originalRows = new Map(
    inspectMappings(plan).map((row) => [
      reviewKey(row.point.id, row.support.course),
      row,
    ]),
  );
  function cells(point: Point, support: SupportRow["support"], result: Result) {
    const key = reviewKey(point.id, support.course);
    const row = byKey.get(key);
    const original = originalRows.get(key);
    if (!row || !original) return null;
    const d = result.details.find((item) => item.course === support.course);
    const goal = selectedGoal(row);
    const percent = draftValues.get(key) ?? percentage(support.weight);
    const invalid = invalidPercent(percent);
    const score = goal ? cycle.scores[support.course]?.[goal] : null;
    const hasScore = score != null && Number.isFinite(score);
    return (
      <>
        <td className={cell + " col-span-2 font-semibold text-slate-900"}>
          {support.course}
          {support.level === "待核对" && (
            <span className="ml-1 text-[11px] text-amber-800">权重待确认</span>
          )}
        </td>
        <td className={cell}>
          <span className={label}>对应 OBJ</span>
          {locked ? (
            <span>
              {goal || support.goals.map((g) => g.id).join("、") || "待补"}
            </span>
          ) : (
            <GoalSelect
              compact
              row={row}
              value={goal}
              disabled={disabled}
              onSelect={(goalId) => update(original, { goalId })}
            />
          )}
        </td>
        <td className={cell}>
          <span className={label}>OBJ 达成度</span>
          {goal ? (
            <ObjectiveLink
              course={support.course}
              cycleId={cycle.id}
              goal={goal}
              preview={
                dirty
                  ? {
                      points: preview.points,
                      scores: cycle.scores,
                      report: preview.report,
                    }
                  : undefined
              }
            >
              {hasScore ? fmt(score) : "待补成绩"}
            </ObjectiveLink>
          ) : locked && support.goals.length > 1 ? (
            fmt(d?.value)
          ) : (
            <span className="text-amber-800">待选 OBJ</span>
          )}
          {goal && d?.errors.length ? (
            <span className="block text-[11px] text-amber-800">
              {d.errors.join("、")}
            </span>
          ) : null}
        </td>
        <td className={cell}>
          <span className={label}>支撑权重</span>
          {locked ? (
            percent + "%"
          ) : (
            <label className="relative block w-full max-w-24">
              <input
                type="number"
                inputMode="decimal"
                aria-label={
                  support.course + " 指标点 " + point.id + " 支撑权重百分比"
                }
                min={0}
                max={100}
                step="any"
                disabled={disabled}
                value={percent}
                aria-invalid={invalid}
                onChange={(e) => update(original, { percent: e.target.value })}
                onBlur={() => {
                  typing.current = "";
                }}
                className={
                  field +
                  " w-full min-w-0 [appearance:textfield] pr-6! tabular-nums [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none" +
                  (invalid ? " border-amber-600! bg-amber-50!" : "")
                }
              />
              <span
                aria-hidden
                className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-slate-600"
              >
                %
              </span>
            </label>
          )}
        </td>
        <td className={cell + " font-semibold text-slate-900 @lg:text-right"}>
          <span className={label}>加权贡献</span>
          {fmt(d && !invalid ? contribution(d) : null)}
        </td>
      </>
    );
  }
  return (
    <div ref={root} className="@container scroll-mt-20 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="按指标点状态筛选"
          className="flex flex-wrap items-center gap-4 text-xs"
        >
          {filters.map(([id, title]) => (
            <button
              key={id}
              type="button"
              aria-pressed={filter === id}
              onClick={() =>
                onSelection({ filter: id, requirement: 1, query: "" })
              }
              className={
                "inline-flex min-h-9 items-center gap-1.5 border-b-2 font-semibold " +
                (filter === id
                  ? "border-b-sky-700! text-sky-800"
                  : "border-b-transparent! text-slate-600 hover:text-sky-700")
              }
            >
              {title}
              <span
                className={
                  "rounded-md px-1.5 py-0.5 text-[11px] " +
                  (filter === id
                    ? "bg-sky-700 text-white"
                    : id !== "all" && all.some((item) => item[id])
                      ? "bg-amber-50 text-amber-800"
                      : "bg-slate-100")
                }
              >
                {all.filter((item) => item[id]).length}
              </span>
            </button>
          ))}
          {(filter === "weight" || filter === "mapping") && (
            <button
              type="button"
              className={outline}
              onClick={() => onSelection({ ...selection, filter: "all" })}
            >
              {filter === "weight" ? "权重异常" : "OBJ 待补"} ×
            </button>
          )}
        </div>
        <label className="relative w-full @lg:w-64">
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-slate-500"
          />
          <input
            type="search"
            value={query}
            className={field + " w-full py-2 pl-8"}
            placeholder="搜索毕业要求、指标点或课程"
            aria-label="搜索毕业要求、指标点或课程"
            onChange={(e) =>
              onSelection({
                ...selection,
                query: e.target.value,
                pointId: undefined,
                requirement: 1,
              })
            }
          />
        </label>
      </div>
      {dirty && (
        <div className="sticky top-14 z-20 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-950 shadow-sm">
          <div className="min-w-0 flex-1 basis-44" role="status">
            <b>试算中 · {changed.size} 个指标点未保存</b>
            {firstInvalid ? (
              <button
                type="button"
                className="block py-1 text-left font-semibold text-amber-900 underline"
                onClick={() =>
                  onSelection({
                    filter: "all",
                    query: firstInvalid,
                    requirement: Number(firstInvalid.split("-")[0]),
                  })
                }
              >
                核对 {firstInvalid} 的权重，合计须为 100%
              </button>
            ) : (
              <p className="mt-0.5">
                保存后更新达成度，受影响的课程需重新复核。原成绩保留。
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-1">
            <button
              className={compact}
              type="button"
              disabled={disabled || !history.current.length}
              onClick={() => {
                setDraft(history.current.pop() ?? []);
                setFeedback("");
              }}
            >
              <Undo2 className="size-3.5" />
              撤销
            </button>
            <button
              className={outline}
              type="button"
              disabled={disabled}
              onClick={async () => {
                if (
                  await adminConfirm({
                    title: "撤销本次核对修改",
                    message:
                      "恢复到上次保存的权重和 OBJ，所有未保存的试算修改都会清除。",
                    confirmLabel: "恢复已保存数据",
                    tone: "warning",
                  })
                )
                  clear();
              }}
            >
              <RotateCcw className="size-3.5" />
              还原
            </button>
            <button
              className={primary}
              type="button"
              disabled={disabled || !!firstInvalid}
              onClick={save}
            >
              <Save className="size-3.5" />
              {saving ? "正在保存" : "保存核对结果"}
            </button>
          </div>
        </div>
      )}
      {feedback && (
        <div
          role="status"
          className={
            "rounded-lg px-3 py-2 text-xs " +
            (dirty
              ? "bg-amber-50 text-amber-900"
              : "bg-emerald-50 text-emerald-800")
          }
        >
          {feedback}
        </div>
      )}
      {!group || !active ? (
        <div className="rounded-xl border border-slate-200 py-8 text-center text-sm text-slate-600">
          暂无匹配的指标点。
          <button
            type="button"
            className={compact}
            onClick={() =>
              onSelection({ filter: "all", query: "", requirement: 1 })
            }
          >
            清除筛选
          </button>
        </div>
      ) : (
        <div className="grid min-w-0 gap-3 @min-[46rem]:grid-cols-[25%_minmax(0,1fr)] @5xl:gap-4">
          <ReviewDirectory
            groups={groups}
            current={group}
            select={(id) =>
              onSelection({ ...selection, requirement: id, pointId: undefined })
            }
            invalid={invalidInputs}
            changed={changed}
            threshold={plan.threshold}
          />
          <section
            aria-label={group.req.name + "指标点核对"}
            className="min-w-0 space-y-4 rounded-xl border border-slate-200 bg-white p-3 @4xl:p-4 @5xl:p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="mb-1 hidden text-lg font-bold text-slate-900 @min-[46rem]:block">
                  {group.req.name}
                </h3>
                <p className="text-xs text-slate-600">
                  {group.members.length} 个指标点 · {group.courseCount}{" "}
                  门支撑课程
                </p>
              </div>
              <div
                className="flex flex-wrap items-center gap-2 text-xs text-slate-600"
                aria-live="polite"
              >
                毕业要求达成度
                <strong className="text-xl text-slate-900 tabular-nums @4xl:text-2xl">
                  {fmt(reqValue)}
                </strong>
                <span
                  className={
                    "inline-flex rounded-md px-2 py-1 font-medium " +
                    (reqValue !== null && reqValue >= plan.threshold
                      ? "bg-emerald-50"
                      : "bg-amber-50")
                  }
                >
                  {status(reqValue, plan.threshold)}
                </span>
              </div>
            </div>
            <div
              role="group"
              aria-label="选择指标点"
              className="grid grid-cols-2 gap-x-1 border-b border-slate-200 @lg:grid-cols-[repeat(auto-fit,minmax(7.5rem,1fr))]"
            >
              {group.visible.map((item) => {
                const id = item.point.id;
                const selected = id === active.point.id;
                const lowest =
                  reqValue !== null && group.req.minimum.includes(id);
                return (
                  <button
                    type="button"
                    key={id}
                    aria-pressed={selected}
                    onClick={() => choosePoint(item)}
                    className={
                      "flex min-h-11 flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-t-lg border-b-2 px-1 py-2 text-xs tabular-nums focus-visible:ring-2 focus-visible:ring-sky-500 " +
                      (selected
                        ? "border-b-sky-600! bg-sky-50 font-semibold text-sky-800"
                        : "border-b-transparent! text-slate-700 hover:bg-slate-50")
                    }
                  >
                    <strong>{id}</strong>
                    <span
                      className={
                        item.low || item.pending ? "text-amber-800" : ""
                      }
                    >
                      {item.pending ? itemHint(item) : fmt(item.result.value)}
                    </span>
                    {lowest && !item.pending && (
                      <span className="text-[11px] text-sky-700">最低</span>
                    )}
                    {changed.has(id) && (
                      <span className="size-1.5 rounded-full bg-sky-600">
                        <span className="sr-only">已修改</span>
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <div
              id={"review-point-" + active.point.id}
              className="flex flex-wrap items-center justify-between gap-2"
            >
              <p className="min-w-0 flex-1 basis-52 text-[13px] leading-6 wrap-anywhere text-slate-800">
                <strong className="mr-2 whitespace-nowrap text-sky-800">
                  指标点 {active.point.id}
                </strong>
                {active.point.description}
              </p>
              {!locked && active.point.supports.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {balanced &&
                    active.point.supports.some((s) => s.level === "待核对") && (
                      <button
                        type="button"
                        disabled={disabled}
                        className={outline}
                        onClick={() => distribute(active.point, true)}
                      >
                        确认权重
                      </button>
                    )}
                  <button
                    type="button"
                    disabled={disabled}
                    className={compact}
                    onClick={() => distribute(active.point)}
                  >
                    <SlidersHorizontal className="size-3.5" />
                    均分权重
                  </button>
                </div>
              )}
            </div>
            <div className="@container min-w-0 overflow-hidden rounded-lg border border-slate-200">
              <table
                aria-label={"指标点 " + active.point.id + " 支撑课程"}
                className="block w-full table-fixed text-left text-xs tabular-nums @lg:table"
              >
                <colgroup className="hidden @lg:table-column-group">
                  {[27, 20, 17, 19, 17].map((w, i) => (
                    <col key={i} style={{ width: w + "%" }} />
                  ))}
                </colgroup>
                <thead className="hidden bg-slate-100 text-slate-600 @lg:table-header-group">
                  <tr>
                    {[
                      "支撑课程",
                      "对应 OBJ",
                      "OBJ 达成度",
                      "支撑权重",
                      "加权贡献",
                    ].map((text) => (
                      <th
                        key={text}
                        scope="col"
                        className="px-2.5 py-2.5 font-semibold last:text-right"
                      >
                        {text}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="block divide-y divide-slate-100 @lg:table-row-group">
                  {active.point.supports.length ? (
                    active.point.supports.map((s) => (
                      <tr
                        key={reviewKey(active.point.id, s.course)}
                        className="grid grid-cols-2 gap-3 p-3 hover:bg-sky-50/30 @lg:table-row"
                      >
                        {cells(active.point, s, active.result)}
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td
                        colSpan={5}
                        className="p-4 text-center text-slate-600"
                      >
                        请在指标点管理中添加支撑课程。
                      </td>
                    </tr>
                  )}
                </tbody>
                <tfoot className="block border-t border-slate-200 bg-sky-50/60 @lg:table-footer-group">
                  <tr className="flex flex-wrap items-center justify-between gap-2 p-3 @lg:table-row">
                    <th
                      scope="row"
                      colSpan={3}
                      className="font-semibold text-slate-900 @lg:px-2.5 @lg:py-3"
                    >
                      指标点 {active.point.id} 达成度
                    </th>
                    <td
                      className={
                        "font-medium @lg:px-2.5 " +
                        (balanced ? "text-emerald-700" : "text-amber-800")
                      }
                    >
                      <span className="inline-flex items-center gap-1">
                        {invalidScore
                          ? "待核对"
                          : percentage(active.result.sum) + "%"}
                        {balanced && <Check className="size-3.5" />}
                      </span>
                    </td>
                    <td
                      className="text-right text-sm font-bold text-slate-950 @lg:px-2.5"
                      aria-live="polite"
                    >
                      {fmt(invalidScore ? null : active.result.value)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
            <Contributions item={active} invalid={invalidScore} />
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
              <span className="text-xs text-slate-600">
                当前指标点 {active.point.id}　·　{active.point.supports.length}{" "}
                门支撑课程
              </span>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  className={outline}
                  disabled={index <= 0}
                  onClick={() => choosePoint(visible[index - 1], true)}
                >
                  <ArrowLeft className="size-3.5" />
                  上一个指标点
                </button>
                <button
                  type="button"
                  className={primary}
                  disabled={index >= visible.length - 1}
                  onClick={() => choosePoint(visible[index + 1], true)}
                >
                  下一个指标点
                  <ArrowRight className="size-3.5" />
                </button>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
