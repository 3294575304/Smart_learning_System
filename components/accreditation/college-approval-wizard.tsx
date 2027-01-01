"use client";
import { EvaluationBadge } from "@/components/accreditation/evaluation-status";
import { Fragment, useEffect, useRef, useState } from "react";
import { adminConfirm, adminPrompt } from "@/components/ui/admin-dialog";
import {
  approvalFlow,
  reviewBlock,
} from "@/services/accreditation/approval-flow";
import {
  archivePaused,
  canUnpublish,
} from "@/services/accreditation/attainment-review";
import type { Cycle, State } from "@/services/accreditation/schemas";
import type { Report } from "@/services/accreditation/calculation.mjs";
import { OptionalMaterials } from "./optional-materials";
import { getFiveStepSummary } from "@/services/accreditation/five-step-summary";
import { reviewSteps, stepLabels } from "./college-five-overview";
import { CollegeReturnIssues, type ReturnDraft } from "./college-return-issues";
import {
  ReviewFindings,
  CollegeReviewMaterials,
} from "./college-review-materials";
import {
  focusMatches,
  reviewFindings,
  returnSummary,
  type ReviewFocus,
  type ReviewItem,
} from "@/services/accreditation/review-guidance";
import { inspectMappings } from "@/services/accreditation/goal-matching";
import { ObjectiveLink } from "./objective-detail";
import Link from "next/link";

const button =
  "rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-sky-800 hover:bg-sky-50 disabled:opacity-50";
const primary =
  "rounded-full bg-gradient-to-r from-indigo-600 to-sky-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50";
const danger =
  "rounded-xl border border-rose-200 bg-white px-3 py-2 text-xs font-semibold text-rose-700 disabled:opacity-50";

export function CollegeApprovalWizard({
  state: sourceState,
  cycle,
  report,
  statuses,
  sourceProblems,
  currentUserId,
  busy,
  onMutate,
  onExportReport,
  onNavigate,
  focus: requested,
  openReturns = false,
  supervisionHref,
  onHistory = () => {},
  step: controlledStep,
  onStepChange,
  readOnly = false,
}: {
  step?: number;
  focus?: ReviewFocus;
  openReturns?: boolean;
  supervisionHref?: string;
  onHistory?: () => void;
  onStepChange?: (step: number, focus?: ReviewFocus) => void;
  readOnly?: boolean;
  state: State;
  cycle: Cycle;
  report: Report;
  statuses: Record<string, string>;
  sourceProblems: string[];
  currentUserId: string;
  busy: boolean;
  onMutate: (input: Record<string, unknown>) => Promise<boolean>;
  onExportReport: () => void;
  onNavigate: (
    section: string,
    options?: { subTab?: string; view?: string },
  ) => void;
}) {
  const frozen = cycle.phase === "已发布" || cycle.locked;
  const plan = (frozen && cycle.snapshot?.plan) || cycle.plan;
  const state = plan ? { ...sourceState, ...plan } : sourceState;
  const flow = approvalFlow(state, cycle, report, statuses, sourceProblems);
  const review = cycle.attainment;
  const [localStep, setLocalStep] = useState(5);
  const step =
    controlledStep && [1, 2, 3, 4, 5].includes(controlledStep)
      ? controlledStep
      : localStep;
  const [localFocus, setLocalFocus] = useState<ReviewFocus>();
  const target = onStepChange ? requested : (localFocus ?? requested);
  const focus =
    target && focusMatches(state, step, target) ? target : undefined;
  const pane = useRef<HTMLElement>(null);
  const point = focus?.pointId,
    course = focus?.course;
  useEffect(() => {
    if (!point && !course) return;
    const element = pane.current?.querySelector<HTMLElement>(
      "[data-review-target]",
    );
    if (!element) return;
    const frame = requestAnimationFrame(() => {
      element.scrollIntoView({ block: "center", inline: "nearest" });
      element.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [step, point, course]);
  const changeStep = (value: number, location?: ReviewFocus) => {
    setLocalStep(value);
    setLocalFocus(location);
    setSelected(undefined);
    onStepChange?.(value, location);
  };
  const [draft, setDraft] = useState<ReturnDraft[]>();
  const summary = getFiveStepSummary(state, cycle);
  const mappings = inspectMappings(state);
  const cards = reviewSteps(summary, state.points.length);
  const identity = [
    cycle.name,
    state.name,
    state.version + "培养方案",
    "达成度报告" + (review ? " V" + review.version : ""),
  ].join(" · ");
  const [selected, setSelected] = useState<number>();
  const rows = report.requirements;
  const confirmed = (id: number) =>
    flow.published ||
    (flow.submitted &&
      !!review?.acceptedAt &&
      !!review?.confirmed.includes(id));
  const current =
    rows.find((r) => point && r.points.includes(point)) ??
    rows.find((r) => r.id === selected) ??
    rows.find((r) => !confirmed(r.id)) ??
    rows[0];
  const reviewer =
    !readOnly && flow.submitted && currentUserId !== cycle.submittedBy;
  const reviewing = reviewer && !!review?.acceptedAt;
  const blocks = new Map(
    flow.required.map((name) => {
      const course = state.courses.find((c) => c.name === name);
      const reason = course
        ? reviewBlock(
            course,
            cycle,
            readOnly ? "" : currentUserId,
            sourceProblems,
          )
        : "缺少课程";
      return [name, reason] as const;
    }),
  );
  const findings = reviewFindings(
    state,
    summary,
    sourceProblems,
    flow.published || flow.historical || !reviewer ? new Map() : blocks,
    cycle,
    flow,
    report,
  );
  const blocked =
    !!flow.issues.length || (reviewer && [...blocks.values()].some(Boolean));
  const returnItems = flow.reportReturned ? review?.returnIssues : undefined;
  const extraReason =
    returnItems?.length &&
    cycle.reportReturnReason !== returnSummary(returnItems)
      ? cycle.reportReturnReason
      : undefined;
  const locate = (item: ReviewItem) => {
    const { course, pointId } = item;
    changeStep(item.step, course || pointId ? { course, pointId } : undefined);
  };
  const focusedItems = focus
    ? findings.filter(
        (i) =>
          i.step === step &&
          i.course === course &&
          (step < 4 || i.pointId === point),
      )
    : [];
  const focusNote = point && focusedItems.length > 0 && (
    <div className="space-y-1 rounded-md border-l-4 border-sky-600 bg-sky-50 px-3 py-2 text-left leading-5 wrap-anywhere text-sky-900">
      {focusedItems.map((item, index) => (
        <p key={index}>
          <strong className="mr-2">
            {item.kind === "return" ? "补正意见" : "核对事项"}
          </strong>
          {item.reason}
        </p>
      ))}
    </div>
  );
  const reviewStatus =
    flow.submitted && flow.reviewDone && blocked
      ? "复核完成 · 待处理异常"
      : flow.submitted && !review?.acceptedAt
        ? "待学院受理"
        : flow.reportReturned
          ? "已退回 · 等待专业补正"
          : flow.stage;
  const blockers = (id: number) =>
    mappings
      .filter(
        (r) => r.point.id.startsWith(id + "-") && blocks.get(r.support.course),
      )
      .map((r) => r.support.course + " · " + blocks.get(r.support.course));
  const batch = rows
    .filter(
      (r) =>
        !confirmed(r.id) &&
        r.value != null &&
        r.value >= state.threshold &&
        !blockers(r.id).length,
    )
    .map((r) => r.id);
  const blockedCourses = [...blocks.values()].filter(Boolean);
  const pendingLow = rows.filter(
    (r) => !confirmed(r.id) && r.value != null && r.value < state.threshold,
  );
  const save = (step: string, reason: string, data = {}) =>
    onMutate({ action: "workflow", cycleId: cycle.id, step, reason, ...data });
  function sendBack(pointId?: string) {
    if (pointId) setDraft([{ step: 4, pointId, reason: "" }]);
    else if (step === 2 || step === 3)
      setDraft([{ step, course: focus?.course, reason: "" }]);
    else if (step === 4)
      setDraft([
        { step: 4, pointId: focus?.pointId, course: focus?.course, reason: "" },
      ]);
    else setDraft([{ reason: "" }]);
  }
  async function confirm(ids: number[]) {
    const low = rows.some(
      (r) => ids.includes(r.id) && r.value != null && r.value < state.threshold,
    );
    let reason = "已核对分值、课程目标及支撑证据";
    if (low) {
      const note = await adminPrompt({
        title: "确认未达标要求 " + ids[0],
        message: identity + "。保留实际分值，请填写改进措施和复查安排。",
        label: "改进意见",
        inputType: "textarea",
        required: true,
        confirmLabel: "确认本项",
      });
      if (!note?.trim()) return;
      reason = note.trim();
    } else if (
      !(await adminConfirm({
        title: "确认毕业要求 " + ids.join("、") + "？",
        message:
          identity +
          "。请确保已核对所选要求下的全部指标点、课程权重与成绩来源。",
        confirmLabel: "确认复核",
      }))
    )
      return;
    if (await save("confirm", reason, { requirements: ids }))
      setSelected(undefined);
  }
  async function unpublish() {
    const reason = await adminPrompt({
      title: "撤销本次发布？",
      message:
        identity +
        "。撤销后，本届结果恢复为草稿，原成绩和历次审核记录保留。专业管理员可重新上传培养方案和教学大纲，修改后需重新送审。",
      label: "撤销原因（选填）",
      placeholder: "说明需要专业管理员修改的内容",
      inputType: "textarea",
      required: false,
      confirmLabel: "确认撤销发布",
    });
    if (reason === null) return;
    if (
      await save(
        "unpublish",
        reason.trim() || "学院撤销发布，交由专业修改后重新送审",
      )
    ) {
      setSelected(undefined);
      setDraft(undefined);
    }
  }
  async function finalize(archive: boolean) {
    if (
      !(await adminConfirm({
        title: archive ? "手动归档本批次？" : "审核通过并正式发布？",
        message:
          identity +
          "。" +
          (archive
            ? "冻结本届结果与来源，归档后只读。"
            : "请确认已核对全部 " +
              rows.length +
              " 项毕业要求、指标点及课程证据。发布后锁定正式结果，未达标项保留实际分值。"),
        tone: archive ? "danger" : "primary",
        confirmLabel: archive ? "确认归档" : "确认发布",
        focusCancel: true,
      }))
    )
      return;
    if (archive)
      await onMutate({
        action: "archive",
        cycleId: cycle.id,
        reason: "学院核对正式结果及来源后手动归档",
      });
    else
      await save(
        "publish",
        "学院审核通过并发布毕业要求达成度报告",
        batch.length ? { requirements: batch } : {},
      );
  }
  return (
    <section
      ref={pane}
      className="min-w-0 space-y-4 rounded-2xl border border-slate-200 bg-white p-4 text-xs text-slate-600 shadow-xs sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-bold text-slate-900">{identity}</h2>
            <EvaluationBadge status={reviewStatus} />
            {readOnly && (
              <EvaluationBadge status="只读">校级只读核查</EvaluationBadge>
            )}
          </div>
          <p>
            {flow.historical ? (
              "仅保留历史汇总"
            ) : (
              <>
                {rows.length} 项毕业要求 · {report.points.length} 个指标点 ·{" "}
                {flow.required.length} 门支撑课程 · 阈值 {state.threshold}
                {flow.submitted && review?.acceptedAt && (
                  <>
                    {" "}
                    · 已确认 {flow.reviewCount} / {rows.length} 项
                  </>
                )}
              </>
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            className={button}
            onClick={() => onNavigate("overview", { view: "detail" })}
          >
            查看达成图表
          </button>
          {!readOnly && (
            <>
              <button
                className={button}
                onClick={() =>
                  onNavigate("overview", { view: "detail", subTab: "courses" })
                }
              >
                课程证据
              </button>
              <button
                className={button}
                onClick={() =>
                  onNavigate("overview", {
                    view: "detail",
                    subTab: "coordination",
                  })
                }
              >
                协作与学籍核对
              </button>
            </>
          )}
          {readOnly &&
            supervisionHref &&
            flow.published &&
            findings.some((i) => i.kind === "improve") && (
              <Link className={button} href={supervisionHref}>
                查看改进督办
              </Link>
            )}
          {flow.published && (
            <button className={button} onClick={onExportReport}>
              导出报告 CSV
            </button>
          )}
        </div>
      </div>
      {(step === 2 || step === 3) && (
        <OptionalMaterials items={summary.optionalMaterials} />
      )}
      <div
        aria-label="达成度报告及支撑材料"
        className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5"
      >
        {cards.map((card, i) => (
          <button
            type="button"
            key={i}
            aria-current={step === i + 1 ? "step" : undefined}
            onClick={() => changeStep(i + 1)}
            className={
              "rounded-xl border p-3 text-left transition-colors " +
              (step === i + 1
                ? "border-sky-500 bg-sky-50 text-sky-900"
                : "border-slate-200 hover:bg-slate-50")
            }
          >
            <b className="flex flex-wrap items-center gap-1">
              0{i + 1} {stepLabels[i]}
              {i === 0 && !readOnly && (
                <EvaluationBadge status="只读" compact />
              )}
            </b>
            <span
              className={
                "mt-1 block tabular-nums " +
                (card.ok ? "text-emerald-700" : "text-slate-600")
              }
            >
              {i === 4 ? (
                flow.historical ? (
                  "历史汇总"
                ) : flow.published ? (
                  "正式结果"
                ) : (
                  "试算结果"
                )
              ) : i === 1 &&
                summary.syllabusReady &&
                summary.syllabusCount < summary.totalCourses ? (
                "申请书已提供对应关系"
              ) : card.label === "待上传" ? (
                <EvaluationBadge status={card.label} />
              ) : (
                card.label
              )}
            </span>
          </button>
        ))}
      </div>
      {!readOnly && flow.submitted && !reviewer && (
        <p className="text-amber-800">本人提交的报告须由其他院级管理员复核。</p>
      )}
      {!readOnly && (reviewer || canUnpublish(cycle)) && (
        <div className="flex flex-wrap justify-end gap-2">
          {reviewer && (
            <button
              disabled={busy}
              className={danger}
              onClick={() => void sendBack()}
            >
              退回达成度报告
            </button>
          )}
          {reviewer && !reviewing && (
            <button
              disabled={busy}
              className={primary}
              onClick={() =>
                void adminConfirm({
                  title: "受理本批次达成度报告？",
                  message:
                    identity + "。受理后专业端不能自行撤回，可由学院退回补正。",
                  confirmLabel: "确认受理",
                }).then((ok) => {
                  if (ok)
                    void save("accept", "开始核对毕业要求和指标点支撑证据");
                })
              }
            >
              受理本批次
            </button>
          )}
          {reviewing && (
            <button
              className={primary}
              disabled={
                busy ||
                !!flow.issues.length ||
                !!blockedCourses.length ||
                !!pendingLow.length
              }
              onClick={() => void finalize(false)}
            >
              审核通过并发布
            </button>
          )}
          {!readOnly &&
            canUnpublish(cycle) &&
            currentUserId !== cycle.submittedBy && (
              <button
                type="button"
                className={danger}
                disabled={busy}
                onClick={() => void unpublish()}
              >
                撤销发布
              </button>
            )}
          {!readOnly &&
            cycle.phase === "已发布" &&
            !cycle.locked &&
            !archivePaused(cycle) && (
              <button
                className={primary}
                disabled={busy || !report.ready}
                onClick={() => void finalize(true)}
              >
                手动归档
              </button>
            )}
        </div>
      )}
      {target && !focus && (
        <p role="status" className="text-amber-800">
          当前批次已无此定位项，请按最新材料核查。
        </p>
      )}
      {draft && reviewer && (
        <CollegeReturnIssues
          identity={identity}
          busy={busy}
          state={state}
          initial={draft}
          onClose={() => setDraft(undefined)}
          onReturn={(issues) =>
            save("return", returnSummary(issues), {
              pointId: issues.find((i) => i.pointId)?.pointId,
              issues,
            })
          }
        />
      )}
      <ReviewFindings
        key={JSON.stringify([
          cycle.id,
          review?.version,
          cycle.phase,
          openReturns,
        ])}
        busy={busy}
        items={findings}
        identity={identity}
        readOnly={readOnly}
        blocked={flow.submitted && (blocked || !!pendingLow.length)}
        final={flow.published}
        focused={focusedItems.length > 0}
        extraReason={extraReason}
        initialOpen={openReturns && flow.reportReturned && !focus}
        onLocate={locate}
        onHistory={onHistory}
        onReturn={reviewer ? setDraft : undefined}
      />
      {step < 4 ? (
        <CollegeReviewMaterials
          key={JSON.stringify([step, point, course])}
          focus={focus}
          step={step}
          state={state}
          cycle={cycle}
          items={findings}
          onReturn={reviewer ? setDraft : undefined}
          busy={busy}
        />
      ) : (
        <>
          <h3 className="font-bold text-slate-900">
            {step === 4
              ? "评价数据核对 · 按毕业要求查看支撑关系"
              : flow.historical
                ? "历史毕业要求汇总"
                : "达成度报告"}
          </h3>
          {current ? (
            <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(185px,30%)_1fr]">
              <div className="space-y-1">
                {rows.map((r) => (
                  <button
                    key={r.id}
                    aria-pressed={current.id === r.id}
                    onClick={() => {
                      if (target) changeStep(step);
                      setSelected(r.id);
                    }}
                    className={
                      "flex w-full items-center justify-between gap-2 rounded-xl p-3 text-left " +
                      (current.id === r.id
                        ? "bg-sky-50 text-sky-800 ring-1 ring-sky-200"
                        : "hover:bg-slate-50")
                    }
                  >
                    <span>
                      {r.id} · {r.name}
                    </span>
                    <span className="shrink-0 text-right tabular-nums">
                      {r.value?.toFixed(4) ?? "—"}
                      <br />
                      {r.value != null && r.value < state.threshold ? (
                        <span className="text-amber-700">未达标</span>
                      ) : confirmed(r.id) ? (
                        <EvaluationBadge
                          status={flow.published ? "达标" : "已确认"}
                          compact
                        />
                      ) : (
                        <EvaluationBadge
                          status={
                            flow.historical
                              ? "历史补录"
                              : r.value == null
                                ? "待出分"
                                : flow.submitted
                                  ? review?.acceptedAt
                                    ? "待审核"
                                    : "待受理"
                                  : "试算"
                          }
                          compact
                        />
                      )}
                    </span>
                  </button>
                ))}
              </div>
              <div className="min-w-0 space-y-3">
                <h3 className="text-sm font-bold text-slate-900">
                  毕业要求 {current.id} · {current.name}
                </h3>
                {current.value != null && current.value < state.threshold && (
                  <p className="text-amber-800">
                    最低指标点 {current.minimum.join("、")}
                    {flow.submitted && confirmed(current.id) ? " · 已复核" : ""}
                  </p>
                )}
                {report.points
                  .filter((p) => current.points.includes(p.id))
                  .map((p) => (
                    <article
                      key={p.id}
                      tabIndex={point === p.id && !course ? -1 : undefined}
                      data-review-target={
                        (point === p.id && !course) || undefined
                      }
                      className={
                        "space-y-2 rounded-xl border p-3 " +
                        (point === p.id ? "border-sky-500 bg-sky-50/40" : "")
                      }
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <b className="text-slate-900">
                          指标点 {p.id} · {p.value?.toFixed(4) ?? "待出分"}
                          {point === p.id && (
                            <span className="ml-2 inline-block rounded-md bg-sky-700 px-2 py-0.5 text-[11px] font-medium text-white">
                              当前定位
                            </span>
                          )}
                        </b>
                        {reviewer && (
                          <button
                            className="text-rose-700"
                            disabled={busy}
                            onClick={() => void sendBack(p.id)}
                          >
                            退回报告并标注此指标点
                          </button>
                        )}
                      </div>
                      {point === p.id && !course && focusNote}
                      <p>{p.description}</p>
                      {step === 4 && (
                        <p className="text-slate-500">
                          课程权重和 {Number(p.sum.toFixed(6))} ·
                          指标点达成度为各课程贡献值之和
                        </p>
                      )}
                      {p.issues.length > 0 && (
                        <p className="break-words text-amber-800">
                          {p.issues.join("；")}
                        </p>
                      )}
                      <div className="overflow-x-auto">
                        <table className="w-full text-left leading-6 tabular-nums">
                          <thead className="bg-slate-50">
                            <tr>
                              {[
                                "支撑课程",
                                "权重",
                                "目标",
                                "达成度",
                                "贡献值",
                              ].map((t) => (
                                <th className="px-1" key={t}>
                                  {t}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {p.details.map((d) => {
                              const relation = mappings.find(
                                (r) =>
                                  r.point.id === p.id &&
                                  r.support.course === d.course,
                              );
                              const ids =
                                relation &&
                                (relation.valid ||
                                  flow.published ||
                                  flow.historical)
                                  ? relation.support.goals
                                  : [];
                              const isTarget =
                                point === p.id && course === d.course;
                              return (
                                <Fragment key={d.course}>
                                  <tr
                                    tabIndex={isTarget ? -1 : undefined}
                                    data-review-target={isTarget || undefined}
                                    className="border-b border-slate-100 data-[review-target]:bg-sky-100"
                                  >
                                    <td className="p-1">
                                      {isTarget ? (
                                        <strong className="inline-flex items-center gap-1 rounded-md bg-sky-700 px-2 py-0.5 text-white">
                                          {d.course}
                                        </strong>
                                      ) : (
                                        d.course
                                      )}
                                      {step === 4 && (
                                        <div className="text-[11px] text-slate-500">
                                          {relation?.support.level ||
                                            "未标注等级"}{" "}
                                          ·{" "}
                                          {!cycle.submitted[d.course]
                                            ? "待补齐"
                                            : cycle.bindings?.[d.course]
                                              ? "平台正式成绩"
                                              : "课程报告 / 手工录入"}
                                        </div>
                                      )}
                                    </td>
                                    <td>{+(100 * d.weight).toFixed(3)}%</td>
                                    <td>
                                      {!ids.length && (
                                        <span className="text-amber-700">
                                          待核对
                                        </span>
                                      )}
                                      {ids.map((g) => (
                                        <ObjectiveLink
                                          key={g.id}
                                          course={d.course}
                                          goal={g.id}
                                        >
                                          {g.id} · 查看计算过程
                                        </ObjectiveLink>
                                      ))}
                                    </td>
                                    <td>{d.value?.toFixed(4) ?? "—"}</td>
                                    <td>
                                      {d.value != null
                                        ? (d.value * d.weight).toFixed(4)
                                        : "—"}
                                    </td>
                                  </tr>
                                  {isTarget && focusNote && (
                                    <tr>
                                      <td colSpan={5} className="py-1">
                                        {focusNote}
                                      </td>
                                    </tr>
                                  )}
                                </Fragment>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </article>
                  ))}
                {step === 5 &&
                  reviewing &&
                  !confirmed(current.id) &&
                  !blockers(current.id).length && (
                    <button
                      disabled={busy || !!flow.issues.length}
                      className={primary}
                      onClick={() => void confirm([current.id])}
                    >
                      确认本项及证据
                    </button>
                  )}
              </div>
            </div>
          ) : (
            <p>暂无毕业要求，等待专业完成资料准备。</p>
          )}
        </>
      )}
    </section>
  );
}
