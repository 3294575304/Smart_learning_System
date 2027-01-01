"use client";
import { EvaluationBadge } from "@/components/accreditation/evaluation-status";
import { useState, type ReactNode } from "react";
import { ArrowRight, Search } from "lucide-react";
import { completionLabel } from "@/services/accreditation/course-scope";
import { sameBatchCandidates } from "@/services/accreditation/evaluation-cycles";
import type { readAccreditation } from "@/services/accreditation/service";
import type { FiveStepSummary } from "@/services/accreditation/five-step-summary";

export const stepLabels = [
  "培养方案",
  "教学大纲",
  "课程质量报告",
  "评价数据核对",
  "达成度报告",
];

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
  onOpen: (workspaceId: string, cycleId: string, step: number) => void;
}) {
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
  const rows = programs.flatMap(({ r }) => (r ? [r] : []));
  const published = rows.filter((r) => r.steps.reportPublished).length;
  const attention = rows.filter(
    (r) =>
      r.phase === "已退回" ||
      (r.minimumAttainment != null && r.minimumAttainment < r.threshold) ||
      (!r.steps.reportPublished && !r.steps.checksReady),
  ).length;
  const total = rows.reduce((sum, r) => sum + (r.total ?? 0), 0);
  const received = rows.reduce((sum, r) => sum + (r.received ?? 0), 0);
  const waiting = rows.reduce((sum, r) => sum + (r.pendingReview ?? 0), 0);
  const assigned = rows.filter((r) => r.managers?.length).length;
  const keyword = query.trim().toLowerCase();
  const visible = programs.filter(({ w, managers, r }) =>
    [w.name, managers, r?.version].join(" ").toLowerCase().includes(keyword),
  );
  const title = "text-xs font-medium text-slate-600";
  const value = "my-1 text-xl font-bold tabular-nums text-slate-900";
  const link =
    "inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:underline";
  return (
    <div className="min-w-0 space-y-5 text-xs text-slate-600">
      <section
        aria-label={cycleName + "本院概况"}
        className="grid grid-cols-2 gap-y-4 rounded-xl border border-slate-200 bg-white py-4 shadow-xs lg:grid-cols-4"
      >
        <div className="px-4 sm:px-5">
          <h2 className={title}>{cycleName} · 已建批次 / 应评专业</h2>
          <div className={value}>{rows.length} / {programs.length} 个</div>
          <button type="button" className={link} onClick={onManagers}>
            管理员配置 {assigned}/{rows.length}
            <ArrowRight size={12} aria-hidden />
          </button>
        </div>
        <div className="border-l border-slate-200 px-4 sm:px-5">
          <h2 className={title}>支撑课程报送率</h2>
          <div className={value}>
            {completionLabel(received,total)}
          </div>
          已报送 {received} / {total} 门次 · 待院级审核课程 {waiting} 门
        </div>
        <div className="border-slate-200 px-4 sm:px-5 lg:border-l">
          <h2 className={title}>发布覆盖率</h2>
          <div className={value}>{completionLabel(published, programs.length)}</div>
          已发布或归档 {published} / {programs.length} 个专业
        </div>
        <div className="border-l border-slate-200 px-4 sm:px-5">
          <h2 className={title}>需关注专业</h2>
          <div
            className={
              "my-1 text-xl font-bold tabular-nums " +
              (attention ? "text-amber-700" : "text-slate-900")
            }
          >
            {attention} 个
          </div>
          材料待完善、退回或未达标
        </div>
      </section>
      {children}
      <section className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-bold text-slate-900">
            {cycleName} · 各专业评价进度
          </h2>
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
        {!visible.length ? (
          <p className="py-5 text-center">
            {programs.length ? "未找到匹配的专业" : "当前学院暂无专业。"}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[56rem] text-left tabular-nums">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="p-2">专业 / 管理员</th>
                  {stepLabels.map((l, i) => (
                    <th key={l} className="p-2">
                      0{i + 1} {l}
                    </th>
                  ))}
                  <th className="p-2">最低达成度</th>
                  <th className="p-2 text-right">操作</th>
                </tr>
              </thead>
              <tbody>
                {visible.map(({ w, r, managers, ambiguous }) => (
                  <tr
                    key={w.id}
                    className="border-t border-slate-100 hover:bg-slate-50/60"
                  >
                    <th
                      scope="row"
                      className="max-w-48 p-2.5 wrap-anywhere text-slate-900"
                    >
                      {w.name}
                      {r && (
                        <span className="mt-1 block font-normal text-slate-500">
                          {managers || "未分配"}
                        </span>
                      )}
                    </th>
                    {r?.steps ? (
                      <>
                        {reviewSteps(r.steps, r.pointCount).map(
                          ({ label, ok }, i) => {
                            const main =
                              i === 4 ? (r.progress ?? label) : label;
                            const note = [
                              [r.version, r.plan].filter(Boolean).join(" · "),
                              !ok ? "待完善" : "",
                              [
                                r.pendingReview ? "待复核 " + r.pendingReview + " 门" : "",
                                r.returnedCourses ? "退回 " + r.returnedCourses + " 门" : "",
                              ].filter(Boolean).join(" · "),
                              !ok ? "待完善" : "",
                              r.reviewVersion ? "报告 V" + r.reviewVersion : "",
                            ][i];
                            const secondary = i===2 && r.steps.optionalMaterials?.length
                              ? "另有 "+r.steps.optionalMaterials.length+" 门非支撑课缺材料，仅提示"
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
                                  onClick={() => onOpen(w.id, r.cycleId, i + 1)}
                                >
                                  {i === 4 || main === "待上传" ? (
                                    <EvaluationBadge status={main} />
                                  ) : main}
                                  {note && (
                                    <span className="mt-1 block text-[11px] font-normal">
                                      {i === 0 ? (
                                        <>
                                          {r.version}{" "}
                                          {r.plan && r.plan !== main && (
                                            <EvaluationBadge status={r.plan} compact />
                                          )}
                                        </>
                                      ) : i === 2 ? (
                                        <span className="flex flex-wrap gap-1">
                                          {!!r.pendingReview && (
                                            <EvaluationBadge status="待院级审核" compact>
                                              待复核 {r.pendingReview} 门
                                            </EvaluationBadge>
                                          )}
                                          {!!r.returnedCourses && (
                                            <EvaluationBadge status="已退回" compact>
                                              退回 {r.returnedCourses} 门
                                            </EvaluationBadge>
                                          )}
                                        </span>
                                      ) : note}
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
                              {r.trial && <EvaluationBadge status="试算" className="ml-1" compact />}
                              <span className="mt-1 block text-[11px]">
                                {r.minimumAttainment < r.threshold
                                  ? "低于阈值 "
                                  : "阈值 "}
                                {r.threshold.toFixed(2)}
                              </span>
                            </>
                          )}
                        </td>
                        <td className="space-y-1 p-2 text-right whitespace-nowrap">
                          <button
                            type="button"
                            className={link}
                            onClick={() => onOpen(w.id, r.cycleId, 5)}
                          >
                            {r.phase === "院级审核" ? "进入审核" : "查看报告"}{" "}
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
                      <td className="p-3" colSpan={7}>
                        {ambiguous
                          ? "同名批次，请从评价档案进入"
                          : r
                            ? "暂无步骤明细"
                            : <EvaluationBadge status="未建批次" />}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
