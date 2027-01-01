"use client";
import { EvaluationBadge } from "./evaluation-status";

import { useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Info,
  Search,
} from "lucide-react";
import type { Report } from "@/services/accreditation/calculation.mjs";
import {
  filterCourseResults,
  groupByIndicator,
  summarizeRequirements,
  type SnapshotCourse,
} from "@/services/accreditation/course-snapshot";
import { formatAttainment } from "@/services/accreditation/helpers";
import type { Plan } from "@/services/accreditation/schemas";
import { ObjectiveLink } from "./objective-detail";
import { SnapshotPoint, formatSupportWeight } from "./snapshot-point";
import { SnapshotScopePicker } from "./snapshot-scope-picker";
import {
  RequirementCounts,
  RequirementHeader,
  RequirementRow,
} from "./requirement-breakdown";
type View = "requirements" | "courses";
const emptyFilter = { scope: "", query: "" };
const pageSize = 15;
const smallButton =
  "inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-sky-50 disabled:opacity-40";
const label = "block text-[11px] text-slate-500 @3xl:hidden";
const cell = "min-w-0 wrap-anywhere @3xl:px-3 @3xl:py-2.5";

interface WorkspaceControls<T> {
  toolbar: ReactNode;
  status: ReactNode;
  source: ReactNode;
  filterKey: string;
  resetFilters: () => void;
  count: number;
  hint?: string;
  empty?: string;
  collected: (name: string) => boolean;
  include: (row: T) => boolean;
  cells: (row: T) => ReactNode;
}

export function CourseResults<
  T extends SnapshotCourse & { teacherName?: string },
>({
  plan,
  cycleId,
  report,
  rows,
  controls,
  initialView = "requirements",
  published,
}: {
  plan: Plan;
  cycleId: string;
  report?: Report;
  rows: T[];
  controls?: WorkspaceControls<T>;
  initialView?: View;
  published: boolean;
}) {
  const [view, setView] = useState<View>(initialView);
  const [filters, setFilters] = useState({
    requirements: emptyFilter,
    courses: emptyFilter,
  });
  const scroll = useRef<HTMLDivElement>(null);
  const byRequirement = view === "requirements";
  const { scope, query } = filters[view];
  const requirement = byRequirement ? Number(scope) : 0;
  const course = byRequirement ? "" : scope;
  function updateFilter(change: Partial<typeof emptyFilter>) {
    setFilters((prev) => ({ ...prev, [view]: { ...prev[view], ...change } }));
    setPaging({ key: "", page: 1 });
    setExpanded(undefined);
    scroll.current?.scrollTo(0, 0);
  }
  const groups = useMemo(
    () => groupByIndicator(plan, rows, report),
    [plan, rows, report],
  );
  const filtered = filterCourseResults(
    rows,
    groups,
    query,
    requirement,
    course
      ? (row) => row.name === course && (!controls || controls.include(row))
      : controls?.include,
  );
  const summaries = useMemo(
    () => summarizeRequirements(plan, groups, report),
    [plan, groups, report],
  );
  const filtering = Boolean(query.trim() || scope || controls?.filterKey);
  const onlyRequirement =
    byRequirement && !query.trim() && !controls?.filterKey;
  const visibleRequirements = summaries.flatMap((item) => {
    if (requirement && item.id !== requirement) return [];
    const points = (onlyRequirement ? groups : filtered.groups).filter(
      (g) => g.reqId === item.id,
    );
    const collected =
      controls &&
      new Set(
        groups
          .filter((g) => g.reqId === item.id)
          .flatMap((g) => g.supports.map((s) => s.row.name))
          .filter(controls.collected),
      ).size;
    return !onlyRequirement && !points.length
      ? []
      : [{ item, points, collected }];
  });
  const filterKey = JSON.stringify([view, query, scope, controls?.filterKey]);
  const [expanded, setExpanded] = useState<{ key: string; ids: Set<number> }>();
  const opened =
    expanded?.key === filterKey
      ? expanded.ids
      : new Set(
          filtering && visibleRequirements.length <= 3
            ? visibleRequirements.map(({ item }) => item.id)
            : controls && !filtering && visibleRequirements.length
              ? [visibleRequirements[0].item.id]
              : [],
        );
  const allExpanded = visibleRequirements.every(({ item }) =>
    opened.has(item.id),
  );
  function toggle(id: number) {
    const ids = new Set(opened);
    if (ids.has(id)) ids.delete(id);
    else ids.add(id);
    setExpanded({ key: filterKey, ids });
  }
  const [paging, setPaging] = useState({ key: "", page: 1 });
  const pages = controls
    ? Math.max(1, Math.ceil(filtered.rows.length / pageSize))
    : 1;
  const page = paging.key === filterKey ? Math.min(paging.page, pages) : 1;
  const coursePage = controls
    ? filtered.rows.slice((page - 1) * pageSize, page * pageSize)
    : filtered.rows;
  const extra = filtered.rows.length - filtered.linkedCount;
  function switchView(mode: View) {
    setView(mode);
    scroll.current?.scrollTo(0, 0);
  }
  const tabs = (
    <div
      role="group"
      aria-label="分组方式"
      className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-semibold"
    >
      {(["requirements", "courses"] as const).map((id) => (
        <button
          key={id}
          type="button"
          aria-pressed={view === id}
          onClick={() => switchView(id)}
          className={
            "rounded-lg px-3 py-2 transition sm:px-4 " +
            (view === id
              ? "bg-sky-700 text-white shadow-xs"
              : "text-slate-600 hover:bg-white")
          }
        >
          {id === "requirements" ? "按毕业要求" : "按课程"}{" "}
          <span className="ml-1 font-medium tabular-nums">
            {id === "requirements"
              ? plan.requirements.length
              : (controls?.count ?? rows.length)}
          </span>
        </button>
      ))}
    </div>
  );
  const picker = (
    <SnapshotScopePicker
      key={view}
      requirements={byRequirement ? summaries : undefined}
      courses={rows}
      value={scope}
      onChange={(next) => updateFilter({ scope: next })}
    />
  );
  const search = (
    <label className="relative w-full min-w-0 @xl:w-72">
      <Search
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-slate-400"
      />
      <input
        type="search"
        value={query}
        aria-label={
          controls
            ? "搜索毕业要求、指标点、课程、教师或 OBJ"
            : "搜索毕业要求、指标点、课程或 OBJ"
        }
        placeholder={
          byRequirement
            ? controls
              ? "搜索要求、指标点、课程、教师或 OBJ"
              : "搜索要求、指标点、课程或 OBJ"
            : controls
              ? "搜索课程、教师、OBJ 或指标点"
              : "搜索课程、OBJ 或指标点"
        }
        onChange={(e) => updateFilter({ query: e.target.value })}
        className="h-9 w-full rounded-xl border border-slate-200 bg-white py-2 pr-3 pl-9 text-xs outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100"
      />
    </label>
  );
  const summary = (
    <div
      className="flex flex-wrap items-center gap-2 text-xs text-slate-500"
      aria-live="polite"
    >
      <span>
        {byRequirement
          ? `${visibleRequirements.length} 项毕业要求 · ${visibleRequirements.reduce((sum, row) => sum + row.points.length, 0)} 个指标点 · ${filtered.linkedCount} 门课程`
          : `${filtered.rows.length} 门课程 · ${filtered.groups.length} 个指标点 · ${visibleRequirements.length} 项毕业要求`}
      </span>
      {filtering && (
        <button
          type="button"
          className="min-h-7 font-semibold text-sky-700 hover:underline"
          onClick={() => {
            updateFilter(emptyFilter);
            controls?.resetFilters();
          }}
        >
          清空筛选
        </button>
      )}
      {byRequirement && extra > 0 && (
        <button
          type="button"
          onClick={() => {
            setFilters((prev) => ({ ...prev, courses: { scope: "", query } }));
            switchView("courses");
          }}
          className="font-semibold text-sky-700 hover:underline"
        >
          另有 {extra} 门可按课程查看
        </button>
      )}
      {byRequirement && visibleRequirements.length > 0 && (
        <button
          type="button"
          onClick={() =>
            setExpanded({
              key: filterKey,
              ids: allExpanded
                ? new Set()
                : new Set(visibleRequirements.map(({ item }) => item.id)),
            })
          }
          className="rounded-lg px-2 py-1 font-semibold text-sky-700 hover:bg-sky-50"
        >
          {allExpanded ? "全部收起" : "全部展开"}
        </button>
      )}
    </div>
  );

  function objective(name: string, id: string | null, score: number | null) {
    return id ? (
      <ObjectiveLink
        course={name}
        goal={id}
        cycleId={cycleId}
        className={
          "inline-flex min-h-6 flex-wrap items-center gap-x-2 rounded-md px-2 py-0.5 font-semibold tabular-nums " +
          (score === null
            ? "bg-slate-100 text-slate-500!"
            : score < plan.threshold
              ? "bg-rose-50 text-rose-800!"
              : "bg-indigo-50")
        }
      >
        <span className="wrap-anywhere">{id}</span>
        <span className="font-medium">{formatAttainment(score, 4, "—")}</span>
      </ObjectiveLink>
    ) : (
      <span className="font-semibold text-amber-800">OBJ 待确认</span>
    );
  }
  function courseName(row: T) {
    return (
      <td className={cell + " col-span-2 font-semibold text-slate-900"}>
        {row.name}
        {controls && row.teacherName && (
          <span className="ml-2 inline-block text-[11px] font-normal text-slate-500">
            {row.teacherName}
          </span>
        )}
      </td>
    );
  }
  function trailing(row: T) {
    if (controls) return controls.cells(row);
    return (
      <>
        <td className={cell + " text-slate-600"}>
          <span className={label}>有效参评人数</span>
          {row.participants === null ? "—" : row.participants + " 人"}
        </td>
        {!byRequirement && (
          <td
            className={`${cell} text-right font-bold ${row.minObj === null ? "text-slate-500" : row.minObj >= plan.threshold ? "text-emerald-700" : "text-rose-700"}`}
          >
            <span className={label}>最低 OBJ 值</span>
            {row.minObj == null || !Number.isFinite(row.minObj) ? (
              <EvaluationBadge status="待补齐" compact />
            ) : (
              formatAttainment(row.minObj, 4)
            )}
          </td>
        )}
      </>
    );
  }
  function heading() {
    const widths = controls
      ? byRequirement
        ? [23, 16, 10, 10, 13, 13, 15]
        : [21, 36, 14, 13, 16]
      : byRequirement
        ? [27, 25, 15, 15, 18]
        : [23, 47, 15, 15];
    const titles = [
      controls ? "支撑课程 / 任课教师" : "支撑课程",
      ...(byRequirement
        ? ["对应 OBJ 及达成度", "支撑权重", "加权贡献"]
        : ["课程目标及达成度 → 对应指标点"]),
      ...(controls
        ? ["来源 / 参评证据", "数据状态", "操作"]
        : byRequirement
          ? ["有效参评人数"]
          : ["有效参评人数", "最低 OBJ 值"]),
    ];
    return (
      <thead className="sticky top-0 z-10 hidden bg-slate-50 text-slate-500 @3xl:table-header-group">
        <tr>
          {titles.map((title, i) => (
            <th
              key={title}
              scope="col"
              style={{ width: widths[i] + "%" }}
              className="px-3 py-2 font-semibold last:text-right"
            >
              {title}
            </th>
          ))}
        </tr>
      </thead>
    );
  }
  const table =
    "block w-full table-fixed text-left text-xs tabular-nums @3xl:table";
  const body = "block divide-y divide-slate-100 @3xl:table-row-group";
  const tr =
    "grid grid-cols-2 items-center gap-x-2 gap-y-3 p-3 hover:bg-slate-50/60 @max-3xl:[&>td]:py-0! @3xl:table-row @3xl:p-0";
  return (
    <div className="@container space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {tabs}
        {controls ? (
          controls.toolbar
        ) : (
          <div className="flex w-full flex-wrap items-center gap-2 @xl:w-auto">
            {picker}
            {search}
          </div>
        )}
      </div>
      {controls && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
          {controls.status}
          <span className="text-xs text-slate-500">
            {controls.hint ??
              (byRequirement
                ? "展开毕业要求，查看指标点和支撑课程。"
                : "同一门课支撑多个指标点时，只统计一次。")}
          </span>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {controls ? (
          <div className="flex max-w-full flex-wrap items-center gap-2">
            {picker}
            {search}
            {controls.source}
          </div>
        ) : (
          byRequirement && (
            <RequirementCounts
              filtered={filtering}
              items={visibleRequirements.map(({ item }) => item)}
            />
          )
        )}
        {summary}
      </div>
      {controls && byRequirement && (
        <RequirementCounts
          filtered={filtering}
          items={visibleRequirements.map(({ item }) => item)}
        />
      )}
      <div
        ref={scroll}
        className={
          controls
            ? "space-y-3"
            : "max-h-[min(52dvh,30rem)] scroll-pt-10 space-y-3 overflow-y-auto overscroll-contain"
        }
      >
        {byRequirement ? (
          visibleRequirements.length > 0 && (
            <div className="divide-y divide-slate-200 overflow-clip rounded-xl border border-slate-200">
              <RequirementHeader
                showProgress={!!controls}
                threshold={plan.threshold}
                published={published}
              />
              {visibleRequirements.map(({ item, points, collected }) => (
                <RequirementRow<T>
                  key={filterKey + ":" + item.id}
                  item={item}
                  collected={collected}
                  points={points}
                  threshold={plan.threshold}
                  expanded={opened.has(item.id)}
                  onToggle={() => toggle(item.id)}
                  renderTable={(g) => (
                    <table className={table} aria-label={g.id + " 支撑课程"}>
                      {heading()}
                      <tbody className={body}>
                        {g.supports.map(
                          ({ row, goal, score, weight, contribution }) => (
                            <tr key={row.name} className={tr}>
                              {courseName(row)}
                              <td className={cell}>
                                <span className={label}>对应 OBJ 及达成度</span>
                                {objective(row.name, goal, score)}
                              </td>
                              <td className={cell}>
                                <span className={label}>支撑权重</span>
                                {formatSupportWeight(weight)}
                              </td>
                              <td
                                className={cell + " font-semibold text-sky-900"}
                              >
                                <span className={label}>加权贡献</span>
                                {formatAttainment(contribution, 4, "—")}
                              </td>
                              {trailing(row)}
                            </tr>
                          ),
                        )}
                      </tbody>
                    </table>
                  )}
                />
              ))}
            </div>
          )
        ) : (
          <div className="overflow-clip rounded-xl border border-slate-200">
            <table className={table} aria-label="支撑课程快照">
              {heading()}
              <tbody className={body}>
                {coursePage.map((row) => (
                  <tr key={row.name} className={tr}>
                    {courseName(row)}
                    <td className={cell + " col-span-2 space-y-1.5"}>
                      {!row.objectives.length && (
                        <span className="text-slate-500">尚未配置 OBJ</span>
                      )}
                      {row.objectives.map((o) => (
                        <div
                          key={o.id ?? "pending:"}
                          className="grid grid-cols-[minmax(0,7rem)_1rem_minmax(0,1fr)] items-center gap-1.5 @3xl:grid-cols-[minmax(0,7.5rem)_1rem_minmax(0,1fr)]"
                        >
                          {objective(row.name, o.id, o.score)}
                          <ArrowRight
                            aria-hidden
                            className="size-4 text-slate-400"
                          />
                          <div className="flex flex-wrap items-center gap-1.5">
                            {o.points.length ? (
                              o.points.map((point) => (
                                <SnapshotPoint
                                  key={point.pointId}
                                  point={point}
                                  course={row.name}
                                  requirement={
                                    plan.requirements[
                                      Number(point.pointId.split("-")[0]) - 1
                                    ]
                                  }
                                />
                              ))
                            ) : (
                              <span className="text-slate-500">
                                未关联指标点
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </td>
                    {trailing(row)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {(byRequirement
          ? !visibleRequirements.length
          : !filtered.rows.length) && (
          <p className="py-8 text-center text-xs text-slate-500">
            {controls?.empty ??
              (byRequirement
                ? "暂无匹配的毕业要求，请调整筛选条件。"
                : "未找到匹配的课程，请调整筛选条件。")}
          </p>
        )}
      </div>
      {!byRequirement && pages > 1 && (
        <div className="flex flex-wrap items-center justify-end gap-2 text-xs text-slate-600">
          第 {page} / {pages} 页
          <button
            type="button"
            disabled={page === 1}
            className={smallButton}
            onClick={() => setPaging({ key: filterKey, page: page - 1 })}
          >
            <ChevronLeft className="size-3.5" />
            上一页
          </button>
          <button
            type="button"
            disabled={page === pages}
            className={smallButton}
            onClick={() => setPaging({ key: filterKey, page: page + 1 })}
          >
            下一页
            <ChevronRight className="size-3.5" />
          </button>
        </div>
      )}
      <p className="flex items-start gap-1.5 text-xs leading-5 text-slate-500">
        <Info aria-hidden className="mt-0.5 size-3.5 shrink-0" />
        {byRequirement
          ? "毕业要求取下属指标点的最低达成度。加权贡献 = OBJ 达成度 × 支撑权重。筛选不改变计算结果。"
          : "点击指标点编号，查看指标点说明和本课程的支撑权重。"}
      </p>
    </div>
  );
}
