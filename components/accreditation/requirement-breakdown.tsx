"use client";

import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { formatAttainment } from "@/services/accreditation/helpers";
import {
  defaultIndicator,
  type IndicatorGroup,
  type RequirementSummary,
  type SnapshotCourse,
} from "@/services/accreditation/course-snapshot";
import { formatSupportWeight } from "./snapshot-point";

const statusTone = {
  达标: "bg-emerald-100 text-emerald-800",
  未达标: "bg-amber-100 text-amber-800",
  待完成: "bg-slate-100 text-slate-600",
};
const grid =
  "items-center gap-2 px-3 py-3 text-xs @3xl:grid-cols-[minmax(0,1.3fr)_4.5rem_5rem_minmax(9rem,1fr)_5.25rem_4rem_1rem] @4xl:gap-4 @4xl:px-4";
const progressGrid =
  "items-center gap-2 px-3 py-3 text-xs @3xl:grid-cols-[minmax(0,1.3fr)_4rem_4.5rem_5.5rem_minmax(9rem,1fr)_4rem_1rem] @4xl:gap-4 @4xl:px-4 @5xl:grid-cols-[minmax(0,1.3fr)_4.5rem_5rem_6rem_minmax(9rem,1fr)_5.25rem_4rem_1rem]";
const chip =
  "rounded-full px-2 py-1 text-center text-[11px] font-semibold whitespace-nowrap ";

export function RequirementCounts({
  items,
  filtered,
}: {
  items: RequirementSummary[];
  filtered?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <strong>{filtered ? "匹配的毕业要求" : "全部毕业要求"}</strong>
      {(["达标", "未达标", "待完成"] as const).map((status) => (
        <span key={status} className={chip + statusTone[status]}>
          {items.filter((i) => i.status === status).length} 项{status}
        </span>
      ))}
    </div>
  );
}

export function RequirementHeader({
  threshold,
  published,
  showProgress,
}: {
  showProgress?: boolean;
  threshold: number;
  published: boolean;
}) {
  return (
    <div
      className={
        (showProgress ? progressGrid : grid) +
        " hidden bg-slate-50 text-center font-semibold text-slate-600 @3xl:grid"
      }
    >
      <span className="text-left">毕业要求</span>
      <span>指标点</span>
      <span>支撑课程</span>
      {showProgress && <span>已收齐 / 总数</span>}
      <span className="flex flex-wrap justify-between gap-1">
        {published ? "达成度" : "达成度试算"}
        <span className="text-[11px] font-normal">阈值 {threshold}</span>
      </span>
      <span className={showProgress ? "hidden @5xl:block" : ""}>
        最低指标点
      </span>
      <span>状态</span>
    </div>
  );
}

export function RequirementRow<T extends SnapshotCourse>({
  item,
  collected,
  threshold,
  points,
  expanded,
  onToggle,
  renderTable,
}: {
  item: RequirementSummary;
  collected?: number;
  threshold: number;
  points: IndicatorGroup<T>[];
  expanded: boolean;
  onToggle: () => void;
  renderTable: (group: IndicatorGroup<T>) => ReactNode;
}) {
  const id = useId();
  const low = item.status === "未达标";
  return (
    <section aria-label={"毕业要求 " + item.id + " " + item.name}>
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={expanded ? id : undefined}
        onClick={onToggle}
        className={`${collected !== undefined ? progressGrid : grid} grid w-full grid-cols-[minmax(0,1fr)_auto_1rem] text-left tabular-nums transition hover:bg-sky-50 focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-inset ${expanded ? "bg-sky-50" : "bg-white"}`}
      >
        <span className="flex min-w-0 items-center gap-2 text-[13px] font-bold wrap-anywhere text-slate-900 @4xl:text-sm">
          <span
            className={
              "shrink-0 rounded-md px-2 py-1 text-xs " +
              (expanded ? "bg-sky-700 text-white" : "bg-sky-50 text-sky-800")
            }
          >
            {collected !== undefined && "GR"}
            {String(item.id).padStart(2, "0")}
          </span>
          {item.name}
        </span>
        <span className="hidden text-center text-slate-600 @3xl:block">
          {item.pointCount} 个
        </span>
        <span className="hidden text-center text-slate-600 @3xl:block">
          {item.courseCount} 门
        </span>
        {collected !== undefined && (
          <span className="hidden text-center text-slate-700 @3xl:block">
            <span className="sr-only">支撑课程已收齐 </span>
            {collected} / {item.courseCount}
          </span>
        )}
        <span className="flex items-center gap-2 @max-3xl:col-start-1 @max-3xl:row-start-2">
          <span
            className="relative h-1.5 min-w-0 flex-1 rounded-full bg-slate-200"
            aria-hidden
          >
            {item.value !== null && (
              <span
                className={
                  "block h-full rounded-full " +
                  (low ? "bg-amber-500" : "bg-sky-600")
                }
                style={{ width: item.value * 100 + "%" }}
              />
            )}
            <span
              className="absolute -inset-y-1 w-0.5 rounded-full bg-slate-500"
              style={{ left: threshold * 100 + "%" }}
            />
          </span>
          <span className="sr-only">达成度</span>
          <strong
            className={
              "min-w-14 text-right text-[15px] " +
              (item.value === null
                ? "text-slate-400"
                : low
                  ? "text-amber-700"
                  : "text-sky-800")
            }
          >
            {formatAttainment(item.value, 4, "—")}
          </strong>
        </span>
        <span
          className={
            [
              "text-center font-semibold wrap-anywhere @max-3xl:col-span-2 @max-3xl:row-start-2 @max-3xl:text-right @max-3xl:text-[11px]",
              collected !== undefined ? "@3xl:hidden @5xl:block" : "",
              low ? "text-amber-700" : "text-slate-600",
            ].join(" ")
          }
        >
          <span className="sr-only">最低指标点</span>
          {item.minimum.length > 0 ? (
            <>
              <span className="@3xl:hidden">最低 </span>
              {item.minimum.join("、")}
            </>
          ) : (
            "—"
          )}
        </span>
        <span
          className={
            chip +
            statusTone[item.status] +
            " @max-3xl:col-start-2 @max-3xl:row-start-1"
          }
        >
          {item.status}
        </span>
        <ChevronDown
          aria-hidden
          className={
            "size-4 text-slate-500 transition-transform @max-3xl:col-start-3 @max-3xl:row-start-1 " +
            (expanded ? "" : "-rotate-90")
          }
        />
        <span className="col-span-full text-[11px] text-slate-500 @3xl:hidden">
          {item.pointCount} 个指标点 ·{" "}
          {collected !== undefined
            ? "支撑课程已收齐 " + collected + " / " + item.courseCount + " 门"
            : item.courseCount + " 门支撑课程"}{" "}
          · 阈值 {threshold}
        </span>
      </button>
      {expanded && (
        <div
          id={id}
          className="space-y-3 border-t border-slate-200 bg-slate-50/70 p-2.5 @3xl:p-4"
        >
          <PointSelector
            item={item}
            points={points}
            threshold={threshold}
            renderTable={renderTable}
          />
        </div>
      )}
    </section>
  );
}

function PointSelector<T extends SnapshotCourse>({
  item,
  points,
  threshold,
  renderTable,
}: {
  item: RequirementSummary;
  points: IndicatorGroup<T>[];
  threshold: number;
  renderTable: (group: IndicatorGroup<T>) => ReactNode;
}) {
  const [selection, select] = useState<string>();
  const active =
    points.find((p) => p.id === selection) ?? defaultIndicator(item, points);
  const panelId = useId();
  if (!active)
    return (
      <p className="py-2 text-center text-xs text-slate-500">
        该毕业要求暂无指标点。
      </p>
    );
  const status =
    active.value === null
      ? "待完成"
      : active.value < threshold
        ? "未达标"
        : "达标";
  return (
    <>
      <div
        role="group"
        aria-label={item.name + "的指标点"}
        className="grid grid-cols-2 gap-2 @xl:grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))]"
      >
        {points.map((p) => {
          const low = p.value !== null && p.value < threshold;
          return (
            <button
              type="button"
              key={p.id}
              aria-pressed={p.id === active.id}
              aria-controls={panelId}
              onClick={() => select(p.id)}
              className={
                "flex min-h-11 flex-wrap items-center justify-between gap-1 rounded-lg border px-2 py-2 text-xs font-bold tabular-nums hover:border-sky-500 @3xl:px-3 @3xl:text-sm " +
                (p.id === active.id
                  ? "border-sky-700 bg-sky-50 text-sky-800 ring-1 ring-sky-700 ring-inset"
                  : "border-slate-200 bg-white text-slate-700")
              }
            >
              <span>{p.id}</span>
              {item.minimum.includes(p.id) && (
                <span
                  className={
                    "rounded px-1.5 py-0.5 text-[10px] font-semibold " +
                    (low
                      ? "bg-amber-100 text-amber-800"
                      : "bg-sky-100 text-sky-800")
                  }
                >
                  最低
                </span>
              )}
              <span
                className={
                  p.value === null
                    ? "text-xs text-slate-500"
                    : low
                      ? "text-amber-700"
                      : ""
                }
              >
                {formatAttainment(
                  p.value,
                  4,
                  p.pending ? "映射待确认" : "待完成",
                )}
              </span>
            </button>
          );
        })}
      </div>
      <section
        aria-label={"指标点 " + active.id}
        id={panelId}
        className="overflow-clip rounded-xl border border-slate-200 bg-white"
      >
        <div
          aria-live="polite"
          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs"
        >
          <div className="min-w-0 flex-1 basis-60 leading-5 wrap-anywhere text-slate-700">
            <strong className="mr-2 text-sky-800">指标点 {active.id}</strong>
            {active.description || "暂无指标点说明"}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-slate-600">
            <span>
              {active.supports.length === active.total
                ? active.total + " 门支撑课程"
                : "显示 " +
                  active.supports.length +
                  " / " +
                  active.total +
                  " 门"}
            </span>
            <span
              className={
                Math.abs(active.weight - 1) > 1e-6
                  ? "font-semibold text-amber-800"
                  : ""
              }
            >
              权重合计 {formatSupportWeight(active.weight)}
            </span>
            <span className={chip + statusTone[status]}>{status}</span>
          </div>
        </div>
        {renderTable(active)}
      </section>
    </>
  );
}
