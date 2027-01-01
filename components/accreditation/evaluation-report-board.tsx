"use client";
import { EvaluationBadge } from "./evaluation-status";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeftRight,
  ClipboardCheck,
  Download,
  FolderOpen,
  TrendingUp,
} from "lucide-react";
import type { Report } from "@/services/accreditation/calculation.mjs";
import {
  formatAttainment,
  previewMinimum,
} from "@/services/accreditation/helpers";
import {
  cohortYear,
  newestFirst,
} from "@/services/accreditation/evaluation-cycles";
import { requirementTitle as shortName } from "@/services/accreditation/requirement-comparison";
import {
  comparisonBarValue,
  comparisonDelta,
  comparisonLabels,
  comparisonStats,
  distanceToThreshold,
  matchedRequirements,
  storedChoices,
  pairKey,
  resultSide,
  scoreState,
  type ComparisonExport,
  type MappingChoice,
  type Requirement,
  type ResultSide,
} from "@/services/accreditation/cohort-results";
import type { Cycle, State } from "@/services/accreditation/schemas";
import { RequirementComparisonChart } from "./requirement-comparison-chart";
import { CohortResultDetails, type ResultRow } from "./cohort-result-details";
import { EvaluationReportEntry } from "./evaluation-report-entry";
import { ImprovementTasks } from "./improvement-tasks";
import { SupervisionBoard, useSupervisionData } from "./supervision-board";

const card = "min-w-0 rounded-xl border border-slate-200 bg-white shadow-xs";
const btn =
  "inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800 disabled:opacity-50";
const link =
  "inline-flex min-h-8 items-center gap-1 text-xs font-semibold text-sky-700 hover:text-sky-900 disabled:opacity-40";

function CohortPicker({
  all,
  selectedId,
  secondary,
  otherId,
  disabled,
  onChange,
}: {
  all: Pick<Cycle, "id" | "name">[];
  selectedId?: string;
  secondary?: boolean;
  otherId?: string;
  disabled: boolean;
  onChange: (id: string) => void;
}) {
  const title = secondary ? "对比届次" : "评价届次";
  return (
    <label className="flex min-w-0 flex-col gap-1.5 text-xs text-slate-600 sm:flex-row sm:items-center sm:gap-2">
      <span className="shrink-0">{title}</span>
      <select
        aria-label={title}
        value={selectedId ?? ""}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className={
          "h-9 w-30 min-w-0 max-w-full cursor-pointer truncate rounded-lg border px-2 text-xs font-medium text-slate-900 outline-sky-600 " +
          (secondary
            ? "border-slate-200 bg-white"
            : "border-sky-200 bg-sky-50/40")
        }
      >
        {secondary && <option value="">不对比</option>}
        {all.map((c) => {
          const year = cohortYear(c.name);
          const hint = selectedId ? "交换两个届次" : "当前届";
          return (
            <option
              key={c.id}
              value={c.id}
              disabled={!selectedId && c.id === otherId}
              title={c.id === otherId ? hint : undefined}
            >
              {year ? `${year}级` : c.name}
            </option>
          );
        })}
      </select>
    </label>
  );
}

type BoardProps = {
  supervision?: {
    role: "major" | "college";
    workspaceId: string;
    taskId: string | null;
    fromArchives: boolean;
  };
  state: State;
  cycle: Cycle;
  report: Report;
  busy: boolean;
  readOnly: boolean;
  onBackToInstances: () => void;
  onReview: () => void;
  onCycleChange: (id: string) => void;
  onExportReport?: (comparison?: ComparisonExport) => void;
  mappingError?: string;
  onSaveMapping: (
    cycleId: string,
    comparisonCycleId: string,
    requirementId: number,
    comparisonRequirementId: number | null,
    reset: boolean,
  ) => Promise<boolean>;
  onAssignTask: (courseName: string) => void;
  onAcceptTask: (courseName: string, taskId: string) => void;
};

export function EvaluationReportBoard(props: BoardProps) {
  const {
    state,
    cycle,
    report,
    busy,
    onCycleChange,
    onBackToInstances,
    onReview,
    onExportReport,
  } = props;
  const scope = props.supervision;
  const college = scope?.role === "college";
  const focusId = scope?.taskId;
  type View = "results" | "tasks" | "college";
  const [view, setView] = useState<View>(
    college && (!scope.fromArchives || focusId)
      ? "college"
      : focusId
        ? "tasks"
        : "results",
  );
  useEffect(() => {
    if (focusId) setView(college ? "college" : "tasks");
  }, [focusId, college]);
  const taskTab = view === "tasks";
  const major = scope?.role === "major";
  const supervision = useSupervisionData(
    major
      ? { role: "major", workspaceId: scope.workspaceId, cycleId: cycle.id }
      : undefined,
    focusId,
  );
  function selectView(next: View) {
    if (next === view) return;
    if (focusId) {
      const url = new URL(window.location.href);
      url.searchParams.delete("taskId");
      window.history.replaceState(null, "", url);
    }
    if (next === "tasks" && major) supervision.refresh();
    setView(next);
  }
  // 主届次以工作区成功加载的结果为准。网络失败时两个选择框仍与表内数据一致。
  const [pair, setPair] = useState({ left: cycle.id, right: "" });
  const rightId = cycle.id === pair.right ? pair.left : pair.right;
  const baselineCycle = state.cycles.find(
    (c) => c.id === rightId && c.id !== cycle.id,
  );
  const all = useMemo(
    () => [...state.cycles].sort(newestFirst),
    [state.cycles],
  );
  const current = resultSide(state, cycle, report);
  const comparison = useMemo(() => {
    if (!baselineCycle) return {};
    try {
      return { side: resultSide(state, baselineCycle) };
    } catch {
      return { error: "无法读取该届结果，请刷新或选择其他届次。" };
    }
  }, [state, baselineCycle]);
  const baseline = comparison.side;
  const key = baseline ? pairKey(current, baseline) : "";
  const choices = baseline ? storedChoices(state, current, baseline) : [];
  function switchPrimary(id: string) {
    if (!id || id === cycle.id || busy) return;
    setPair({ left: cycle.id, right: baselineCycle?.id ?? "" });
    onCycleChange(id);
  }
  const open =
    (cycle.tasks ?? []).filter((t) => !t.done).length +
    (supervision.data?.tasks.filter((t) => t.status !== "closed").length ?? 0);
  const tabStyle = (active: boolean) =>
    "inline-flex min-h-12 items-center gap-1.5 border-b-2 text-sm font-semibold sm:min-h-14 " +
    (active
      ? "border-sky-700! text-sky-700"
      : "border-transparent! text-slate-600 hover:text-sky-700");
  return (
    <div className="min-w-0 space-y-4" data-testid="cohort-results">
      <div
        className={
          card +
          " flex flex-wrap items-center justify-between gap-x-4 px-3 sm:px-5"
        }
      >
        <div className="flex flex-wrap gap-x-4">
          {college && (
            <button
              type="button"
              aria-pressed={view === "college"}
              className={tabStyle(view === "college")}
              onClick={() => selectView("college")}
            >
              <ClipboardCheck className="size-4" aria-hidden />
              本院督办
            </button>
          )}
          <button
            type="button"
            aria-pressed={view === "results"}
            className={tabStyle(view === "results")}
            onClick={() => selectView("results")}
          >
            <TrendingUp className="size-4" aria-hidden />
            历届对比
          </button>
          <button
            type="button"
            aria-pressed={taskTab}
            className={tabStyle(taskTab)}
            onClick={() => selectView("tasks")}
          >
            <ClipboardCheck className="size-4" aria-hidden />
            {college ? "课程改进" : "改进任务"}{" "}
            {(!major || supervision.data) && (
              <span
                title="未办结任务"
                className="rounded-full bg-slate-100 px-2 text-xs"
              >
                {open}
              </span>
            )}
          </button>
        </div>
        {view !== "college" && (
          <div className="flex min-w-0 items-end gap-2 py-3 sm:items-center sm:gap-4">
            <CohortPicker
              all={all}
              selectedId={cycle.id}
              otherId={baselineCycle?.id}
              disabled={busy}
              onChange={switchPrimary}
            />
            {!taskTab && (
              <>
                {baselineCycle && (
                  <button
                    type="button"
                    aria-label="交换两个届次"
                    title="交换两个届次"
                    disabled={busy}
                    onClick={() => switchPrimary(baselineCycle.id)}
                    className={btn + " h-9 shrink-0 !px-2 text-sky-700"}
                  >
                    <ArrowLeftRight className="size-4" />
                    <span className="hidden lg:inline">交换</span>
                  </button>
                )}
                <CohortPicker
                  secondary
                  all={all}
                  selectedId={baselineCycle?.id}
                  otherId={cycle.id}
                  disabled={busy}
                  onChange={(id) =>
                    id === cycle.id && baselineCycle
                      ? switchPrimary(baselineCycle.id)
                      : setPair({ left: cycle.id, right: id })
                  }
                />
              </>
            )}
          </div>
        )}
      </div>
      {view === "college" && college ? (
        <SupervisionBoard
          role="college"
          workspaceId={scope.workspaceId}
          cycleId={cycle.id}
        />
      ) : taskTab ? (
        <ImprovementTasks
          key={JSON.stringify([cycle.id, focusId])}
          supervision={major ? supervision : undefined}
          focusId={major ? focusId : undefined}
          onRefresh={() => onCycleChange(cycle.id)}
          cycle={cycle}
          busy={busy}
          readOnly={props.readOnly}
          onAccept={props.onAcceptTask}
        />
      ) : comparison.error || current.blank || baseline?.blank ? (
        <p
          className={card + " p-8 text-center text-sm text-slate-600"}
          role="status"
        >
          {comparison.error ??
            (current.blank ? current.name : baseline?.name) +
              "尚未上传培养方案，请先完成评价准备或选择其他届次。"}
        </p>
      ) : (
        <Results
          key={JSON.stringify([current.id, baseline?.id, key])}
          current={current}
          baseline={baseline}
          busy={busy}
          choices={choices}
          mappingError={props.mappingError}
          confirm={
            props.readOnly || !baseline
              ? undefined
              : (choice, reset) => {
                  if (choice.left !== null)
                    return props.onSaveMapping(
                      current.id,
                      baseline.id,
                      choice.left,
                      choice.right,
                      reset,
                    );
                  // 交换后，先前确认无对应项的毕业要求只在右侧。
                  if (choice.right !== null)
                    return props.onSaveMapping(
                      baseline.id,
                      current.id,
                      choice.right,
                      null,
                      reset,
                    );
                  return Promise.resolve(false);
                }
          }
          onAssign={props.readOnly ? undefined : props.onAssignTask}
          onExport={
            onExportReport
              ? () =>
                onExportReport(
                  baselineCycle ? { cycle: baselineCycle, choices } : undefined,
                )
              : undefined
          }
        />
      )}
      {view === "results" && (
        <div className="flex flex-wrap justify-end gap-3">
          {(cycle.phase === "已发布" ||
            cycle.locked ||
            cycle.phase === "历史补录") && (
            <EvaluationReportEntry
              state={state}
              cycle={cycle}
              report={report}
              variant={cycle.phase === "历史补录" ? "historical" : "published"}
            />
          )}
          <button className={link} type="button" aria-haspopup="dialog" onClick={onReview}>
            审核记录
          </button>
          <button className={btn} type="button" onClick={onBackToInstances}>
            <FolderOpen className="size-4" />
            历届评价档案
          </button>
        </div>
      )}
    </div>
  );
}
function Summary({
  current,
  baseline,
  rows,
}: {
  current: ResultSide;
  baseline?: ResultSide;
  rows: ResultRow[];
}) {
  const reqs = current.report.requirements;
  const passed = reqs.filter(
    (r) => r.value !== null && r.value >= current.threshold,
  ).length;
  const missed = reqs.filter(
    (r) => r.value !== null && r.value < current.threshold,
  ).length;
  const waiting = reqs.length - passed - missed;
  const lowest = previewMinimum(current.report);
  const stats = comparisonStats(rows.filter((row) => row.kind !== "single"));
  const worst = reqs.find((r) => r.value === lowest);
  return (
    <section
      aria-label="达成度统计"
      aria-live="polite"
      className={
        card +
        " grid grid-cols-2 gap-y-3 py-3 text-xs text-slate-600 sm:grid-cols-4 [&_strong]:mt-1 [&_strong]:block [&_strong]:text-lg [&_strong]:tabular-nums sm:[&_strong]:text-xl [&>div]:min-w-0 [&>div]:border-slate-200 [&>div]:px-3 sm:[&>div]:px-5 sm:[&>div+div]:border-l [&>div:nth-child(even)]:border-l"
      }
    >
      <div>
        {current.name}达标毕业要求
        <strong className="text-emerald-700">
          {passed} / {reqs.length}{" "}
          <small className="text-xs font-medium">项</small>
        </strong>
      </div>
      {baseline ? (
        <>
          <div>
            高于{baseline.name}的可比项
            <strong className="text-sky-700">
              {stats.compared ? stats.higher + " / " + stats.compared : "—"}
            </strong>
          </div>
          <div>
            可比项平均差值
            <strong
              className={
                (stats.mean ?? 0) < 0 ? "text-orange-700" : "text-emerald-700"
              }
            >
              {stats.mean === null
                ? "—"
                : (stats.mean > 0 ? "+" : "") + stats.mean.toFixed(4)}
            </strong>
          </div>
        </>
      ) : (
        <>
          <div>
            未达标毕业要求
            <strong className={missed ? "text-orange-700" : "text-emerald-700"}>
              {missed}{" "}
              <small className="text-xs font-medium">
                项{waiting ? " · " + waiting + " 项待完成" : ""}
              </small>
            </strong>
          </div>
          <div>
            {current.status === "历史补录" ? "参考达标线" : "本届达标线"}
            <strong className="text-sky-700">{current.threshold}</strong>
          </div>
        </>
      )}
      <div>
        {current.name}最低达成度
        <strong
          className={
            "truncate " +
            (lowest === null
              ? "text-slate-600"
              : lowest < current.threshold
                ? "text-orange-700"
                : "text-emerald-700")
          }
        >
          {formatAttainment(lowest)}{" "}
          {worst && lowest !== null && (
            <small className="text-xs font-normal text-slate-500">
              {shortName(worst.name)}
            </small>
          )}
        </strong>
      </div>
    </section>
  );
}

type Filter =
  "all" | "达标" | "未达标" | "待完成" | keyof typeof comparisonLabels;
function Results({
  current,
  baseline,
  busy,
  onAssign,
  onExport,
  choices,
  confirm,
  mappingError,
}: {
  current: ResultSide;
  baseline?: ResultSide;
  busy: boolean;
  onAssign?: BoardProps["onAssignTask"];
  onExport?: () => void;
  choices: MappingChoice[];
  confirm?: (choice: MappingChoice, reset: boolean) => Promise<boolean>;
  mappingError?: string;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const [selected, setSelected] = useState<number | null>(null);
  const [detail, setDetail] = useState<string>();
  const rows: ResultRow[] = baseline
    ? matchedRequirements(current, baseline, choices)
    : current.report.requirements.map((r) => ({
        left: [r],
        right: [],
        reason: "",
        delta: null,
        kind: "single",
      }));
  const rowKey = (row: ResultRow) =>
    JSON.stringify([row.left.map((x) => x.id), row.right.map((x) => x.id)]);
  const status = (row: ResultRow) =>
    row.kind === "single"
      ? scoreState(row.left[0].value, current.threshold)
      : row.kind;
  const selectedRow = rows.find((r) => rowKey(r) === detail);
  const savedChoice = (row: ResultRow) =>
    choices.find((c) =>
      c.left !== null
        ? row.left.some((r) => r.id === c.left)
        : row.right.some((r) => r.id === c.right),
    );
  const filters: Filter[] = baseline
    ? ["all", "direct", "refer", "pending", "split", "absent"]
    : ["all", "达标", "未达标", "待完成"];
  const visible =
    filter === "all" ? rows : rows.filter((r) => status(r) === filter);
  const points = current.report.requirements.flatMap((r) => {
    const row = rows.find((x) => x.left.some((y) => y.id === r.id));
    if (filter === "direct" && row?.kind !== "direct") return [];
    return [
      {
        id: r.id,
        name: shortName(r.name),
        value: r.value,
        previous: comparisonBarValue(row),
        hint:
          row && row.kind !== "single" && row.kind !== "direct"
            ? comparisonLabels[row.kind]
            : undefined,
      },
    ];
  });
  const switchFilter = (f: Filter) => {
    setFilter(f);
    setSelected(null);
  };
  const focusRow = (id: number) => {
    if (selected === id) {
      setSelected(null);
      return;
    }
    if (!visible.some((r) => r.left.some((x) => x.id === id))) setFilter("all");
    setSelected(id);
    requestAnimationFrame(() =>
      document.getElementById("cohort-req-" + id)?.scrollIntoView({
        block: "nearest",
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
      }),
    );
  };
  const pending = rows.filter((r) => r.kind === "pending");
  const byStatus = (f: Filter) =>
    f === "all" ? rows.length : rows.filter((r) => status(r) === f).length;
  const label = (f: Filter) =>
    f === "all"
      ? "全部"
      : f === "达标"
        ? "已达标"
        : f === "未达标" || f === "待完成"
          ? f
          : comparisonLabels[f];
  return (
    <>
      <Summary current={current} baseline={baseline} rows={rows} />
      {(current.status === "历史补录" || baseline?.status === "历史补录") && (
        <div className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
          历史补录仅保留汇总分，达标线仅作参考，未补齐的指标点和支撑课程不参与直接对比。
        </div>
      )}
      <RequirementComparisonChart
        current={current}
        baseline={baseline}
        rows={points}
        selected={selected}
        onSelect={focusRow}
        onlyDirect={filter === "direct"}
        onOnlyDirectChange={(only) => switchFilter(only ? "direct" : "all")}
      />
      <section className={card + " p-3 sm:p-5"}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              {baseline ? "毕业要求对应明细" : "毕业要求达成明细"}
            </h3>
            {baseline && (
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                {rows.length > 0 &&
                rows.every((row) => row.kind === "direct") ? (
                  <>
                    两届共 {rows.length}{" "}
                    项毕业要求，已全部对应。点击明细查看两届的指标点和支撑课程。
                  </>
                ) : (
                  <>
                    {current.name}共 {current.report.requirements.length} 项，
                    {baseline.name}共 {baseline.report.requirements.length} 项。
                    {byStatus("direct")} 项可直接比较，其余不计入差值统计。
                  </>
                )}
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-3">
            {confirm && pending.length > 0 && (
              <button
                type="button"
                className={btn + " !border-sky-700 !bg-sky-700 !text-white"}
                onClick={() => setDetail(rowKey(pending[0]))}
              >
                核对 {pending.length} 项对应关系
              </button>
            )}
            {onExport && (
              <button
                type="button"
                className={link}
                disabled={busy}
                onClick={onExport}
              >
                <Download aria-hidden className="size-3.5" />
                {baseline ? "导出对比 CSV" : "导出本届 CSV"}
              </button>
            )}
          </div>
        </div>
        <div className="my-3 flex w-fit max-w-full flex-wrap rounded-lg bg-slate-100 p-1 text-xs">
          {filters.map((f) => {
            const n = byStatus(f);
            return (
              (n > 0 || f === filter || f === "all" || f === "未达标") && (
                <button
                  key={f}
                  type="button"
                  aria-pressed={f === filter}
                  className={
                    "min-h-7 rounded-md px-2.5 font-medium " +
                    (f === filter
                      ? "bg-sky-700 text-white"
                      : "text-slate-600 hover:bg-white")
                  }
                  onClick={() => switchFilter(f)}
                >
                  {label(f)} {n}
                </button>
              )
            );
          })}
        </div>
        <table
          data-testid="requirement-rows"
          className="block w-full text-left text-xs text-slate-700 tabular-nums md:table"
        >
          <thead className="hidden bg-slate-50 text-slate-600 md:table-header-group [&_th]:px-3 [&_th]:py-2.5 [&_th]:font-semibold">
            <tr>
              {baseline ? (
                <>
                  {[current, baseline].map((side) => (
                    <th
                      key={side.id}
                      className="w-1/3 rounded-tl-lg border-r border-slate-200 first:bg-sky-50"
                    >
                      <span className="text-sm text-slate-900">
                        {side.name} · {side.version}
                      </span>
                      <span className="mt-1 block font-normal">
                        <EvaluationBadge status={side.status} compact />{" "}
                        {side.status === "历史补录" ? "参考线" : "达标线"}{" "}
                        {side.threshold}
                      </span>
                    </th>
                  ))}
                  <th>对比结果</th>
                </>
              ) : (
                <>
                  <th>毕业要求</th>
                  <th>达成度</th>
                  <th>达标情况</th>
                  <th>距达标线</th>
                  <th>最低指标点</th>
                </>
              )}
              <th className="rounded-tr-lg text-right">操作</th>
            </tr>
          </thead>
          <tbody className="block divide-y divide-slate-100 md:table-row-group">
            {visible.map((row) => {
              const active = row.left.some((r) => r.id === selected);
              const primary = row.left[0];
              const first = primary ?? row.right[0];
              const action =
                row.kind === "pending" && confirm
                  ? "核对对应"
                  : row.kind === "split"
                    ? "查看拆分"
                    : row.kind === "absent"
                      ? "查看要求"
                      : "查看明细";
              return (
                <tr
                  key={rowKey(row)}
                  className={
                    "grid grid-cols-2 items-center gap-2 py-3 md:table-row md:[&>td]:px-3 md:[&>td]:py-3 " +
                    (active
                      ? "bg-sky-50 shadow-[inset_3px_0_#0284c7]"
                      : "hover:bg-slate-50")
                  }
                >
                  {baseline && row.kind !== "single" ? (
                    <>
                      <PairCell items={row.left} side={current} />
                      <PairCell items={row.right} side={baseline} secondary />
                      <td>
                        {row.kind === "direct" ? (
                          <b
                            className={
                              row.delta === 0
                                ? "text-slate-600"
                                : (row.delta ?? 0) > 0
                                  ? "text-emerald-700"
                                  : "text-orange-700"
                            }
                          >
                            {comparisonDelta(row.delta)}
                          </b>
                        ) : (
                          <>
                            <span
                              className={
                                row.kind === "pending"
                                  ? "font-semibold text-amber-800"
                                  : "font-semibold text-slate-700"
                              }
                            >
                              {comparisonLabels[row.kind]}
                            </span>
                            <div className="mt-1 text-xs text-slate-500">
                              {row.reason}
                            </div>
                          </>
                        )}
                        {row.notice && (
                          <div className="mt-1 text-xs text-slate-600">
                            {row.notice}
                          </div>
                        )}
                        {savedChoice(row) && (
                          <div className="mt-1 text-xs font-medium text-emerald-700">
                            已核对
                          </div>
                        )}
                      </td>
                    </>
                  ) : (
                    <SingleCells item={first} threshold={current.threshold} />
                  )}
                  <td className="text-right whitespace-nowrap">
                    <button
                      type="button"
                      aria-label={
                        primary
                          ? "查看毕业要求" + primary.id + "明细"
                          : "查看对比届毕业要求" + first.id + "明细"
                      }
                      className={link}
                      onClick={() => setDetail(rowKey(row))}
                    >
                      {action} →
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!visible.length && (
          <p role="status" className="py-6 text-center text-sm text-slate-500">
            当前筛选下没有毕业要求。
          </p>
        )}
        {baseline && (
          <p className="mt-3 text-xs leading-relaxed text-slate-500">
            按各届自己的达标线判定。试算仅供参考，未出分的项目不按零分计算。
            {choices.length
              ? "已核对 " +
                choices.length +
                " 项，再次选择或交换这两届时自动沿用。"
              : ""}
          </p>
        )}
      </section>
      {selectedRow && (
        <CohortResultDetails
          row={selectedRow}
          rows={rows}
          current={current}
          baseline={baseline}
          onAssign={onAssign}
          busy={busy}
          savedChoice={savedChoice(selectedRow)}
          mappingError={mappingError}
          onConfirm={
            confirm &&
            (async (choice, reset) => {
              if (!(await confirm(choice, reset))) return false;
              setDetail(undefined);
              switchFilter("all");
              setSelected(choice.left);
              return true;
            })
          }
          onClose={() => setDetail(undefined)}
        />
      )}
    </>
  );
}

function PairCell({
  items,
  side,
  secondary = false,
}: {
  items: Requirement[];
  side: ResultSide;
  secondary?: boolean;
}) {
  return (
    <td className="col-span-2 space-y-1.5 border-slate-200 md:border-r">
      <span className="mr-2 text-slate-500 md:hidden">{side.name}</span>
      {items.length ? (
        items.map((r) => (
          <div
            key={r.id}
            id={secondary ? undefined : "cohort-req-" + r.id}
            className="flex scroll-mt-24 items-baseline gap-2"
          >
            <span className="text-slate-500">
              {String(r.id).padStart(2, "0")}
            </span>
            <span className="flex-1 font-medium wrap-anywhere" title={r.name}>
              {shortName(r.name)}
            </span>
            <strong
              className={
                r.value !== null && r.value < side.threshold
                  ? "text-orange-700"
                  : secondary
                    ? "font-normal text-slate-600"
                    : "text-slate-900"
              }
            >
              {formatAttainment(r.value)}
            </strong>
          </div>
        ))
      ) : (
        <span className="text-slate-500">—　无对应项</span>
      )}
    </td>
  );
}
function SingleCells({
  item,
  threshold,
}: {
  item: Requirement;
  threshold: number;
}) {
  const state = scoreState(item.value, threshold);
  return (
    <>
      <td
        id={"cohort-req-" + item.id}
        className="scroll-mt-24 font-semibold text-slate-900"
      >
        <span className="mr-2 font-medium text-slate-500">
          {String(item.id).padStart(2, "0")}
        </span>
        {shortName(item.name)}
      </td>
      <td className="text-right font-bold md:text-left">
        {formatAttainment(item.value)}
      </td>
      <td>
        <span
          className={
            "rounded-md px-2 py-1 font-medium " +
            (state === "待完成"
              ? "bg-slate-100 text-slate-600"
              : state === "达标"
                ? "bg-emerald-50 text-emerald-700"
                : "bg-orange-50 text-orange-800")
          }
        >
          {state}
        </span>
      </td>
      <td className="text-right md:text-left">
        {distanceToThreshold(item.value, threshold)}
      </td>
      <td>
        <span className="text-slate-500 md:hidden">最低指标点 </span>
        {item.minimum.join("、") || "—"}
      </td>
    </>
  );
}
