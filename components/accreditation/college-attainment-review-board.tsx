"use client";
import { EvaluationBadge } from "@/components/accreditation/evaluation-status";
import { batchReview } from "@/services/accreditation/batch-review";
import { ObjectiveLink } from "./objective-detail";
import { reviewBlock } from "@/services/accreditation/approval-flow";
import {
  courseDataSummary,
  type CourseDataFilter,
} from "@/services/accreditation/course-data";
import { CourseDataFilters } from "./course-data-overview";
import {
  getCourseDataSourceKind,
  previewMinimum,
} from "@/services/accreditation/helpers";

import { useMemo, useState } from "react";
import {
  ClipboardCheck,
  Download,
  GraduationCap,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { AttainmentVisualizations } from "./attainment-visualizations";
import { Coordination } from "./coordination";
import type { Report } from "@/services/accreditation/calculation.mjs";
import type { Cycle, State } from "@/services/accreditation/schemas";
import type { readAccreditation } from "@/services/accreditation/service";

type Payload = Awaited<ReturnType<typeof readAccreditation>>;

interface Props {
  data: Payload;
  state: State;
  cycle: Cycle;
  report: Report;
  statuses: Record<string, string>;
  sourceProblems: string[];
  initialSubTab?: "summary" | "courses" | "coordination";
  busy: boolean;
  onMutate: (input: Record<string, unknown>) => Promise<boolean>;
  onExportReport: () => void;
  onGoApprovalWizard: (step: "1" | "2" | "3" | "4" | "5") => void;
}

const btnCls =
  "inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800 disabled:cursor-not-allowed disabled:opacity-40";
const primaryBtn =
  "inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-700 px-4 py-2 text-xs font-semibold text-white transition hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-40";

export function CollegeAttainmentReviewBoard({
  data,
  state,
  cycle,
  report,
  statuses,
  sourceProblems,
  initialSubTab = "summary",
  busy,
  onMutate,
  onExportReport,
  onGoApprovalWizard,
}: Props) {
  const [subTab, setSubTab] = useState<"summary" | "courses" | "coordination">(
    initialSubTab,
  );
  const [courseFilter, setCourseFilter] = useState<CourseDataFilter>("全部");

  const passReqCount = report.requirements.filter(
    (r) => r.value !== null && r.value >= state.threshold,
  ).length;
  const weakestReq = useMemo(() => {
    const valid = report.requirements.filter(
      (r): r is typeof r & { value: number } => r.value !== null,
    );
    if (!valid.length) return null;
    return valid.reduce((min, cur) => (cur.value < min.value ? cur : min));
  }, [report.requirements]);

  const summary = useMemo(
    () => courseDataSummary(state, cycle, statuses),
    [state, cycle, statuses],
  );
  const receivedCount = summary.counts.已收齐;
  const historical = cycle.phase === "历史补录";
  const visibleCourses = state.courses.filter((c) =>
    summary.matches(c.name, courseFilter),
  );

  const uncheckedExceptions = (cycle.exceptions ?? []).filter(
    (ex) => !cycle.checks?.[ex.key]?.confirmed,
  );
  const pendingCollabs = (cycle.collaborations ?? []).filter((t) =>
    ["待本院确认", "待审批"].includes(t.status),
  );

  const minimum = previewMinimum(report);
  const reportPublished = cycle.phase === "已发布" || cycle.locked;

  return (
    <div className="space-y-5">
      {/* 1. 顶部 4 项核心结论卡 */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500">
            本期最低达成度
            {minimum !== null && report.minimum == null && (
              <EvaluationBadge status="试算" className="ml-1" compact />
            )}
          </div>
          <div
            className={
              "mt-1.5 text-xl font-extrabold tabular-nums " +
              (minimum !== null && minimum >= state.threshold
                ? "text-emerald-700"
                : minimum !== null
                  ? "text-rose-700"
                  : "text-slate-400")
            }
          >
            {minimum !== null ? minimum.toFixed(4) : "待完成"}
          </div>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {weakestReq && minimum !== null
              ? `GR${weakestReq.id}（最低指标 ${weakestReq.minimum.join("、")}）`
              : `达标阈值 ${state.threshold.toFixed(2)}`}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500">
            毕业要求达标项
          </div>
          <div className="mt-1.5 text-xl font-extrabold text-emerald-700 tabular-nums">
            {passReqCount} / {report.requirements.length}
          </div>
          <p className="mt-0.5 text-[11px] text-slate-500">
            按木桶原理取所属指标点最小值
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500">
            课程数据收集进度
          </div>
          <div className="mt-1.5 text-xl font-extrabold text-sky-700 tabular-nums">
            {historical ? "—" : receivedCount + " / " + summary.counts.全部}
          </div>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {historical
              ? "仅保留历史汇总"
              : `待补齐 ${summary.counts.待补齐} 门 · 需补正 ${summary.counts.需补正} 门`}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500">
            当前审批阶段
          </div>
          <div className="mt-1.5">
            <EvaluationBadge status={batchReview(state, cycle).label} />
          </div>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {reportPublished
              ? "已同步上报校级驾驶舱监管"
              : "由院级终审发布与归档"}
          </p>
        </div>
      </div>

      {/* 2. 3 个清晰分段核验标签 + 快捷入口 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="达成度证据核验子标签"
          className="inline-flex flex-wrap rounded-xl bg-slate-200/75 p-1"
        >
          {(
            [
              [
                "summary",
                `① 毕业要求达标与薄弱定位（${report.requirements.length} 项）`,
                GraduationCap,
              ],
              [
                "courses",
                historical
                  ? "② 课程数据与证据"
                  : `② 课程数据与证据（${receivedCount}/${summary.counts.全部}）`,
                ClipboardCheck,
              ],
              [
                "coordination",
                `③ 特殊学籍与跨院核验（${uncheckedExceptions.length + pendingCollabs.length} 待处理）`,
                ShieldAlert,
              ],
            ] as const
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={subTab === key}
              onClick={() => setSubTab(key)}
              className={
                "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition " +
                (subTab === key
                  ? "bg-white text-sky-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900")
              }
            >
              <Icon className="size-3.5" />
              {label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            className={btnCls}
            onClick={onExportReport}
          >
            <Download className="size-3.5" />
            导出报告 CSV
          </button>
          <button
            type="button"
            className={primaryBtn}
            onClick={() => onGoApprovalWizard("5")}
          >
            <ShieldCheck className="size-3.5" />
            前往毕业要求达成度审核 →
          </button>
        </div>
      </div>

      {/* Sub 1：毕业要求达标可视化与 31 项指标点加权算式弹窗 */}
      {subTab === "summary" && (
        <AttainmentVisualizations
          state={state}
          cycle={cycle}
          report={report}
          busy={busy}
        />
      )}

      {/* Sub 2：课程数据与证据 */}
      {subTab === "courses" && (
        <section className="space-y-4 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
          {historical ? (
            <p className="text-sm text-slate-600">
              历史补录仅保留汇总结果，无逐门课程数据。
            </p>
          ) : (
            <>
              <CourseDataFilters
                summary={summary}
                value={courseFilter}
                onChange={setCourseFilter}
                includeOptional={false}
              />
              <div className="max-h-[460px] overflow-auto">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 border-y border-slate-200 bg-slate-50 text-[11px] text-slate-500">
                    <tr>
                      <th className="px-3 py-2.5 font-semibold">支撑课程</th>
                      <th className="px-3 py-2.5 font-semibold">数据来源</th>
                      <th className="px-3 py-2.5 font-semibold">
                        课程目标（OBJ）分值
                      </th>
                      <th className="px-3 py-2.5 font-semibold">数据状态</th>
                      <th className="px-3 py-2.5 text-right font-semibold">
                        数据说明
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleCourses.map((course) => (
                      <tr key={course.name} className="hover:bg-slate-50/60">
                        <td className="px-3 py-2.5 font-bold text-slate-900">
                          {course.name}
                        </td>
                        <td className="px-3 py-2.5">
                          {cycle.submitted[course.name] ? (
                            <span className="rounded-md bg-slate-100 px-2 py-1 text-[11px] text-slate-600">
                              {cycle.bindings?.[course.name]
                                ? "平台正式成绩直连"
                                : getCourseDataSourceKind(
                                      cycle,
                                      course.name,
                                    ) === "COLLABORATION"
                                  ? "跨院协作"
                                  : "报告 / 手工录入"}
                            </span>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-slate-600 tabular-nums">
                          {cycle.submitted[course.name] &&
                          course.goals.length ? (
                            <div className="flex flex-wrap gap-2">
                              {course.goals.map((g) => (
                                <ObjectiveLink
                                  key={g.id}
                                  course={course.name}
                                  goal={g.id}
                                >
                                  {g.id} ·{" "}
                                  {cycle.scores[course.name]?.[g.id]?.toFixed(
                                    4,
                                  ) ?? "待出分"}
                                </ObjectiveLink>
                              ))}
                            </div>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          <EvaluationBadge
                            status={summary.label(course.name)}
                          />
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          {summary.note(course.name) ||
                            (!cycle.locked &&
                              cycle.phase !== "已发布" &&
                              reviewBlock(course, cycle, "", sourceProblems)) ||
                            "—"}
                        </td>
                      </tr>
                    ))}
                    {!visibleCourses.length && (
                      <tr>
                        <td
                          colSpan={5}
                          className="p-5 text-center text-slate-500"
                        >
                          当前条件下没有匹配的课程。
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      )}

      {/* Sub 3：特殊学籍与跨院协作核验 */}
      {subTab === "coordination" && (
        <div className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2">
            <div
              className={
                "rounded-2xl border p-4 " +
                (uncheckedExceptions.length === 0
                  ? "border-emerald-200 bg-emerald-50/50"
                  : "border-rose-200 bg-rose-50/50")
              }
            >
              <strong
                className={
                  "text-sm " +
                  (uncheckedExceptions.length === 0
                    ? "text-emerald-800"
                    : "text-rose-800")
                }
              >
                特殊学籍逐人核对：{uncheckedExceptions.length} 条待处理
              </strong>
              <p className="mt-1 text-xs text-slate-600">
                免修、缺成绩或班级名册变动均须核对确认后方可正式发布。
              </p>
            </div>
            <div
              className={
                "rounded-2xl border p-4 " +
                (pendingCollabs.length === 0
                  ? "border-emerald-200 bg-emerald-50/50"
                  : "border-amber-200 bg-amber-50/50")
              }
            >
              <strong
                className={
                  "text-sm " +
                  (pendingCollabs.length === 0
                    ? "text-emerald-800"
                    : "text-amber-800")
                }
              >
                跨院协作申请：{pendingCollabs.length} 条待审批/待本院确认
              </strong>
              <p className="mt-1 text-xs text-slate-600">
                跨学院公共课程须完成双方确认并收到有效课程目标结果。
              </p>
            </div>
          </div>
          <Coordination
            data={data}
            tab="overview"
            busy={busy}
            save={onMutate}
          />
        </div>
      )}
    </div>
  );
}
