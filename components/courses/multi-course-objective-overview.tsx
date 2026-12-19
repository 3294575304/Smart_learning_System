import { AlertTriangle, ArrowRight } from "lucide-react";
import Link from "next/link";

import {
  evaluateSurveyGap,
  type MultiCourseObjectiveSummaryRow,
} from "@/services/course-analytics/objective-calculations";

export function MultiCourseObjectiveOverview({
  rows,
  section,
}: {
  rows: MultiCourseObjectiveSummaryRow[];
  section: string;
}) {
  const totalStudents = rows.reduce((sum, r) => sum + r.studentCount, 0);
  const warningCourses = rows.filter(
    (r) =>
      r.weakestObjective?.delta !== null &&
      (r.weakestObjective?.delta ?? 0) < 0,
  );
  const topWarning = warningCourses[0];

  return (
    <div className="space-y-4">
      {topWarning && topWarning.weakestObjective ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/75 px-4 py-2.5 text-xs text-amber-950">
          <div className="flex min-w-0 items-center gap-2">
            <AlertTriangle
              aria-hidden="true"
              className="size-4 shrink-0 text-amber-600"
            />
            <span className="font-medium">
              {warningCourses.length} 门课程存在未达标 OBJ：最薄弱为「
              {topWarning.courseName}」{topWarning.weakestObjective.code}
              （客观达成 {topWarning.weakestObjective.directIndex?.toFixed(2)}
              ，距阈值 {topWarning.weakestObjective.delta?.toFixed(2)}）。
            </span>
          </div>
          <Link
            className="shrink-0 font-semibold text-sky-700 hover:underline"
            href={`/teacher/results?courseId=${encodeURIComponent(topWarning.courseId)}&section=${encodeURIComponent(section)}&obj=${encodeURIComponent(topWarning.weakestObjective.code)}`}
          >
            查看课程 →
          </Link>
        </div>
      ) : null}

      <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              课程目标达成概览
            </h2>
          </div>
          <span className="text-xs text-slate-500 tabular-nums">
            共 {rows.length} 门课 · {totalStudents} 人次
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="tt-sticky-table w-full min-w-[840px] border-collapse text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50/90 text-slate-600">
              <tr>
                <th className="px-4 py-2.5 font-semibold">课程名称</th>
                <th className="px-3 py-2.5 font-semibold">课程人数</th>
                <th className="px-3 py-2.5 font-semibold">客观达标 OBJ</th>
                <th className="px-3 py-2.5 font-semibold">最弱目标与自评</th>
                <th className="px-3 py-2.5 font-semibold">
                  知识薄弱 / 投入不足
                </th>
                <th className="px-4 py-2.5 text-right font-semibold">
                  查看分析
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {rows.map((row) => {
                const weakest = row.weakestObjective;
                const threshold = row.thresholdIndex ?? 0.65;
                const gap = weakest
                  ? evaluateSurveyGap(
                      weakest.directIndex,
                      weakest.surveyIndex,
                      threshold,
                      weakest.surveySuppressed,
                    )
                  : null;
                const drillHref = `/teacher/results?courseId=${encodeURIComponent(row.courseId)}&section=${encodeURIComponent(section)}${weakest ? `&obj=${encodeURIComponent(weakest.code)}` : ""}`;

                return (
                  <tr
                    key={row.courseId}
                    className="transition hover:bg-slate-50/70"
                  >
                    <td className="px-4 py-3.5">
                      <div className="text-sm font-bold text-slate-900">
                        {row.courseName}
                      </div>
                      <div className="mt-0.5 text-slate-500 tabular-nums">
                        {row.courseNo} · {row.term}
                      </div>
                    </td>
                    <td className="px-3 py-3.5 text-slate-700 tabular-nums">
                      {row.studentCount} 人
                    </td>
                    <td className="px-3 py-3.5 tabular-nums">
                      {row.studentCount === 0 ? (
                        <span className="text-slate-500">暂无学生</span>
                      ) : row.objectiveCount === 0 ? (
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-slate-500">
                          未配置 OBJ
                        </span>
                      ) : weakest?.directIndex == null ? (
                        <span className="text-slate-500">暂无评分依据</span>
                      ) : (
                        <span
                          className={`rounded px-2 py-0.5 font-semibold ${
                            row.attainedObjectiveCount === row.objectiveCount
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-rose-50 text-rose-700"
                          }`}
                        >
                          {row.attainedObjectiveCount} / {row.objectiveCount}{" "}
                          达标
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3.5">
                      {!weakest ? (
                        <span className="text-slate-400">—</span>
                      ) : (
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
                            <span className="font-bold text-slate-900">
                              {weakest.code} · 阈值 {threshold.toFixed(2)}
                            </span>
                            <span
                              className={`font-bold ${
                                weakest.directIndex === null
                                  ? "text-slate-400"
                                  : (weakest.delta ?? 0) >= 0
                                    ? "text-emerald-700"
                                    : "text-rose-700"
                              }`}
                            >
                              {weakest.directIndex === null
                                ? "暂无证据"
                                : `客观 ${weakest.directIndex.toFixed(2)}`}
                            </span>
                            {weakest.surveyIndex !== null ? (
                              <span className="text-slate-500">
                                / 自评 {weakest.surveyIndex.toFixed(2)}
                              </span>
                            ) : null}
                            {gap && gap.kind === "overconfident" ? (
                              <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800">
                                {gap.label}
                              </span>
                            ) : null}
                          </div>
                          <div className="max-w-[260px] truncate text-slate-500">
                            {weakest.title}
                          </div>
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3.5 tabular-nums">
                      <span className="font-semibold text-sky-700">
                        理解困难 {row.causeSummary.cognitive}人
                      </span>
                      <span className="mx-1 text-slate-300">·</span>
                      <span className="font-semibold text-amber-700">
                        投入不足 {row.causeSummary.effort}人
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <Link
                        className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3 py-1.5 font-semibold text-white transition hover:bg-sky-700"
                        href={drillHref}
                      >
                        查看分析
                        <ArrowRight aria-hidden="true" className="size-3.5" />
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
