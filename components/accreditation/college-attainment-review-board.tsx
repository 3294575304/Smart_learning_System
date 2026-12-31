"use client";
import { ObjectiveLink } from "./objective-detail";
import { reviewBlock, requiredCourses } from "@/services/accreditation/approval-flow";
import { planStatusLabel } from "@/services/accreditation/plan-status";
import { previewMinimum, publicationChecks } from "@/services/accreditation/helpers";

import { useMemo, useState } from "react";
import {
  CheckCircle2,
  ClipboardCheck,
  Download,
  GraduationCap,
  Lock,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { adminConfirm, adminPrompt } from "@/components/ui/admin-dialog";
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
  currentUserId: string;
  collegeManager: boolean;
  initialSubTab?: "summary" | "courses" | "coordination";
  busy: boolean;
  onMutate: (input: Record<string, unknown>) => Promise<boolean>;
  onExportReport: () => void;
  onGoApprovalWizard: (step: "1" | "2" | "3" | "4") => void;
}

const btnCls =
  "inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800 disabled:cursor-not-allowed disabled:opacity-40";
const primaryBtn =
  "inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-700 px-4 py-2 text-xs font-semibold text-white transition hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-40";
const dangerBtn =
  "inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3.5 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40";
const emeraldBtn =
  "inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-40";

export function CollegeAttainmentReviewBoard({
  data,
  state,
  cycle,
  report,
  statuses,
  sourceProblems,
  currentUserId,
  collegeManager,
  initialSubTab = "summary",
  busy,
  onMutate,
  onExportReport,
  onGoApprovalWizard,
}: Props) {
  const [subTab, setSubTab] = useState<"summary" | "courses" | "coordination">(
    initialSubTab,
  );
  const [courseFilter, setCourseFilter] = useState<
    "all" | "待复核" | "通过" | "退回" | "待报送"
  >("all");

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

  const required = useMemo(()=>requiredCourses(state),[state]);
  const courseRows = useMemo(
    () =>
      state.courses.filter(c=>required.includes(c.name)).map((c) => {
        const st = statuses[c.name] ?? "待报送";
        const scoreMap = cycle.scores[c.name] ?? {};
        const entries = Object.entries(scoreMap).filter(
          (e): e is [string, number] =>
            typeof e[1] === "number" && Number.isFinite(e[1]),
        );
        const canReview = collegeManager && state.approval?.status==="已通过" && !!state.approval.submittedBy &&
          st==="待复核" && !reviewBlock(c,cycle,currentUserId,sourceProblems);
        return {
          course: c,
          status: st,
          entries,
          isPlatform: Boolean(cycle.bindings?.[c.name]),
          canReview,
        };
      }),
    [state.courses, statuses, cycle, currentUserId,sourceProblems,collegeManager,state.approval,required],
  );

  const approvedCount = courseRows.filter((r) => r.status === "通过").length;
  const reviewablePendingNames = courseRows
    .filter((r) => r.canReview)
    .map((r) => r.course.name);
  const visibleCourses = useMemo(
    () =>
      courseFilter === "all"
        ? courseRows
        : courseRows.filter((r) => r.status === courseFilter),
    [courseFilter, courseRows],
  );

  const uncheckedExceptions = (cycle.exceptions ?? []).filter(
    (ex) => !cycle.checks?.[ex.key]?.confirmed,
  );
  const pendingCollabs = (cycle.collaborations ?? []).filter((t) =>
    ["待本院确认", "待审批"].includes(t.status),
  );

  const minimum = previewMinimum(report);
  const checks = publicationChecks(state, cycle, report, statuses, sourceProblems);
  const planApproved =
    state.approval?.status === "已通过" && Boolean(state.approval.submittedBy);
  const allCoursesApproved =
    required.length > 0 && approvedCount === required.length;
  const reportPublished = cycle.phase === "已发布" || cycle.locked;
  const reportPendingPublish = cycle.phase === "院级审核";

  async function handleBatchReview() {
    if (!reviewablePendingNames.length) return;
    const confirmed = await adminConfirm({
      title: "一键批量复核通过",
      message: `确认批量复核通过当前 ${reviewablePendingNames.length} 门待复核支撑课程？`,
      confirmLabel: "确认通过",
      tone: "primary",
    });
    if (!confirmed) return;
    await onMutate({
      action: "review",
      cycleId: cycle.id,
      courses: reviewablePendingNames,
      approve: true,
      reason: "院级达成度核验台批量复核通过",
    });
  }

  async function handlePublishOrReturn(step: "publish" | "return") {
    if (step === "return") {
      const reason = await adminPrompt({
        title: "退回达成度报告补正",
        label: "退回原因",
        inputType: "textarea",
        placeholder: "请填写具体补正意见…",
        confirmLabel: "确认退回",
      });
      if (!reason) return;
      await onMutate({ action: "workflow", cycleId: cycle.id, step, reason });
      return;
    }
    const confirmed = await adminConfirm({
      title: "审核通过并正式发布",
      message: `确认正式发布「${state.name} · ${cycle.name}」毕业要求达成度报告？发布后将锁定计算快照并同步上报校级驾驶舱。`,
      confirmLabel: "确认发布",
      tone: "primary",
    });
    if (!confirmed) return;
    await onMutate({
      action: "workflow",
      cycleId: cycle.id,
      step: "publish",
      reason: "院级达成度核验无误，正式发布",
    });
  }

  async function handleArchive() {
    const confirmed = await adminConfirm({
      title: "正式归档冻结快照",
      message: `确认归档冻结「${cycle.name}」年度评价快照？归档后可用于往届对比，不影响新建后续届次独立方案。`,
      confirmLabel: "确认归档",
      tone: "warning",
    });
    if (!confirmed) return;
    await onMutate({
      action: "archive",
      cycleId: cycle.id,
      reason: `院级终审归档冻结 ${cycle.name} 正式快照`,
    });
  }

  return (
    <div className="space-y-5">
      {/* 1. 顶部 4 项核心结论卡 */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500">
            本期最低达成度{minimum !== null && report.minimum == null && "（试算）"}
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
            支撑课程复核率
          </div>
          <div className="mt-1.5 text-xl font-extrabold text-sky-700 tabular-nums">
            {approvedCount} / {required.length}
          </div>
          <p className="mt-0.5 text-[11px] text-slate-500">
            全部支撑课程复核通过后方可发布
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500">
            当前审批阶段
          </div>
          <div className="mt-1.5 text-xl font-extrabold text-indigo-700">
            {cycle.locked ? "已归档冻结" : (cycle.phase ?? "采集中")}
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
                `② 课程结果与复核证据（${approvedCount}/${required.length}）`,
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
            导出报告
          </button>
          <button
            type="button"
            className={primaryBtn}
            onClick={() => onGoApprovalWizard("3")}
          >
            <ShieldCheck className="size-3.5" />
            前往 4 步院级审批向导 →
          </button>
        </div>
      </div>

      {/* Sub 1：毕业要求达标可视化与 31 项指标点加权算式弹窗 */}
      {subTab === "summary" && (
        <AttainmentVisualizations
          state={state}
          cycle={cycle}
          report={report}
          canArchive={
            collegeManager &&
            !cycle.locked &&
            cycle.phase === "已发布" &&
            report.ready &&
            sourceProblems.length === 0
          }
          busy={busy}
          onArchive={() => void handleArchive()}
        />
      )}

      {/* Sub 2：54 门课程目标结果与复核证据 */}
      {subTab === "courses" && (
        <section className="space-y-4 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {(["all", "待复核", "通过", "退回", "待报送"] as const).map(
                (key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setCourseFilter(key)}
                    className={
                      "rounded-full px-3 py-1 text-xs font-semibold transition " +
                      (courseFilter === key
                        ? "bg-sky-700 text-white shadow-xs"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200")
                    }
                  >
                    {key === "all"
                      ? `全部 (${courseRows.length})`
                      : `${key} (${courseRows.filter((r) => r.status === key).length})`}
                  </button>
                ),
              )}
            </div>
            {reviewablePendingNames.length > 0 && !reportPublished && (
              <button
                type="button"
                disabled={busy}
                className={emeraldBtn}
                onClick={() => void handleBatchReview()}
              >
                <CheckCircle2 className="size-3.5" />
                一键批量复核通过（{reviewablePendingNames.length} 门）
              </button>
            )}
          </div>

          <div className="max-h-[460px] overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 border-y border-slate-200 bg-slate-50 text-[11px] text-slate-500">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">支撑课程</th>
                  <th className="px-3 py-2.5 font-semibold">数据来源</th>
                  <th className="px-3 py-2.5 font-semibold">课程目标（OBJ）分值</th>
                  <th className="px-3 py-2.5 font-semibold">复核状态</th>
                  <th className="px-3 py-2.5 text-right font-semibold">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleCourses.map((r) => (
                  <tr key={r.course.name} className="hover:bg-slate-50/60">
                    <td className="px-3 py-2.5 font-bold text-slate-900">
                      {r.course.name}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={
                          "rounded-full px-2 py-0.5 text-[10.5px] font-semibold " +
                          (r.isPlatform
                            ? "bg-sky-50 text-sky-800"
                            : "bg-slate-100 text-slate-600")
                        }
                      >
                        {r.isPlatform ? "平台正式成绩直连" : "报告 / 手工录入"}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-slate-600 tabular-nums">
                      {r.course.goals.length ? <div className="flex flex-wrap gap-2">
                        {r.course.goals.map(g=><ObjectiveLink key={g.id} course={r.course.name} goal={g.id}>{g.id} · {cycle.scores[r.course.name]?.[g.id]?.toFixed(4)??"待出分"}</ObjectiveLink>)}
                      </div> : "待报送"}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={
                          "rounded-full px-2 py-0.5 text-[11px] font-bold " +
                          (r.status === "通过"
                            ? "bg-emerald-50 text-emerald-700"
                            : r.status === "待复核"
                              ? "bg-amber-50 text-amber-800"
                              : r.status === "退回"
                                ? "bg-rose-50 text-rose-700"
                                : "bg-slate-100 text-slate-600")
                        }
                      >
                        {r.status}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      {!reportPublished && r.canReview ? (
                        <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                          <button
                            type="button"
                            disabled={busy}
                            className="rounded-lg bg-sky-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-sky-800"
                            onClick={() =>
                              void onMutate({
                                action: "review",
                                cycleId: cycle.id,
                                courses: [r.course.name],
                                approve: true,
                                reason: `院级核验通过《${r.course.name}》`,
                              })
                            }
                          >
                            通过
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            className="rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                            onClick={async () => {
                              const reason = await adminPrompt({
                                title: `退回补正 · ${r.course.name}`,
                                label: "退回原因",
                                inputType: "textarea",
                                placeholder: "请填写需补正原因…",
                                confirmLabel: "确认退回",
                              });
                              if (reason) {
                                void onMutate({
                                  action: "review",
                                  cycleId: cycle.id,
                                  courses: [r.course.name],
                                  approve: false,
                                  reason,
                                });
                              }
                            }}
                          >
                            退回补正
                          </button>
                        </div>
                      ) : (
                        <span
                          className={
                            "text-[11px] " +
                            (r.status === "待复核"
                              ? "font-semibold text-amber-700"
                              : "text-slate-400")
                          }
                          title={
                            r.status === "待复核"
                              ? reviewBlock(r.course,cycle,currentUserId,sourceProblems) || "请先完成培养方案审核"
                              : undefined
                          }
                        >
                          {r.status === "通过"
                            ? "已复核"
                            : r.status === "待复核"
                              ? reviewBlock(r.course,cycle,currentUserId,sourceProblems) || "待方案审核"
                              : "—"}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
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

      {/* 3. 底部发布门禁与操作栏 */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-200 bg-gradient-to-r from-slate-50 to-sky-50/70 p-4 shadow-xs">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <strong className="text-slate-800">发布门禁：</strong>
          <span
            className={
              "rounded-full px-2.5 py-0.5 text-[11px] font-bold " +
              (planApproved
                ? "bg-emerald-100 text-emerald-800"
                : "bg-amber-100 text-amber-800")
            }
          >
            方案{planStatusLabel(state.approval?.status)}
          </span>
          <span
            className={
              "rounded-full px-2.5 py-0.5 text-[11px] font-bold " +
              (allCoursesApproved
                ? "bg-emerald-100 text-emerald-800"
                : "bg-amber-100 text-amber-800")
            }
          >
            课程 {approvedCount}/{required.length} 复核
          </span>
          <span
            className={
              "rounded-full px-2.5 py-0.5 text-[11px] font-bold " +
              (uncheckedExceptions.length === 0
                ? "bg-emerald-100 text-emerald-800"
                : "bg-rose-100 text-rose-700")
            }
          >
            特殊学籍 {uncheckedExceptions.length} 异常
          </span>
          <span
            className={
              "rounded-full px-2.5 py-0.5 text-[11px] font-bold " +
              (pendingCollabs.length === 0
                ? "bg-emerald-100 text-emerald-800"
                : "bg-amber-100 text-amber-800")
            }
          >
            跨院协作{pendingCollabs.length === 0 ? "已闭环 ✓" : "待处理"}
          </span>
        </div>

        <div className="flex flex-wrap gap-2">
          {reportPendingPublish && !checks.ready && <span className="text-xs text-amber-800">{checks.issues.join(" · ")}</span>}
          {reportPendingPublish && cycle.submittedBy===currentUserId && <span>请由其他管理员终审本人提交的报告。</span>}
          {reportPendingPublish && collegeManager && cycle.submittedBy!==currentUserId && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  className={dangerBtn}
                  onClick={() => void handlePublishOrReturn("return")}
                >
                  <RotateCcw className="size-3.5" />
                  退回专业补正
                </button>
                <button
                  type="button"
                  disabled={busy || !checks.ready}
                  className={primaryBtn}
                  onClick={() => void handlePublishOrReturn("publish")}
                >
                  <CheckCircle2 className="size-3.5" />
                  审核通过并正式发布
                </button>
              </>
            )}
          {!reportPendingPublish && !reportPublished && (
            <button
              type="button"
              className={btnCls}
              onClick={() => onGoApprovalWizard(planApproved ? "2" : "1")}
            >
              {checks.ready?"等待专业提交终审":planApproved?"查看课程复核":"查看方案审核"} · 前往审批向导 →
            </button>
          )}
          {reportPublished && !cycle.locked && collegeManager && (
            <button
              type="button"
              disabled={busy || !report.ready || sourceProblems.length > 0}
              className={emeraldBtn}
              onClick={() => void handleArchive()}
            >
              <Lock className="size-3.5" />
              正式归档冻结快照
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
