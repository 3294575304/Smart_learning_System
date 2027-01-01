"use client";

import { useState } from "react";
import { ChevronRight, Info } from "lucide-react";
import { AdminModal } from "@/components/ui/admin-modal";
import type { Report } from "@/services/accreditation/calculation.mjs";
import { formatAttainment } from "@/services/accreditation/helpers";
import { formatSupportWeight } from "./snapshot-point";

type Requirement = Report["requirements"][number];
type Point = Report["points"][number];
// 新版计算结果保留原始目标映射，历史汇总可能只存有课程得分。
type Detail = Point["details"][number] & {
  goals?: { id: string; weight: number }[];
};
const row =
  "grid w-full grid-cols-[minmax(0,1fr)_3.25rem_2.75rem_0.875rem] items-center gap-1.5 px-1.5 py-2 text-left text-xs tabular-nums @sm:grid-cols-[minmax(0,1fr)_4rem_4.75rem_3.25rem_1rem] @sm:px-3 @2xl:grid-cols-[minmax(10rem,1fr)_minmax(8rem,1.5fr)_4rem_5.25rem_3.5rem_1rem] @2xl:gap-3";
const cell = "min-w-0 wrap-anywhere @md:px-2 @md:py-2.5";
const mobileLabel = "mr-1 text-slate-500 @md:hidden";
function CourseEvidence({ point }: { point: Point }) {
  // 未报送会同时触发多个底层计算错误，明细中按课程标注一次即可。
  const pending = new Set(
    point.details
      .filter((d) => d.errors?.includes("教师尚未提交"))
      .map((d) => d.course),
  );
  const issues = point.issues.filter(
    (text) =>
      !point.details.some(
        (d) =>
          pending.has(d.course) &&
          text.startsWith(d.course + "：") &&
          d.errors.every(
            (error) =>
              error === "教师尚未提交" || error === "课程目标达成度缺失",
          ),
      ),
  );
  return (
    <div className="space-y-2.5 pb-3 text-xs">
      {point.description && (
        <p className="leading-relaxed text-slate-700">{point.description}</p>
      )}
      {!point.details.length ? (
        <p className="text-slate-500">本次评价未提供支撑课程明细。</p>
      ) : (
        <>
          <div className="overflow-hidden rounded-lg border border-slate-200">
            <div className="hidden grid-cols-[1.35fr_1fr_1fr_.85fr_1fr] bg-slate-50 font-medium text-slate-600 @md:grid">
              {[
                "支撑课程",
                "对应 OBJ",
                "目标达成度",
                "支撑权重",
                "加权贡献",
              ].map((t) => (
                <span key={t} className={cell}>
                  {t}
                </span>
              ))}
            </div>
            <div className="divide-y divide-slate-100">
              {point.details.map((d: Detail) => (
                <div
                  key={d.course}
                  className="grid grid-cols-2 gap-2 p-3 text-slate-800 tabular-nums @md:grid-cols-[1.35fr_1fr_1fr_.85fr_1fr] @md:gap-0 @md:p-0"
                >
                  <strong className={cell + " col-span-2 @md:col-span-1"}>
                    {d.course}
                  </strong>
                  <span className={cell + " text-sky-800"}>
                    <span className={mobileLabel}>目标</span>
                    {d.goals?.map((g) => g.id).join("、") || "—"}
                  </span>
                  <span className={cell}>
                    <span className={mobileLabel}>目标达成度</span>
                    {pending.has(d.course)
                      ? "待报送"
                      : formatAttainment(d.value)}
                  </span>
                  <span className={cell}>
                    <span className={mobileLabel}>支撑权重</span>
                    {formatSupportWeight(d.weight)}
                  </span>
                  <span className={cell}>
                    <span className={mobileLabel}>加权贡献</span>
                    {d.value == null
                      ? "—"
                      : formatAttainment(d.value * d.weight)}
                  </span>
                </div>
              ))}
            </div>
          </div>
          {point.value != null &&
            point.details.every((d) => d.value != null) && (
              <p className="rounded-lg bg-sky-50 px-3 py-2 leading-relaxed font-medium text-sky-900 tabular-nums">
                {point.details
                  .map(
                    (d) =>
                      formatAttainment(d.value) +
                      " × " +
                      formatSupportWeight(d.weight),
                  )
                  .join(" + ")}{" "}
                = {formatAttainment(point.value)}
              </p>
            )}
        </>
      )}
      {!!issues.length && <p className="text-amber-800">{issues.join("；")}</p>}
    </div>
  );
}

export function RequirementEvidence({
  requirement,
  points,
}: {
  requirement: Requirement;
  points: Point[];
}) {
  const indexed = new Map(points.map((p) => [p.id, p]));
  const members = requirement.points.flatMap((id) => indexed.get(id) ?? []);
  if (!members.length)
    return <p className="text-sm text-slate-600">本次评价未提供指标点明细。</p>;
  const initial =
    members.find((p) => requirement.minimum.includes(p.id)) ??
    members.find((p) => p.value == null) ??
    members[0];
  return (
    <div className="@container divide-y divide-slate-100">
      {members.map((point) => (
        <details
          key={point.id}
          open={initial.id === point.id}
          className="group"
        >
          <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center gap-2 py-2 text-sm font-medium">
            <ChevronRight
              aria-hidden
              className="size-4 text-sky-700 group-open:rotate-90"
            />
            指标点 {point.id}
            {requirement.minimum.includes(point.id) && (
              <span className="rounded-md bg-sky-50 px-2 py-0.5 text-xs text-sky-800">
                最低
              </span>
            )}
            <strong className="ml-auto text-slate-900 tabular-nums">
              {formatAttainment(point.value)}
            </strong>
          </summary>
          <CourseEvidence point={point} />
        </details>
      ))}
    </div>
  );
}

export function EvaluationResultList({
  report,
  threshold,
  actions,
}: {
  report: Report;
  threshold: number;
  actions?: React.ReactNode;
}) {
  const [onlyLow, setOnlyLow] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const active = report.requirements.find((r) => r.id === selected);
  const isLow = (r: Requirement) => r.value != null && r.value < threshold;
  const visible = onlyLow
    ? report.requirements.filter(isLow)
    : report.requirements;
  const hasDetails = report.points.length > 0;
  return (
    <section className="@container space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-bold text-slate-900">毕业要求达成情况</h3>
          <span className="border-l-2 border-slate-400 pl-2 text-xs text-slate-600">
            达标阈值 {threshold}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <button
            type="button"
            role="switch"
            aria-checked={onlyLow}
            onClick={() => setOnlyLow(!onlyLow)}
            className="inline-flex min-h-8 items-center gap-2 rounded-md text-xs font-medium text-slate-600 hover:text-sky-800"
          >
            仅看未达标
            <span
              aria-hidden
              className={
                "flex h-4 w-7 items-center rounded-full p-0.5 " +
                (onlyLow ? "justify-end bg-sky-700" : "bg-slate-400")
              }
            >
              <span className="size-3 rounded-full bg-white" />
            </span>
          </button>
          {actions}
        </div>
      </div>
      <div>
        <div
          className={
            row + " rounded-t-lg bg-slate-100 font-medium text-slate-600"
          }
        >
          <span>毕业要求</span>
          <span className="hidden @2xl:block">达成度分布</span>
          <span className="text-right">达成度</span>
          <span className="hidden text-center @sm:block">最低指标点</span>
          <span className="text-center">结论</span>
        </div>
        {visible.map((r) => {
          const low = isLow(r);
          const verdict = r.value == null ? "待出分" : low ? "未达标" : "达标";
          const minimum = r.minimum.join("、") || "—";
          return (
            <button
              key={r.id}
              type="button"
              aria-haspopup={hasDetails ? "dialog" : undefined}
              disabled={!hasDetails}
              onClick={() => setSelected(r.id)}
              aria-label={
                r.id +
                " " +
                r.name +
                "，达成度 " +
                formatAttainment(r.value) +
                "，最低指标点 " +
                minimum +
                "，" +
                verdict +
                (hasDetails ? "，查看明细" : "")
              }
              className={
                row +
                " min-h-10 border-b border-slate-100 last:border-b-0 @2xl:min-h-9 @2xl:text-[13px]" +
                " " +
                (low
                  ? "rounded-md bg-amber-50 text-amber-900 enabled:hover:bg-amber-100"
                  : "text-slate-800 enabled:hover:bg-sky-50")
              }
            >
              <span className="flex min-w-0 items-center gap-1.5 font-medium wrap-anywhere @sm:gap-3">
                <span className="shrink-0 text-xs text-slate-500">
                  {String(r.id).padStart(2, "0")}
                </span>
                {r.name}
              </span>
              <span
                aria-hidden
                className="relative hidden h-1.5 rounded-full bg-slate-100 @2xl:block"
              >
                {r.value != null && (
                  <span
                    className={
                      "block h-full rounded-full " +
                      (low
                        ? "bg-amber-500"
                        : "bg-linear-to-r from-blue-400 to-sky-600")
                    }
                    style={{ width: r.value * 100 + "%" }}
                  />
                )}
                <span
                  className="absolute -inset-y-1 w-0.5 bg-slate-500"
                  style={{ left: threshold * 100 + "%" }}
                />
              </span>
              <strong className="text-right">
                {formatAttainment(r.value, 4, "—")}
              </strong>
              <span className="hidden text-center text-xs wrap-anywhere @sm:block">
                {minimum}
              </span>
              <span
                className={
                  "text-center text-xs font-medium " +
                  (r.value == null
                    ? "text-slate-600"
                    : low
                      ? "text-amber-800"
                      : "text-emerald-700")
                }
              >
                {verdict}
              </span>
              {hasDetails && (
                <ChevronRight className="size-3.5 text-slate-500" aria-hidden />
              )}
            </button>
          );
        })}
        {!visible.length && (
          <p role="status" className="py-6 text-center text-sm text-slate-600">
            {onlyLow
              ? "已出分的毕业要求中暂无未达标项。"
              : "暂无毕业要求数据。"}
          </p>
        )}
      </div>
      {visible.length > 0 && (
        <p className="flex items-start gap-1.5 text-xs leading-5 text-slate-600">
          <Info aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          {hasDetails
            ? "毕业要求达成度取所属指标点最低值。点击任一行查看支撑课程、OBJ 和权重。"
            : "本次评价仅有汇总结果，未提供指标点和课程明细。"}
        </p>
      )}
      {active && (
        <AdminModal
          open
          size="xl"
          onClose={() => setSelected(null)}
          title={"毕业要求 " + active.id + " · " + active.name}
          description={
            "达成度 " +
            formatAttainment(active.value) +
            "　·　达标阈值 " +
            threshold
          }
        >
          <RequirementEvidence requirement={active} points={report.points} />
        </AdminModal>
      )}
    </section>
  );
}
