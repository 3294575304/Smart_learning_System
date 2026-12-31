"use client";
import { previewMinimum, publicationChecks, courseProgress } from "@/services/accreditation/helpers";
import { adminPrompt } from "@/components/ui/admin-dialog";
import { approvalFlow } from "@/services/accreditation/approval-flow";
import { pendingPlanHint } from "@/services/accreditation/wizard-progress";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  ChartColumn,
  CheckCircle2,
  ClipboardCheck,
  FileCheck2,
  Sparkles,
  University,
} from "lucide-react";
import type { readAccreditation } from "@/services/accreditation/service";
type Data = Awaited<ReturnType<typeof readAccreditation>>;
type Props = {
  data: Data;
  tab: string;
  save: (input: Record<string, unknown>) => Promise<boolean>;
  open: (
    tab: string,
    id?: string,
    cycle?: string,
    extraParams?: Record<string, string | undefined>,
  ) => void;
  busy: boolean;
  readOnly?: boolean;
};
const card =
  "rounded-xl border border-slate-200 bg-white p-5 text-sm shadow-sm";
const btn =
  "rounded-lg border border-slate-200 px-3 py-2 text-sm text-sky-700 hover:bg-sky-50 disabled:opacity-40";
const primary = btn + " !bg-sky-700 !text-white";
const line =
  "flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 py-3 last:border-none";
export function Workflow({
  data,
  tab,
  save,
  open,
  busy,
  readOnly = false,
}: Props) {
  const w = data.workspace;
  if (!w) return null;
  const s = w.state,
    c = s.cycles.find((x) => x.id === w.cycleId)!;
  const user = data.user.id;
  const flow = approvalFlow(s,c,w.report,w.statuses,w.sourceProblems);
  const status = Object.fromEntries(flow.required.map(name=>[name,w.statuses[name]]));
  const minimum = previewMinimum(w.report);
  const checks = publicationChecks(s,c,w.report,status,w.sourceProblems);
  const {waitingSource} = courseProgress(s,c);
  const phase = c.phase === "历史补录" ? "历史补录" : c.locked ? "已归档" : (c.phase ?? "采集中");
  const admin = data.user.role === "ADMIN";
  const isCollegeOnly = !admin && w.collegeManager;
  const college = data.workspaces.find((x) => x.id === w.id)?.collegeId;
  const section = admin ? "全校" : w.collegeManager ? "本院" : "本专业";
  const summary = data.summaries.filter(
    (r) =>
      r.name === c.name &&
      (admin ||
        (w.collegeManager
          ? data.workspaces.some(
              (x) => x.id === r.id && x.collegeId === college,
            )
          : r.id === w.id)),
  );
  const names = (id: string) =>
    data.teachers.find((t) => t.id === id)?.name ?? "未分配";
  const submit = async (
    input: Record<string, unknown>,
    promptText = "请填写操作依据或审核意见",
  ) => {
    const reason = await adminPrompt({
      title: promptText,
      label: "操作依据 / 审核意见",
      inputType: "textarea",
      placeholder: "请填写具体原因或依据（将写入审计记录）…",
      confirmLabel: "确认提交",
    });
    if (!reason) return;
    await save({ cycleId: c.id, ...input, reason });
  };
  if (tab === "home") {
    const total = summary.reduce((a, b) => a + b.total, 0),
      received = summary.reduce((a, b) => a + b.received, 0);
    const isSingleMajorView = !admin && !w.collegeManager;
    const reviewed = Object.values(status).filter((x) => x === "通过").length;
    const pendingReview = Object.values(status).filter(
      (x) => x === "待复核",
    ).length;
    const returnedCount = Object.values(status).filter(
      (x) => x === "退回",
    ).length;
    const unsubmittedCount = Object.values(status).filter(
      (x) => x === "待报送",
    ).length;
    const percent =
      flow.required.length > 0
        ? Math.round((100 * reviewed) / flow.required.length)
        : 0;
    const readyPointCount = w.report.points.filter(
      (p) => p.value != null,
    ).length;
    const scoredReqs = w.report.requirements.filter((r) => r.value != null);
    const passReqCount = scoredReqs.filter(
      (r) => (r.value ?? 0) >= s.threshold,
    ).length;
    const warnReqCount = scoredReqs.length - passReqCount;
    const isCycleArchived = Boolean(c.locked);
    const isPlanFinalized =
      isCycleArchived || (s.confirmed && s.approval?.status === "已通过");
    const planLabel = isCycleArchived
      ? "历史归档"
      : isPlanFinalized
        ? "已定版生效"
        : s.approval?.status === "待审核"
          ? "待院级审核"
          : s.approval?.status === "已退回" ? "已退回" : "草稿（待定版）";

    if (isSingleMajorView) {
      const courseTotal = Math.max(1, flow.required.length);
      const pApproved = Math.round((100 * reviewed) / courseTotal);
      const pPending = Math.round((100 * pendingReview) / courseTotal);
      const pReturned = Math.round((100 * returnedCount) / courseTotal);
      const stop1 = pApproved;
      const stop2 = Math.min(100, stop1 + pPending);
      const stop3 = Math.min(100, stop2 + pReturned);

      const pendingHint = pendingPlanHint(s,c);
      const nextAction = c.phase === "历史补录"
        ? {badge:"历史补录",badgeClass:"bg-slate-100 text-slate-700",title:"本届次为历史汇总数据",desc:"仅展示已补录的毕业要求结果，不含逐课报送记录。",cta:"查看历史报告",to:"improvement"}
        : c.phase === "已发布" && !c.locked
        ? {badge:"已发布",badgeClass:"bg-emerald-100 text-emerald-800",title:"评价报告已发布，等待归档",desc:"已发布结果已冻结，可查看报告。",cta:"查看报告",to:"improvement"}
        : isCycleArchived
        ? {
            badge: "历史归档",
            badgeClass: "bg-slate-100 text-slate-700",
            title: `${c.name} 已完成评价并归档封存`,
            desc: "该批次培养方案与达成度数据已只读封存，可随时查阅或导出正式评价报告。",
            cta: "查看归档报告",
            to: "report",
          }
        : c.phase === "院级审核"
          ? {
              badge: "院级终审锁定",
              badgeClass: "bg-amber-100 text-amber-800",
              title: `${c.name} 达成度报告已提交院级终审，当前锁定只读`,
              desc: "责任节点：院级管理员。审核期间暂不可修改方案或课程得分；如需补充修订，请联系院级管理员在「院级审批向导」中退回补正。",
              cta: "查看达成度报告",
              to: "overview",
            }
          : s.approval?.status === "待审核"
            ? {
                badge: "等待院级审核",
                badgeClass: "bg-amber-100 text-amber-800",
                title: `培养方案（${s.version}）已送交院级审核`,
                desc: pendingHint.message,
                cta: pendingHint.label,
                to: pendingHint.step ? "wizard" : "courses",
                step: pendingHint.step,
              }
            : s.approval?.status === "已退回"
              ? {
                  badge: "院级已退回",
                  badgeClass: "bg-rose-100 text-rose-800",
                  title: `培养方案（${s.version}）被院级退回修订`,
                  desc: `退回说明：${s.approval.reason || "请核对指标点权重与课程支撑关系后重新提交院级审核。"}`,
                  cta: "前往集中审核",
                  step: "4",
                  to: "wizard",
                }
              : !isPlanFinalized
        ? {
            badge: "建议下一步",
            badgeClass: "bg-amber-100 text-amber-800",
            title: `培养方案（${s.version}）尚未定版`,
            desc: `请核对指标点权重及目标映射，前往「培养方案与大纲」提交院级审核后即可作为本学期评价基准。`,
            cta: "去提交培养方案审核",
            to: "plan",
          }
        : returnedCount > 0
          ? {badge:"课程退回",badgeClass:"bg-rose-50 text-rose-800",title:returnedCount+" 门课程待补正",desc:"请根据退回意见核对相关课程，补正后由学院重新复核。",cta:"查看退回课程",to:"courses"}
        : checks.ready
          ? {badge:"评价报告",badgeClass:"bg-sky-50 text-sky-800",title:c.phase==="已退回"?"报告已退回，请根据意见补正后重新提交":"全部支撑课程已复核，可提交评价报告终审",desc:"核对评价结果后，请由专业管理员提交院级终审。",cta:"核对评价报告",to:"wizard",step:"5"}
        : waitingSource > 0
          ? {badge:"成绩待同步",badgeClass:"bg-amber-100 text-amber-800",title:`${waitingSource} 门已绑定课程待同步正式结果`,desc:"请核对成绩版本及目标映射，无需重复上传。",cta:"核对来源",to:"courses"}
        : received < total
          ? {
              badge: "待补齐数据",
              badgeClass: "bg-sky-100 text-sky-800",
              title: `还有 ${total - received} 门支撑课程未归集 OBJ 数据`,
              desc: "可通过「AI 评价向导」一次性上传汇总报告，或前往「课程目标达成数据」单课补录。",
              cta: "进入 AI 评价向导",
              to: "wizard",
            }
          : minimum === null
            ? { badge:"待核对", badgeClass:"bg-amber-100 text-amber-800", title:"课程已归集，仍有毕业要求未出分", desc:"请检查观测点、支撑权重和 OBJ 映射。", cta:"核对指标点", to:"points" }
          : warnReqCount > 0
            ? {
                badge: "达成预警",
                badgeClass: "bg-orange-100 text-orange-800",
                title: `${warnReqCount} 项毕业要求当前低于达标阈值（${s.threshold.toFixed(2)}）`,
                desc: "建议前往「毕业要求达成度」或「毕业要求评价报告」定位最低指标点并分派持续改进任务。",
                cta: "查看达成预警与报告",
                to: "improvement",
              }
            : {
                badge: "试算齐备",
                badgeClass: "bg-emerald-100 text-emerald-800",
                title: `全部 ${s.points.length} 个指标点已完成试算，当前全部达标`,
                desc:
                  pendingReview > 0
                    ? `尚有 ${pendingReview} 门课程处于待复核状态，可前往「课程目标达成数据」核对或查看完整图表。`
                    : "可前往「毕业要求达成度」查看柱状图/雷达图，或导出正式评价报告。",
                cta: "查看毕业要求达成度",
                to: "overview",
              };

      const majorTiles = [
        {
          label: "培养方案状态",
          value: planLabel,
          hint: isCycleArchived
            ? `已随 ${c.name} 封存 · ${s.points.length} 个指标点`
            : `${s.version} · ${s.points.length} 个指标点`,
          valueClass: isCycleArchived
            ? "text-slate-700"
            : isPlanFinalized
              ? "text-emerald-700"
              : "text-amber-700",
          iconClass: isCycleArchived
            ? "bg-slate-100 text-slate-600"
            : isPlanFinalized
              ? "bg-emerald-50 text-emerald-700"
              : "bg-amber-50 text-amber-700",
          icon: FileCheck2,
          to: "plan",
        },
        {
          label: "课程目标归集",
          value: `${received} / ${total}`,
          hint:
            received === total && total > 0
              ? "全部支撑课程已录入"
              : `归集率 ${Math.round((100 * received) / Math.max(1, total))}%`,
          valueClass: "text-slate-900",
          iconClass: "bg-sky-50 text-sky-700",
          icon: BookOpen,
          to: "courses",
        },
        {
          label: "课程复核状态",
          value: pendingReview > 0 ? `${pendingReview} 门待复核` : returnedCount ? `${returnedCount} 门已退回` : unsubmittedCount ? `${unsubmittedCount} 门待报送` : `已通过 ${reviewed} 门`,
          hint: `通过 ${reviewed} · 退回 ${returnedCount} · 待报送 ${unsubmittedCount}`,
          valueClass: reviewed < flow.required.length ? "text-amber-700" : "text-emerald-700",
          iconClass:
            pendingReview > 0
              ? "bg-amber-50 text-amber-700"
              : "bg-emerald-50 text-emerald-700",
          icon: ClipboardCheck,
          to: "courses",
        },
        {
          label: "毕业要求达成",
          value: `${passReqCount} / ${s.requirements.length} 项`,
          hint: `已试算指标点 ${readyPointCount}/${s.points.length} · 阈值 ${s.threshold.toFixed(2)}`,
          valueClass:
            warnReqCount > 0
              ? "text-orange-600"
              : scoredReqs.length === s.requirements.length && scoredReqs.length > 0
                ? "text-emerald-700"
                : "text-sky-700",
          iconClass:
            warnReqCount > 0
              ? "bg-orange-50 text-orange-600"
              : "bg-indigo-50 text-indigo-700",
          icon: ChartColumn,
          to: "overview",
        },
      ];

      const workflowSteps = [
        {step:"01",title:"培养方案审核",statusText:planLabel,done:flow.approved,to:"plan"},
        {step:"02",title:"课程数据复核",statusText:flow.fraction+" 门已通过",done:flow.reviewDone,to:"courses"},
        {step:"03",title:"评价报告终审发布",statusText:flow.published?"已发布":flow.stage,done:flow.published,to:"overview"},
        {step:"04",title:"归档与持续改进",statusText:flow.archived?"已归档":flow.published?"待学院归档":"待发布",done:flow.archived,to:"improvement"},
      ];

      return (
        <div className="space-y-4">
          {/* 4 张高信息密度单专业 KPI 卡片 */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {majorTiles.map((t) => (
              <button
                key={t.label}
                type="button"
                className={
                  card +
                  " group flex items-start justify-between gap-3 text-left transition hover:border-sky-300 hover:shadow-md"
                }
                onClick={() => open(t.to)}
              >
                <div className="min-w-0">
                  <span className="text-xs font-semibold text-slate-500">
                    {t.label}
                  </span>
                  <div
                    className={
                      "mt-1.5 truncate text-xl font-extrabold tabular-nums " +
                      t.valueClass
                    }
                  >
                    {t.value}
                  </div>
                  <p className="mt-1 truncate text-[11px] text-slate-400">
                    {t.hint}
                  </p>
                </div>
                <t.icon
                  className={
                    "size-10 shrink-0 rounded-xl p-2 transition group-hover:scale-105 " +
                    t.iconClass
                  }
                />
              </button>
            ))}
          </div>

          {/* 当前阶段智能引导条 */}
          <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-200/90 bg-gradient-to-r from-sky-50/80 via-white to-white px-5 py-3.5 shadow-xs">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={
                    "rounded-full px-2.5 py-0.5 text-[11px] font-bold " +
                    nextAction.badgeClass
                  }
                >
                  {nextAction.badge}
                </span>
                <strong className="text-sm font-bold text-slate-900">
                  {nextAction.title}
                </strong>
              </div>
              <p className="mt-1 text-xs text-slate-600">{nextAction.desc}</p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => open("wizard")}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-sky-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:brightness-105"
              >
                <Sparkles className="size-3.5" />
                AI 评价向导
              </button>
              <button
                type="button"
                onClick={() => open(nextAction.to, w.id, c.id, nextAction.step ? { step: nextAction.step } : undefined)}
                className="inline-flex items-center gap-1 rounded-xl border border-sky-200 bg-white px-3.5 py-2 text-xs font-semibold text-sky-800 transition hover:bg-sky-50"
              >
                {nextAction.cta}
                <ArrowRight className="size-3.5" />
              </button>
            </div>
          </section>

          {/* 中部双栏：左=11 项毕业要求实时达成分布，右=课程复核状态分布 */}
          <div className="grid gap-4 xl:grid-cols-[1.5fr_1fr]">
            <section className={card}>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    毕业要求实时达成概览 · {c.name}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    基于已录入课程 OBJ 按培养方案权重实时试算（达标阈值{" "}
                    {s.threshold.toFixed(2)}，点击任意项查看详细算式）。
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => open("overview")}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:underline"
                >
                  完整图表与矩阵
                  <ArrowRight className="size-3.5" />
                </button>
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {w.report.requirements.map((req) => {
                  const val = req.value;
                  const warn = val !== null && val < s.threshold;
                  return (
                    <button
                      key={req.id}
                      type="button"
                      onClick={() => open("overview")}
                      className={
                        "rounded-xl border px-3 py-2.5 text-left transition hover:border-sky-300 " +
                        (val === null
                          ? "border-dashed border-slate-200 bg-slate-50/70"
                          : warn
                            ? "border-orange-200 bg-orange-50/50"
                            : "border-slate-200/80 bg-white")
                      }
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate font-semibold text-slate-800">
                          {req.id}. {req.name.split(/[：:]/)[0]}
                        </span>
                        <span
                          className={
                            "shrink-0 font-extrabold tabular-nums " +
                            (val === null
                              ? "text-slate-400"
                              : warn
                                ? "text-orange-600"
                                : "text-sky-700")
                          }
                        >
                          {val !== null ? val.toFixed(4) : "待补录"}
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className={
                            "h-full rounded-full " +
                            (val === null
                              ? "bg-slate-200"
                              : warn
                                ? "bg-orange-500"
                                : "bg-sky-600")
                          }
                          style={{
                            width:
                              val !== null
                                ? `${Math.min(100, Math.round(val * 100))}%`
                                : "0%",
                          }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            <section className={card + " flex flex-col justify-between"}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    {s.name} · 课程复核分布
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    共 {flow.required.length} 门支撑课程，正式发布前需完成课程核验。
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => open("courses")}
                  className="shrink-0 text-xs font-semibold text-sky-700 hover:underline"
                >
                  去核对 →
                </button>
              </div>

              <div className="my-5 flex flex-wrap items-center justify-around gap-5">
                <div
                  className="grid size-32 place-items-center rounded-full"
                  style={{
                    background: `conic-gradient(#10b981 0% ${stop1}%, #0284c7 ${stop1}% ${stop2}%, #f43f5e ${stop2}% ${stop3}%, #e2e8f0 ${stop3}% 100%)`,
                  }}
                >
                  <div className="grid size-24 place-content-center rounded-full bg-white text-center shadow-inner">
                    <strong className="text-xl font-extrabold text-slate-900 tabular-nums">
                      {percent}%
                    </strong>
                    <span className="text-[11px] text-slate-500">复核通过率</span>
                  </div>
                </div>

                <div className="min-w-[140px] space-y-2 text-xs">
                  {(
                    [
                      ["通过", reviewed, "bg-emerald-500"],
                      ["待复核", pendingReview, "bg-sky-600"],
                      ["退回", returnedCount, "bg-rose-500"],
                      ["待报送", unsubmittedCount, "bg-slate-300"],
                    ] as const
                  ).map(([label, count, dotClass]) => (
                    <div
                      key={label}
                      className="flex items-center justify-between gap-5"
                    >
                      <span className="inline-flex items-center gap-2 text-slate-600">
                        <span
                          className={"size-2 rounded-full " + dotClass}
                        />
                        {label}
                      </span>
                      <strong className="font-bold text-slate-900 tabular-nums">
                        {count} 门
                      </strong>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-[11px] text-slate-500">
                {warnReqCount > 0 ? (
                  <span className="inline-flex items-center gap-1.5 font-medium text-orange-700">
                    <AlertTriangle className="size-3.5 shrink-0" />
                    当前有 {warnReqCount} 项毕业要求低于 {s.threshold.toFixed(2)}，建议优先核查对应支撑课程。
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-slate-600">
                    <CheckCircle2 className="size-3.5 shrink-0 text-emerald-600" />
                    数据来源涵盖汇总报告解析、手工录入与成绩台账直连。
                  </span>
                )}
              </div>
            </section>
          </div>

          {/* 底部：当前批次 4 阶段工作流里程碑 */}
          <section className={card}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">
                当前批次评价流程里程碑 · {s.name}（{s.version} / {c.name}）
              </h2>
              <span className="text-xs text-slate-500">
                负责人：{summary[0]?.managers.map(names).join("、") || "当前专业管理员"}
              </span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {workflowSteps.map((st) => (
                <button
                  key={st.step}
                  type="button"
                  onClick={() => open(st.to)}
                  className={
                    "flex items-center justify-between gap-3 rounded-xl border px-3.5 py-3 text-left transition hover:border-sky-300 hover:bg-sky-50/40 " +
                    (st.done
                      ? "border-emerald-200 bg-emerald-50/30"
                      : "border-slate-200 bg-white")
                  }
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className={
                        "flex size-7 shrink-0 items-center justify-center rounded-lg text-xs font-extrabold " +
                        (st.done
                          ? "bg-emerald-600 text-white"
                          : "bg-slate-100 text-slate-600")
                      }
                    >
                      {st.done ? "✓" : st.step}
                    </span>
                    <div>
                      <div className="text-xs font-bold text-slate-900">
                        {st.title}
                      </div>
                      <div
                        className={
                          "mt-0.5 text-[11px] font-semibold " +
                          (st.done ? "text-emerald-700" : "text-slate-500")
                        }
                      >
                        {st.statusText}
                      </div>
                    </div>
                  </div>
                  <ArrowRight className="size-3.5 shrink-0 text-slate-400" />
                </button>
              ))}
            </div>
          </section>
        </div>
      );
    }

    const collegeTotalCourses = summary.reduce((acc, r) => acc + r.total, 0);
    const collegeReceivedCourses = summary.reduce(
      (acc, r) => acc + r.received,
      0,
    );
    const collegeReportPct = collegeTotalCourses
      ? Math.round((collegeReceivedCourses / collegeTotalCourses) * 100)
      : 0;
    const collegeFilledManagers = summary.filter(
      (r) => r.managers.length > 0,
    ).length;
    const collegeTodos =
      !admin && w.collegeManager
        ? summary.flatMap((r) => {
            const wsName =
              data.workspaces.find((t) => t.id === r.id)?.name ?? "未命名专业";
            const items: Array<{
              key: string;
              kind: string;
              badgeClass: string;
              title: string;
              actionLabel: string;
              onClick: () => void;
            }> = [];
            if (r.plan === "待审核") {
              items.push({
                key: `${r.id}-plan`,
                kind: "方案待审",
                badgeClass:
                  "border-amber-200 bg-amber-50 text-amber-800",
                title: `${wsName}（${r.version}）培养方案待院级审核`,
                actionLabel: "去审核方案",
                onClick: () =>
                  open("approval", r.id, r.cycleId, { step: "1" }),
              });
            }
            if (r.plan==="已通过" && ["采集中","已退回"].includes(r.phase) && r.received>r.reviewed) {
              items.push({key:r.id+"-review",kind:"课程复核",badgeClass:"border-sky-200 bg-sky-50 text-sky-800",
                title:wsName+" · 已复核 "+r.reviewed+"/"+r.total+" 门，查看待复核和退回课程",
                actionLabel:"核对课程",onClick:()=>open("approval",r.id,r.cycleId,{step:"2"})});
            }
            if (r.phase === "已发布") {
              items.push({key:r.id+"-archive",kind:"待归档",badgeClass:"border-emerald-200 bg-emerald-50 text-emerald-800",
                title:wsName+" · 评价报告已发布",actionLabel:"查看归档",onClick:()=>open("approval",r.id,r.cycleId,{step:"4"})});
            }
            if (r.phase === "院级审核") {
              items.push({
                key: `${r.id}-report`,
                kind: "报告待审",
                badgeClass:
                  "border-indigo-200 bg-indigo-50 text-indigo-800",
                title: `${wsName}（${c.name}）达成度评价报告待审核发布`,
                actionLabel: "去审核发布",
                onClick: () =>
                  open("approval", r.id, r.cycleId, { step: "3" }),
              });
            }
            if (r.managers.length === 0) {
              items.push({
                key: `${r.id}-grant`,
                kind: "授权空缺",
                badgeClass:
                  "border-rose-200 bg-rose-50 text-rose-700",
                title: `${wsName} 尚未指定专业管理员`,
                actionLabel: "去授权",
                onClick: () => open("permissions", r.id, r.cycleId),
              });
            }
            return items;
          })
        : [];
    const totalPendingTodos = collegeTodos.length + data.inbox.length;
    const tiles = [
      {
        label: section + "在评专业",
        value: `${summary.length} 个`,
        hint: `管理员配置 ${collegeFilledManagers}/${summary.length}`,
        valueClass: "text-slate-900",
        iconClass: "bg-sky-50 text-sky-700",
        icon: University,
        to: isCollegeOnly ? "permissions" : "instances",
        subTab: undefined as string | undefined,
      },
      {
        label: section + "课程报告提交率",
        value: `${collegeReportPct}%`,
        hint: `已提交评价报告 ${collegeReceivedCourses} / ${collegeTotalCourses} 门`,
        valueClass: "text-sky-700",
        iconClass: "bg-indigo-50 text-indigo-700",
        icon: BookOpen,
        to: isCollegeOnly ? "overview" : "courses",
        subTab: isCollegeOnly ? "courses" : undefined,
      },
      {
        label: "院级待审核事项",
        value: `${totalPendingTodos} 项`,
        hint:
          totalPendingTodos > 0
            ? `含 ${collegeTodos.length} 院务 · ${data.inbox.length} 跨院`
            : "本院待办已清零",
        valueClass:
          totalPendingTodos > 0 ? "text-amber-700" : "text-emerald-700",
        iconClass:
          totalPendingTodos > 0
            ? "bg-amber-50 text-amber-700"
            : "bg-emerald-50 text-emerald-700",
        icon: ClipboardCheck,
        to: collegeTodos[0] ? "plan" : "overview",
        subTab: undefined as string | undefined,
      },
      {
        label: `${s.name} · 指标点就绪`,
        value: `${readyPointCount} / ${s.points.length}`,
        hint:
          minimum !== null
            ? `最低达成度${w.report.minimum == null ? "（试算）" : ""} ${minimum.toFixed(4)}（阈值 ${s.threshold.toFixed(2)}）`
            : `达标阈值 ${s.threshold.toFixed(2)}`,
        valueClass:
          readyPointCount === s.points.length && s.points.length > 0
            ? "text-emerald-700"
            : "text-slate-900",
        iconClass: "bg-emerald-50 text-emerald-700",
        icon: ChartColumn,
        to: "overview",
        subTab: undefined as string | undefined,
      },
    ];
    return (
      <div className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {tiles.map((t) => (
            <button
              key={t.label}
              type="button"
              className={
                card +
                " flex items-start justify-between gap-3 text-left transition hover:-translate-y-0.5 hover:border-sky-300"
              }
              onClick={() =>
                open(
                  t.to,
                  undefined,
                  undefined,
                  t.subTab ? { subTab: t.subTab } : undefined,
                )
              }
            >
              <div className="min-w-0">
                <span className="text-xs font-semibold text-slate-500">
                  {t.label}
                </span>
                <div
                  className={
                    "mt-2 text-2xl font-extrabold tabular-nums " + t.valueClass
                  }
                >
                  {t.value}
                </div>
                <p className="mt-1 truncate text-[11px] text-slate-500">
                  {t.hint}
                </p>
              </div>
              <span
                className={
                  "flex size-10 shrink-0 items-center justify-center rounded-xl " +
                  t.iconClass
                }
              >
                <t.icon className="size-5" />
              </span>
            </button>
          ))}
        </div>

        {!admin && w.collegeManager && (
          <section className={card}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-[15px] font-bold text-slate-900">
                  本院待审核与院务督办
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  聚焦需院级拍板审批的培养方案、达成度报告发布与管理员空缺专业，点击直达处理。
                </p>
              </div>
              <span
                className={
                  "rounded-full border px-2.5 py-0.5 text-xs font-semibold " +
                  (collegeTodos.length > 0
                    ? "border-amber-200 bg-amber-50 text-amber-800"
                    : "border-emerald-200 bg-emerald-50 text-emerald-700")
                }
              >
                {collegeTodos.length > 0
                  ? `${collegeTodos.length} 项待处理`
                  : "本院待办已清零"}
              </span>
            </div>
            {collegeTodos.length === 0 ? (
              <p className="rounded-xl border border-emerald-100 bg-emerald-50/50 px-3.5 py-2.5 text-xs text-emerald-800">
                当前本院所有专业均已配置管理员，无待审培养方案或待审达成度报告。
              </p>
            ) : (
              <div className="space-y-2">
                {collegeTodos.map((item) => (
                  <div
                    key={item.key}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/60 px-3.5 py-2.5"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={
                          "rounded-full border px-2 py-0.5 text-[11px] font-semibold " +
                          item.badgeClass
                        }
                      >
                        {item.kind}
                      </span>
                      <span className="text-xs font-semibold text-slate-800">
                        {item.title}
                      </span>
                    </div>
                    <button
                      type="button"
                      className={primary + " px-3 py-1.5 text-xs"}
                      onClick={item.onClick}
                    >
                      {item.actionLabel} →
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        <div className="grid gap-4 xl:grid-cols-[1.5fr_1fr]">
          <section className={card}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-[15px] font-bold text-slate-900">
                  {section}专业横向监管台账 · {c.name}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  同口径对比各专业方案审核状态、课程归集进度与报告阶段，支持一键进入审批或查看详情。
                </p>
              </div>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 tabular-nums">
                共 {summary.length} 个专业
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-y border-slate-200 bg-slate-50 text-[11px] text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold">专业 / 版本</th>
                    <th className="px-3 py-2.5 font-semibold">专业管理员</th>
                    <th className="px-3 py-2.5 font-semibold">培养方案</th>
                    <th className="px-3 py-2.5 font-semibold">课程归集</th>
                    <th className="px-3 py-2.5 font-semibold">报告状态</th>
                    <th className="px-3 py-2.5 text-right font-semibold">
                      快捷操作
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {summary.map((r) => {
                    const ws = data.workspaces.find((t) => t.id === r.id);
                    const pct = r.total
                      ? Math.round((100 * r.received) / r.total)
                      : 0;
                    const isCurrent = r.id === w.id;
                    return (
                      <tr
                        key={r.id}
                        className={
                          isCurrent
                            ? "bg-sky-50/50"
                            : "transition hover:bg-slate-50/70"
                        }
                      >
                        <td className="px-3 py-3">
                          <div className="font-bold text-slate-900">
                            {ws?.name ?? "未命名专业"}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {r.version}
                          </div>
                        </td>
                        <td className="px-3 py-3 text-slate-600">
                          {r.managers.length > 0 ? (
                            r.managers.map(names).join("、")
                          ) : (
                            <span className="font-semibold text-rose-600">
                              管理员空缺
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-3">
                          <span
                            className={
                              "inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold " +
                              (r.plan === "已通过"
                                ? "bg-emerald-50 text-emerald-700"
                                : r.plan === "待审核"
                                  ? "bg-amber-50 text-amber-800"
                                  : "bg-slate-100 text-slate-600")
                            }
                          >
                            {r.plan}
                          </span>
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex items-center gap-2">
                            <div className="h-2 w-20 overflow-hidden rounded-full bg-slate-100">
                              <div
                                className={
                                  "h-full rounded-full " +
                                  (pct >= 100
                                    ? "bg-emerald-500"
                                    : "bg-sky-600")
                                }
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <span className="font-semibold text-slate-700 tabular-nums">
                              {r.received}/{r.total}
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <span className="inline-flex rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-800">
                            {r.phase}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                            <button
                              type="button"
                              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800"
                              onClick={() => open("plan", r.id, r.cycleId)}
                            >
                              {r.plan === "待审核" ? "审核方案" : "查看方案"}
                            </button>
                            <button
                              type="button"
                              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800"
                              onClick={() => open("overview", r.id, r.cycleId)}
                            >
                              达成度
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-[11px] text-slate-400">
              仅汇总同名批次有效已报送课程（与校级驾驶舱及单专业明细保持同源口径）。
            </p>
          </section>

          <section className={card + " flex flex-col justify-between"}>
            <div>
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-[15px] font-bold text-slate-900">
                    当前聚焦：{s.name} · 复核进度
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {c.name} · 按最新正式成绩版本统计
                  </p>
                </div>
                <span className="rounded-full bg-sky-50 px-2.5 py-0.5 text-[11px] font-bold text-sky-800">
                  {percent}% 通过
                </span>
              </div>
              <div className="mt-5 flex flex-wrap items-center justify-around gap-5">
                <div
                  className="grid size-28 place-items-center rounded-full"
                  style={{
                    background:
                      "conic-gradient(#0284c7 " + percent + "%,#e2e8f0 0)",
                  }}
                >
                  <div className="grid size-20 place-content-center rounded-full bg-white text-center">
                    <strong className="text-lg font-extrabold text-slate-900 tabular-nums">
                      {percent}%
                    </strong>
                    <span className="text-[10.5px] text-slate-500">通过率</span>
                  </div>
                </div>
                <div className="min-w-[140px] space-y-2 text-xs">
                  {(
                    [
                      ["通过", "bg-sky-600", "text-slate-900"],
                      ["待复核", "bg-amber-500", "text-amber-700"],
                      ["退回", "bg-rose-500", "text-rose-700"],
                      ["待报送", "bg-slate-300", "text-slate-600"],
                    ] as const
                  ).map(([k, dot, cls]) => (
                    <div
                      key={k}
                      className="flex items-center justify-between gap-6"
                    >
                      <span className="inline-flex items-center gap-1.5 text-slate-600">
                        <i className={`inline-block size-2 rounded-full ${dot}`} />
                        {k}
                      </span>
                      <strong className={`tabular-nums ${cls}`}>
                        {Object.values(status).filter((x) => x === k).length} 门
                      </strong>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3.5 text-xs">
              <span className="text-slate-500">
                最低毕业要求达成度{minimum !== null && w.report.minimum == null && "（试算）"}：
                <strong className="ml-1 text-slate-900 tabular-nums">
                  {minimum !== null
                    ? minimum.toFixed(4)
                    : "待完成"}
                </strong>
              </span>
              <button
                type="button"
                className="font-semibold text-sky-700 hover:underline"
                onClick={() => open("overview")}
              >
                进入达成度审核 →
              </button>
            </div>
          </section>
        </div>
      </div>
    );
  }
  if (tab === "plan")
    return (
      <section className={card}>
        <div className={line}>
          <div className="flex flex-wrap items-center gap-2">
            <strong>培养方案 · {s.approval?.status ?? "草稿"}</strong>
            {s.approval?.reason && (
              <span className="text-xs text-slate-500">
                {s.approval.reason}
              </span>
            )}
          </div>
          {!readOnly && w.collegeManager && s.approval?.status === "待审核" && s.approval.by !== user && (
              <div className="flex gap-2">
                {[false, true].map((a) => (
                  <button
                    key={String(a)}
                    className={a ? primary : btn}
                    disabled={busy}
                    onClick={() =>
                      void submit({ action: "decision", approve: a })
                    }
                  >
                    {a ? "审核通过" : "退回修订"}
                  </button>
                ))}
              </div>
            )}
        </div>
        <p className="text-xs text-slate-500">
          {s.approval?.status === "待审核"
            ? w.collegeManager && !readOnly ? "方案已送审，请核对指标点与支撑课程后审批。" : "方案已送审，等待院级审核。"
            : s.approval?.status === "已通过"
              ? "当前培养方案已通过院级审核生效；如本批次尚未送审或归档，需修订时可点击下方「解除定版」退回草稿（修订后须重新送审）。"
              : "方案尚未定版，点击下方「提交院级审核」送审后，院级管理员可在此处执行「审核通过 / 退回修订」。"}
        </p>
      </section>
    );
  if (tab === "overview")
    return (
      <section className={card}>
        <div className={line}>
          <strong>
            {phase} · 方案{s.approval?.status ?? "未提交"}
          </strong>
          {!readOnly &&
            w.collegeManager &&
            c.phase === "院级审核" &&
            c.submittedBy !== user && (
              <div className="flex gap-2">
                {["return", "publish"].map((step) => (
                  <button
                    className={step === "publish" ? primary : btn}
                    key={step}
                    disabled={busy || (step === "publish" && !checks.ready)}
                    onClick={() => void submit({ action: "workflow", step })}
                  >
                    {step === "publish" ? "通过并发布" : "退回补正"}
                  </button>
                ))}
              </div>
            )}
        </div>
        <p className="mt-2 text-slate-500">
          阈值 {s.threshold} ·{" "}
          {c.phase === "历史补录" ? "历史汇总，无课程明细" : checks.ready || c.locked || c.phase === "已发布" ? "支撑课程已复核" : checks.issues.join(" · ")}
        </p>
      </section>
    );
  if (tab === "permissions") {
    if (!admin && w.collegeManager) return null;
    return (
      <section className={card}>
        <strong>{s.name} · 教师分工</strong>
        {[...new Set(s.courses.map((t) => t.teacherId).filter(Boolean))].map(
          (id) => (
            <p className={line} key={id}>
              {names(id)} ·{" "}
              {s.courses
                .filter((t) => t.teacherId === id)
                .map((t) => t.name)
                .join("、")}
            </p>
          ),
        )}
        <button className={btn + " mt-3"} onClick={() => open("plan")}>
          配置课程与教师
        </button>
      </section>
    );
  }
  return null;
}
