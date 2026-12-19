"use client";

import {
  ArrowRight,
  BookOpenCheck,
  HelpCircle,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";

import { AnimatedNumber } from "@/components/ui/animated-number";
import { withAnalyticsOrigin } from "@/lib/analytics-origin";
import {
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
  { key: "blended", label: "综合评价" },
  { key: "process", label: "过程性掌握" },
  { key: "formal", label: "形成性评价考核" },
];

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
  const subTab = search.get("tab") === "obj" ? "obj" : "task";
  function setSubTab(tab: "obj" | "task") {
    const url = new URL(window.location.href);
    if (tab === "obj") url.searchParams.set("tab", "obj");
    else url.searchParams.delete("tab");
    window.history.replaceState(null, "", url);
  }
  const [metricMode, setMetricMode] = useState<ObjectiveMetricMode>("blended");
  const [showSurvey, setShowSurvey] = useState(true);
  const [causeFilter, setCauseFilter] = useState<"all" | "cognitive" | "effort">(
    "all",
  );
  const [assessmentDrawerOpen, setAssessmentDrawerOpen] = useState(false);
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

  const isSingleClass =
    Boolean(classroomId) || analytics.classrooms.length <= 1;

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
            班级学习情况
          </button>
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
            课程目标达成分析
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
              形成性评价数据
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

      {/* ==================== 子视图 2：课程目标达成分析 ==================== */}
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
            {/* 顶部：单班展示精简目标卡片，多班展示对比矩阵 */}
            {isSingleClass ? (
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">
                      课程目标达成情况
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      点击任意课程目标卡片，联动查看下方达成趋势、薄弱知识点与重点关注学生
                    </p>
                  </div>
                  <button
                    aria-pressed={showSurvey}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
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
                    {showSurvey ? "已叠加问卷自评线" : "叠加问卷自评线"}
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {analytics.objectives.map((obj) => {
                    const active = selectedObj.code === obj.code;
                    const val = scopeValueOf(obj);
                    const ok = val !== null && val >= obj.thresholdIndex;
                    const near =
                      val !== null && ok && val < obj.thresholdIndex + 0.05;
                    const dist = classroomId
                      ? (obj.distributionByClassroom[classroomId]?.[
                          metricMode
                        ] ?? obj.distributionByMode[metricMode])
                      : obj.distributionByMode[metricMode];
                    const unmetCount = dist.fail;
                    return (
                      <button
                        key={obj.code}
                        className={`rounded-2xl border p-4 text-left transition ${
                          active
                            ? "border-sky-600 bg-sky-50/70 shadow-xs"
                            : "border-slate-200 bg-white hover:border-sky-300"
                        }`}
                        onClick={() => setSelectedCode(obj.code)}
                        type="button"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-bold text-slate-900">
                            {obj.code} · {obj.title}
                          </span>
                          <span
                            className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              val === null
                                ? "bg-slate-100 text-slate-600"
                                : !ok
                                  ? "bg-rose-50 text-rose-700"
                                  : near
                                    ? "bg-amber-50 text-amber-800"
                                    : "bg-emerald-50 text-emerald-700"
                            }`}
                          >
                            {val === null
                              ? "待评估"
                              : !ok
                                ? "未达标"
                                : near
                                  ? "临界达标"
                                  : "已达标"}
                          </span>
                        </div>
                        <div className="mt-3 text-3xl font-bold tracking-tight text-slate-950 tabular-nums">
                          {val === null ? (
                            "—"
                          ) : (
                            <AnimatedNumber
                              key={`card-${obj.code}-${metricMode}`}
                              decimals={2}
                              value={val}
                            />
                          )}
                        </div>
                        <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
                          <span>
                            未达标{" "}
                            <strong
                              className={
                                unmetCount > 0
                                  ? "text-rose-700"
                                  : "text-slate-700"
                              }
                            >
                              {unmetCount}
                            </strong>{" "}
                            人
                          </span>
                          <span className="text-sky-700">
                            {active ? "当前查看中" : "点击查看 →"}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            ) : (
              <section className="space-y-3 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">
                      课程目标达成情况（共 {analytics.objectives.length} 项 ·
                      点击任一列切换下方分析）
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      竖线标记大纲达标阈值
                    </p>
                  </div>
                  <button
                    aria-pressed={showSurvey}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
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
                    {showSurvey ? "已叠加问卷自评线" : "叠加问卷自评线"}
                  </button>
                </div>

                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full min-w-[640px] border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50/90">
                      <tr>
                        <th className="sticky left-0 z-10 w-44 bg-slate-50 px-3.5 py-2.5 font-semibold text-slate-600 shadow-[1px_0_0_0_#e2e8f0]">
                          教学班
                        </th>
                        {analytics.objectives.map((obj) => {
                          const active = selectedObj.code === obj.code;
                          return (
                            <th
                              key={obj.code}
                              className={`min-w-[175px] cursor-pointer border-l border-slate-200 px-3.5 py-2.5 transition ${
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
                                  {active ? "当前" : "查看"}
                                </span>
                              </div>
                              <div
                                className="mt-0.5 max-w-[200px] truncate font-normal text-slate-500"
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
                      {analytics.classrooms.map((cls, rowIndex) => (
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
                              obj.byMode[metricMode].byClassroom[cls.id] ??
                              null;
                            const ok =
                              val !== null && val >= obj.thresholdIndex;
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
                            return (
                              <td
                                key={obj.code}
                                className={`cursor-pointer border-l border-slate-200 px-3.5 py-2.5 tabular-nums ${
                                  active ? "bg-sky-50/35" : ""
                                }`}
                                onClick={() => setSelectedCode(obj.code)}
                              >
                                <div className="mb-1 flex items-center justify-between gap-2">
                                  <span
                                    className={`text-sm ${
                                      val === null
                                        ? "font-medium text-slate-400"
                                        : !ok
                                          ? "font-bold text-rose-700"
                                          : near
                                            ? "font-bold text-amber-700"
                                            : "font-semibold text-slate-900"
                                    }`}
                                  >
                                    {val === null ? (
                                      "暂无证据"
                                    ) : (
                                      <AnimatedNumber
                                        decimals={2}
                                        value={val}
                                      />
                                    )}
                                  </span>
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
                      ))}
                    </tbody>
                    <tfoot className="border-t-2 border-slate-200 bg-slate-50/80">
                      <tr>
                        <td className="sticky left-0 z-10 bg-slate-50 px-3.5 py-2.5 font-semibold text-slate-600 shadow-[1px_0_0_0_#e2e8f0]">
                          总体均值 / 班际极差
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
                    </tfoot>
                  </table>
                </div>
              </section>
            )}

            {/* 当前目标横幅 + 考核构成抽屉入口 */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/90 bg-white px-4 py-2.5 shadow-xs">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded bg-sky-100 px-2 py-0.5 font-bold text-sky-800">
                  当前目标
                </span>
                <h3 className="text-sm font-bold text-slate-900">
                  {selectedObj.code} · {selectedObj.title}
                </h3>
                {(() => {
                  const directVal = scopeValueOf(selectedObj);
                  if (directVal === null) return null;
                  const ok = directVal >= selectedObj.thresholdIndex;
                  return (
                    <span
                      className={`rounded px-2 py-0.5 font-semibold tabular-nums ${
                        ok
                          ? "bg-emerald-50 text-emerald-800"
                          : "bg-rose-50 text-rose-700"
                      }`}
                    >
                      达成指数 {directVal.toFixed(2)}（阈值{" "}
                      {selectedObj.thresholdIndex.toFixed(2)}）
                    </span>
                  );
                })()}
              </div>
              <button
                className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50/75 px-3 py-1.5 text-xs font-semibold text-sky-700 transition hover:border-sky-300 hover:bg-sky-100"
                onClick={() => setAssessmentDrawerOpen(true)}
                type="button"
              >
                查看考核构成 →
              </button>
            </div>

            {/* 上两栏：左（目标达成趋势 + 简化四档比例条）| 右（保留卡片式薄弱知识点） */}
            <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-12">
              <section className="flex flex-col justify-between space-y-4 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs lg:col-span-6">
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <h4 className="text-sm font-bold text-slate-900">
                          目标达成趋势
                        </h4>
                        <div className="group relative inline-flex items-center">
                          <button
                            aria-label="查看目标达成趋势口径说明"
                            className="inline-flex size-4 items-center justify-center rounded-full border border-slate-300 bg-slate-50 text-slate-500 hover:text-slate-800"
                            type="button"
                          >
                            <HelpCircle className="size-3" aria-hidden="true" />
                          </button>
                          <div className="pointer-events-none absolute top-full left-0 z-30 mt-1.5 hidden w-72 rounded-lg bg-slate-900 p-2.5 text-[11px] leading-relaxed text-slate-50 shadow-lg group-hover:block">
                            展示支撑该课程目标的历次作业与考试平均得分折算指数（满分
                            1.00，0.60 对应及格线 60%）。
                          </div>
                        </div>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500">
                        关联作业与考试阶段表现（0.60 对应及格线 60%）
                      </p>
                    </div>
                    {activeTrend.length >= 2
                      ? (() => {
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
                        })()
                      : null}
                  </div>
                  <ObjectiveTrendSvg
                    key={`${selectedObj.code}-${metricMode}`}
                    points={activeTrend}
                    showSurvey={showSurvey}
                    surveyIndex={surveyValueOf(selectedObj)}
                    thresholdIndex={selectedObj.thresholdIndex}
                  />
                </div>

                {activeDistribution ? (
                  <div className="space-y-2 border-t border-slate-100 pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-800">
                        学生达成分布
                      </span>
                      <span className="text-[11px] text-slate-500 tabular-nums">
                        未达标 {activeDistribution.fail} · 临界{" "}
                        {activeDistribution.warn} · 达标{" "}
                        {activeDistribution.pass} · 优秀{" "}
                        {activeDistribution.excellent}（共{" "}
                        {activeDistribution.assessedTotal} 人）
                      </span>
                    </div>
                    <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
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
                  </div>
                ) : null}
              </section>

              <section className="flex flex-col justify-between space-y-3 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs lg:col-span-6">
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <h4 className="text-sm font-bold text-slate-900">
                      薄弱知识点
                    </h4>
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
                      共 {selectedObj.weakConcepts.length} 项 · 按掌握度升序
                    </span>
                  </div>
                  {selectedObj.weakConcepts.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-slate-200 bg-slate-50/70 px-3 py-6 text-center text-xs text-slate-500">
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
                    <div className="max-h-[210px] space-y-2 overflow-y-auto pr-1 text-xs">
                      {selectedObj.weakConcepts.map((kp, idx) => {
                        const masteryPct = kp.averageMastery ?? 0;
                        const barColor =
                          kp.averageMastery === null
                            ? "bg-slate-300"
                            : kp.averageMastery < 60
                              ? "bg-rose-500"
                              : kp.averageMastery < 75
                                ? "bg-amber-500"
                                : "bg-emerald-500";
                        return (
                          <div
                            key={kp.conceptId}
                            className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/60 p-3"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="truncate font-semibold text-slate-900">
                                  {kp.name}
                                </span>
                                <span
                                  className={`shrink-0 font-bold tabular-nums ${
                                    kp.averageMastery !== null &&
                                    kp.averageMastery < 60
                                      ? "text-rose-700"
                                      : kp.averageMastery !== null &&
                                          kp.averageMastery < 75
                                        ? "text-amber-700"
                                        : "text-slate-700"
                                  }`}
                                >
                                  {kp.averageMastery !== null
                                    ? `${kp.averageMastery}%`
                                    : "待评估"}
                                </span>
                              </div>
                              <div className="mt-1.5 flex items-center gap-2.5">
                                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200/80">
                                  {kp.averageMastery !== null ? (
                                    <div
                                      data-chart-motion="true"
                                      className={`h-full rounded-full ${barColor}`}
                                      style={{
                                        width: `${Math.min(100, Math.max(0, masteryPct))}%`,
                                        transformOrigin: "left",
                                        animation: `chartGrowX 650ms cubic-bezier(0.22, 1, 0.36, 1) ${idx * 60}ms both`,
                                      }}
                                    />
                                  ) : null}
                                </div>
                                <span className="shrink-0 text-[11px] text-slate-500 tabular-nums">
                                  未克错题 {kp.wrongStudentCount} 人
                                </span>
                              </div>
                            </div>
                            <Link
                              className="shrink-0 rounded-lg border border-sky-200 bg-white px-3 py-1.5 font-medium text-sky-700 transition hover:bg-sky-50"
                              href={buildAiQuestionsHref(selectedObj.code, [
                                kp.conceptId,
                              ])}
                            >
                              出题
                            </Link>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="border-t border-slate-100 pt-3">
                  <Link
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#0369a1] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#075985]"
                    href={buildAiQuestionsHref(
                      selectedObj.code,
                      selectedObj.weakConcepts.map((kp) => kp.conceptId),
                    )}
                  >
                    <Sparkles aria-hidden="true" className="size-3.5" />
                    针对当前薄弱知识点一键 AI 出巩固题 →
                  </Link>
                </div>
              </section>
            </div>

            {/* 下通栏：重点关注学生（样式 A：大白话分类 + ? 口径提示） */}
            <section className="space-y-3 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <h4 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                    <Users
                      aria-hidden="true"
                      className="size-4 text-slate-500"
                    />
                    重点关注学生
                  </h4>
                  <div className="group relative inline-flex items-center">
                    <button
                      aria-label="查看重点关注学生分类说明"
                      className="inline-flex size-4 items-center justify-center rounded-full border border-slate-300 bg-slate-50 text-slate-500 hover:text-slate-800"
                      type="button"
                    >
                      <HelpCircle className="size-3" aria-hidden="true" />
                    </button>
                    <div className="pointer-events-none absolute top-full left-0 z-30 mt-1.5 hidden w-72 rounded-lg bg-slate-900 p-2.5 text-[11px] leading-relaxed text-slate-50 shadow-lg group-hover:block">
                      按时交作业且考勤正常但测验错题多，归为「知识薄弱（错题多）」；存在作业缺交、逾期或出勤不足，归为「缺交
                      / 缺勤（少完成）」。
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <button
                    className={`rounded-lg border px-3 py-1 font-semibold transition ${
                      causeFilter === "all"
                        ? "border-[#0369a1] bg-[#0369a1] text-white"
                        : "border-slate-200 bg-white text-slate-600 hover:text-slate-900"
                    }`}
                    onClick={() => setCauseFilter("all")}
                    type="button"
                  >
                    全部 {scopedUnmetStudents.length}人
                  </button>
                  <button
                    className={`rounded-lg border px-3 py-1 font-semibold transition ${
                      causeFilter === "cognitive"
                        ? "border-[#0369a1] bg-[#0369a1] text-white"
                        : "border-slate-200 bg-white text-slate-600 hover:text-slate-900"
                    }`}
                    onClick={() => setCauseFilter("cognitive")}
                    type="button"
                  >
                    知识薄弱（错题多） {cognitiveCount}人
                  </button>
                  <button
                    className={`rounded-lg border px-3 py-1 font-semibold transition ${
                      causeFilter === "effort"
                        ? "border-[#0369a1] bg-[#0369a1] text-white"
                        : "border-slate-200 bg-white text-slate-600 hover:text-slate-900"
                    }`}
                    onClick={() => setCauseFilter("effort")}
                    type="button"
                  >
                    缺交 / 缺勤（少完成） {effortCount}人
                  </button>
                </div>
              </div>

              {filteredUnmetStudents.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-200 px-3 py-6 text-center text-xs text-slate-500">
                  {scopedUnmetStudents.length === 0
                    ? "当前范围内暂无未达标学生。"
                    : "该分类下暂无未达标学生。"}
                </div>
              ) : (
                <div className="max-h-[300px] overflow-y-auto rounded-xl border border-slate-200/80">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="sticky top-0 bg-slate-50 text-slate-500">
                      <tr className="border-b border-slate-200">
                        <th className="px-3.5 py-2 font-semibold">学生姓名</th>
                        {!isSingleClass ? (
                          <th className="px-3.5 py-2 font-semibold">班级</th>
                        ) : null}
                        <th className="px-3.5 py-2 text-right font-semibold">
                          达成指数
                        </th>
                        <th className="px-3.5 py-2 font-semibold">主要原因</th>
                        <th className="px-3.5 py-2 text-right font-semibold">
                          操作
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {filteredUnmetStudents.slice(0, 30).map((stu) => {
                        const isCog = stu.cause === "cognitive";
                        return (
                          <tr
                            key={stu.studentId}
                            className="hover:bg-slate-50/60"
                          >
                            <td className="px-3.5 py-2.5 font-bold text-slate-900">
                              {stu.name}
                            </td>
                            {!isSingleClass ? (
                              <td className="px-3.5 py-2.5 text-slate-500">
                                {stu.classroomName}
                              </td>
                            ) : null}
                            <td className="px-3.5 py-2.5 text-right font-bold text-rose-700 tabular-nums">
                              {stu.attainmentIndex.toFixed(2)}
                            </td>
                            <td className="px-3.5 py-2.5">
                              <span
                                className={`inline-flex rounded px-2 py-0.5 text-[11px] font-semibold ${
                                  isCog
                                    ? "bg-sky-100 text-sky-800"
                                    : "bg-amber-100 text-amber-800"
                                }`}
                              >
                                {isCog ? "知识薄弱" : "缺交 / 缺勤"}
                              </span>
                            </td>
                            <td className="px-3.5 py-2.5 text-right">
                              <Link
                                className="font-medium text-sky-700 hover:underline"
                                href={withOrigin(
                                  `/teacher/courses/${courseId}/students/${stu.studentId}/profile`,
                                )}
                              >
                                查看画像 →
                              </Link>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {causeFilter !== "all" ? (
                <div className="pt-1">
                  {causeFilter === "effort" ? (
                    <Link
                      className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800 hover:underline"
                      href={withOrigin(studentAssignmentsHref)}
                    >
                      按学生核对缺交与提交明细（{effortCount} 人）→
                    </Link>
                  ) : (
                    <Link
                      className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:underline"
                      href={buildAiQuestionsHref(
                        selectedObj.code,
                        selectedObj.weakConcepts.map((kp) => kp.conceptId),
                      )}
                    >
                      针对「知识薄弱」({cognitiveCount} 人) 推送 AI 巩固题 →
                    </Link>
                  )}
                </div>
              ) : null}
            </section>

            {/* 二级抽屉：考核构成与成绩分析 */}
            {assessmentDrawerOpen ? (
              <div
                aria-modal="true"
                className="fixed inset-0 z-50 flex justify-end bg-slate-900/35"
                onClick={(event) => {
                  if (event.target === event.currentTarget) {
                    setAssessmentDrawerOpen(false);
                  }
                }}
                role="dialog"
              >
                <div className="flex h-full w-full max-w-md flex-col gap-4 overflow-y-auto bg-white p-6 shadow-2xl">
                  <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
                    <div>
                      <h3 className="text-base font-bold text-slate-900">
                        {selectedObj.code} 考核构成与成绩分析
                      </h3>
                      <p className="mt-0.5 text-xs text-slate-500">
                        展示支撑该目标的各项考核权重与班级均分
                      </p>
                    </div>
                    <button
                      aria-label="关闭抽屉"
                      className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:text-slate-900"
                      onClick={() => setAssessmentDrawerOpen(false)}
                      type="button"
                    >
                      <X className="size-4" aria-hidden="true" />
                    </button>
                  </div>

                  {selectedObj.assessments.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-slate-200 bg-slate-50/70 px-3 py-6 text-center text-xs text-slate-500">
                      暂无考核方案分项支撑配置，请先在课程建设中完善考核方案映射。
                    </p>
                  ) : (
                    <div className="flex-1 space-y-3 text-xs">
                      {selectedObj.assessments.map((item, idx) => (
                        <div
                          key={item.id}
                          className="space-y-1.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900">
                              {item.name}
                            </span>
                            <span
                              className={`font-bold tabular-nums ${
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
                          <div className="h-2 overflow-hidden rounded-full bg-white">
                            {item.averageScore !== null ? (
                              <div
                                data-chart-motion="true"
                                className={`h-full rounded-full ${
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

                  <div className="border-t border-slate-200 pt-3">
                    <Link
                      className="inline-flex w-full items-center justify-center rounded-lg bg-[#0369a1] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#075985]"
                      href={withOrigin(gradebookHref)}
                    >
                      前往核对形成性评价数据 →
                    </Link>
                  </div>
                </div>
              </div>
            ) : null}
          </>
        )}
      </div>

      {/* ==================== 子视图 2：章节掌握度与作业考试统计 ==================== */}
      <div hidden={subTab !== "task"}>{secondaryPanel}</div>
    </div>
  );
}
