"use client";

import { ArrowRight, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import React, { useMemo, useState } from "react";
import {
  StudentCourseGradeTrigger,
  type StudentPublishedGradePayload,
  type StudentSchemeComponentWeight,
} from "@/components/grades/student-course-grade-modal";
import { formatStudentTerm } from "@/services/courses/active-enrollment";
import { studentEnrollmentStatus } from "@/services/courses/student-enrollment";
import type { StudentClassAnalysis } from "@/services/dashboard/student-class-analytics";

export interface CourseMasteryBrief {
  ratio: number | null;
  weakCount: number;
}

interface OverviewCourseRow {
  item: StudentClassAnalysis;
  ended: boolean;
  hwAvg: number | null;
  examAvg: number | null;
  gap: number | null;
  attRate: number | null;
  mastery: CourseMasteryBrief | null;
  publishedGrade: StudentPublishedGradePayload | null;
  schemeComponents: StudentSchemeComponentWeight[];
  risk: boolean;
  shortTip: string;
}

function calcAvg(values: number[]): number | null {
  if (!values.length) return null;
  return Number(
    (values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(1),
  );
}

function shortCourseName(name: string) {
  return name.length > 6 ? `${name.slice(0, 6)}…` : name;
}

export function StudentAnalyticsOverview({
  classes,
  gradesByClassroom,
  schemesByCourse,
  masteryByCourse,
}: {
  classes: StudentClassAnalysis[];
  gradesByClassroom: Record<string, StudentPublishedGradePayload>;
  schemesByCourse: Record<string, StudentSchemeComponentWeight[]>;
  masteryByCourse: Record<string, CourseMasteryBrief>;
}) {
  const router = useRouter();
  const [termTab, setTermTab] = useState<"active" | "ended">("active");
  const [filterTab, setFilterTab] = useState<"all" | "risk">("all");
  const [sortCol, setSortCol] = useState<"gap" | "avg" | "mastery">("gap");
  const [keyword, setKeyword] = useState("");

  const rows = useMemo<OverviewCourseRow[]>(() => {
    return classes.map((item) => {
      const status = studentEnrollmentStatus(
        item.course.status,
        item.classroom.status,
      );
      const hwAvg = calcAvg(
        item.scoreHistoryByKind.assignment.map((p) => p.percentage),
      );
      const examAvg = calcAvg(
        item.scoreHistoryByKind.exam.map((p) => p.percentage),
      );
      const gap =
        hwAvg !== null && examAvg !== null
          ? Number((examAvg - hwAvg).toFixed(1))
          : null;
      const attRate =
        item.attendance.total > 0
          ? Number(
              ((item.attendance.present / item.attendance.total) * 100).toFixed(
                1,
              ),
            )
          : null;
      const mastery = masteryByCourse[item.course.id] ?? null;
      const publishedGrade = gradesByClassroom[item.classroom.id] ?? null;
      const schemeComponents = schemesByCourse[item.course.id] ?? [];
      const risk =
        !status.readOnly &&
        ((gap !== null && gap <= -6.5) ||
          (mastery?.ratio !== null &&
            mastery?.ratio !== undefined &&
            mastery.ratio < 72) ||
          (attRate !== null && attRate < 90) ||
          item.assignmentProgress.overdue > 0);

      const parts: string[] = [];
      if (examAvg !== null && hwAvg !== null) {
        parts.push(
          `考试 ${examAvg} · ${gap !== null && gap < 0 ? `落后平时 ${Math.abs(gap)} 分` : `平时 ${hwAvg}`}`,
        );
      } else if (item.average !== null) {
        parts.push(`当前均分 ${item.average}`);
      } else {
        parts.push("暂无已公布成绩");
      }
      if (mastery && mastery.weakCount > 0) {
        parts.push(`${mastery.weakCount} 点待巩固`);
      } else if (item.assignmentProgress.overdue > 0) {
        parts.push(`${item.assignmentProgress.overdue} 项作业逾期`);
      }
      return {
        item,
        ended: status.readOnly,
        hwAvg,
        examAvg,
        gap,
        attRate,
        mastery,
        publishedGrade,
        schemeComponents,
        risk,
        shortTip: parts.join(" · "),
      };
    });
  }, [classes, gradesByClassroom, masteryByCourse, schemesByCourse]);

  const activeRows = useMemo(() => rows.filter((r) => !r.ended), [rows]);
  const endedRows = useMemo(() => rows.filter((r) => r.ended), [rows]);
  const baseRows = activeRows.length ? activeRows : rows;

  const overallAvg = calcAvg(
    baseRows
      .map((r) => r.item.average)
      .filter((v): v is number => typeof v === "number"),
  );
  const hwMean = calcAvg(
    baseRows
      .map((r) => r.hwAvg)
      .filter((v): v is number => typeof v === "number"),
  );
  const examMean = calcAvg(
    baseRows
      .map((r) => r.examAvg)
      .filter((v): v is number => typeof v === "number"),
  );
  const gapMean =
    hwMean !== null && examMean !== null
      ? Number((examMean - hwMean).toFixed(1))
      : null;

  const totalHw = baseRows.reduce(
    (s, r) => s + r.item.assignmentProgress.total,
    0,
  );
  const submittedHw = baseRows.reduce(
    (s, r) => s + r.item.assignmentProgress.submitted,
    0,
  );
  const hwRate = totalHw ? Math.round((submittedHw / totalHw) * 100) : null;

  const masteryValues = baseRows
    .map((r) => r.mastery?.ratio)
    .filter((v): v is number => typeof v === "number");
  const avgMastery = masteryValues.length
    ? Math.round(
        masteryValues.reduce((s, v) => s + v, 0) / masteryValues.length,
      )
    : null;
  const totalWeak = baseRows.reduce(
    (s, r) => s + (r.mastery?.weakCount ?? 0),
    0,
  );

  const totalAtt = baseRows.reduce((s, r) => s + r.item.attendance.total, 0);
  const presentAtt = baseRows.reduce(
    (s, r) => s + r.item.attendance.present,
    0,
  );
  const overallAttRate = totalAtt
    ? Number(((presentAtt / totalAtt) * 100).toFixed(1))
    : null;

  const sortedForChart = useMemo(() => {
    return [...baseRows].sort((a, b) => {
      const ga = a.gap ?? 0;
      const gb = b.gap ?? 0;
      if (ga !== gb) return ga - gb;
      return (a.item.average ?? 100) - (b.item.average ?? 100);
    });
  }, [baseRows]);

  const topAlerts = useMemo(() => sortedForChart.slice(0, 3), [sortedForChart]);
  const riskCount = baseRows.filter((r) => r.risk).length;

  const tableRows = useMemo(() => {
    let list = termTab === "ended" && endedRows.length ? endedRows : activeRows;
    if (!activeRows.length) list = rows;
    if (filterTab === "risk") list = list.filter((r) => r.risk);
    if (keyword.trim()) {
      const kw = keyword.trim().toLowerCase();
      list = list.filter(
        (r) =>
          r.item.course.name.toLowerCase().includes(kw) ||
          r.item.classroom.name.toLowerCase().includes(kw),
      );
    }
    return [...list].sort((a, b) => {
      if (sortCol === "avg") {
        return (a.item.average ?? 101) - (b.item.average ?? 101);
      }
      if (sortCol === "mastery") {
        return (a.mastery?.ratio ?? 101) - (b.mastery?.ratio ?? 101);
      }
      return (a.gap ?? 0) - (b.gap ?? 0);
    });
  }, [activeRows, endedRows, filterTab, keyword, rows, sortCol, termTab]);

  function openCourse(row: OverviewCourseRow) {
    const params = new URLSearchParams({
      courseId: row.item.course.id,
      classroomId: row.item.classroom.id,
      view: "single",
    });
    router.push(`/student/analytics?${params.toString()}`, { scroll: false });
  }

  const chartCourses = sortedForChart.filter(
    (r) => r.hwAvg !== null || r.examAvg !== null,
  );
  const barWidth =
    chartCourses.length <= 4 ? 24 : chartCourses.length <= 6 ? 18 : 13;
  const barHeightPct = (v: number) =>
    Math.max(4, Math.min(100, ((v - 60) / 40) * 100));

  return (
    <div className="space-y-5">
      {/* 01 · 4 张极简 3 要素全局 KPI 卡 */}
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <div className="flex flex-col justify-between rounded-2xl border border-sky-200/80 bg-gradient-to-br from-white to-sky-50/75 p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <span className="text-xs font-semibold text-sky-800">本学期均分</span>
          <div className="my-2 text-3xl leading-none font-extrabold tracking-tight text-sky-700 tabular-nums">
            {overallAvg !== null ? overallAvg : "—"}
          </div>
          <span className="text-xs text-slate-500">
            {baseRows.length} 门在读课程
          </span>
        </div>

        <button
          type="button"
          onClick={() => topAlerts[0] && openCourse(topAlerts[0])}
          className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 text-left shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition hover:-translate-y-0.5 hover:border-sky-300 hover:shadow-md focus-visible:outline-2 focus-visible:outline-sky-700"
        >
          <span className="text-xs font-semibold text-slate-500">
            知识掌握度
          </span>
          <div className="my-2 text-3xl leading-none font-extrabold tracking-tight text-emerald-700 tabular-nums">
            {avgMastery !== null ? `${avgMastery}%` : "—"}
          </div>
          <span className="text-xs text-slate-500">
            {totalWeak > 0 ? `${totalWeak} 个薄弱点待巩固` : "持续学习中"}
          </span>
        </button>

        <div className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <span className="text-xs font-semibold text-slate-500">
            作业提交率
          </span>
          <div className="my-2 text-3xl leading-none font-extrabold tracking-tight text-blue-700 tabular-nums">
            {hwRate !== null ? `${hwRate}%` : "—"}
          </div>
          <span className="text-xs text-slate-500">
            {totalHw ? `${submittedHw} / ${totalHw} 份已交` : "暂无正式作业"}
          </span>
        </div>

        <div className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <span className="text-xs font-semibold text-slate-500">
            课堂出勤率
          </span>
          <div className="my-2 text-3xl leading-none font-extrabold tracking-tight text-teal-700 tabular-nums">
            {overallAttRate !== null ? `${overallAttRate}%` : "—"}
          </div>
          <span className="text-xs text-slate-500">
            {totalAtt ? `正常 ${presentAtt} / ${totalAtt} 次` : "暂无考勤记录"}
          </span>
        </div>
      </div>

      {/* 02 · 左：分组柱状图（精确 60/80/100 刻度 + 防溢出） × 右：Top 3 优先关注 */}
      <div className="grid items-stretch gap-5 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <section className="flex min-w-0 flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_4px_16px_rgba(15,23,42,0.03)] sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-bold text-slate-900">
              各科平时与考试对比
            </h2>
            <div className="flex flex-wrap items-center gap-3.5 text-xs font-semibold text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-[3px] bg-blue-600" />
                平时作业
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-[3px] bg-violet-600" />
                正式考试
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-[3px] bg-amber-600" />
                落差较大
              </span>
            </div>
          </div>

          {chartCourses.length > 0 ? (
            <div className="mt-3 w-full overflow-x-auto pb-1">
              <div
                className="relative flex h-[224px] flex-col justify-end pt-7 pr-2 pl-9"
                style={{
                  minWidth:
                    chartCourses.length > 8
                      ? `${chartCourses.length * 76}px`
                      : "100%",
                }}
              >
                <div className="pointer-events-none absolute inset-x-0 top-7 right-2 bottom-9 left-9 flex flex-col justify-between">
                  {[100, 80, 60].map((tick) => (
                    <div
                      key={tick}
                      className="relative w-full border-t border-dashed border-slate-200"
                    >
                      <span className="absolute -top-2 -left-8 w-6 text-right text-[11px] text-slate-400 tabular-nums">
                        {tick}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="relative z-10 flex h-full w-full items-end justify-around gap-1">
                  {chartCourses.map((row) => {
                    const severe = row.gap !== null && row.gap <= -8;
                    return (
                      <button
                        key={row.item.classroom.id}
                        type="button"
                        onClick={() => openCourse(row)}
                        title={`${row.item.course.name}：平时 ${row.hwAvg ?? "—"} · 考试 ${row.examAvg ?? "—"}`}
                        className="group flex h-full min-w-0 max-w-[112px] flex-1 flex-col items-center justify-end rounded-xl px-0.5 transition hover:bg-sky-50/70 focus-visible:outline-2 focus-visible:outline-sky-700"
                      >
                        <div className="flex h-[calc(100%-36px)] w-full items-end justify-center gap-1">
                          {row.hwAvg !== null && (
                            <div className="flex h-full flex-col items-center justify-end">
                              <div
                                className="relative rounded-t-[5px] rounded-b-[2px] bg-gradient-to-b from-blue-600 to-blue-400 transition-transform duration-150 group-hover:scale-y-[1.03]"
                                style={{
                                  width: barWidth,
                                  height: `${barHeightPct(row.hwAvg)}%`,
                                  transformOrigin: "bottom",
                                }}
                              >
                                <span className="absolute bottom-[calc(100%+4px)] left-1/2 -translate-x-1/2 text-[10.5px] leading-none font-bold whitespace-nowrap text-blue-700 tabular-nums">
                                  {row.hwAvg}
                                </span>
                              </div>
                            </div>
                          )}
                          {row.examAvg !== null && (
                            <div className="flex h-full flex-col items-center justify-end">
                              <div
                                className={`relative rounded-t-[5px] rounded-b-[2px] transition-transform duration-150 group-hover:scale-y-[1.03] ${
                                  severe
                                    ? "bg-gradient-to-b from-amber-600 to-amber-400"
                                    : "bg-gradient-to-b from-violet-600 to-violet-400"
                                }`}
                                style={{
                                  width: barWidth,
                                  height: `${barHeightPct(row.examAvg)}%`,
                                  transformOrigin: "bottom",
                                }}
                              >
                                <span
                                  className={`absolute bottom-[calc(100%+4px)] left-1/2 -translate-x-1/2 text-[10.5px] leading-none font-bold whitespace-nowrap tabular-nums ${
                                    severe
                                      ? "text-amber-700"
                                      : "text-violet-700"
                                  }`}
                                >
                                  {row.examAvg}
                                </span>
                              </div>
                            </div>
                          )}
                        </div>
                        <span className="flex h-9 max-w-full items-center truncate text-[11.5px] font-bold text-slate-700">
                          {shortCourseName(row.item.course.name)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            <div className="my-6 flex h-44 items-center justify-center rounded-xl bg-slate-50 text-sm text-slate-500">
              等待各课程公布平时作业或考试成绩
            </div>
          )}

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-600">
            <span>
              全科平时均分{" "}
              <strong className="font-bold text-blue-700 tabular-nums">
                {hwMean ?? "—"}
              </strong>
            </span>
            <span>
              考试均分{" "}
              <strong className="font-bold text-violet-700 tabular-nums">
                {examMean ?? "—"}
              </strong>
            </span>
            <span>
              平均差值{" "}
              <strong
                className={`font-bold tabular-nums ${
                  gapMean !== null && gapMean <= -6
                    ? "text-amber-700"
                    : "text-emerald-700"
                }`}
              >
                {gapMean !== null
                  ? `${gapMean > 0 ? "+" : ""}${gapMean} 分`
                  : "—"}
              </strong>
            </span>
          </div>
        </section>

        {/* 右侧：强收敛 Top 3 优先关注 */}
        <section className="flex min-w-0 flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_4px_16px_rgba(15,23,42,0.03)] sm:p-6">
          <div className="mb-3.5 flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-slate-900">优先关注</h2>
            <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-[11.5px] font-semibold text-amber-700">
              Top {topAlerts.length}
            </span>
          </div>

          <div className="flex flex-1 flex-col justify-center gap-3">
            {topAlerts.map((row, idx) => (
              <button
                key={row.item.classroom.id}
                type="button"
                onClick={() => openCourse(row)}
                className={`flex flex-col gap-1.5 rounded-xl border px-4 py-3.5 text-left transition focus-visible:outline-2 focus-visible:outline-sky-700 ${
                  row.risk
                    ? "border-amber-200/90 bg-amber-50/40 hover:bg-amber-50/80"
                    : "border-slate-200/80 bg-slate-50/70 hover:border-sky-200 hover:bg-white"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <strong className="truncate text-[13.5px] font-bold text-slate-900">
                    {idx + 1}. {row.item.course.name}
                  </strong>
                  {row.gap !== null ? (
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${
                        row.gap <= -6.5
                          ? "bg-amber-100/80 text-amber-800"
                          : "bg-sky-100/70 text-sky-800"
                      }`}
                    >
                      {row.gap > 0 ? `+${row.gap}` : row.gap} 分
                    </span>
                  ) : null}
                </div>
                <span className="truncate text-xs text-slate-500">
                  {row.shortTip}
                </span>
              </button>
            ))}
          </div>

          <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-600">
            <span>
              共{" "}
              <strong className="font-bold text-amber-700 tabular-nums">
                {riskCount}
              </strong>{" "}
              门建议优先巩固
            </span>
            {topAlerts[0] && (
              <button
                type="button"
                onClick={() => openCourse(topAlerts[0])}
                className="inline-flex items-center gap-1 font-semibold text-sky-700 hover:text-sky-900"
              >
                查看第 1 项
                <ArrowRight aria-hidden="true" className="size-3.5" />
              </button>
            )}
          </div>
        </section>
      </div>

      {/* 03 · 全科明细台账表（在读/往期 + 筛选 + 搜索 + 排序 + 直开总评构成弹窗） */}
      <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_4px_16px_rgba(15,23,42,0.03)]">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-6">
          <h2 className="text-base font-bold text-slate-900">全部课程明细</h2>
          <div className="flex flex-wrap items-center gap-2">
            {endedRows.length > 0 && activeRows.length > 0 && (
              <div className="inline-flex rounded-xl bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setTermTab("active")}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                    termTab === "active"
                      ? "bg-white text-sky-800 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  在读 ({activeRows.length})
                </button>
                <button
                  type="button"
                  onClick={() => setTermTab("ended")}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                    termTab === "ended"
                      ? "bg-white text-sky-800 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  往期 ({endedRows.length})
                </button>
              </div>
            )}

            <div className="inline-flex rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setFilterTab("all")}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  filterTab === "all"
                    ? "bg-white text-sky-800 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                全部
              </button>
              <button
                type="button"
                onClick={() => setFilterTab("risk")}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  filterTab === "risk"
                    ? "bg-white text-sky-800 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                需关注
              </button>
            </div>

            {classes.length >= 5 && (
              <div className="relative">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-slate-400"
                />
                <input
                  type="search"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  placeholder="搜索课程…"
                  className="h-8 w-44 rounded-lg border border-slate-200 bg-slate-50 pr-2.5 pl-8 text-xs text-slate-800 outline-none focus:border-sky-300 focus:bg-white"
                />
              </div>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-y border-slate-200/80 bg-slate-50/90 text-left text-xs font-semibold text-slate-500">
                <th className="px-5 py-2.5 sm:px-6">课程</th>
                <th className="px-4 py-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      setSortCol((prev) => (prev === "avg" ? "gap" : "avg"))
                    }
                    className="inline-flex items-center gap-1 hover:text-slate-900"
                  >
                    均分 ↕
                  </button>
                </th>
                <th className="hidden px-4 py-2.5 sm:table-cell">
                  平时 / 考试
                </th>
                <th className="px-4 py-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      setSortCol((prev) =>
                        prev === "mastery" ? "gap" : "mastery",
                      )
                    }
                    className="inline-flex items-center gap-1 hover:text-slate-900"
                  >
                    掌握度 ↕
                  </button>
                </th>
                <th className="hidden px-4 py-2.5 md:table-cell">出勤</th>
                <th className="px-4 py-2.5">总评</th>
                <th className="px-5 py-2.5 text-right sm:px-6" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {tableRows.length ? (
                tableRows.map((row) => {
                  const avg = row.item.average;
                  const masteryPct = row.mastery?.ratio ?? null;
                  const scoped = new URLSearchParams({
                    courseId: row.item.course.id,
                    classroomId: row.item.classroom.id,
                  }).toString();
                  return (
                    <tr
                      key={row.item.classroom.id}
                      onClick={() => openCourse(row)}
                      className="cursor-pointer transition hover:bg-sky-50/55"
                    >
                      <td className="px-5 py-3.5 sm:px-6">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <strong className="text-[13.5px] font-bold text-slate-900">
                            {row.item.course.name}
                          </strong>
                          <span className="text-xs text-slate-500">
                            {row.item.classroom.name}
                          </span>
                        </div>
                        {row.ended && (
                          <span className="mt-0.5 block text-[11px] text-slate-400">
                            {formatStudentTerm(row.item.course.term)}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 tabular-nums">
                        {avg !== null ? (
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-extrabold ${
                              avg >= 88
                                ? "bg-emerald-50 text-emerald-700"
                                : avg >= 80
                                  ? "bg-sky-50 text-sky-700"
                                  : "bg-amber-50 text-amber-700"
                            }`}
                          >
                            {avg}
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                      <td className="hidden px-4 py-3.5 text-xs text-slate-600 tabular-nums sm:table-cell">
                        {row.hwAvg ?? "—"} /{" "}
                        <strong className="font-bold text-violet-700">
                          {row.examAvg ?? "—"}
                        </strong>
                      </td>
                      <td className="px-4 py-3.5">
                        {masteryPct !== null ? (
                          <div className="flex items-center gap-2">
                            <div className="hidden h-1.5 w-14 overflow-hidden rounded-full bg-slate-200 sm:block">
                              <div
                                className={`h-full rounded-full ${
                                  masteryPct >= 75
                                    ? "bg-emerald-600"
                                    : "bg-amber-500"
                                }`}
                                style={{ width: `${masteryPct}%` }}
                              />
                            </div>
                            <strong
                              className={`text-xs font-bold tabular-nums ${
                                masteryPct >= 75
                                  ? "text-emerald-700"
                                  : "text-amber-700"
                              }`}
                            >
                              {masteryPct}%
                            </strong>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                      <td className="hidden px-4 py-3.5 text-xs font-bold text-teal-700 tabular-nums md:table-cell">
                        {row.attRate !== null ? `${row.attRate}%` : "—"}
                      </td>
                      <td
                        className="px-4 py-3.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {row.publishedGrade ||
                        row.schemeComponents.length > 0 ? (
                          <StudentCourseGradeTrigger
                            variant="pill"
                            courseName={row.item.course.name}
                            classroomName={row.item.classroom.name}
                            publishedGrade={row.publishedGrade}
                            schemeComponents={row.schemeComponents}
                            analyticsHref={`/student/analytics?${scoped}`}
                          />
                        ) : (
                          <span className="text-xs text-slate-400">待发布</span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-right text-xs font-semibold text-sky-700 sm:px-6">
                        详情 →
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td
                    colSpan={7}
                    className="px-6 py-8 text-center text-sm text-slate-500"
                  >
                    没有匹配的课程
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
