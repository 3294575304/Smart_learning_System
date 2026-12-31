"use client";
import { ObjectiveLink } from "./objective-detail";
import { planStatusLabel } from "@/services/accreditation/plan-status";
import { previewMinimum } from "@/services/accreditation/helpers";

import { CollegeCourseMatrix } from "./college-course-matrix";
import { approvalFlow,reviewBlock,type ApprovalEntry } from "@/services/accreditation/approval-flow";
import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileCheck2,
  GraduationCap,
  Lock,
  RotateCcw,
  ShieldCheck,
} from "lucide-react";
import { adminConfirm, adminPrompt } from "@/components/ui/admin-dialog";
import type { Report } from "@/services/accreditation/calculation.mjs";
import type { Cycle, State } from "@/services/accreditation/schemas";

type StepNum = 1 | 2 | 3 | 4;

interface Props {
  state: State;
  cycle: Cycle;
  report: Report;
  statuses: Record<string, string>;
  sourceProblems: string[];
  entries: ApprovalEntry[];
  currentUserId: string;
  collegeManager: boolean;
  partners: Array<{ id: string; name: string }>;
  initialStep?: number;
  busy: boolean;
  onMutate: (input: Record<string, unknown>) => Promise<boolean>;
  onExportReport: () => void;
  onNavigate: (
    section: string,
    options?: { subTab?: string; step?: string; view?:string },
  ) => void;
}

const cardCls =
  "rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs";
const btnCls =
  "inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800 disabled:cursor-not-allowed disabled:opacity-40";
const primaryBtn =
  "inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-sky-700 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-40";
const dangerBtn =
  "inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3.5 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40";
const emeraldBtn =
  "inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-40";

export function CollegeApprovalWizard({
  state,
  cycle,
  report,
  statuses,
  sourceProblems,
  entries,
  currentUserId,
  collegeManager,
  partners,
  initialStep,
  busy,
  onMutate,
  onExportReport,
  onNavigate,
}: Props) {
  // === 计算各步骤真实状态 ===
  const minimum = previewMinimum(report);
  const flow = useMemo(()=>approvalFlow(state,cycle,report,statuses,sourceProblems),[state,cycle,report,statuses,sourceProblems]);
  const checks = flow.checks;
  const [matrix,setMatrix]=useState(true);
  const [showPlan,setShowPlan]=useState(false);
  const planApproved =
    flow.approved;
  const planPending = state.approval?.status === "待审核";

  const badWeightPoints = useMemo(
    () =>
      state.points.filter(
        (pt) =>
          Math.abs(pt.supports.reduce((sum, s) => sum + s.weight, 0) - 1) >
          1e-6,
      ),
    [state.points],
  );
  const unresolvedLevelCount = useMemo(
    () =>
      state.points.reduce(
        (acc, pt) =>
          acc + pt.supports.filter((s) => s.level === "待核对").length,
        0,
      ),
    [state.points],
  );
  const missingObjMappingCount = useMemo(
    () =>
      state.points.reduce(
        (acc, pt) =>
          acc +
          pt.supports.filter(
            (s) =>
              s.goals.length !== 1 || s.goals[0].weight !== 1,
          ).length,
        0,
      ),
    [state.points],
  );

  const courseRows = useMemo(
    () =>
      state.courses.filter(c=>flow.required.includes(c.name)).map((c) => {
        const st = statuses[c.name] ?? "待报送";
        const scoreMap = cycle.scores[c.name] ?? {};
        const vals = Object.values(scoreMap).filter(
          (v): v is number => typeof v === "number" && Number.isFinite(v),
        );
        const avg = vals.length
          ? vals.reduce((a, b) => a + b, 0) / vals.length
          : null;
        const block=reviewBlock(c,cycle,currentUserId,sourceProblems);
        const canReview=collegeManager && st==="待复核" && !block;
        return {
          course: c,
          status: st,
          avg,
          source: cycle.bindings?.[c.name]
            ? "平台正式成绩直连"
            : cycle.submitted[c.name]
              ? "报告 / 手工录入"
              : "待报送",
          block,canReview,
        };
      }),
    [state.courses, statuses, cycle, currentUserId,sourceProblems,flow.required,collegeManager],
  );

  const approvedCourseCount = courseRows.filter(
    (r) => r.status === "通过",
  ).length;
  const pendingReviewCourses = courseRows.filter((r) => r.status === "待复核");
  const reviewablePendingNames = pendingReviewCourses
    .filter((r) => r.canReview)
    .map((r) => r.course.name);
  const allCoursesApproved =
    flow.required.length > 0 && approvedCourseCount === flow.required.length;
  const reviewPct = flow.required.length
    ? Math.round((approvedCourseCount / flow.required.length) * 100)
    : 0;

  const uncheckedExceptions = (cycle.exceptions ?? []).filter(
    (ex) => !cycle.checks?.[ex.key]?.confirmed,
  );
  const pendingHomeCollabs = (cycle.collaborations ?? []).filter(
    (t) => t.status === "待本院确认",
  );
  const pendingPartnerCollabs = (cycle.collaborations ?? []).filter(
    (t) => t.status === "待审批",
  );

  const reportPublished = cycle.phase === "已发布" || cycle.locked;
  const reportPendingPublish = cycle.phase === "院级审核";
  const reportArchived = cycle.locked;

  const defaultStep: StepNum = useMemo(() => {
    if (initialStep && initialStep >= 1 && initialStep <= 4) {
      return initialStep as StepNum;
    }
    if (reportPublished) return 4;
    if (!planApproved) return 1;
    if (reportPendingPublish) return 3;
    if (!checks.reviewReady) return 2;
    if (!reportPublished) return 3;
    return 4;
  }, [
    initialStep,
    reportPendingPublish,
    planApproved,
    checks.reviewReady,
    reportPublished,
  ]);

  const [chosenStep, setStep] = useState<StepNum>();
  const step=chosenStep??defaultStep;
  const [planReason, setPlanReason] = useState(
    `经核对 ${state.name}（${state.version}）指标点权重与课程目标映射准确无误，准予通过。`,
  );
  const [publishReason, setPublishReason] = useState(
    `各项毕业要求与指标点数据完整、复核通过，同意正式发布 ${cycle.name} 评价报告。`,
  );
  const [courseFilter, setCourseFilter] = useState<
    "all" | "待复核" | "通过" | "退回" | "待报送"
  >("all");

  const doneCount = flow.completed;

  const visibleCourses = useMemo(
    () =>
      courseFilter === "all"
        ? courseRows
        : courseRows.filter((r) => r.status === courseFilter),
    [courseFilter, courseRows],
  );

  const reqSummaries = useMemo(
    () =>
      state.requirements.map((name, idx) => {
        const reqNo = idx + 1;
        const pts = state.points.filter(
          (p) => Number(p.id.split("-")[0]) === reqNo,
        );
        const courseSet = new Set(
          pts.flatMap((p) => p.supports.map((s) => s.course)),
        );
        const allOk = pts.every(
          (p) =>
            Math.abs(p.supports.reduce((a, s) => a + s.weight, 0) - 1) <=
              1e-6 && p.supports.every((s) => s.level !== "待核对"),
        );
        return {
          reqNo,
          name: name.split(/[：:]/)[0] || name,
          pointIds: pts.map((p) => p.id),
          courseCount: courseSet.size,
          allOk,
        };
      }),
    [state.requirements, state.points],
  );

  const weakestReq = useMemo(() => {
    const valid = report.requirements.filter(
      (r): r is typeof r & { value: number } => r.value !== null,
    );
    if (!valid.length || valid.length !== report.requirements.length) return null;
    return valid.reduce((min, cur) => (cur.value < min.value ? cur : min));
  }, [report.requirements]);

  const weakestCourseCandidates = useMemo(() => {
    if (!weakestReq) return [];
    const minPointId = weakestReq.minimum[0];
    const pt = state.points.find((p) => p.id === minPointId);
    if (!pt) return [];
    return pt.supports
      .map((s) => state.courses.find((c) => c.name === s.course))
      .filter((c): c is NonNullable<typeof c> => Boolean(c));
  }, [weakestReq, state.points, state.courses]);

  const stepMeta: Array<{
    num: StepNum;
    title: string;
    desc: string;
    done: boolean;
    badge: string;
    badgeCls: string;
  }> = [
    {
      num: 1,
      title: "培养方案审核",
      desc: `核验 ${state.points.length} 项指标点权重与附表异常`,
      done: planApproved,
      badge: planStatusLabel(state.approval?.status),
      badgeCls: planApproved
        ? "bg-emerald-100 text-emerald-800"
        : planPending
          ? "bg-amber-100 text-amber-800"
          : "bg-slate-100 text-slate-600",
    },
    {
      num: 2,
      title: "课程复核与跨院审批",
      desc: "批量复核课程 OBJ 与确认跨院协作",
      done: flow.reviewDone,
      badge: flow.reviewDone
        ? `${approvedCourseCount}/${flow.required.length} 通过 ✓`
        : pendingReviewCourses.length ? `${pendingReviewCourses.length} 门待复核` : checks.issues[0] || "待核对",
      badgeCls: flow.reviewDone
        ? "bg-emerald-100 text-emerald-800"
        : pendingReviewCourses.length > 0
          ? "bg-amber-100 text-amber-800"
          : "bg-slate-100 text-slate-600",
    },
    {
      num: 3,
      title: "评价报告终审发布",
      desc: `审定 ${state.requirements.length} 项毕业要求并正式发布`,
      done: reportPublished,
      badge: cycle.phase === "历史补录" ? "历史补录" : reportPublished
        ? "已发布 ✓"
        : reportPendingPublish
          ? "待院级发布"
          : flow.reportReturned ? "已退回，待专业补正" : flow.canSubmit ? "待专业提交终审" : "待完成前置审核",
      badgeCls: reportPublished
        ? "bg-emerald-100 text-emerald-800"
        : reportPendingPublish
          ? "bg-indigo-100 text-indigo-800"
          : "bg-slate-100 text-slate-600",
    },
    {
      num: 4,
      title: "归档与持续改进督办",
      desc: "冻结年度快照并分派薄弱项改进",
      done: reportArchived,
      badge: reportArchived
        ? "已归档 ✓"
        : reportPublished
          ? "可归档冻结"
          : "待发布后归档",
      badgeCls: reportArchived
        ? "bg-emerald-100 text-emerald-800"
        : reportPublished
          ? "bg-sky-100 text-sky-800"
          : "bg-slate-100 text-slate-600",
    },
  ];

  async function handlePlanDecision(approve: boolean) {
    if (!approve) {
      const reason = await adminPrompt({
        title: "退回培养方案修订",
        label: "退回理由与修改要求",
        inputType: "textarea",
        placeholder: "请填写需要专业管理员修订的具体指标点或大纲问题…",
        confirmLabel: "确认退回",
      });
      if (!reason) return;
      await onMutate({ action: "decision", approve: false, reason });
      return;
    }
    const ok = await onMutate({
      action: "decision",
      approve: true,
      reason: planReason.trim() || "培养方案合规，院级审核通过",
    });
    if (ok) setStep(2);
  }

  async function handleBatchReview() {
    if (reviewablePendingNames.length === 0) return;
    const confirmed = await adminConfirm({
      title: "一键批量复核通过",
      message: `确认批量复核通过当前 ${reviewablePendingNames.length} 门待复核支撑课程？操作将写入审计追溯日志。`,
      confirmLabel: "确认批量通过",
      tone: "primary",
    });
    if (!confirmed) return;
    await onMutate({
      action: "review",
      cycleId: cycle.id,
      courses: reviewablePendingNames,
      approve: true,
      reason: "院级审批向导批量复核通过",
    });
  }

  async function handleSingleReview(courseName: string, approve: boolean) {
    const reason = approve ? "院级复核通过《"+courseName+"》目标达成度结果" : await adminPrompt({
      title: "退回补正 · "+courseName,
      label:reportPendingPublish?"本操作将同步退回终审报告，请说明课程补正要求":"退回原因",
      inputType:"textarea",placeholder:"请填写需要核对的课程目标或成绩…",confirmLabel:"确认退回"
    });
    if (!reason) return false;
    return onMutate({action:"review",cycleId:cycle.id,courses:[courseName],approve,reason});
  }

  async function handleReportWorkflow(actionStep: "publish" | "return") {
    if (actionStep === "return") {
      const reason = await adminPrompt({
        title: "退回达成度报告补正",
        label: "退回原因与补正意见",
        inputType: "textarea",
        placeholder: "请填写退回原因，系统将退回专业端重新复核并送审…",
        confirmLabel: "确认退回",
      });
      if (!reason) return;
      await onMutate({
        action: "workflow",
        cycleId: cycle.id,
        step: "return",
        reason,
      });
      return;
    }
    const confirmed = await adminConfirm({
      title: "审核通过并正式发布",
      message: `确认正式发布「${state.name} · ${cycle.name}」毕业要求达成度报告？发布后将锁定计算快照并自动同步至校级驾驶舱监管。`,
      confirmLabel: "确认发布",
      tone: "primary",
    });
    if (!confirmed) return;
    const ok = await onMutate({
      action: "workflow",
      cycleId: cycle.id,
      step: "publish",
      reason: publishReason.trim() || "院级审核通过并正式发布",
    });
    if (ok) setStep(4);
  }

  async function handleArchive() {
    const confirmed = await adminConfirm({
      title: "正式归档冻结年度快照",
      message: `归档后「${cycle.name}」将永久冻结为历史届次档案（可用于后续届次同期对比），且不会锁死新建下一届独立培养方案。确认归档？`,
      confirmLabel: "确认归档冻结",
      tone: "warning",
    });
    if (!confirmed) return;
    await onMutate({
      action: "archive",
      cycleId: cycle.id,
      reason: `院级终审归档冻结 ${cycle.name} 正式评价快照`,
    });
  }

  async function handleAssignTask(courseName: string) {
    const due = await adminPrompt({
      title: `分派持续改进任务 · ${courseName}`,
      label: "整改截止日期",
      inputType: "date",
      confirmLabel: "下一步",
    });
    if (!due) return;
    const reason = await adminPrompt({
      title: `分派持续改进任务 · ${courseName}`,
      label: "薄弱指标与改进要求",
      inputType: "textarea",
      placeholder: "请填写具体薄弱指标点与课程持续改进要求…",
      confirmLabel: "确认分派",
    });
    if (!reason) return;
    await onMutate({
      action: "task",
      cycleId: cycle.id,
      targetCourse: courseName,
      due,
      reason,
    });
  }

  return (
    <div className="space-y-5">
      {/* 审批阶段 */}
      <section className="rounded-2xl border border-indigo-200/80 bg-gradient-to-br from-indigo-50/70 via-sky-50/50 to-white p-5 shadow-xs">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900">
              <ShieldCheck className="size-4 text-indigo-600" />
              {state.name} · {cycle.name} 院级审批
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {flow.stage} · {state.version}
            </p>
          </div>
          <span className="rounded-full bg-indigo-100 px-3 py-1 text-xs font-bold text-indigo-800 tabular-nums">
            已完成 {doneCount} / 4 步
          </span>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {stepMeta.map((item) => {
            const active = step === item.num;
            return (
              <button
                key={item.num}
                type="button"
                onClick={() => setStep(item.num)}
                className={
                  "rounded-2xl border-[1.5px] p-4 text-left transition-all " +
                  (active
                    ? "border-indigo-600 bg-white shadow-md ring-2 ring-indigo-100"
                    : item.done
                      ? "border-emerald-200 bg-emerald-50/40 hover:border-emerald-300"
                      : "border-slate-200/90 bg-white/90 hover:-translate-y-0.5 hover:border-indigo-300")
                }
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={
                      "rounded-lg px-2 py-0.5 text-[10.5px] font-extrabold tracking-wide " +
                      (item.done
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-indigo-50 text-indigo-700")
                    }
                  >
                    STEP 0{item.num}
                  </span>
                  <span
                    className={
                      "rounded-full px-2 py-0.5 text-[10.5px] font-bold " +
                      item.badgeCls
                    }
                  >
                    {item.badge}
                  </span>
                </div>
                <div className="mt-2.5 text-sm font-extrabold text-slate-900">
                  {item.title}
                </div>
                <p className="mt-1 text-[11.5px] text-slate-500">{item.desc}</p>
              </button>
            );
          })}
        </div>
      </section>

      {/* ==================== STEP 01：培养方案审核 ==================== */}
      {step === 1 && (
        <section className={cardCls + " space-y-5"}>
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h3 className="flex items-center gap-2 text-base font-extrabold text-slate-900">
                <FileCheck2 className="size-4 text-indigo-600" />
                步骤 01 · 培养方案合规体检与院级审定（{state.version}）
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                来源：{state.source} · 达标阈值 {state.threshold.toFixed(2)}
                {state.approval?.reason
                  ? ` · 审批/提交说明：${state.approval.reason}`
                  : ""}
              </p>
            </div>
            <button
              type="button"
              className={btnCls}
              onClick={() => onNavigate("plan")}
            >
              查看完整培养方案与大纲明细 ↗
            </button>
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            <div
              className={
                "rounded-xl border p-3.5 " +
                (badWeightPoints.length === 0
                  ? "border-emerald-200 bg-emerald-50/50"
                  : "border-rose-200 bg-rose-50/50")
              }
            >
              <div className="text-xs font-semibold text-slate-500">
                指标点权重合计校验
              </div>
              <div
                className={
                  "mt-1 text-lg font-extrabold tabular-nums " +
                  (badWeightPoints.length === 0
                    ? "text-emerald-700"
                    : "text-rose-700")
                }
              >
                {state.points.length - badWeightPoints.length} /{" "}
                {state.points.length} 通过
              </div>
              <p className="mt-0.5 text-[11px] text-slate-600">
                {badWeightPoints.length === 0
                  ? "全部指标点支撑权重之和严格等于 1.00"
                  : `异常项：${badWeightPoints.map((p) => p.id).join("、")}`}
              </p>
            </div>

            <div
              className={
                "rounded-xl border p-3.5 " +
                (unresolvedLevelCount === 0
                  ? "border-emerald-200 bg-emerald-50/50"
                  : "border-amber-200 bg-amber-50/50")
              }
            >
              <div className="text-xs font-semibold text-slate-500">
                附表原始异常核对
              </div>
              <div
                className={
                  "mt-1 text-lg font-extrabold tabular-nums " +
                  (unresolvedLevelCount === 0
                    ? "text-emerald-700"
                    : "text-amber-700")
                }
              >
                {unresolvedLevelCount} 项待核对
              </div>
              <p className="mt-0.5 text-[11px] text-slate-600">
                {unresolvedLevelCount === 0
                  ? "无待核对支撑等级或未确认异常"
                  : "存在标为「待核对」的附表支撑项，发布前须确认"}
              </p>
            </div>

            <div
              className={
                "rounded-xl border p-3.5 " +
                (missingObjMappingCount === 0
                  ? "border-emerald-200 bg-emerald-50/50"
                  : "border-amber-200 bg-amber-50/50")
              }
            >
              <div className="text-xs font-semibold text-slate-500">
                课程目标（OBJ）映射
              </div>
              <div
                className={
                  "mt-1 text-lg font-extrabold tabular-nums " +
                  (missingObjMappingCount === 0
                    ? "text-emerald-700"
                    : "text-amber-700")
                }
              >
                {missingObjMappingCount === 0
                  ? "全部齐备 ✓"
                  : `${missingObjMappingCount} 处待配置`}
              </div>
              <p className="mt-0.5 text-[11px] text-slate-600">
                共 {flow.required.length} 门支撑课程，映射比例之和须为 1.00
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-y border-slate-200 bg-slate-50 text-[11px] text-slate-500">
                <tr>
                  <th className="px-3 py-2 font-semibold">毕业要求</th>
                  <th className="px-3 py-2 font-semibold">包含指标点</th>
                  <th className="px-3 py-2 font-semibold">支撑课程数</th>
                  <th className="px-3 py-2 font-semibold">合规状态</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {reqSummaries.map((r) => (
                  <tr key={r.reqNo} className="hover:bg-slate-50/60">
                    <td className="px-3 py-2.5 font-bold text-slate-900">
                      {r.reqNo}. {r.name}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600">
                      {r.pointIds.join("、") || "—"}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600 tabular-nums">
                      {r.courseCount} 门
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={
                          "rounded-full px-2 py-0.5 text-[11px] font-bold " +
                          (r.allOk
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-amber-50 text-amber-800")
                        }
                      >
                        {r.allOk ? "权重合规" : "存在待核对项"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span>已关联大纲 {state.courses.filter(c=>c.syllabusTargets?.length).length} 门 · 待核对映射 {state.points.flatMap(p=>p.supports).filter(s=>s.goals.length!==1||s.goals[0].weight!==1).length} 条</span>
            <button className={btnCls} onClick={()=>setShowPlan(!showPlan)}>{showPlan?"收起课程矩阵":"核对课程矩阵 · 课程权重与 OBJ"}</button>
          </div>
          {showPlan && <CollegeCourseMatrix rows={courseRows} state={state} cycle={cycle} busy={busy} report={report} entries={entries}/>}
          {/* 步骤 01 审批前置阻断定位提示 */}
          {planPending &&
            collegeManager &&
            (badWeightPoints.length > 0 || missingObjMappingCount > 0) && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50/90 px-4 py-3 text-xs text-amber-950">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" />
                  <div>
                    <strong className="font-bold">
                      前置门禁提示：直接点击「审核通过」将被合规校验拦截
                    </strong>
                    <p className="mt-0.5 text-amber-900/90">
                      {badWeightPoints.length > 0
                        ? `存在 ${badWeightPoints.length} 个指标点权重和不为 1.00（${badWeightPoints.slice(0, 4).map((p) => p.id).join("、")}）；`
                        : ""}
                      {missingObjMappingCount > 0
                        ? `尚有 ${missingObjMappingCount} 处课程 OBJ 分配权重未核定；`
                        : ""}
                      建议点击「退回专业修订」，通知专业管理员补齐后再重新送审。
                    </p>
                  </div>
                </div>
              </div>
            )}

          {/* 步骤 01 底部审批栏 */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
            {planApproved ? (
              <>
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                  <CheckCircle2 className="size-4" />
                  该届次培养方案已通过院级审核，可直接推进步骤 02。
                </span>
                <button
                  type="button"
                  className={primaryBtn}
                  onClick={() => setStep(2)}
                >
                  进入步骤 02：课程复核与跨院审批 →
                </button>
              </>
            ) : planPending && state.approval?.by===currentUserId ? <p>须由其他管理员审核本人提交的方案。</p> : planPending && collegeManager ? (
              <>
                <input
                  type="text"
                  className="min-w-[260px] flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-sky-500"
                  value={planReason}
                  onChange={(e) => setPlanReason(e.target.value)}
                  placeholder="填写院级审核意见…"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    className={dangerBtn}
                    onClick={() => void handlePlanDecision(false)}
                  >
                    <RotateCcw className="size-3.5" />
                    退回专业修订
                  </button>
                  <button
                    type="button"
                    disabled={busy || !!badWeightPoints.length || !!missingObjMappingCount}
                    className={primaryBtn}
                    onClick={() => void handlePlanDecision(true)}
                  >
                    <CheckCircle2 className="size-3.5" />
                    审核通过并复核课程 →
                  </button>
                </div>
              </>
            ) : (
              <>
                <span className="text-xs text-amber-800">
                  {planPending
                    ? "培养方案待复核，请由院级管理员审定。"
                    : state.approval?.status === "已退回"
                      ? "培养方案已退回，等待专业管理员修订后重新送审。"
                      : "培养方案待报送，等待专业管理员提交院级审核。"}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className={btnCls}
                    onClick={() => onNavigate("plan")}
                  >
                    前往培养方案页
                  </button>
                  <button
                    type="button"
                    className={primaryBtn}
                    onClick={() => setStep(2)}
                  >
                    先查看步骤 02 →
                  </button>
                </div>
              </>
            )}
          </div>
        </section>
      )}

      {/* ==================== STEP 02：课程复核与跨院审批 ==================== */}
      {step === 2 && (
        <section className={cardCls + " space-y-5"}>
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h3 className="flex items-center gap-2 text-base font-extrabold text-slate-900">
                <ClipboardCheck className="size-4 text-indigo-600" />
                步骤 02 · 课程目标结果复核与跨院协作确认
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                可批量通过 {reviewablePendingNames.length} 门，已排除 {pendingReviewCourses.length-reviewablePendingNames.length} 门异常或需其他管理员复核的课程。
              </p>
            </div>
            {planApproved && reviewablePendingNames.length > 0 && !reportPublished && (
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

          <div className="grid gap-3 md:grid-cols-3">
            <div
              className={
                "rounded-xl border p-3.5 " +
                (allCoursesApproved
                  ? "border-emerald-200 bg-emerald-50/50"
                  : "border-amber-200 bg-amber-50/50")
              }
            >
              <div className="text-xs font-semibold text-slate-500">
                课程复核通过率
              </div>
              <div
                className={
                  "mt-1 text-lg font-extrabold tabular-nums " +
                  (allCoursesApproved ? "text-emerald-700" : "text-amber-700")
                }
              >
                {approvedCourseCount} / {flow.required.length}（{reviewPct}%）
              </div>
              <p className="mt-0.5 text-[11px] text-slate-600">
                待复核 {pendingReviewCourses.length} 门 · 全部通过后方可发布
              </p>
            </div>

            <div
              className={
                "rounded-xl border p-3.5 " +
                (uncheckedExceptions.length === 0
                  ? "border-emerald-200 bg-emerald-50/50"
                  : "border-rose-200 bg-rose-50/50")
              }
            >
              <div className="text-xs font-semibold text-slate-500">
                特殊学籍逐人核对
              </div>
              <div
                className={
                  "mt-1 text-lg font-extrabold tabular-nums " +
                  (uncheckedExceptions.length === 0
                    ? "text-emerald-700"
                    : "text-rose-700")
                }
              >
                {uncheckedExceptions.length} 条待确认
              </div>
              <p className="mt-0.5 text-[11px] text-slate-600">
                免修、缺成绩与名单差异均须逐人核对确认
              </p>
            </div>

            <div
              className={
                "rounded-xl border p-3.5 " +
                (pendingHomeCollabs.length + pendingPartnerCollabs.length === 0
                  ? "border-emerald-200 bg-emerald-50/50"
                  : "border-amber-200 bg-amber-50/50")
              }
            >
              <div className="text-xs font-semibold text-slate-500">
                跨院协作待处理
              </div>
              <div
                className={
                  "mt-1 text-lg font-extrabold tabular-nums " +
                  (pendingHomeCollabs.length + pendingPartnerCollabs.length ===
                  0
                    ? "text-emerald-700"
                    : "text-amber-700")
                }
              >
                {pendingHomeCollabs.length} 待本院 ·{" "}
                {pendingPartnerCollabs.length} 待外院
              </div>
              <p className="mt-0.5 text-[11px] text-slate-600">
                专业发起的跨院协作须先经本院确认后流转
              </p>
            </div>
          </div>

          {/* 待本院确认的跨院协作快速处理 */}
          {pendingHomeCollabs.length > 0 && collegeManager && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4">
              <div className="mb-2 text-xs font-bold text-amber-900">
                待本院确认的跨院协作（{pendingHomeCollabs.length} 条）
              </div>
              <div className="space-y-2">
                {pendingHomeCollabs.map((t) => (
                  <div
                    key={t.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 text-xs"
                  >
                    <div>
                      <strong>{t.course}</strong> →{" "}
                      {partners.find((p) => p.id === t.collegeId)?.name ??
                        "协作学院"}
                      <span className="ml-2 text-slate-500">{t.reason}</span>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      className={primaryBtn + " px-3 py-1.5"}
                      onClick={() =>
                        void onMutate({
                          action: "resolveCooperation",
                          cycleId: cycle.id,
                          requestId: t.id,
                          decision: "confirmHome",
                          reason: "院级审批向导本院确认并提交协作学院",
                        })
                      }
                    >
                      本院确认并转交 →
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {!planApproved && <p className="text-xs text-amber-800">请先完成培养方案审核，再复核课程。</p>}
          <button className={btnCls} onClick={()=>setMatrix(!matrix)}>{matrix?"切换为表格":"切换为课程矩阵"}</button>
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

          {matrix ? <CollegeCourseMatrix rows={visibleCourses} state={state} cycle={cycle} busy={busy} report={report} entries={entries}
            review={planApproved && !reportPublished && collegeManager && !(reportPendingPublish && cycle.submittedBy===currentUserId) ? handleSingleReview : undefined}/> :
          <div className="max-h-96 overflow-auto rounded-xl border border-slate-100">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">支撑课程</th>
                  <th className="px-3 py-2.5 font-semibold">数据来源</th>
                  <th className="px-3 py-2.5 font-semibold">目标均值</th>
                  <th className="px-3 py-2.5 font-semibold">OBJ 计算详情</th>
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
                    <td className="px-3 py-2.5 text-slate-500">{r.source}</td>
                    <td className="px-3 py-2.5 font-semibold text-slate-700 tabular-nums">
                      {r.avg !== null ? r.avg.toFixed(4) : "—"}
                    </td>
                    <td className="px-3 py-2.5"><div className="flex flex-wrap gap-2">
                      {r.course.goals.map(g=><ObjectiveLink key={g.id} course={r.course.name} goal={g.id}/>)}
                    </div></td>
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
                      {planApproved && !reportPublished && r.canReview ? (
                        <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                          <button
                            type="button"
                            disabled={busy}
                            className="rounded-lg bg-sky-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-sky-800"
                            onClick={() =>
                              void handleSingleReview(r.course.name, true)
                            }
                          >
                            通过
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            className="rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                            onClick={() =>
                              void handleSingleReview(r.course.name, false)
                            }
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
          </div>}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
            <button type="button" className={btnCls} onClick={() => setStep(1)}>
              ← 返回步骤 01
            </button>
            <button
              type="button"
              className={primaryBtn}
              onClick={() => setStep(3)}
            >
              进入步骤 03：审定毕业要求达成度 →
            </button>
          </div>
        </section>
      )}

      {/* ==================== STEP 03：达成度审核发布 ==================== */}
      {step === 3 && (
        <section className={cardCls + " space-y-5"}>
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h3 className="flex items-center gap-2 text-base font-extrabold text-slate-900">
                <GraduationCap className="size-4 text-indigo-600" />
                步骤 03 · 毕业要求达成度最终审定与正式发布
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                发布后将锁定本年度计算快照，并实时自动同步上报至校级驾驶舱监管。
              </p>
            </div>
            <button
              type="button"
              className={btnCls}
              onClick={() => onNavigate("overview",{view:"detail"})}
            >
              查看完整图表与指标点矩阵 ↗
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span>培养方案 {planApproved?"已通过":"待审批"} · 已复核 {flow.fraction} 门 · 成绩来源异常 {sourceProblems.length} 项 · 跨院待办 {pendingHomeCollabs.length+pendingPartnerCollabs.length} 项 · 学籍待核对 {uncheckedExceptions.length} 项</span>
            <button type="button" className={btnCls} onClick={()=>onNavigate("improvement")}>查看两期对比与达标线</button>
          </div>
          <div className="overflow-x-auto rounded-xl border border-slate-100 bg-slate-50/50 p-4">
            <div
              className="grid h-40 min-w-[600px] items-end gap-2 border-b border-slate-200 pb-1"
              style={{
                gridTemplateColumns: `repeat(${report.requirements.length}, minmax(40px, 1fr))`,
              }}
            >
              {report.requirements.map((req) => {
                const v = req.value;
                const h = v !== null ? Math.max(8, Math.round(v * 115)) : 8;
                const warn = v !== null && v < state.threshold;
                return (
                  <div
                    key={req.id}
                    className="flex h-full flex-col items-center justify-end gap-1"
                    title={`${req.id}. ${req.name}：${v !== null ? v.toFixed(4) : "待完成"}`}
                  >
                    <span
                      className={
                        "text-[10.5px] font-bold tabular-nums " +
                        (v === null
                          ? "text-slate-400"
                          : warn
                            ? "text-orange-600"
                            : "text-slate-700")
                      }
                    >
                      {v !== null ? v.toFixed(2) : "—"}
                    </span>
                    <div
                      className={
                        "w-6 rounded-t-md " +
                        (v === null
                          ? "bg-slate-200"
                          : warn
                            ? "bg-orange-500"
                            : "bg-sky-700")
                      }
                      style={{ height: `${h}px` }}
                    />
                    <span className="text-[10.5px] font-bold text-slate-500">
                      GR{req.id}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5">
              <div className="text-xs font-semibold text-slate-500">
                本期最低毕业要求{minimum !== null && report.minimum == null && "（试算）"}
              </div>
              <div className="mt-1 text-lg font-extrabold text-slate-900 tabular-nums">
                {minimum !== null
                  ? `${minimum.toFixed(4)}（GR${weakestReq?.id ?? ""}）`
                  : "待完成"}
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500">
                达标阈值 {state.threshold.toFixed(2)} · 最低指标点{" "}
                {weakestReq?.minimum.join("、") || "—"}
              </p>
            </div>

            <div
              className={
                "rounded-xl border p-3.5 " +
                (checks.ready
                  ? "border-emerald-200 bg-emerald-50/50"
                  : "border-amber-200 bg-amber-50/50")
              }
            >
              <div className="text-xs font-semibold text-slate-500">
                发布条件检查
              </div>
              <div
                className={
                  "mt-1 text-lg font-extrabold " +
                  (checks.ready
                    ? "text-emerald-700"
                    : "text-amber-700")
                }
              >
                {checks.ready
                  ? "数据核对通过 ✓"
                  : "尚有待核对项"}
              </div>
              <p className="mt-0.5 text-[11px] text-slate-600">
                {checks.ready ? "方案、课程及数据来源已核对" : checks.issues.join(" · ")}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5">
              <div className="text-xs font-semibold text-slate-500">
                报告审批阶段
              </div>
              <div className="mt-1 text-lg font-extrabold text-sky-800">
                {cycle.locked ? "已归档" : (cycle.phase ?? "采集中")}
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {reportPublished
                  ? "已正式发布并同步至校级驾驶舱"
                  : reportPendingPublish
                    ? "专业端已送审，等待院级最终发布"
                    : "待专业管理员在达成度页提交院级审核"}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
            {reportPublished ? (
              <>
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                  <CheckCircle2 className="size-4" />
                  {cycle.name} 毕业要求达成度报告已正式发布，可进入步骤 04 归档。
                </span>
                <button
                  type="button"
                  className={primaryBtn}
                  onClick={() => setStep(4)}
                >
                  进入步骤 04：归档与持续改进督办 →
                </button>
              </>
            ) : reportPendingPublish && cycle.submittedBy===currentUserId ? <p>请由其他院级管理员终审本人提交的报告。</p> : reportPendingPublish && collegeManager ? (
              <>
                <input
                  type="text"
                  className="min-w-[260px] flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-sky-500"
                  value={publishReason}
                  onChange={(e) => setPublishReason(e.target.value)}
                  placeholder="填写院级发布意见…"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    className={dangerBtn}
                    onClick={() => void handleReportWorkflow("return")}
                  >
                    <RotateCcw className="size-3.5" />
                    退回专业补正
                  </button>
                  <button
                    type="button"
                    disabled={busy || !checks.ready}
                    className={primaryBtn}
                    onClick={() => void handleReportWorkflow("publish")}
                  >
                    <CheckCircle2 className="size-3.5" />
                    审核通过并正式发布 →
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="flex flex-col gap-1 text-xs text-amber-900">
                  <span className="inline-flex items-center gap-1.5 font-bold">
                    <AlertTriangle className="size-3.5 text-amber-600" />
                    当前暂不可执行院级正式发布，卡点定位如下：
                  </span>
                  <span className="text-[11px] text-amber-800">
                    {!planApproved ? "① 培养方案尚未通过步骤 01 审批；" : ""}
                    {!allCoursesApproved
                      ? `② 课程复核进度 ${approvedCourseCount}/${flow.required.length} 门（尚有未通过课程）；`
                      : ""}
                    {sourceProblems.length > 0
                      ? `③ 存在 ${sourceProblems.length} 项正式成绩来源异常；`
                      : ""}
                    {checks.ready
                      ? "请等待专业管理员在「达成预览与报告」提交评价报告终审。"
                      : "请先完成上述前置节点，再由专业端提交院级终审。"}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {!planApproved && (
                    <button
                      type="button"
                      className={btnCls}
                      onClick={() => setStep(1)}
                    >
                      去步骤 01 审定方案
                    </button>
                  )}
                  <button
                    type="button"
                    className={btnCls}
                    onClick={() => setStep(2)}
                  >
                    ← 返回步骤 02 复核课程
                  </button>
                </div>
              </>
            )}
          </div>
        </section>
      )}

      {/* ==================== STEP 04：归档与持续改进督办 ==================== */}
      {step === 4 && (
        <section className={cardCls + " space-y-5"}>
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h3 className="flex items-center gap-2 text-base font-extrabold text-slate-900">
                <Archive className="size-4 text-indigo-600" />
                步骤 04 · 正式归档冻结与持续改进（PDCA）督办
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                归档后保留本批次正式结果，可继续跟踪改进任务。
                {cycle.snapshot && <span className="block">发布于 {new Date(cycle.snapshot.publishedAt).toLocaleString("zh-CN")} · {cycle.snapshot.plan.version} · 成绩来源版本 {Array.isArray(cycle.sourceVersions)?cycle.sourceVersions.length:0} 项</span>}
                {cycle.archivedAt && <span className="block">归档于 {new Date(cycle.archivedAt).toLocaleString("zh-CN")}</span>}
              </p>
            </div>
            <button
              type="button"
              disabled={busy || !reportPublished}
              className={btnCls}
              onClick={onExportReport}
            >
              <Download className="size-3.5" />
              导出正式评价报告
            </button>
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            <div
              className={
                "rounded-xl border p-3.5 " +
                (reportArchived
                  ? "border-emerald-200 bg-emerald-50/50"
                  : "border-sky-200 bg-sky-50/50")
              }
            >
              <div className="text-xs font-semibold text-slate-500">
                年度快照归档状态
              </div>
              <div
                className={
                  "mt-1 text-lg font-extrabold " +
                  (reportArchived ? "text-emerald-700" : "text-sky-800")
                }
              >
                {reportArchived
                  ? "已归档冻结 ✓"
                  : reportPublished
                    ? "已发布 · 待归档"
                    : "待步骤 03 发布"}
              </div>
              <p className="mt-0.5 text-[11px] text-slate-600">
                归档后自动作为历年对比基准，不锁死新建下一届独立方案
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5">
              <div className="text-xs font-semibold text-slate-500">
                重点关注薄弱项
              </div>
              <div className="mt-1 text-lg font-extrabold text-slate-900">
                {weakestReq
                  ? `GR${weakestReq.id}（${weakestReq.value.toFixed(4)}）`
                  : "暂无"}
              </div>
              <p className="mt-0.5 text-[11px] text-slate-600">
                最低指标点：{weakestReq?.minimum.join("、") || "—"}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5">
              <div className="text-xs font-semibold text-slate-500">
                持续改进任务进度
              </div>
              <div className="mt-1 text-lg font-extrabold text-slate-900 tabular-nums">
                {(cycle.tasks ?? []).filter((t) => t.done).length} /{" "}
                {(cycle.tasks ?? []).length} 已验收
              </div>
              <p className="mt-0.5 text-[11px] text-slate-600">
                可前往「本院持续改进督办」验收教师提交的整改反馈
              </p>
            </div>
          </div>

          {weakestCourseCandidates.length > 0 && (
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4">
              <div className="mb-2 text-xs font-bold text-slate-800">
                薄弱指标点（{weakestReq?.minimum.join("、")}）关联支撑课程快捷督办
              </div>
              <div className="flex flex-wrap gap-2">
                {weakestCourseCandidates.map((c) => (
                  <button
                    key={c.name}
                    type="button"
                    disabled={busy || !c.teacherId || !c.sourceCourseId}
                    onClick={() => void handleAssignTask(c.name)}
                    className={btnCls}
                    title={
                      !c.teacherId || !c.sourceCourseId
                        ? "需先关联任课教师与教学课程后才可分派整改任务"
                        : `向《${c.name}》分派持续改进任务`
                    }
                  >
                    分派《{c.name}》改进任务
                    <ArrowRight className="size-3" />
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
            <button type="button" className={btnCls} onClick={() => setStep(3)}>
              ← 返回步骤 03
            </button>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={btnCls}
                onClick={() => onNavigate("improvement")}
              >
                前往本院持续改进督办 ↗
              </button>
              {!reportArchived && (
                <button
                  type="button"
                  disabled={
                    busy ||
                    !collegeManager ||
                    !reportPublished ||
                    !report.ready ||
                    sourceProblems.length > 0
                  }
                  className={emeraldBtn}
                  onClick={() => void handleArchive()}
                >
                  <Lock className="size-3.5" />
                  正式归档冻结 {cycle.name} 快照
                </button>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
