"use client";

import {
  AlertTriangle,
  ArrowRight,
  BookOpenCheck,
  Sparkles,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";

import { AnimatedNumber } from "@/components/ui/animated-number";
import { withAnalyticsOrigin } from "@/lib/analytics-origin";
import {
  evaluateSurveyGap,
  type CourseObjectiveAnalytics,
  type ObjectiveMetricMode,
  type ObjectiveTrendPoint,
} from "@/services/course-analytics/objective-calculations";

interface CourseObjectiveWorkbenchProps {
  courseId: string;
  classroomId?: string;
  reportingSection: string;
  initialFocusCode?: string;
  analytics: CourseObjectiveAnalytics;
  gradebookHref: string;
  surveysHref: string;
  qualityReportHref: string;
  profilesHref: string;
  studentAssignmentsHref: string;
  /** 第二子页签：章节掌握度与作业考试统计 */
  secondaryPanel: ReactNode;
}

const MODE_LABELS: Array<{ key: ObjectiveMetricMode; label: string }> = [
  { key: "blended", label: "综合双轨" },
  { key: "process", label: "过程性掌握" },
  { key: "formal", label: "台账考核达成" },
];

function gapToneClass(kind: ReturnType<typeof evaluateSurveyGap>["kind"]) {
  if (kind === "overconfident") {
    return "bg-amber-50 text-amber-800 border border-amber-200 font-semibold";
  }
  if (kind === "conservative") {
    return "bg-sky-50 text-sky-800 border border-sky-200";
  }
  if (kind === "aligned") {
    return "bg-emerald-50 text-emerald-800 border border-emerald-200";
  }
  return "bg-slate-50 text-slate-500 border border-slate-200";
}

function ObjectiveTrendSvg({
  points,
  thresholdIndex,
  surveyIndex,
  showSurvey,
}: {
  points: ObjectiveTrendPoint[];
  thresholdIndex: number;
  surveyIndex: number | null;
  showSurvey: boolean;
}) {
  if (points.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-8 text-center text-xs text-slate-500">
        暂无绑定本目标的已批改正式作业或考试；在作业编辑页勾选对应 OBJ 或绑定题库知识点后将自动生成走势图。
      </div>
    );
  }

  const W = 380;
  const H = 170;
  const L = 38;
  const R = 18;
  const T = 20;
  const B = 136;
  const minVal = Math.min(
    0.35,
    thresholdIndex - 0.15,
    ...points.map((p) => p.value - 0.08),
  );
  const yMin = Math.max(0, Math.floor(minVal * 10) / 10);
  const ySpan = Math.max(0.2, 1.0 - yMin);
  const yOf = (v: number) =>
    T + ((1.0 - Math.max(yMin, Math.min(1.0, v))) / ySpan) * (B - T);

  const thY = yOf(thresholdIndex);
  const plotted = points.map((p, i) => ({
    ...p,
    x:
      points.length === 1
        ? L + (W - L - R) / 2
        : L + (i / (points.length - 1)) * (W - L - R),
    y: yOf(p.value),
  }));
  const ticks = [yMin, yMin + ySpan / 3, yMin + (2 * ySpan) / 3, 1.0].map((v) =>
    Number(v.toFixed(1)),
  );
  const uniqueTicks = [...new Set(ticks)];

  return (
    <svg
      aria-label={`课程目标阶段过程得分率折线图，共 ${points.length} 次任务，大纲阈值 ${thresholdIndex.toFixed(2)}`}
      className="block h-auto w-full"
      role="img"
      viewBox={`0 0 ${W} ${H}`}
    >
      {uniqueTicks.map((tk) => (
        <g key={tk}>
          <line
            stroke="#e2e8f0"
            strokeDasharray="3 4"
            x1={L}
            x2={W - R}
            y1={yOf(tk)}
            y2={yOf(tk)}
          />
          <text
            fill="#64748b"
            fontSize="12"
            textAnchor="end"
            x={L - 6}
            y={yOf(tk) + 4}
          >
            {tk.toFixed(1)}
          </text>
        </g>
      ))}
      {showSurvey && surveyIndex !== null ? (
        <g>
          <line
            stroke="#d97706"
            strokeDasharray="3 3"
            strokeWidth="1.5"
            x1={L}
            x2={W - R}
            y1={yOf(surveyIndex)}
            y2={yOf(surveyIndex)}
          />
          <text
            fill="#b45309"
            fontSize="12"
            fontWeight="600"
            textAnchor="start"
            x={L + 4}
            y={Math.max(12, yOf(surveyIndex) - 5)}
          >
            问卷自评 {surveyIndex.toFixed(2)}
          </text>
        </g>
      ) : null}
      <line
        stroke="#e11d48"
        strokeDasharray="5 3"
        strokeWidth="1.5"
        x1={L}
        x2={W - R}
        y1={thY}
        y2={thY}
      />
      <text
        fill="#e11d48"
        fontSize="12"
        fontWeight="600"
        textAnchor="end"
        x={W - R}
        y={Math.max(12, thY - 5)}
      >
        阈值 {thresholdIndex.toFixed(2)}
      </text>
      {plotted.length > 1 ? (
        <path
          data-chart-motion="true"
          d={plotted
            .map(
              (p, i) =>
                `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`,
            )
            .join(" ")}
          fill="none"
          pathLength={1}
          stroke="#0284c7"
          strokeDasharray={1}
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="2.4"
          style={{
            animation: "chartLineDraw 900ms cubic-bezier(0.22, 1, 0.36, 1) both",
          }}
        />
      ) : null}
      {plotted.map((p, index) => (
        <g key={p.assignmentId}>
          <title>
            {`${p.title}：平均得分率 ${p.value.toFixed(2)}（参评 ${p.participantCount} 人）`}
          </title>
          <circle
            data-chart-motion="true"
            cx={p.x}
            cy={p.y}
            fill={p.value < thresholdIndex ? "#e11d48" : "#0284c7"}
            r="4"
            style={{
              transformOrigin: "center",
              transformBox: "fill-box",
              animation: `chartDotPop 350ms cubic-bezier(0.22, 1, 0.36, 1) ${180 + index * 90}ms both`,
            }}
          />
          <text
            fill="#0f172a"
            fontSize="12"
            fontWeight="600"
            textAnchor="middle"
            x={p.x}
            y={Math.max(12, p.y - 8)}
          >
            {p.value.toFixed(2)}
          </text>
          <text
            fill="#64748b"
            fontSize="12"
            textAnchor="middle"
            x={p.x}
            y={B + 20}
          >
            {p.label}
          </text>
        </g>
      ))}
    </svg>
  );
}

export function CourseObjectiveWorkbench({
  courseId,
  classroomId,
  reportingSection,
  initialFocusCode,
  analytics,
  gradebookHref,
  surveysHref,
  qualityReportHref,
  profilesHref,
  studentAssignmentsHref,
  secondaryPanel,
}: CourseObjectiveWorkbenchProps) {
  const withOrigin = (href: string) =>
    withAnalyticsOrigin(href, {
      courseId,
      objective: selectedCode,
      tab: "obj",
      classroomId,
      section: reportingSection,
    });
  const search = useSearchParams();
  const subTab = search.get("tab") === "task" ? "task" : "obj";
  function setSubTab(tab: "obj" | "task") {
    const url = new URL(window.location.href);
    if (tab === "task") url.searchParams.set("tab", "task");
    else url.searchParams.delete("tab");
    window.history.replaceState(null, "", url);
  }
  const [metricMode, setMetricMode] = useState<ObjectiveMetricMode>("blended");
  const [showSurvey, setShowSurvey] = useState(true);
  const [causeFilter, setCauseFilter] = useState<"all" | "cognitive" | "effort">(
    "all",
  );
  const [selectedCode, setSelectedCode] = useState<string>(
    () =>
      (initialFocusCode &&
      analytics.objectives.some((o) => o.code === initialFocusCode)
        ? initialFocusCode
        : analytics.defaultFocusCode) ??
      analytics.objectives[0]?.code ??
      "",
  );

  const selectedObj = useMemo(
    () =>
      analytics.objectives.find((o) => o.code === selectedCode) ??
      analytics.objectives[0] ??
      null,
    [analytics.objectives, selectedCode],
  );

  const scopeValueOf = (
    obj: CourseObjectiveAnalytics["objectives"][number],
  ) =>
    classroomId
      ? (obj.byMode[metricMode].byClassroom[classroomId] ?? null)
      : obj.byMode[metricMode].all;

  const surveyValueOf = (
    obj: CourseObjectiveAnalytics["objectives"][number],
  ) =>
    classroomId
      ? (obj.survey.byClassroom[classroomId] ?? null)
      : obj.survey.all;

  const surveySuppressedOf = (
    obj: CourseObjectiveAnalytics["objectives"][number],
  ) =>
    classroomId
      ? Boolean(obj.survey.suppressedByClassroom[classroomId])
      : obj.survey.suppressed;

  const weakestAlert = useMemo(() => {
    if (!analytics.objectives.length) return null;
    const sorted = [...analytics.objectives]
      .map((obj) => {
        const val = classroomId
          ? (obj.byMode[metricMode].byClassroom[classroomId] ?? null)
          : obj.byMode[metricMode].all;
        const delta = val !== null ? val - obj.thresholdIndex : null;
        return { obj, val, delta };
      })
      .filter((item) => item.val !== null)
      .sort(
        (a, b) =>
          (a.delta ?? Number.POSITIVE_INFINITY) -
          (b.delta ?? Number.POSITIVE_INFINITY),
      );
    const first = sorted[0];
    if (!first || first.val === null) return null;
    const hasBelow =
      first.val < first.obj.thresholdIndex ||
      analytics.objectives.some((o) =>
        analytics.classrooms.some((cls) => {
          const v = o.byMode[metricMode].byClassroom[cls.id];
          return v !== null && v < o.thresholdIndex;
        }),
      );
    if (!hasBelow) return null;
    return first;
  }, [analytics.classrooms, analytics.objectives, classroomId, metricMode]);

  const buildAiQuestionsHref = (
    objCode: string,
    conceptIds: string[],
  ): string => {
    const params = new URLSearchParams({
      courseId,
      objectiveCode: objCode,
    });
    if (conceptIds.length > 0) {
      params.set("conceptIds", conceptIds.slice(0, 8).join(","));
    }
    return withOrigin(`/teacher/questions/ai?${params.toString()}`);
  };

  const activeTrend = useMemo(() => {
    if (!selectedObj) return [];
    return classroomId
      ? (selectedObj.trendByClassroom[classroomId] ?? [])
      : selectedObj.trend;
  }, [classroomId, selectedObj]);

  const activeDistribution = useMemo(() => {
    if (!selectedObj) return null;
    return classroomId
      ? (selectedObj.distributionByClassroom[classroomId]?.[metricMode] ??
          selectedObj.distributionByMode[metricMode])
      : selectedObj.distributionByMode[metricMode];
  }, [classroomId, metricMode, selectedObj]);

  const scopedUnmetStudents = useMemo(() => {
    if (!selectedObj) return [];
    const list = selectedObj.unmetStudentsByMode[metricMode];
    return classroomId
      ? list.filter((item) => item.classroomId === classroomId)
      : list;
  }, [classroomId, metricMode, selectedObj]);

  const cognitiveCount = scopedUnmetStudents.filter(
    (item) => item.cause === "cognitive",
  ).length;
  const effortCount = scopedUnmetStudents.filter(
    (item) => item.cause === "effort",
  ).length;
  const filteredUnmetStudents = scopedUnmetStudents.filter(
    (item) => causeFilter === "all" || item.cause === causeFilter,
  );

  return (
    <div className="space-y-4">
      {/* 顶栏：二级轻量分段 + 双轨口径切换 + 收敛后的评价快捷入口 */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/90 bg-white px-4 py-2.5 shadow-xs">
        <div
          aria-label="学情分析视图切换"
          className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-100/90 p-1 text-xs"
          role="tablist"
        >
          <button
            aria-selected={subTab === "obj"}
            className={`rounded-md px-3 py-1.5 font-medium transition ${
              subTab === "obj"
                ? "bg-white font-semibold text-slate-900 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
            onClick={() => setSubTab("obj")}
            role="tab"
            type="button"
          >
            OBJ 达成矩阵与成因分流诊断
          </button>
          <button
            aria-selected={subTab === "task"}
            className={`rounded-md px-3 py-1.5 font-medium transition ${
              subTab === "task"
                ? "bg-white font-semibold text-slate-900 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
            onClick={() => setSubTab("task")}
            role="tab"
            type="button"
          >
            章节掌握度与作业考试统计
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {subTab === "obj" && analytics.hasObjectives ? (
            <div
              aria-label="OBJ 达成计算口径"
              className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5"
              role="group"
            >
              {MODE_LABELS.map((item) => (
                <button
                  key={item.key}
                  className={`rounded-md px-2.5 py-1 transition ${
                    metricMode === item.key
                      ? "bg-[#0369a1] font-semibold text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                  onClick={() => setMetricMode(item.key)}
                  type="button"
                >
                  {item.label}
                </button>
              ))}
            </div>
          ) : null}

          <div className="inline-flex flex-wrap items-center divide-x divide-slate-200 rounded-lg border border-slate-200 bg-white">
            <Link
              className="px-2.5 py-1.5 font-medium text-slate-700 transition hover:bg-slate-50 hover:text-sky-700"
              href={withOrigin(profilesHref)}
            >
              课程画像
            </Link>
            <Link
              className="px-2.5 py-1.5 font-medium text-slate-700 transition hover:bg-slate-50 hover:text-sky-700"
              href={withOrigin(surveysHref)}
            >
              结课问卷
            </Link>
            <Link
              className="px-2.5 py-1.5 font-medium text-slate-700 transition hover:bg-slate-50 hover:text-sky-700"
              href={withOrigin(gradebookHref)}
            >
              成绩台账
            </Link>
            <Link
              className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold text-violet-700 transition hover:bg-violet-50"
              href={withOrigin(qualityReportHref)}
            >
              课程质量报告
              <ArrowRight aria-hidden="true" className="size-3.5" />
            </Link>
          </div>
        </div>
      </div>

      {/* 一行式克制风险诊断摘要条（替代原右下角自动浮窗） */}
      {subTab === "obj" && weakestAlert ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/75 px-4 py-2.5 text-xs text-amber-950">
          <div className="flex min-w-0 items-center gap-2">
            <AlertTriangle
              aria-hidden="true"
              className="size-4 shrink-0 text-amber-600"
            />
            <span className="font-medium">
              焦点预警：{weakestAlert.obj.code}（{weakestAlert.obj.title}）当前达成{" "}
              <strong className="tabular-nums">
                {weakestAlert.val?.toFixed(2)}
              </strong>
              （大纲阈值 {weakestAlert.obj.thresholdIndex.toFixed(2)}）
              {(() => {
                const sv = surveyValueOf(weakestAlert.obj);
                if (
                  sv !== null &&
                  weakestAlert.val !== null &&
                  sv - weakestAlert.val >= 0.12
                ) {
                  return `，但问卷自评达 ${sv.toFixed(2)}（盲目自信 +${(sv - weakestAlert.val).toFixed(2)}）`;
                }
                return "";
              })()}
              ；未达标学生中「理解困难型」
              {weakestAlert.obj.causeSummaryByMode[metricMode].cognitive} 人、
              「投入不足型」
              {weakestAlert.obj.causeSummaryByMode[metricMode].effort} 人。
            </span>
          </div>
          <button
            className="shrink-0 font-semibold text-sky-700 hover:underline"
            onClick={() => setSelectedCode(weakestAlert.obj.code)}
            type="button"
          >
            聚焦 {weakestAlert.obj.code} 归因 →
          </button>
        </div>
      ) : null}

      {/* ==================== 子视图 1：方案 A（V2）OBJ 达成矩阵与三栏平铺诊断 ==================== */}
      <div className="space-y-4" hidden={subTab !== "obj"}>
        {!analytics.hasObjectives || !selectedObj ? (
          <section className="rounded-2xl border border-dashed border-slate-200 bg-white p-8 text-center">
            <BookOpenCheck
              aria-hidden="true"
              className="mx-auto size-8 text-slate-400"
            />
            <h2 className="mt-3 text-base font-semibold text-slate-900">
              当前课程尚未发布大纲课程目标（OBJ）
            </h2>
            <p className="mx-auto mt-1.5 max-w-lg text-sm text-slate-500">
              在课程建设中完成教学大纲解析或考核方案发布后，学情分析会自动展开「班级 × OBJ 达成矩阵」、OBE 问卷自评对比与学生未达标成因分流诊断。
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Link
                className="tt-btn"
                href={withOrigin(`/teacher/courses/${courseId}`)}
              >
                前往课程建设配置大纲目标
              </Link>
              <button
                className="tt-btn-line"
                onClick={() => setSubTab("task")}
                type="button"
              >
                先查看章节与作业统计
              </button>
            </div>
          </section>
        ) : (
          <>
            {/* 上半屏：班级 × 大纲 OBJ 达成热力矩阵（支持 5~8+ 多 OBJ 左侧冻结列横向浏览） */}
            <section className="space-y-3 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    班级 × 大纲 OBJ 达成矩阵（共 {analytics.objectives.length}{" "}
                    项目标 · 点击任一列切换下方三栏诊断）
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    进度条竖线标记对应目标大纲阈值；问卷状态：
                    {analytics.surveySummary.label}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <button
                    aria-pressed={showSurvey}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-medium transition ${
                      showSurvey
                        ? "border-sky-300 bg-sky-50 text-sky-800"
                        : "border-slate-200 bg-white text-slate-600 hover:text-slate-900"
                    }`}
                    onClick={() => setShowSurvey((prev) => !prev)}
                    type="button"
                  >
                    <span
                      className={`size-2 rounded-full ${showSurvey ? "bg-sky-600" : "bg-slate-300"}`}
                    />
                    {showSurvey
                      ? "已叠加：问卷自评间接达成"
                      : "叠加问卷自评间接达成"}
                  </button>
                  <div className="hidden items-center gap-3 text-slate-500 sm:flex">
                    <span className="inline-flex items-center gap-1">
                      <span className="size-2 rounded-full bg-rose-500" />
                      低于阈值
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="size-2 rounded-full bg-amber-400" />
                      临界 / 自评虚高
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="size-2 rounded-full bg-sky-500" />
                      达标稳健
                    </span>
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50/90">
                    <tr>
                      <th className="sticky left-0 z-10 w-48 bg-slate-50 px-3.5 py-2.5 font-semibold text-slate-600 shadow-[1px_0_0_0_#e2e8f0]">
                        教学班 / OBE 评价维度
                      </th>
                      {analytics.objectives.map((obj) => {
                        const active = selectedObj.code === obj.code;
                        return (
                          <th
                            key={obj.code}
                            className={`min-w-[190px] cursor-pointer border-l border-slate-200 px-3.5 py-2.5 transition ${
                              active
                                ? "bg-sky-50/90"
                                : "hover:bg-slate-100/70"
                            }`}
                            onClick={() => setSelectedCode(obj.code)}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`text-sm font-bold ${active ? "text-sky-800" : "text-slate-900"}`}
                              >
                                {obj.code}
                              </span>
                              <span
                                className={`rounded px-1.5 py-0.5 text-[11px] ${
                                  active
                                    ? "bg-sky-600 font-semibold text-white"
                                    : "text-slate-500"
                                }`}
                              >
                                {active ? "诊断中" : "点击查看"}
                              </span>
                            </div>
                            <div
                              className="mt-0.5 max-w-[220px] truncate font-normal text-slate-500"
                              title={obj.title}
                            >
                              {obj.title}
                            </div>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 bg-white">
                    {analytics.classrooms.length === 0 ? (
                      <tr>
                        <td
                          className="px-4 py-6 text-center text-slate-500"
                          colSpan={analytics.objectives.length + 1}
                        >
                          当前筛选范围内暂无教学班。
                        </td>
                      </tr>
                    ) : (
                      analytics.classrooms.map((cls, rowIndex) => (
                        <tr
                          key={cls.id}
                          className="transition hover:bg-slate-50/50"
                        >
                          <td className="sticky left-0 z-10 whitespace-nowrap bg-white px-3.5 py-2.5 font-semibold text-slate-900 shadow-[1px_0_0_0_#e2e8f0]">
                            {cls.name}{" "}
                            <span className="font-normal text-slate-500 tabular-nums">
                              ({cls.studentCount}人)
                            </span>
                          </td>
                          {analytics.objectives.map((obj, colIndex) => {
                            const active = selectedObj.code === obj.code;
                            const val =
                              obj.byMode[metricMode].byClassroom[cls.id] ?? null;
                            const sVal = obj.survey.byClassroom[cls.id] ?? null;
                            const ok = val !== null && val >= obj.thresholdIndex;
                            const near =
                              val !== null &&
                              ok &&
                              val < obj.thresholdIndex + 0.05;
                            const thPct = Math.round(obj.thresholdIndex * 100);
                            const barColor =
                              val === null
                                ? "bg-slate-200"
                                : !ok
                                  ? "bg-rose-500"
                                  : near
                                    ? "bg-amber-400"
                                    : "bg-sky-500";
                            const valTone =
                              val === null
                                ? "text-slate-400 font-medium"
                                : !ok
                                  ? "text-rose-700 font-bold"
                                  : near
                                    ? "text-amber-700 font-bold"
                                    : "text-slate-900 font-semibold";
                            return (
                              <td
                                key={obj.code}
                                className={`cursor-pointer border-l border-slate-200 px-3.5 py-2.5 tabular-nums ${
                                  active ? "bg-sky-50/35" : ""
                                }`}
                                onClick={() => setSelectedCode(obj.code)}
                              >
                                <div className="mb-1 flex items-center justify-between gap-2">
                                  <span className={`text-sm ${valTone}`}>
                                    {val === null ? (
                                      "暂无证据"
                                    ) : (
                                      <>
                                        <AnimatedNumber
                                          decimals={2}
                                          value={val}
                                        />{" "}
                                        {!ok ? (
                                          <span className="text-xs font-semibold">
                                            (未达标)
                                          </span>
                                        ) : near ? (
                                          <span className="text-xs font-semibold">
                                            (临界)
                                          </span>
                                        ) : null}
                                      </>
                                    )}
                                  </span>
                                  {showSurvey && sVal !== null ? (
                                    <span className="text-slate-500">
                                      自评{" "}
                                      <AnimatedNumber
                                        decimals={2}
                                        value={sVal}
                                      />
                                    </span>
                                  ) : null}
                                </div>
                                <div className="relative h-2 w-full rounded-full bg-slate-100">
                                  {val !== null ? (
                                    <div
                                      key={`${cls.id}-${obj.code}-${metricMode}`}
                                      data-chart-motion="true"
                                      className={`h-full rounded-full ${barColor}`}
                                      style={{
                                        width: `${Math.min(100, Math.round(val * 100))}%`,
                                        transformOrigin: "left",
                                        animation: `chartGrowX 650ms cubic-bezier(0.22, 1, 0.36, 1) ${rowIndex * 45 + colIndex * 55}ms both`,
                                      }}
                                    />
                                  ) : null}
                                  <span
                                    className="absolute -top-0.5 bottom-[-2px] w-0.5 bg-slate-700/60"
                                    style={{ left: `${thPct}%` }}
                                    title={`大纲阈值 ${obj.thresholdIndex.toFixed(2)}`}
                                  />
                                </div>
                              </td>
                            );
                          })}
                        </tr>
                      ))
                    )}
                  </tbody>
                  <tfoot className="divide-y divide-slate-200 border-t-2 border-slate-200 bg-slate-50/80">
                    {!classroomId && analytics.classrooms.length > 0 ? (
                      <tr>
                        <td className="sticky left-0 z-10 bg-slate-50 px-3.5 py-2.5 font-semibold text-slate-600 shadow-[1px_0_0_0_#e2e8f0]">
                          客观直接达成均值 / 班际极差
                        </td>
                        {analytics.objectives.map((obj) => {
                          const allVal = obj.byMode[metricMode].all;
                          const spread = obj.spreadByMode[metricMode];
                          return (
                            <td
                              key={obj.code}
                              className="cursor-pointer border-l border-slate-200 px-3.5 py-2.5 tabular-nums"
                              onClick={() => setSelectedCode(obj.code)}
                            >
                              <span
                                className={`font-bold ${
                                  allVal === null
                                    ? "text-slate-400"
                                    : allVal >= obj.thresholdIndex
                                      ? "text-sky-700"
                                      : "text-rose-700"
                                }`}
                              >
                                {allVal === null ? (
                                  "暂无证据"
                                ) : (
                                  <AnimatedNumber decimals={2} value={allVal} />
                                )}
                              </span>
                              {spread !== null ? (
                                <span
                                  className={`ml-2 ${
                                    spread >= 0.12
                                      ? "font-semibold text-amber-700"
                                      : "text-slate-500"
                                  }`}
                                >
                                  极差{" "}
                                  <AnimatedNumber decimals={2} value={spread} />
                                </span>
                              ) : null}
                            </td>
                          );
                        })}
                      </tr>
                    ) : null}
                    {showSurvey ? (
                      <tr>
                        <td className="sticky left-0 z-10 bg-slate-50 px-3.5 py-2.5 font-semibold text-slate-600 shadow-[1px_0_0_0_#e2e8f0]">
                          问卷间接达成（OBE 主客观偏差）
                        </td>
                        {analytics.objectives.map((obj) => {
                          const directVal = scopeValueOf(obj);
                          const sVal = surveyValueOf(obj);
                          const suppressed = surveySuppressedOf(obj);
                          const gap = evaluateSurveyGap(
                            directVal,
                            sVal,
                            obj.thresholdIndex,
                            suppressed,
                          );
                          return (
                            <td
                              key={obj.code}
                              className="cursor-pointer border-l border-slate-200 px-3.5 py-2.5 tabular-nums"
                              onClick={() => setSelectedCode(obj.code)}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-1.5">
                                <span className="font-semibold text-slate-700">
                                  {sVal !== null
                                    ? `自评 ${sVal.toFixed(2)}`
                                    : "暂无自评"}
                                </span>
                                <span
                                  className={`rounded px-1.5 py-0.5 text-[11px] ${gapToneClass(gap.kind)}`}
                                >
                                  {gap.label}
                                </span>
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    ) : null}
                  </tfoot>
                </table>
              </div>
            </section>

            {/* 下半屏：选中 OBJ 的三栏平铺诊断台（零二级归因 Tab 隐藏） */}
            <section className="space-y-3">
              {/* 当前聚焦目标横幅 */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/90 bg-white px-4 py-3 shadow-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-sky-100 px-2 py-0.5 text-xs font-bold text-sky-800">
                    当前聚焦目标
                  </span>
                  <h3 className="text-sm font-bold text-slate-900">
                    {selectedObj.code} · {selectedObj.title}
                  </h3>
                  {(() => {
                    const directVal = scopeValueOf(selectedObj);
                    if (directVal === null) {
                      return (
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                          客观达成：证据积累中（阈值{" "}
                          {selectedObj.thresholdIndex.toFixed(2)}）
                        </span>
                      );
                    }
                    const delta = directVal - selectedObj.thresholdIndex;
                    const ok = delta >= 0;
                    return (
                      <span
                        className={`rounded px-2 py-0.5 text-xs font-semibold tabular-nums ${
                          ok
                            ? "bg-emerald-50 text-emerald-800"
                            : "bg-rose-50 text-rose-700"
                        }`}
                      >
                        客观达成 {directVal.toFixed(2)}（
                        {ok
                          ? `高于阈值 +${delta.toFixed(2)}`
                          : `低于阈值 ${delta.toFixed(2)}`}
                        ）
                      </span>
                    );
                  })()}
                  {showSurvey
                    ? (() => {
                        const directVal = scopeValueOf(selectedObj);
                        const sVal = surveyValueOf(selectedObj);
                        const suppressed = surveySuppressedOf(selectedObj);
                        const gap = evaluateSurveyGap(
                          directVal,
                          sVal,
                          selectedObj.thresholdIndex,
                          suppressed,
                        );
                        return (
                          <span
                            className={`rounded px-2 py-0.5 text-xs tabular-nums ${gapToneClass(gap.kind)}`}
                          >
                            {sVal !== null
                              ? `问卷自评 ${sVal.toFixed(2)} · ${gap.label}`
                              : gap.label}
                          </span>
                        );
                      })()
                    : null}
                </div>
                <p className="text-xs text-slate-600">
                  {selectedObj.correlationTip}
                </p>
              </div>

              {/* 左 · 中 · 右三栏平铺（4 + 4 + 4） */}
              <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-12">
                {/* 左栏（4列）：过程趋势（含阈值线+问卷自评水位线）+ 四档分布 */}
                <div className="flex flex-col justify-between space-y-4 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs lg:col-span-4">
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h4 className="text-sm font-bold text-slate-900">
                          过程演进与主客观水位
                        </h4>
                        <p className="mt-0.5 text-xs text-slate-500">
                          蓝实线：阶段任务得分率 · 红虚线：大纲阈值
                        </p>
                      </div>
                      {activeTrend.length >= 2 ? (() => {
                        const delta =
                          activeTrend[activeTrend.length - 1]!.value -
                          activeTrend[0]!.value;
                        return (
                          <span
                            className={`shrink-0 rounded px-2 py-0.5 text-xs font-semibold tabular-nums ${
                              delta >= 0
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-rose-50 text-rose-700"
                            }`}
                          >
                            较期初 {delta >= 0 ? "+" : ""}
                            {delta.toFixed(2)}
                          </span>
                        );
                      })() : null}
                    </div>
                    <ObjectiveTrendSvg
                      key={`${selectedObj.code}-${metricMode}`}
                      points={activeTrend}
                      showSurvey={showSurvey}
                      surveyIndex={surveyValueOf(selectedObj)}
                      thresholdIndex={selectedObj.thresholdIndex}
                    />
                    {(() => {
                      const directVal = scopeValueOf(selectedObj);
                      const sVal = surveyValueOf(selectedObj);
                      const directPct =
                        directVal !== null
                          ? Math.min(100, Math.max(0, Math.round(directVal * 100)))
                          : 0;
                      const surveyPct =
                        sVal !== null
                          ? Math.min(100, Math.max(0, Math.round(sVal * 100)))
                          : 0;
                      const trendDelta =
                        activeTrend.length >= 2
                          ? activeTrend[activeTrend.length - 1]!.value -
                            activeTrend[0]!.value
                          : null;
                      return (
                        <div className="space-y-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 text-xs">
                          <div className="flex items-center justify-between gap-2 font-semibold">
                            <span className="text-slate-800">主客观达成水位对比</span>
                            <span
                              className={`tabular-nums ${
                                directVal !== null &&
                                directVal >= selectedObj.thresholdIndex
                                  ? "text-emerald-700"
                                  : "text-amber-700"
                              }`}
                            >
                              {directVal !== null
                                ? `定量 ${directVal.toFixed(2)} vs 阈值 ${selectedObj.thresholdIndex.toFixed(2)}`
                                : `阈值 ${selectedObj.thresholdIndex.toFixed(2)}`}
                            </span>
                          </div>
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="text-slate-600">客观成绩达成度</span>
                              <span className="font-bold text-slate-900 tabular-nums">
                                {directVal !== null ? (
                                  <AnimatedNumber suffix="%" value={directPct} />
                                ) : (
                                  "待评估"
                                )}
                              </span>
                            </div>
                            <div className="h-2 overflow-hidden rounded-full bg-white">
                              {directVal !== null ? (
                                <div
                                  key={`direct-${selectedObj.code}-${metricMode}`}
                                  className="h-full rounded-full bg-sky-600"
                                  style={{
                                    width: `${directPct}%`,
                                    transformOrigin: "left",
                                    animation:
                                      "chartGrowX 650ms cubic-bezier(0.22, 1, 0.36, 1) both",
                                  }}
                                />
                              ) : null}
                            </div>
                          </div>
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="text-slate-600">学生问卷自评</span>
                              <span className="text-slate-500 tabular-nums">
                                {sVal !== null ? (
                                  <AnimatedNumber suffix="%" value={surveyPct} />
                                ) : (
                                  "暂无关联问卷"
                                )}
                              </span>
                            </div>
                            <div className="h-2 overflow-hidden rounded-full bg-white">
                              {sVal !== null ? (
                                <div
                                  className="h-full rounded-full bg-emerald-500"
                                  style={{
                                    width: `${surveyPct}%`,
                                    transformOrigin: "left",
                                    animation:
                                      "chartGrowX 650ms cubic-bezier(0.22, 1, 0.36, 1) 80ms both",
                                  }}
                                />
                              ) : null}
                            </div>
                          </div>
                          <div className="border-t border-dashed border-slate-200 pt-2 text-[11px] leading-relaxed text-slate-600">
                            诊断：
                            {trendDelta !== null
                              ? `较期初${trendDelta >= 0 ? "提升" : "波动"} ${trendDelta >= 0 ? "+" : ""}${trendDelta.toFixed(2)}`
                              : "过程样本积累中"}
                            {activeDistribution && activeDistribution.warn > 0
                              ? `，临界区 ${activeDistribution.warn} 人接近达标线，可重点巩固薄弱项。`
                              : directVal !== null &&
                                  directVal >= selectedObj.thresholdIndex
                                ? "，整体已达大纲阈值。"
                                : "，建议结合右侧分流名单定向辅导。"}
                          </div>
                        </div>
                      );
                    })()}
                  </div>

                  {activeDistribution ? (
                    <div className="space-y-2.5 border-t border-slate-100 pt-3">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-800">
                          学生个体达成四档分布
                        </span>
                        <span className="text-slate-500 tabular-nums">
                          已评估 {activeDistribution.assessedTotal} 人
                          {activeDistribution.unassessed > 0
                            ? ` · 未评估 ${activeDistribution.unassessed} 人`
                            : ""}
                        </span>
                      </div>
                      <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-100">
                        {activeDistribution.assessedTotal > 0 ? (
                          <>
                            <div
                              className="h-full bg-rose-500"
                              style={{
                                width: `${(activeDistribution.fail / activeDistribution.assessedTotal) * 100}%`,
                              }}
                              title={`未达标 ${activeDistribution.fail} 人`}
                            />
                            <div
                              className="h-full bg-amber-400"
                              style={{
                                width: `${(activeDistribution.warn / activeDistribution.assessedTotal) * 100}%`,
                              }}
                              title={`临界 ${activeDistribution.warn} 人`}
                            />
                            <div
                              className="h-full bg-sky-500"
                              style={{
                                width: `${(activeDistribution.pass / activeDistribution.assessedTotal) * 100}%`,
                              }}
                              title={`达标 ${activeDistribution.pass} 人`}
                            />
                            <div
                              className="h-full bg-emerald-500"
                              style={{
                                width: `${(activeDistribution.excellent / activeDistribution.assessedTotal) * 100}%`,
                              }}
                              title={`优秀 ${activeDistribution.excellent} 人`}
                            />
                          </>
                        ) : null}
                      </div>
                      <div className="grid grid-cols-4 gap-1.5 text-center text-xs">
                        <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 px-1.5 py-1.5">
                          <div className="text-slate-500">未达标</div>
                          <div className="font-bold text-rose-700 tabular-nums">
                            <AnimatedNumber
                              suffix="人"
                              value={activeDistribution.fail}
                            />
                          </div>
                        </div>
                        <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 px-1.5 py-1.5">
                          <div className="text-slate-500">临界</div>
                          <div className="font-bold text-amber-700 tabular-nums">
                            <AnimatedNumber
                              suffix="人"
                              value={activeDistribution.warn}
                            />
                          </div>
                        </div>
                        <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 px-1.5 py-1.5">
                          <div className="text-slate-500">达标</div>
                          <div className="font-bold text-slate-900 tabular-nums">
                            <AnimatedNumber
                              suffix="人"
                              value={activeDistribution.pass}
                            />
                          </div>
                        </div>
                        <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 px-1.5 py-1.5">
                          <div className="text-slate-500">优秀</div>
                          <div className="font-bold text-emerald-700 tabular-nums">
                            <AnimatedNumber
                              suffix="人"
                              value={activeDistribution.excellent}
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : null}
                </div>

                {/* 中栏（4列）：教学内容失分归因（考核项拆解 + 关联薄弱知识点） */}
                <div className="flex flex-col justify-between space-y-4 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs lg:col-span-4">
                  <div className="space-y-3.5">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <h4 className="text-sm font-bold text-slate-900">
                          支撑考核项失分拆解
                        </h4>
                        <Link
                          className="font-medium text-sky-700 hover:underline"
                          href={withOrigin(gradebookHref)}
                        >
                          核对台账 →
                        </Link>
                      </div>
                      {selectedObj.assessments.length === 0 ? (
                        <p className="rounded-lg border border-dashed border-slate-200 bg-slate-50/70 px-3 py-3 text-xs text-slate-500">
                          暂无考核方案分项支撑配置，请先在课程建设中完善考核方案映射。
                        </p>
                      ) : (
                        <div className="max-h-[240px] space-y-2 overflow-y-auto pr-1 text-xs">
                          {selectedObj.assessments.map((item, idx) => (
                            <div
                              key={item.id}
                              className="space-y-1.5 rounded-lg border border-slate-200/80 bg-slate-50/60 p-2.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className="truncate font-medium text-slate-800"
                                  title={`${item.name}（${item.weightLabel}）`}
                                >
                                  {item.name}
                                </span>
                                <span
                                  className={`shrink-0 font-bold tabular-nums ${
                                    item.belowThreshold
                                      ? "text-rose-700"
                                      : "text-slate-800"
                                  }`}
                                >
                                  {item.averageScore !== null
                                    ? `均分 ${item.averageScore}`
                                    : "待录入"}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {item.weightLabel}
                              </div>
                              <div className="h-1.5 overflow-hidden rounded-full bg-white">
                                {item.averageScore !== null ? (
                                  <div
                                    data-chart-motion="true"
                                    className={`h-full ${
                                      item.belowThreshold
                                        ? "bg-rose-500"
                                        : "bg-sky-500"
                                    }`}
                                    style={{
                                      width: `${Math.min(100, Math.max(0, item.averageScore))}%`,
                                      transformOrigin: "left",
                                      animation: `chartGrowX 650ms cubic-bezier(0.22, 1, 0.36, 1) ${idx * 60}ms both`,
                                    }}
                                  />
                                ) : null}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="space-y-2 border-t border-slate-100 pt-3">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <h4 className="text-sm font-bold text-slate-900">
                          关联薄弱知识点
                        </h4>
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                          共 {selectedObj.weakConcepts.length} 项 · 按掌握度升序
                        </span>
                      </div>
                      {selectedObj.weakConcepts.length === 0 ? (
                        <p className="rounded-lg border border-dashed border-slate-200 bg-slate-50/70 px-3 py-3 text-xs text-slate-500">
                          暂未在「目标映射」中关联知识点。
                          <Link
                            className="ml-1 font-medium text-sky-700 hover:underline"
                            href={withOrigin(
                              `/teacher/courses/${courseId}/objective-map`,
                            )}
                          >
                            去配置映射 →
                          </Link>
                        </p>
                      ) : (
                        <div className="max-h-[168px] space-y-2 overflow-y-auto pr-1 text-xs">
                          {selectedObj.weakConcepts.map((kp) => (
                            <div
                              key={kp.conceptId}
                              className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-slate-50/60 p-2.5"
                            >
                              <div className="min-w-0">
                                <div className="truncate font-semibold text-slate-900">
                                  {kp.name}
                                </div>
                                <div className="mt-0.5 text-slate-500 tabular-nums">
                                  掌握度{" "}
                                  <strong
                                    className={
                                      kp.averageMastery !== null &&
                                      kp.averageMastery < 60
                                        ? "text-rose-700"
                                        : "text-slate-700"
                                    }
                                  >
                                    {kp.averageMastery !== null
                                      ? `${kp.averageMastery}%`
                                      : "待评估"}
                                  </strong>{" "}
                                  · 未克错题 {kp.wrongStudentCount} 人
                                </div>
                              </div>
                              <Link
                                className="shrink-0 rounded-md border border-sky-200 bg-white px-2 py-1 font-medium text-sky-700 transition hover:bg-sky-50"
                                href={buildAiQuestionsHref(selectedObj.code, [
                                  kp.conceptId,
                                ])}
                              >
                                出题
                              </Link>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="border-t border-slate-100 pt-3">
                    <Link
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-sky-700"
                      href={buildAiQuestionsHref(
                        selectedObj.code,
                        selectedObj.weakConcepts.map((kp) => kp.conceptId),
                      )}
                    >
                      <Sparkles aria-hidden="true" className="size-3.5" />
                      针对当前薄弱知识点一键 AI 出巩固题 →
                    </Link>
                  </div>
                </div>

                {/* 右栏（4列）：未达标学生行为成因分流（考勤 + 缺交 + 错题） */}
                <div className="flex flex-col justify-between space-y-3.5 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs lg:col-span-4">
                  <div className="space-y-3">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                          <Users
                            aria-hidden="true"
                            className="size-4 text-slate-500"
                          />
                          未达标学生成因分流
                        </h4>
                        <span className="text-xs text-slate-500 tabular-nums">
                          共 {scopedUnmetStudents.length} 人未达标
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500">
                        融合考勤、作业缺交与错题记录自动归因，分类施策
                      </p>
                    </div>

                    {/* 成因双色占比条 + 点击筛选胶囊 */}
                    <div className="space-y-2 rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5 text-xs">
                      <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-white">
                        {scopedUnmetStudents.length > 0 ? (
                          <>
                            <div
                              className="h-full bg-sky-500 transition-all"
                              style={{
                                width: `${(cognitiveCount / scopedUnmetStudents.length) * 100}%`,
                              }}
                              title={`理解困难型 ${cognitiveCount} 人`}
                            />
                            <div
                              className="h-full bg-amber-500 transition-all"
                              style={{
                                width: `${(effortCount / scopedUnmetStudents.length) * 100}%`,
                              }}
                              title={`投入不足型 ${effortCount} 人`}
                            />
                          </>
                        ) : null}
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        <button
                          className={`rounded-md border px-2 py-1 text-left transition ${
                            causeFilter === "all"
                              ? "border-slate-900 bg-white font-bold text-slate-900"
                              : "border-slate-200 bg-white/60 text-slate-600 hover:text-slate-900"
                          }`}
                          onClick={() => setCauseFilter("all")}
                          type="button"
                        >
                          <div>全部名单</div>
                          <div className="font-semibold tabular-nums">
                            {scopedUnmetStudents.length}人
                          </div>
                        </button>
                        <button
                          className={`rounded-md border px-2 py-1 text-left transition ${
                            causeFilter === "cognitive"
                              ? "border-sky-500 bg-sky-50 font-bold text-sky-900"
                              : "border-slate-200 bg-white/60 text-slate-600 hover:text-slate-900"
                          }`}
                          onClick={() => setCauseFilter("cognitive")}
                          type="button"
                        >
                          <div>理解困难型</div>
                          <div className="font-semibold text-sky-700 tabular-nums">
                            {cognitiveCount}人
                          </div>
                        </button>
                        <button
                          className={`rounded-md border px-2 py-1 text-left transition ${
                            causeFilter === "effort"
                              ? "border-amber-500 bg-amber-50 font-bold text-amber-900"
                              : "border-slate-200 bg-white/60 text-slate-600 hover:text-slate-900"
                          }`}
                          onClick={() => setCauseFilter("effort")}
                          type="button"
                        >
                          <div>投入不足型</div>
                          <div className="font-semibold text-amber-700 tabular-nums">
                            {effortCount}人
                          </div>
                        </button>
                      </div>
                    </div>

                    {/* 学生列表 */}
                    <div
                      className={`space-y-2 overflow-y-auto pr-0.5 text-xs ${
                        causeFilter === "all"
                          ? "max-h-[380px]"
                          : "max-h-[320px]"
                      }`}
                    >
                      {filteredUnmetStudents.length === 0 ? (
                        <div className="rounded-lg border border-dashed border-slate-200 px-3 py-6 text-center text-slate-500">
                          {scopedUnmetStudents.length === 0
                            ? "当前范围内暂无未达标学生。"
                            : "该成因分类下暂无未达标学生。"}
                        </div>
                      ) : (
                        filteredUnmetStudents.slice(0, 30).map((stu) => {
                          const isCog = stu.cause === "cognitive";
                          return (
                            <div
                              key={stu.studentId}
                              className="space-y-1.5 rounded-lg border border-slate-200/80 bg-slate-50/60 p-2.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                                  <span className="font-bold text-slate-900">
                                    {stu.name}
                                  </span>
                                  <span className="text-slate-500">
                                    {stu.classroomName}
                                  </span>
                                  <span
                                    className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                                      isCog
                                        ? "bg-sky-100 text-sky-800"
                                        : "bg-amber-100 text-amber-800"
                                    }`}
                                  >
                                    {isCog ? "理解困难型" : "投入不足型"}
                                  </span>
                                  <span className="text-[11px] text-slate-500">
                                    {stu.scopeLabel}
                                  </span>
                                </div>
                                <span className="shrink-0 font-bold text-rose-700 tabular-nums">
                                  {stu.attainmentIndex.toFixed(2)}
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 tabular-nums">
                                <span>
                                  {stu.attendanceSummary} ·{" "}
                                  {stu.submissionSummary} · {stu.wrongSummary}
                                </span>
                                <Link
                                  className="shrink-0 font-medium text-sky-700 hover:underline"
                                  href={withOrigin(
                                    `/teacher/courses/${courseId}/students/${stu.studentId}/profile`,
                                  )}
                                >
                                  画像 →
                                </Link>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>

                  {/* 差异化闭环动作（仅在选中具体归因维度时展示，避免与顶部筛选胶囊重复） */}
                  {causeFilter !== "all" ? (
                    <div className="border-t border-slate-100 pt-3">
                      {causeFilter === "effort" ? (
                        <Link
                          className="inline-flex w-full items-center justify-center rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-950 transition hover:bg-amber-100"
                          href={withOrigin(studentAssignmentsHref)}
                        >
                          按学生核对缺交与提交明细（{effortCount} 人）→
                        </Link>
                      ) : (
                        <Link
                          className="inline-flex w-full items-center justify-center rounded-lg border border-sky-300 bg-sky-50 px-3.5 py-2 text-xs font-semibold text-sky-900 transition hover:bg-sky-100"
                          href={buildAiQuestionsHref(
                            selectedObj.code,
                            selectedObj.weakConcepts.map((kp) => kp.conceptId),
                          )}
                        >
                          针对「理解困难型」({cognitiveCount} 人) 推送 AI 巩固题 →
                        </Link>
                      )}
                    </div>
                  ) : null}
                </div>
              </div>
            </section>
          </>
        )}
      </div>

      {/* ==================== 子视图 2：章节掌握度与作业考试统计 ==================== */}
      <div hidden={subTab !== "task"}>{secondaryPanel}</div>
    </div>
  );
}
