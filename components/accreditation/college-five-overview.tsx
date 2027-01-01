"use client";
import {
  evaluationScopeTotals,
  reportStageLabel,
} from "@/services/accreditation/evaluation-scope";
import { EvaluationBadge } from "@/components/accreditation/evaluation-status";
import { useState, type ReactNode } from "react";
import { CollectionMetric, SummaryMetric } from "./course-data-overview";
import {
  ArrowRight,
  ClipboardList,
  FileCheck2,
  GraduationCap,
  Search,
} from "lucide-react";
import { completionPercent } from "@/services/accreditation/course-scope";
import { sameBatchCandidates } from "@/services/accreditation/evaluation-cycles";
import type { readAccreditation } from "@/services/accreditation/service";
import type { FiveStepSummary } from "@/services/accreditation/five-step-summary";

import { stepLabels } from "@/services/accreditation/review-guidance";
export {stepLabels};

export function reviewSteps(s: FiveStepSummary, points: number) {
  return [
    {
      label: s.planUploaded ? points + " 个指标点" : "待上传",
      ok: s.planReady,
    },
    {
      label: s.syllabusCount + " / " + s.totalCourses + " 门",
      ok: s.syllabusReady,
    },
    {
      label: s.reportCount + " / " + s.totalCourses + " 门",
      ok: s.reportsReady,
    },
    {
      label: s.validMappingCount + " / " + s.supportCount + " 条",
      ok: s.checksReady,
    },
    { label: s.reviewStage, ok: s.reportPublished },
  ];
}

function courseGaps(total: number, received: number, corrections: number) {
  return [
    total > received ? "待补齐 " + (total - received) + " 门" : "",
    corrections ? "需补正 " + corrections + " 门" : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

export function CollegeFiveOverview({
  data,
  collegeId,
  cycleName,
  onOpen,
  onPlan,
  onManagers,
  children,
}: {
  onPlan?: (id: string, batch: string) => void;
  onManagers?: () => void;
  children?: ReactNode;
  data: Awaited<ReturnType<typeof readAccreditation>>;
  collegeId?: string;
  cycleName: string;
  onOpen: (workspaceId: string, cycleId: string, step: number, returned?:boolean) => void;
}) {
  const [detailed, setDetailed] = useState(false);
  const [query, setQuery] = useState("");
  const teachers = new Map(data.teachers?.map((t) => [t.id, t.name]));
  const programs = data.workspaces
    .filter((w) => w.collegeId === collegeId)
    .map((w) => {
      const matches = sameBatchCandidates(data.summaries, w.id, cycleName);
      return {
        w,
        r: matches.length === 1 ? matches[0] : undefined,
        ambiguous: matches.length > 1,
        managers:
          matches.length === 1
            ? matches[0].managers
                ?.map((id) => teachers.get(id) ?? "未命名")
                .join("、")
            : undefined,
      };
    });
  const rows = programs.flatMap(({ r }) =>
    r && r.phase !== "历史补录" ? [r] : [],
  );
  const {
    archivedCount: archived,
    publishedCount: published,
    receivedCourses: received,
    totalCourses: total,
    pendingReports,
  } = evaluationScopeTotals(rows);
  const attention = rows.filter(
    (r) =>
      r.phase === "已退回" ||
      (r.minimumAttainment != null && r.minimumAttainment < r.threshold) ||
      (!r.steps.reportPublished && !r.steps.checksReady),
  ).length;
  const waiting = rows.filter((r) => r.phase === "院级审核");
  const single = pendingReports === 1 ? waiting[0] : undefined;
  const assigned = rows.filter((r) => r.managers?.length).length;
  const keyword = query.trim().toLowerCase();
  const visible = programs.filter(({ w, managers, r }) =>
    [w.name, managers, r?.version].join(" ").toLowerCase().includes(keyword),
  );
  const link =
    "inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:underline";
  return (
    <div className="min-w-0 space-y-5 text-xs text-slate-600">
      <section
        aria-label={cycleName + "本院概况"}
        className="grid grid-cols-2 rounded-xl border border-slate-200 bg-white shadow-xs lg:grid-cols-4 lg:py-4"
      >
        <SummaryMetric
          icon={GraduationCap}
          title="参评专业"
          note={
            <button type="button" className={link} onClick={onManagers}>
              管理员配置 {assigned}/{rows.length}
              <ArrowRight size={12} aria-hidden />
            </button>
          }
        >
          {rows.length} <span className="text-sm font-medium">个</span>
        </SummaryMetric>
        <CollectionMetric count={received} total={total} unit="门次" />
        <SummaryMetric
          icon={ClipboardList}
          title="待审核报告"
          tone={pendingReports ? "text-sky-700" : "text-slate-900"}
          note={
            single ? (
              <button
                type="button"
                className={link + " wrap-anywhere"}
                onClick={() => onOpen(single.id, single.cycleId, 5)}
              >
                审核{programs.find(({ w }) => w.id === single.id)?.w.name}报告
                <ArrowRight size={12} aria-hidden />
              </button>
            ) : pendingReports ? (
              "请在下表选择专业审核"
            ) : (
              "暂无待审核报告"
            )
          }
        >
          {pendingReports} <span className="text-sm font-medium">份</span>
        </SummaryMetric>
        <SummaryMetric
          icon={FileCheck2}
          title="已发布报告"
          tone="text-emerald-700"
          note={
            archived
              ? "含 " + archived + " 份已归档报告"
              : cycleName + " · 共 " + programs.length + " 个专业"
          }
        >
          {published} <span className="text-sm font-medium">份</span>
        </SummaryMetric>
      </section>
      <section className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-baseline gap-2">
            <h2 className="text-base font-bold text-slate-900">
              {cycleName} · {detailed ? "各专业评价进度" : "各专业达成度报告"}
            </h2>
            <span>
              {detailed
                ? "材料待完善、退回或未达标 " + attention + " 个专业"
                : "每个专业每个批次提交一份报告"}
            </span>
          </div>
          <div className="flex max-w-full flex-wrap items-center gap-2">
            <button
              type="button"
              aria-pressed={detailed}
              onClick={() => setDetailed(!detailed)}
              className="rounded-lg border border-slate-200 px-3 py-2 font-semibold text-sky-700 hover:bg-sky-50"
            >
              {detailed ? "返回报告概览" : "五步明细"}
            </button>
            <label className="relative max-w-full">
              <Search
                aria-hidden
                className="pointer-events-none absolute top-2.5 left-3 size-4 text-slate-400"
              />
              <input
                type="search"
                className="w-60 max-w-full rounded-lg border border-slate-200 py-2 pr-3 pl-9 text-xs"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="搜索专业、版本或管理员"
                placeholder="搜索专业、版本或管理员"
              />
            </label>
          </div>
        </div>
        {!visible.length ? (
          <p className="py-5 text-center">
            {programs.length ? "未找到匹配的专业" : "当前学院暂无专业。"}
          </p>
        ) : (
          <div className="max-h-[min(65dvh,42rem)] overflow-auto">
            <table
              aria-label={detailed ? "各专业五步进度" : "按专业查看达成度报告"}
              className={
                "w-full text-left tabular-nums " +
                (detailed ? "min-w-[56rem]" : "max-md:block")
              }
            >
              <thead
                className={
                  "sticky top-0 z-10 bg-slate-50 text-slate-600 " +
                  (detailed ? "" : "max-md:sr-only")
                }
              >
                <tr>
                  <th className="p-2">专业 / 管理员</th>
                  {detailed ? (
                    <>
                      {stepLabels.map((l, i) => (
                        <th key={l} className="p-2">
                          0{i + 1} {l}
                        </th>
                      ))}
                      <th className="p-2">最低达成度</th>
                    </>
                  ) : (
                    <>
                      <th className="p-2">课程数据收集进度</th>
                      <th className="p-2">待补齐课程</th>
                      <th className="p-2">达成度报告</th>
                    </>
                  )}
                  <th className="p-2 text-right">操作</th>
                </tr>
              </thead>
              <tbody className={detailed ? "" : "max-md:block"}>
                {visible.map(({ w, r, managers, ambiguous }) => (
                  <tr
                    key={w.id}
                    className={
                      "border-t border-slate-100 hover:bg-slate-50/60 " +
                      (detailed
                        ? ""
                        : "max-md:grid max-md:grid-cols-2 max-md:items-center max-md:py-1")
                    }
                  >
                    <th
                      scope="row"
                      className="col-span-2 p-2.5 wrap-anywhere text-slate-900 md:max-w-48"
                    >
                      {w.name}
                      {r && (
                        <span className="mt-1 block font-normal text-slate-500">
                          {managers || "未分配"}
                          {!detailed && " · " + r.pointCount + " 个指标点"}
                        </span>
                      )}
                    </th>
                    {r?.steps ? (
                      <>
                        {detailed ? (
                          <>
                            {reviewSteps(r.steps, r.pointCount).map(
                              ({ label, ok }, i) => {
                                const main =
                                  i === 4
                                    ? reportStageLabel(label, r.progress)
                                    : r.phase === "历史补录" &&
                                        (i === 1 || i === 2)
                                      ? "仅汇总"
                                      : label;
                                const note =
                                  main === "仅汇总"
                                    ? ""
                                    : [
                                        [r.version, r.plan]
                                          .filter(Boolean)
                                          .join(" · "),
                                        !ok ? "待完善" : "",
                                        courseGaps(
                                          r.total,
                                          r.received,
                                          r.returnedCourses,
                                        ),
                                        !ok ? "待完善" : "",
                                        r.reviewVersion
                                          ? "报告 V" + r.reviewVersion
                                          : "",
                                      ][i];
                                const secondary =
                                  i === 2 &&
                                  main !== "仅汇总" &&
                                  r.steps.optionalMaterials?.length
                                    ? "另有 " +
                                      r.steps.optionalMaterials.length +
                                      " 门非支撑课缺材料，仅提示"
                                    : "";
                                return (
                                  <td key={i} className="p-1">
                                    <button
                                      type="button"
                                      aria-label={[
                                        w.name,
                                        stepLabels[i],
                                        main,
                                        note,
                                        secondary,
                                      ]
                                        .filter(Boolean)
                                        .join(" ")}
                                      className={
                                        "w-full rounded-lg px-2 py-2 text-left font-medium hover:underline " +
                                        (i === 4 || i === 0 || (i === 2 && note)
                                          ? "text-slate-600 hover:bg-slate-50"
                                          : ok
                                            ? "bg-emerald-50 text-emerald-800"
                                            : "bg-amber-50 text-amber-800")
                                      }
                                      onClick={() =>
                                        onOpen(w.id, r.cycleId, i + 1)
                                      }
                                    >
                                      {i === 4 || main === "待上传" ? (
                                        <EvaluationBadge status={main} />
                                      ) : (
                                        main
                                      )}
                                      {note && (
                                        <span className="mt-1 block text-[11px] font-normal">
                                          {i === 0 ? (
                                            <>
                                              {r.version}{" "}
                                              {r.plan && r.plan !== main && (
                                                <EvaluationBadge
                                                  status={r.plan}
                                                  compact
                                                />
                                              )}
                                            </>
                                          ) : (
                                            note
                                          )}
                                        </span>
                                      )}
                                      {secondary && (
                                        <span className="block text-[11px] font-normal">
                                          {secondary}
                                        </span>
                                      )}
                                    </button>
                                  </td>
                                );
                              },
                            )}
                            <td className="p-2">
                              {r.minimumAttainment == null ? (
                                "待完成"
                              ) : (
                                <>
                                  <strong
                                    className={
                                      r.minimumAttainment < r.threshold
                                        ? "text-rose-700"
                                        : "text-slate-900"
                                    }
                                  >
                                    {r.minimumAttainment.toFixed(4)}
                                  </strong>
                                  {r.trial && (
                                    <EvaluationBadge
                                      status="试算"
                                      className="ml-1"
                                      compact
                                    />
                                  )}
                                  <span className="mt-1 block text-[11px]">
                                    {r.minimumAttainment < r.threshold
                                      ? "低于阈值 "
                                      : "阈值 "}
                                    {r.threshold.toFixed(2)}
                                  </span>
                                </>
                              )}
                            </td>
                          </>
                        ) : (
                          <>
                            <td className="min-w-0 p-2.5">
                              <span className="mb-1 block text-slate-500 md:hidden">
                                课程数据收集进度
                              </span>
                              {r.phase === "历史补录" ? (
                                "仅保留历史汇总"
                              ) : !r.total ? (
                                "暂无支撑课程"
                              ) : (
                                <button
                                  type="button"
                                  className="flex w-full max-w-56 flex-wrap items-center gap-2 font-semibold text-slate-900 hover:text-sky-700"
                                  onClick={() => onOpen(w.id, r.cycleId, 3)}
                                >
                                  {r.received} / {r.total} 门
                                  <span className="h-1.5 max-w-28 min-w-10 flex-1 overflow-hidden rounded-full bg-slate-100">
                                    <span
                                      className="block h-full rounded-full bg-sky-700"
                                      style={{
                                        width:
                                          completionPercent(
                                            r.received,
                                            r.total,
                                          ) + "%",
                                      }}
                                    />
                                  </span>
                                </button>
                              )}
                            </td>
                            <td className="p-2.5">
                              <span className="mb-1 block text-slate-500 md:hidden">
                                待补齐课程
                              </span>
                              {r.phase === "历史补录" || !r.total ? (
                                "—"
                              ) : (
                                <span
                                  className={
                                    r.received < r.total
                                      ? "font-semibold text-amber-800"
                                      : ""
                                  }
                                >
                                  {Math.max(0, r.total - r.received)} 门
                                </span>
                              )}
                              {r.returnedCourses > 0 && (
                                <span className="mt-1 block text-rose-700">
                                  需补正 {r.returnedCourses} 门
                                </span>
                              )}
                            </td>
                            <td className="p-2.5">
                              <EvaluationBadge
                                status={reportStageLabel(
                                  r.steps.reviewStage,
                                  r.progress,
                                )}
                              />
                            </td>
                          </>
                        )}
                        <td className="space-y-1 p-2 text-right whitespace-nowrap">
                          <button
                            type="button"
                            className={
                              r.phase === "院级审核"
                                ? "inline-flex items-center gap-1 rounded-lg bg-sky-700 px-3 py-2 font-semibold text-white hover:bg-sky-800"
                                : link
                            }
                            onClick={() => onOpen(w.id, r.cycleId, 5, r.phase==="已退回")}
                          >
                            {r.phase === "院级审核"
                              ? "审核报告"
                              : r.phase === "已退回"
                                ? "查看意见"
                                : r.steps.reportPublished ||
                                    r.phase === "历史补录"
                                  ? "查看报告"
                                  : "查看进度"}{" "}
                            <ArrowRight size={12} aria-hidden />
                          </button>
                          <div>
                            <button
                              type="button"
                              className="text-slate-600 hover:underline"
                              onClick={() => onPlan?.(w.id, r.cycleId)}
                            >
                              查看方案
                            </button>
                          </div>
                        </td>
                      </>
                    ) : (
                      <td className="col-span-2 p-3" colSpan={detailed ? 7 : 4}>
                        {ambiguous ? (
                          "同名批次，请从评价档案进入"
                        ) : r ? (
                          "暂无步骤明细"
                        ) : (
                          <EvaluationBadge status="未建批次" />
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {children}
    </div>
  );
}
