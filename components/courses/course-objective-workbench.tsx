"use client";
import {
  ArrowRight,
  BookOpenCheck,
  ChevronDown,
  HelpCircle,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { maxGenerationConcepts } from "@/services/ai-question-generation/selection";
import {
  objectivePassRate,
  objectiveRollup,
} from "@/services/course-analytics/objective-calculations";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Diagnosis, History } from "./objective-insights";
import { useRef, useMemo, useState, type ReactNode } from "react";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { withAnalyticsOrigin } from "@/lib/analytics-origin";
import {
  type CourseObjectiveAnalytics,
  type ObjectiveMetricMode,
  type ObjectiveTrendPoint,
} from "@/services/course-analytics/objective-calculations";
interface CourseObjectiveWorkbenchProps {
  courseId: string;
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
  const [active, setActive] = useState(points.length - 1);
  const current = points[active] ?? points.at(-1);
  if (!current)
    return (
      <p className="py-10 text-center text-sm text-slate-500">
        暂无关联的已评分任务
      </p>
    );
  const x = (i: number) =>
    points.length === 1 ? 50 : 5 + (90 * i) / (points.length - 1);
  const y = (value: number) => 90 - 80 * Math.max(0, Math.min(1, value));
  return (
    <div>
      <div className="relative ml-9 h-44">
        {[0, 0.5, 1].map((v) => (
          <span
            key={v}
            className="absolute -left-9 -translate-y-1/2 text-xs text-slate-500"
            style={{ top: y(v) + "%" }}
          >
            {v.toFixed(2)}
          </span>
        ))}
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="absolute inset-0 size-full"
          aria-hidden="true"
        >
          {[0, 0.25, 0.5, 0.75, 1].map((v) => (
            <line
              key={v}
              x1="0"
              x2="100"
              y1={y(v)}
              y2={y(v)}
              stroke="#e2e8f0"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          <line
            x1="0"
            x2="100"
            y1={y(thresholdIndex)}
            y2={y(thresholdIndex)}
            stroke="#e11d48"
            strokeDasharray="5 4"
            vectorEffect="non-scaling-stroke"
          />
          {showSurvey && surveyIndex !== null && (
            <line
              x1="0"
              x2="100"
              y1={y(surveyIndex)}
              y2={y(surveyIndex)}
              stroke="#d97706"
              strokeDasharray="3 3"
              vectorEffect="non-scaling-stroke"
            />
          )}
          <polyline
            fill="none"
            stroke="#0369a1"
            strokeWidth="2.5"
            vectorEffect="non-scaling-stroke"
            points={points.map((p, i) => x(i) + "," + y(p.value)).join(" ")}
          />
        </svg>
        {points.map((p, i) => (
          <button
            key={p.assignmentId}
            type="button"
            aria-label={p.title + " " + p.value.toFixed(4)}
            aria-pressed={current === p}
            onFocus={() => setActive(i)}
            onClick={() => setActive(i)}
            onMouseEnter={() => setActive(i)}
            className="absolute grid size-8 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full"
            style={{ left: x(i) + "%", top: y(p.value) + "%" }}
          >
            <span
              className={
                "size-3 rounded-full border-2 border-white " +
                (p.value < thresholdIndex ? "bg-rose-600" : "bg-sky-700") +
                (current === p ? "ring-2 ring-sky-400" : "")
              }
            />
          </button>
        ))}
      </div>
      <div className="flex justify-between text-xs text-slate-500">
        <span>{points[0]?.date.slice(0, 10)}</span>
        {points.length > 1 && points.at(-1)?.date.slice(0, 10)}
      </div>
      <div
        aria-live="polite"
        className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-sky-50 p-3 text-sm"
      >
        <b>{current.title}</b>
        <span>
          {current.date.slice(0, 10)} · {current.participantCount} 人
        </span>
        <b className="ml-auto text-sky-800">{current.value.toFixed(4)}</b>
      </div>
    </div>
  );
}
export function CourseObjectiveWorkbench({
  courseId,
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
    withAnalyticsOrigin(
      /\/profile$|\/questions\/ai\?/u.test(href)
        ? href + (href.includes("?") ? "&" : "?") + "mode=" + metricMode
        : href,
      {
        courseId,
        objective: selectedCode,
        tab: "obj",
        section: reportingSection,
      },
    );
  const search = useSearchParams();
  const subTab = search.get("tab") === "task" ? "task" : "obj";
  function setSubTab(tab: "obj" | "task") {
    const url = new URL(window.location.href);
    if (tab === "task") url.searchParams.set("tab", "task");
    else url.searchParams.delete("tab");
    window.history.replaceState(null, "", url);
  }
  const initialMode = search.get("mode");
  const [metricMode, setMetricMode] = useState<ObjectiveMetricMode>(
    initialMode === "process" || initialMode === "formal"
      ? initialMode
      : "blended",
  );
  const basis = useRef<HTMLDialogElement>(null);
  const [keyword, setKeyword] = useState("");
  const [limit, setLimit] = useState(30);
  const [allFocus, setAllFocus] = useState(false);
  const [picked, setPicked] = useState<string[] | null>(null);
  function resetFocus() {
    setKeyword("");
    setLimit(30);
    setCauseFilter("all");
    setAllFocus(false);
  }
  function choose(code: string) {
    setSelectedCode(code);
    setPicked(null);
    resetFocus();
  }
  const [showSurvey, setShowSurvey] = useState(true);
  const [weakSort, setWeakSort] = useState<"mastery" | "wrong">("mastery");
  const [showAllWeak, setShowAllWeak] = useState(false);
  const [causeFilter, setCauseFilter] = useState<
    "all" | "knowledge" | "submission" | "attendance" | "multi"
  >("all");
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
  const scopeValueOf = (obj: CourseObjectiveAnalytics["objectives"][number]) =>
    obj.byMode[metricMode].all;
  const surveyValueOf = (obj: CourseObjectiveAnalytics["objectives"][number]) =>
    obj.survey.all;
  const buildAiQuestionsHref = (
    objCode: string,
    conceptIds: string[],
  ): string => {
    const params = new URLSearchParams({
      courseId,
      objectiveCode: objCode,
    });
    if (conceptIds.length > 0) {
      params.set("conceptIds", conceptIds.join(","));
    }
    return withOrigin(`/teacher/questions/ai?${params.toString()}`);
  };
  const activeTrend = selectedObj?.trend ?? [];
  const weak =
    selectedObj?.weakConcepts.filter(
      (k) => k.averageMastery !== null && k.averageMastery < 75,
    ) ?? [];
  const ids = picked ?? weak.map((k) => k.conceptId);
  const activeDistribution =
    selectedObj?.distributionByMode[metricMode] ?? null;
  const scopedUnmetStudents = useMemo(() => {
    if (!allFocus) return selectedObj?.unmetStudentsByMode[metricMode] ?? [];
    const rows = analytics.objectives
      .flatMap((o) => o.unmetStudentsByMode[metricMode])
      .sort((a, b) => b.attainmentIndex - a.attainmentIndex);
    return [...new Map(rows.map((s) => [s.studentId, s])).values()].sort(
      (a, b) => a.attainmentIndex - b.attainmentIndex,
    );
  }, [analytics.objectives, allFocus, metricMode, selectedObj]);
  // 任务包三：从真实证据字段提取可重叠的多维诊断标签
  const studentDiagnostics = useMemo(() => {
    return scopedUnmetStudents.map((stu) => {
      const hasMissingOrLate = /缺交|迟交/u.test(stu.submissionSummary);
      const hasAttendanceIssue = /缺勤/u.test(stu.attendanceSummary);
      const hasWrong = /仍有错题/u.test(stu.wrongSummary);
      const isKnowledgeWeak = stu.cause === "cognitive" || hasWrong;
      const isMultiUnmet = stu.unmetObjectiveCount >= 2;
      const tags: Array<{
        key: "knowledge" | "submission" | "attendance" | "multi";
        label: string;
        detail: string;
        cls: string;
      }> = [];
      if (isKnowledgeWeak) {
        tags.push({
          key: "knowledge",
          label: "知识掌握不足",
          detail: stu.wrongSummary || "答题错题较集中",
          cls: "bg-sky-100 text-sky-800",
        });
      }
      if (hasMissingOrLate) {
        tags.push({
          key: "submission",
          label: /缺交/u.test(stu.submissionSummary) ? "作业缺交" : "逾期提交",
          detail: stu.submissionSummary,
          cls: "bg-amber-100 text-amber-800",
        });
      }
      if (hasAttendanceIssue) {
        tags.push({
          key: "attendance",
          label: "出勤异常",
          detail: stu.attendanceSummary,
          cls: "bg-rose-100 text-rose-800",
        });
      }
      if (isMultiUnmet) {
        tags.push({
          key: "multi",
          label: `${stu.unmetObjectiveCount}项目标未达标`,
          detail: stu.scopeLabel,
          cls: "bg-violet-100 text-violet-800",
        });
      }
      if (tags.length === 0) {
        tags.push({
          key: stu.cause === "cognitive" ? "knowledge" : "submission",
          label: stu.cause === "cognitive" ? "知识掌握不足" : "参与投入不足",
          detail:
            stu.cause === "cognitive"
              ? stu.wrongSummary
              : stu.submissionSummary,
          cls:
            stu.cause === "cognitive"
              ? "bg-sky-100 text-sky-800"
              : "bg-amber-100 text-amber-800",
        });
      }
      return {
        stu,
        tags,
        isKnowledgeWeak,
        hasMissingOrLate,
        hasAttendanceIssue,
        isMultiUnmet,
      };
    });
  }, [scopedUnmetStudents]);
  const knowledgeCount = studentDiagnostics.filter(
    (d) => d.isKnowledgeWeak,
  ).length;
  const submissionCount = studentDiagnostics.filter(
    (d) => d.hasMissingOrLate,
  ).length;
  const attendanceCount = studentDiagnostics.filter(
    (d) => d.hasAttendanceIssue,
  ).length;
  const multiCount = studentDiagnostics.filter((d) => d.isMultiUnmet).length;
  const filteredDiagnostics = studentDiagnostics.filter((d) => {
    if (
      ![d.stu.name, d.stu.studentNo].some((v) =>
        v.toLowerCase().includes(keyword.trim().toLowerCase()),
      )
    )
      return false;
    if (causeFilter === "all") return true;
    if (causeFilter === "knowledge") return d.isKnowledgeWeak;
    if (causeFilter === "submission") return d.hasMissingOrLate;
    if (causeFilter === "attendance") return d.hasAttendanceIssue;
    return d.isMultiUnmet;
  });
  return (
    <div className="space-y-5">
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
            课程目标达成分析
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
            课程学习情况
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
                  onClick={() => {
                    setMetricMode(item.key);
                    resetFocus();
                  }}
                  type="button"
                >
                  {item.label}
                </button>
              ))}
            </div>
          ) : null}
          <div className="inline-flex items-center gap-2">
            <details className="group/more relative">
              <summary className="inline-flex h-8 cursor-pointer list-none items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 [&::-webkit-details-marker]:hidden">
                更多
                <ChevronDown
                  aria-hidden="true"
                  className="size-3.5 text-slate-400 transition-transform group-open/more:rotate-180"
                />
              </summary>
              <div className="absolute right-0 z-30 mt-1.5 w-36 rounded-xl border border-slate-200 bg-white p-1 shadow-lg">
                <Link
                  className="block rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-sky-50 hover:text-sky-700"
                  href={withOrigin(profilesHref)}
                >
                  课程画像
                </Link>
                <Link
                  className="block rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-sky-50 hover:text-sky-700"
                  href={withOrigin(surveysHref)}
                >
                  结课问卷
                </Link>
                <Link
                  className="block rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-sky-50 hover:text-sky-700"
                  href={withOrigin(gradebookHref)}
                >
                  形成性评价数据
                </Link>
              </div>
            </details>
            <Link
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-violet-200 bg-violet-50/80 px-2.5 text-xs font-semibold text-violet-700 transition hover:border-violet-300 hover:bg-violet-100"
              href={withOrigin(qualityReportHref)}
            >
              教学质量报告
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
              请先解析教学大纲或发布考核方案。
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
            {/* 全课程统一视角：4 项核心指标 + 课程诊断摘要 + 口径与证据覆盖率说明 + OBJ 卡片 */}
            {(() => {
              const objStats = analytics.objectives.map((obj) => {
                const val = scopeValueOf(obj);
                const dist = obj.distributionByMode[metricMode];
                const passRate = objectivePassRate(dist);
                const isOk = val !== null && val >= obj.thresholdIndex;
                const isNear =
                  val !== null && isOk && val < obj.thresholdIndex + 0.05;
                return { obj, val, dist, passRate, isOk, isNear };
              });
              const evaluatedStats = objStats.filter((st) => st.val !== null);
              const missingCount = objStats.length - evaluatedStats.length;
              const { value: avgIndex, weighted } = objectiveRollup(
                objStats.map(({ obj, val }) => ({
                  value: val,
                  weight: obj.courseWeight,
                })),
              );
              const totalWeight = evaluatedStats.reduce(
                (sum, st) => sum + (weighted ? st.obj.courseWeight : 1),
                0,
              );
              const passedObjCount = objStats.filter((st) => st.isOk).length;
              const unmetObjStats = objStats.filter(
                (st) => st.val !== null && !st.isOk,
              );
              const studentTotal = analytics.studentCount;
              const assessedTotal = analytics.assessedCounts[metricMode];
              const coveragePct =
                studentTotal > 0 ? (assessedTotal / studentTotal) * 100 : null;
              const uniqueUnmetIds = new Set<string>();
              for (const obj of analytics.objectives) {
                for (const stu of obj.unmetStudentsByMode[metricMode] ?? []) {
                  uniqueUnmetIds.add(stu.studentId);
                }
              }
              const focusStudentCount = uniqueUnmetIds.size;
              const summaryIsWarn = unmetObjStats.length > 0;
              const lowestObjStat = [...evaluatedStats].sort(
                (a, b) =>
                  (a.val ?? 0) -
                  (summaryIsWarn ? a.obj.thresholdIndex : 0) -
                  ((b.val ?? 0) - (summaryIsWarn ? b.obj.thresholdIndex : 0)),
              )[0];
              const firstUnmetObj = summaryIsWarn ? lowestObjStat?.obj : null;
              const modeNote = {
                blended:
                  "同一学生同一目标优先取形成性评价成绩，缺失时使用过程成绩。",
                process: "按已评分的关联作业和考试计算，待批改提交不计入。",
                formal: "按已发布考核方案和当前形成性评价数据计算。",
              }[metricMode];
              const summaryIsNear =
                !summaryIsWarn &&
                !missingCount &&
                objStats.some((st) => st.isNear);
              return (
                <>
                  <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                    <div className="rounded-2xl border border-slate-200/80 bg-white px-5 py-4 shadow-[0_1px_2px_rgba(15,23,42,0.02)]">
                      <p className="text-xs font-medium text-slate-500">
                        课程学生总数
                      </p>
                      <p className="mt-1.5 text-[28px] leading-none font-bold tracking-tight text-slate-950 tabular-nums">
                        <AnimatedNumber suffix=" 人" value={studentTotal} />
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                        有效参评 {assessedTotal} 人
                        {coveragePct !== null
                          ? ` · 覆盖 ${coveragePct.toFixed(1)}%`
                          : ""}
                      </p>
                    </div>
                    <div className="rounded-2xl border border-slate-200/80 bg-white px-5 py-4 shadow-[0_1px_2px_rgba(15,23,42,0.02)]">
                      <p className="text-xs font-medium text-slate-500">
                        综合达成指数{" "}
                        <button
                          type="button"
                          className="inline-flex size-6 items-center justify-center align-middle text-sky-700"
                          aria-label="查看计算依据"
                          onClick={() => basis.current?.showModal()}
                        >
                          <HelpCircle className="size-4" />
                        </button>
                      </p>
                      <p className="mt-1.5 text-[28px] leading-none font-bold tracking-tight text-[#0369a1] tabular-nums">
                        {avgIndex === null ? (
                          "—"
                        ) : (
                          <AnimatedNumber decimals={4} value={avgIndex} />
                        )}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {avgIndex === null
                          ? "暂无有效成绩"
                          : weighted
                            ? "按考核方案加权"
                            : "有效目标等权均值"}
                      </p>
                    </div>
                    <button
                      className="rounded-2xl border border-slate-200/80 bg-white px-5 py-4 text-left shadow-[0_1px_2px_rgba(15,23,42,0.02)] transition hover:border-sky-300"
                      onClick={() => {
                        if (firstUnmetObj) choose(firstUnmetObj.code);
                      }}
                      type="button"
                    >
                      <p className="text-xs font-medium text-slate-500">
                        已达标课程目标
                      </p>
                      <p
                        className={`mt-1.5 text-[28px] leading-none font-bold tracking-tight tabular-nums ${
                          unmetObjStats.length > 0
                            ? "text-amber-700"
                            : missingCount
                              ? "text-slate-600"
                              : "text-emerald-700"
                        }`}
                      >
                        <AnimatedNumber value={passedObjCount} /> /{" "}
                        {analytics.objectives.length}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {unmetObjStats.length} 项未达标 · {missingCount}{" "}
                        项未评估
                      </p>
                    </button>
                    <button
                      className="rounded-2xl border border-slate-200/80 bg-white px-5 py-4 text-left shadow-[0_1px_2px_rgba(15,23,42,0.02)] transition hover:border-rose-300"
                      onClick={() => {
                        resetFocus();
                        setAllFocus(true);
                        document
                          .getElementById("focus-students-section")
                          ?.scrollIntoView({ behavior: "smooth" });
                      }}
                      type="button"
                    >
                      <p className="text-xs font-medium text-slate-500">
                        重点关注学生
                      </p>
                      <p
                        className={`mt-1.5 text-[28px] leading-none font-bold tracking-tight tabular-nums ${
                          focusStudentCount > 0
                            ? "text-rose-700"
                            : missingCount
                              ? "text-slate-600"
                              : "text-emerald-700"
                        }`}
                      >
                        <AnimatedNumber
                          suffix=" 人"
                          value={focusStudentCount}
                        />
                      </p>
                    </button>
                  </div>
                  <div
                    className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3.5 ${
                      summaryIsWarn
                        ? "border-rose-200/90 bg-rose-50/55"
                        : summaryIsNear || missingCount > 0
                          ? "border-amber-200/90 bg-amber-50/55"
                          : "border-sky-200/80 bg-sky-50/45"
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${
                            summaryIsWarn
                              ? "border-rose-200 bg-rose-100 text-rose-800"
                              : summaryIsNear || missingCount > 0
                                ? "border-amber-200 bg-amber-100 text-amber-800"
                                : "border-emerald-200 bg-emerald-100 text-emerald-800"
                          }`}
                        >
                          {summaryIsWarn
                            ? "需重点关注"
                            : summaryIsNear
                              ? "临界达标"
                              : missingCount
                                ? "待评估"
                                : "整体达标"}
                        </span>
                        <h3 className="text-[15px] font-bold text-slate-900">
                          课程诊断
                        </h3>
                      </div>
                      <p className="text-xs leading-relaxed text-slate-700">
                        {lowestObjStat
                          ? summaryIsWarn
                            ? `${lowestObjStat.obj.code} 达成指数 ${lowestObjStat.val?.toFixed(4)}，低于阈值 ${lowestObjStat.obj.thresholdIndex.toFixed(2)}。`
                            : `${lowestObjStat.obj.code} 达成指数最低（${lowestObjStat.val?.toFixed(4)}）。`
                          : "暂无有效评价数据。"}
                        {lowestObjStat
                          ? (() => {
                              const lowestWeak = lowestObjStat.obj.weakConcepts
                                .filter(
                                  (kp) =>
                                    kp.averageMastery !== null &&
                                    kp.averageMastery < 75,
                                )
                                .slice(0, 2)
                                .map(
                                  (kp) => `${kp.name}（${kp.averageMastery}%）`,
                                );
                              return lowestWeak.length > 0
                                ? `${lowestObjStat.obj.code} 薄弱点：${lowestWeak.join("、")}。`
                                : "";
                            })()
                          : null}
                      </p>
                    </div>
                    <Diagnosis
                      key={courseId + metricMode}
                      courseId={courseId}
                      mode={metricMode}
                      objectives={analytics.objectives}
                    />
                  </div>
                  <dialog
                    ref={basis}
                    aria-label="计算依据"
                    className="fixed inset-0 m-auto w-[min(94vw,44rem)] rounded-2xl p-6 text-sm leading-7 text-slate-700 backdrop:bg-slate-900/30"
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="text-lg font-bold">计算依据</h3>
                      <button
                        type="button"
                        className="tt-btn-line"
                        onClick={() => basis.current?.close()}
                      >
                        关闭
                      </button>
                    </div>
                    <div className="mt-3 space-y-3">
                      <div className="flex flex-wrap gap-x-5 rounded-xl bg-sky-50 px-4 py-3 font-semibold text-sky-900">
                        <span>全课 {studentTotal} 人</span>
                        <span>参评 {assessedTotal} 人</span>
                        <span>未参评 {studentTotal - assessedTotal} 人</span>
                      </div>
                      {metricMode === "blended" &&
                      objStats.some(
                        ({ obj }) =>
                          obj.sourceCounts.formal > 0 &&
                          obj.sourceCounts.supplement > 0,
                      ) ? (
                        <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-xs leading-relaxed text-amber-900">
                          <strong>混合数据源提醒：</strong>
                          当前「综合评价」同时包含已导入的形成性评价成绩与过程成绩补充（详见下表各目标构成）。若用于正式教学质量报告，建议核对「形成性评价考核」口径。
                        </div>
                      ) : null}
                      <p>{modeNote}</p>
                      <div className="overflow-x-auto rounded-xl border border-slate-200">
                        <table className="w-full text-right whitespace-nowrap tabular-nums">
                          <caption className="sr-only">
                            各目标参评人数与实际采用的成绩来源
                          </caption>
                          <thead className="bg-slate-50">
                            <tr>
                              <th className="px-3 py-2 text-left">目标</th>
                              {metricMode !== "process" && (
                                <th className="px-3">形成性评价</th>
                              )}
                              {metricMode !== "formal" && (
                                <th className="px-3">
                                  {metricMode === "blended"
                                    ? "过程补充"
                                    : "过程成绩"}
                                </th>
                              )}
                              <th className="px-3">参评</th>
                              <th className="px-3">未参评</th>
                              <th className="px-3">实际权重</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {objStats.map(({ obj, val, dist }) => (
                              <tr key={obj.code}>
                                <th scope="row" className="px-3 py-2 text-left">
                                  {obj.code}
                                </th>
                                {metricMode !== "process" && (
                                  <td className="px-3">
                                    {obj.sourceCounts.formal}
                                  </td>
                                )}
                                {metricMode !== "formal" && (
                                  <td className="px-3">
                                    {metricMode === "blended"
                                      ? obj.sourceCounts.supplement
                                      : dist.assessedTotal}
                                  </td>
                                )}
                                <td className="px-3">{dist.assessedTotal}</td>
                                <td className="px-3">{dist.unassessed}</td>
                                <td className="px-3">
                                  {val === null
                                    ? "—"
                                    : (
                                        ((weighted ? obj.courseWeight : 1) *
                                          100) /
                                        totalWeight
                                      ).toFixed(2) + "%"}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <p>
                        全课按学生去重，有任一目标成绩即参评。零分计入均值，缺失成绩不计入。个人达成指数达到目标阈值即达标。
                      </p>
                      <p>
                        各目标取参评学生的指数均值。
                        {avgIndex === null
                          ? "暂无有效目标，暂不计算综合指数。"
                          : weighted
                            ? "按考核分项权重和目标分配比例计算目标权重，仅对有成绩的目标归一化。"
                            : "目标权重不完整，有成绩的目标等权计算。"}
                      </p>
                    </div>
                  </dialog>
                  <section className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="text-[15px] font-bold text-slate-900">
                          课程目标达成情况
                        </h2>
                      </div>
                      {analytics.objectives.some(
                        (o) => surveyValueOf(o) !== null,
                      ) && (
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
                      )}
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {objStats.map(
                        ({ obj, val, dist, passRate, isOk, isNear }) => {
                          const active = selectedObj.code === obj.code;
                          const gap =
                            val !== null ? val - obj.thresholdIndex : null;
                          const barColor =
                            val === null
                              ? "bg-slate-300"
                              : !isOk
                                ? "bg-rose-500"
                                : isNear
                                  ? "bg-amber-500"
                                  : "bg-teal-600";
                          return (
                            <button
                              key={obj.code}
                              className={`rounded-2xl border p-4 text-left transition ${
                                active
                                  ? "border-[#0369a1] bg-sky-50 ring-1 ring-sky-700"
                                  : val !== null && !isOk
                                    ? "border-rose-300 bg-rose-50/35 hover:border-rose-400"
                                    : "border-slate-200 bg-white hover:border-sky-300"
                              }`}
                              aria-pressed={active}
                              onClick={() => choose(obj.code)}
                              type="button"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[15px] font-bold text-slate-900">
                                  {obj.code} · {obj.title}
                                </span>
                                <span
                                  className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${
                                    val === null
                                      ? "bg-slate-100 text-slate-600"
                                      : !isOk
                                        ? "bg-rose-100 text-rose-700"
                                        : isNear
                                          ? "bg-amber-100 text-amber-800"
                                          : "bg-teal-50 text-teal-800"
                                  }`}
                                >
                                  {val === null
                                    ? "待评估"
                                    : !isOk
                                      ? "未达标"
                                      : isNear
                                        ? "临界达标"
                                        : "已达标"}
                                </span>
                              </div>
                              <div className="mt-3 flex items-baseline justify-between gap-2">
                                <span
                                  className={`text-3xl font-bold tracking-tight tabular-nums ${
                                    val !== null && !isOk
                                      ? "text-rose-700"
                                      : "text-slate-950"
                                  }`}
                                >
                                  {val === null ? (
                                    "—"
                                  ) : (
                                    <AnimatedNumber
                                      key={`card-${obj.code}-${metricMode}`}
                                      decimals={4}
                                      value={val}
                                    />
                                  )}
                                </span>
                                {gap !== null ? (
                                  <span
                                    className={`text-xs font-semibold tabular-nums ${
                                      gap >= 0
                                        ? "text-emerald-700"
                                        : "text-rose-700"
                                    }`}
                                  >
                                    阈值 {obj.thresholdIndex.toFixed(2)}（
                                    {gap >= 0 ? "+" : ""}
                                    {gap.toFixed(4)}）
                                  </span>
                                ) : null}
                              </div>
                              <div className="relative mt-2.5 h-2 rounded-full bg-slate-100">
                                {val !== null ? (
                                  <div
                                    data-chart-motion="true"
                                    className={`h-full rounded-full ${barColor}`}
                                    style={{
                                      width: `${Math.min(100, Math.max(0, val * 100))}%`,
                                      transformOrigin: "left",
                                      animation:
                                        "chartGrowX 650ms cubic-bezier(0.22, 1, 0.36, 1) both",
                                    }}
                                  />
                                ) : null}
                                <span
                                  aria-hidden="true"
                                  className="absolute -top-0.5 -bottom-0.5 w-0.5 rounded bg-slate-800/80"
                                  style={{
                                    left: `${Math.min(100, Math.max(0, obj.thresholdIndex * 100))}%`,
                                  }}
                                />
                              </div>
                              <div className="mt-2.5 flex items-center justify-between text-xs text-slate-500 tabular-nums">
                                <span>
                                  参评 {dist.assessedTotal} · 未达标 {dist.fail}
                                  {passRate !== null
                                    ? ` · 达标率 ${passRate.toFixed(1)}%`
                                    : ""}
                                </span>
                                {showSurvey && surveyValueOf(obj) !== null && (
                                  <span>
                                    自评 {surveyValueOf(obj)?.toFixed(4)}
                                  </span>
                                )}
                              </div>
                            </button>
                          );
                        },
                      )}
                    </div>
                  </section>
                </>
              );
            })()}
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-3">
              <strong className="mr-auto text-sm">
                {selectedObj.code} · {selectedObj.title}
              </strong>
              <button
                type="button"
                className="tt-btn-line"
                onClick={() => setAssessmentDrawerOpen(true)}
              >
                查看考核构成
              </button>
            </div>
            {/* 上两栏：左（过程达成趋势 + 简化四档比例条）| 右（保留卡片式薄弱知识点） */}
            <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-12">
              <section className="flex flex-col justify-between space-y-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.02)] lg:col-span-6">
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <h4 className="text-[15px] font-bold text-slate-900">
                          过程达成趋势
                        </h4>
                        <div className="group relative inline-flex items-center">
                          <button
                            aria-label="查看过程达成趋势口径说明"
                            className="inline-flex size-4 items-center justify-center rounded-full border border-slate-300 bg-slate-50 text-slate-500 hover:text-slate-800"
                            type="button"
                          >
                            <HelpCircle className="size-3" aria-hidden="true" />
                          </button>
                          <div className="pointer-events-none absolute top-full left-0 z-30 mt-1.5 hidden w-72 rounded-lg bg-slate-900 p-2.5 text-xs leading-relaxed text-slate-50 shadow-lg group-focus-within:block group-hover:block">
                            展示支撑该课程目标的历次作业与考试平均得分折算指数（满分
                            1.00，0.60 对应及格线 60%）。
                          </div>
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                      <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-xs font-semibold text-rose-700 tabular-nums">
                        <span className="h-0 w-2.5 border-t-[1.5px] border-dashed border-rose-500" />
                        阈值 {selectedObj.thresholdIndex.toFixed(2)}
                      </span>
                      {showSurvey && surveyValueOf(selectedObj) !== null ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700 tabular-nums">
                          <span className="h-0 w-2.5 border-t-[1.5px] border-dashed border-amber-500" />
                          自评 {surveyValueOf(selectedObj)!.toFixed(4)}
                        </span>
                      ) : null}
                      {activeTrend.length >= 2
                        ? (() => {
                            const delta =
                              activeTrend[activeTrend.length - 1]!.value -
                              activeTrend[0]!.value;
                            return (
                              <span
                                className={`shrink-0 rounded-full border px-2 py-0.5 text-xs font-semibold tabular-nums ${
                                  delta >= 0
                                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                    : "border-rose-200 bg-rose-50 text-rose-700"
                                }`}
                              >
                                {delta === 0
                                  ? "与首个任务持平"
                                  : (delta > 0
                                      ? "↗ 较首个任务 +"
                                      : "↘ 较首个任务 ") + delta.toFixed(4)}
                              </span>
                            );
                          })()
                        : null}
                    </div>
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
                  <div className="space-y-3 border-t border-slate-100 pt-3 text-sm">
                    <div className="flex justify-between">
                      <strong>学生达成分布</strong>
                      <span>
                        参评 {activeDistribution.assessedTotal} 人 · 未评{" "}
                        {activeDistribution.unassessed} 人
                      </span>
                    </div>
                    {(() => {
                      const buckets = [
                        ["未达标", activeDistribution.fail, "bg-rose-500"],
                        ["临界达标", activeDistribution.warn, "bg-amber-400"],
                        ["达标", activeDistribution.pass, "bg-sky-500"],
                        ["优秀", activeDistribution.excellent, "bg-teal-600"],
                      ] as const;
                      return (
                        <>
                          <div className="flex h-3 overflow-hidden rounded-full bg-slate-100">
                            {buckets.map(([label, count, color]) => (
                              <div
                                key={label}
                                className={color}
                                style={{
                                  width:
                                    (100 * count) /
                                      Math.max(
                                        1,
                                        activeDistribution.assessedTotal,
                                      ) +
                                    "%",
                                }}
                              />
                            ))}
                          </div>
                          <div className="flex flex-wrap justify-between gap-2">
                            {buckets.map(([label, count, color]) =>
                              label === "未达标" && count > 0 ? (
                                <button
                                  key={label}
                                  className="flex items-center gap-1 rounded px-1 font-medium text-rose-700 transition hover:bg-rose-50 hover:underline"
                                  onClick={() => {
                                    setCauseFilter("all");
                                    document
                                      .getElementById("focus-students-section")
                                      ?.scrollIntoView({ behavior: "smooth" });
                                  }}
                                  type="button"
                                >
                                  <i
                                    className={"size-2 rounded-full " + color}
                                  />
                                  {label} {count}
                                </button>
                              ) : (
                                <span
                                  key={label}
                                  className="flex items-center gap-1"
                                >
                                  <i
                                    className={"size-2 rounded-full " + color}
                                  />
                                  {label} {count}
                                </span>
                              ),
                            )}
                          </div>
                        </>
                      );
                    })()}
                  </div>
                ) : null}
              </section>
              <section className="flex flex-col justify-between space-y-3 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.02)] lg:col-span-6">
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <h4 className="text-[15px] font-bold text-slate-900">
                      薄弱知识点
                    </h4>
                    <div className="flex items-center gap-1.5">
                      {weak.length > 1 ? (
                        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px]">
                          <button
                            className={`rounded-md px-2 py-0.5 font-medium transition ${
                              weakSort === "mastery"
                                ? "bg-white font-semibold text-slate-900 shadow-xs"
                                : "text-slate-500 hover:text-slate-900"
                            }`}
                            onClick={() => setWeakSort("mastery")}
                            type="button"
                          >
                            按掌握度
                          </button>
                          <button
                            className={`rounded-md px-2 py-0.5 font-medium transition ${
                              weakSort === "wrong"
                                ? "bg-white font-semibold text-slate-900 shadow-xs"
                                : "text-slate-500 hover:text-slate-900"
                            }`}
                            onClick={() => setWeakSort("wrong")}
                            type="button"
                          >
                            按错题人数
                          </button>
                        </div>
                      ) : null}
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600 tabular-nums">
                        {weak.length} 项
                      </span>
                    </div>
                  </div>
                  {weak.length === 0 ? (
                    <p className="py-8 text-sm text-slate-500">
                      {selectedObj.weakConcepts.length === 0 ? (
                        <Link
                          href={withOrigin(
                            "/teacher/courses/" + courseId + "/objective-map",
                          )}
                        >
                          去关联知识点 →
                        </Link>
                      ) : selectedObj.weakConcepts.every(
                          (k) => k.averageMastery === null,
                        ) ? (
                        "暂无掌握度数据"
                      ) : (
                        "暂无掌握度低于 75% 的知识点"
                      )}
                    </p>
                  ) : (
                    <div className="space-y-2 text-sm">
                      {[...weak]
                        .sort((a, b) =>
                          weakSort === "wrong"
                            ? b.wrongStudentCount - a.wrongStudentCount ||
                              (a.averageMastery ?? 999) -
                                (b.averageMastery ?? 999)
                            : (a.averageMastery ?? 999) -
                                (b.averageMastery ?? 999) ||
                              b.wrongStudentCount - a.wrongStudentCount,
                        )
                        .slice(0, showAllWeak ? weak.length : 5)
                        .map((kp, idx) => {
                          const masteryPct = kp.averageMastery ?? 0;
                          const barColor =
                            kp.averageMastery === null
                              ? "bg-slate-300"
                              : kp.averageMastery < 60
                                ? "bg-rose-500"
                                : kp.averageMastery < 75
                                  ? "bg-amber-500"
                                  : "bg-teal-600";
                          return (
                            <div
                              key={kp.conceptId}
                              className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/60 p-3"
                            >
                              <input
                                type="checkbox"
                                aria-label={"选择" + kp.name}
                                checked={ids.includes(kp.conceptId)}
                                onChange={(e) =>
                                  setPicked(
                                    e.target.checked
                                      ? [...ids, kp.conceptId]
                                      : ids.filter((id) => id !== kp.conceptId),
                                  )
                                }
                                className="size-4 accent-sky-700"
                              />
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
                                  <span className="shrink-0 text-xs text-slate-500 tabular-nums">
                                    仍有错题 {kp.wrongStudentCount} 人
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
                      {weak.length > 5 ? (
                        <button
                          className="w-full rounded-lg border border-dashed border-slate-200 py-1.5 text-center text-xs font-medium text-sky-700 transition hover:border-sky-300 hover:bg-sky-50/50"
                          onClick={() => setShowAllWeak((prev) => !prev)}
                          type="button"
                        >
                          {showAllWeak
                            ? "收起部分知识点 ↑"
                            : `展开全部 ${weak.length} 项薄弱知识点 ↓`}
                        </button>
                      ) : null}
                    </div>
                  )}
                </div>
                {weak.length > 0 && (
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      className="tt-btn-line"
                      onClick={() =>
                        setPicked(ids.length === weak.length ? [] : null)
                      }
                    >
                      {ids.length === weak.length ? "清空" : "全选"}
                    </button>
                    {ids.length > maxGenerationConcepts ? (
                      <span role="alert" className="text-sm text-amber-800">
                        已选 {ids.length} 项，每次最多 {maxGenerationConcepts}{" "}
                        项，请分批选择。
                      </span>
                    ) : ids.length ? (
                      <Link
                        className="tt-btn flex-1"
                        href={buildAiQuestionsHref(selectedObj.code, ids)}
                      >
                        <Sparkles className="size-4" />
                        AI 出巩固题（{ids.length}）
                      </Link>
                    ) : (
                      <span className="text-sm">请选择知识点</span>
                    )}
                  </div>
                )}
              </section>
            </div>
            {/* 任务包三：重点关注学生（多维可叠加诊断标签） */}
            <section
              className="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.02)]"
              id="focus-students-section"
            >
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
                      aria-label="查看重点关注学生诊断说明"
                      className="inline-flex size-4 items-center justify-center rounded-full border border-slate-300 bg-slate-50 text-slate-500 hover:text-slate-800"
                      type="button"
                    >
                      <HelpCircle className="size-3" aria-hidden="true" />
                    </button>
                    <div className="pointer-events-none absolute top-full left-0 z-30 mt-1.5 hidden w-72 rounded-lg bg-slate-900 p-2.5 text-xs leading-relaxed text-slate-50 shadow-lg group-focus-within:block group-hover:block">
                      同一学生可同时标记错题、缺交、迟交、缺勤和多目标未达标。
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <button
                    className={`rounded-lg border px-2.5 py-1 font-semibold transition ${
                      causeFilter === "all"
                        ? "border-[#0369a1] bg-[#0369a1] text-white"
                        : "border-slate-200 bg-white text-slate-600 hover:text-slate-900"
                    }`}
                    onClick={() => setCauseFilter("all")}
                    type="button"
                  >
                    全部 {scopedUnmetStudents.length}
                  </button>
                  <button
                    className={`rounded-lg border px-2.5 py-1 font-semibold transition ${
                      causeFilter === "knowledge"
                        ? "border-[#0369a1] bg-[#0369a1] text-white"
                        : "border-slate-200 bg-white text-slate-600 hover:text-slate-900"
                    }`}
                    onClick={() => setCauseFilter("knowledge")}
                    type="button"
                  >
                    知识掌握不足 {knowledgeCount}
                  </button>
                  <button
                    className={`rounded-lg border px-2.5 py-1 font-semibold transition ${
                      causeFilter === "submission"
                        ? "border-[#0369a1] bg-[#0369a1] text-white"
                        : "border-slate-200 bg-white text-slate-600 hover:text-slate-900"
                    }`}
                    onClick={() => setCauseFilter("submission")}
                    type="button"
                  >
                    缺交/逾期 {submissionCount}
                  </button>
                  <button
                    className={`rounded-lg border px-2.5 py-1 font-semibold transition ${
                      causeFilter === "attendance"
                        ? "border-[#0369a1] bg-[#0369a1] text-white"
                        : "border-slate-200 bg-white text-slate-600 hover:text-slate-900"
                    }`}
                    onClick={() => setCauseFilter("attendance")}
                    type="button"
                  >
                    出勤异常 {attendanceCount}
                  </button>
                  <button
                    className={`rounded-lg border px-2.5 py-1 font-semibold transition ${
                      causeFilter === "multi"
                        ? "border-[#0369a1] bg-[#0369a1] text-white"
                        : "border-slate-200 bg-white text-slate-600 hover:text-slate-900"
                    }`}
                    onClick={() => setCauseFilter("multi")}
                    type="button"
                  >
                    多目标未达标 {multiCount}
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <button
                  type="button"
                  className="tt-btn-line"
                  onClick={() => {
                    resetFocus();
                    setAllFocus(!allFocus);
                  }}
                >
                  {allFocus ? "仅看 " + selectedObj.code : "查看全部目标"}
                </button>
                <input
                  type="search"
                  aria-label="搜索姓名或学号"
                  className="rounded-lg border border-slate-200 px-3 py-2"
                  placeholder="姓名或学号"
                  value={keyword}
                  onChange={(e) => {
                    setKeyword(e.target.value);
                    setLimit(30);
                  }}
                />
                <strong>
                  {allFocus ? "全部目标" : selectedObj.code} ·{" "}
                  {filteredDiagnostics.length} 人
                </strong>
              </div>
              {filteredDiagnostics.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-200 px-3 py-6 text-center text-xs text-slate-500">
                  {scopedUnmetStudents.length === 0
                    ? "当前范围内暂无未达标学生。"
                    : "没有符合条件的学生。"}
                </div>
              ) : (
                <div className="max-h-[300px] overflow-y-auto rounded-xl border border-slate-200/80">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="sticky top-0 bg-slate-50 text-slate-500">
                      <tr className="border-b border-slate-200">
                        <th className="px-3.5 py-2 font-semibold">学生姓名</th>
                        <th className="px-3.5 py-2 text-right font-semibold">
                          {allFocus ? "最低指数" : "达成指数"}
                        </th>
                        <th className="px-3.5 py-2 font-semibold">关注原因</th>
                        <th className="px-3.5 py-2 text-right font-semibold">
                          操作
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {filteredDiagnostics
                        .slice(0, limit)
                        .map(({ stu, tags }) => (
                          <tr
                            key={stu.studentId}
                            className="hover:bg-slate-50/60"
                          >
                            <td className="px-3.5 py-2.5 font-bold text-slate-900">
                              <Link
                                prefetch={false}
                                className="text-sky-800 hover:underline"
                                href={withOrigin(
                                  "/teacher/courses/" +
                                    courseId +
                                    "/students/" +
                                    stu.studentId +
                                    "/profile",
                                )}
                              >
                                {stu.name} · {stu.studentNo}
                              </Link>
                            </td>
                            <td className="px-3.5 py-2.5 text-right font-bold text-rose-700 tabular-nums">
                              {stu.attainmentIndex.toFixed(4)}
                            </td>
                            <td className="px-3.5 py-2.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {tags.map((tag) => (
                                  <span
                                    key={tag.key}
                                    className={`inline-flex rounded px-2 py-0.5 text-xs font-semibold ${tag.cls}`}
                                    title={tag.detail}
                                  >
                                    {tag.label}
                                  </span>
                                ))}
                              </div>
                            </td>
                            <td className="px-3.5 py-2.5 text-right">
                              <Link
                                className="font-medium text-sky-700 hover:underline"
                                href={withOrigin(
                                  `/teacher/courses/${courseId}/students/${stu.studentId}/profile`,
                                )}
                              >
                                个人画像 →
                              </Link>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}
              {filteredDiagnostics.length > limit && (
                <button
                  type="button"
                  className="tt-btn-line"
                  onClick={() => setLimit(limit + 30)}
                >
                  加载更多（剩余 {filteredDiagnostics.length - limit} 人）
                </button>
              )}
              {(causeFilter === "submission" ||
                causeFilter === "attendance") && (
                <Link
                  className="tt-btn-line"
                  href={withOrigin(studentAssignmentsHref)}
                >
                  核对提交明细
                </Link>
              )}
            </section>
            <History
              key={courseId}
              courseId={courseId}
              mode={metricMode}
              objectives={analytics.objectives}
            />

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
                        展示支撑该目标的各项考核权重与课程均分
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
                      请先关联考核分项。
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
                          <div className="text-xs text-slate-500">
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
