"use client";
import { EvaluationBadge } from "@/components/accreditation/evaluation-status";
import { useState } from "react";
import { adminConfirm, adminPrompt } from "@/components/ui/admin-dialog";
import {
  type ApprovalEntry,
  approvalFlow,
  reviewBlock,
} from "@/services/accreditation/approval-flow";
import { archivePaused, canUnpublish } from "@/services/accreditation/attainment-review";
import type { Cycle, State } from "@/services/accreditation/schemas";
import type { Report } from "@/services/accreditation/calculation.mjs";
import { OptionalMaterials } from "./optional-materials";
import { getFiveStepSummary } from "@/services/accreditation/five-step-summary";
import { reviewSteps, stepLabels } from "./college-five-overview";
import {
  CollegeReturnIssues,
  locationLabel,
  type Issue,
} from "./college-return-issues";
import {
  ReviewFindings,
  CollegeReviewMaterials,
  reviewFindings,
} from "./college-review-materials";
import { inspectMappings } from "@/services/accreditation/goal-matching";
import { ObjectiveLink } from "./objective-detail";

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
  entries = [],
  step: controlledStep,
  onStepChange,
  readOnly = false,
}: {
  entries?: ApprovalEntry[];
  step?: number;
  onStepChange?: (step: number) => void;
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
  const changeStep = (value: number) => {
    setLocalStep(value);
    onStepChange?.(value);
  };
  const [draft, setDraft] = useState<Issue[]>();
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
    flow.published || !!review?.confirmed.includes(id);
  const current =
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
    flow.published || flow.historical ? new Map() : blocks,
  );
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
    setDraft([
      {
        step: pointId || step === 4 || step === 1 ? 4 : step === 3 ? 3 : 2,
        pointId,
        reason: "",
      },
    ]);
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
      message: identity + "。撤销后，本届结果恢复为草稿，原成绩和历次审核记录保留。专业管理员可重新上传培养方案和教学大纲，修改后需重新送审。",
      label: "撤销原因（选填）",
      placeholder: "说明需要专业管理员修改的内容",
      inputType: "textarea",
      required: false,
      confirmLabel: "确认撤销发布",
    });
    if (reason === null) return;
    if (await save("unpublish", reason.trim() || "学院撤销发布，交由专业修改后重新送审")) {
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
              " 项毕业要求、指标点及课程证据。发布后，" +
              flow.required.length +
              " 门支撑课程将同步标记为已通过，正式结果锁定，未达标项保留实际分值。"),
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
        "院级审核通过并发布，同步通过 " + flow.required.length + " 门支撑课程",
        batch.length ? { requirements: batch } : {},
      );
  }
  return (
    <section className="min-w-0 space-y-4 rounded-2xl border border-slate-200 bg-white p-4 text-xs text-slate-600 shadow-xs sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className={readOnly ? "text-base font-bold text-slate-900" : "sr-only"}>{identity}</h2>
          <p className={readOnly ? "mt-1" : "text-sm font-medium text-slate-800"}>
            {rows.length} 项毕业要求 · {report.points.length}{" "}
            个指标点 · {flow.required.length} 门支撑课程 · 阈值{" "}
            {state.threshold}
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
          {flow.published && (
            <button className={button} onClick={onExportReport}>
              导出报告 CSV
            </button>
          )}
        </div>
      </div>
      <OptionalMaterials items={summary.optionalMaterials} />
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
              {i === 0 && !readOnly && <EvaluationBadge status="只读" compact />}
            </b>
            <span
              className={
                "mt-1 block tabular-nums " +
                (card.ok ? "text-emerald-700" : "text-slate-600")
              }
            >
              {i === 4 || card.label === "待上传"
                ? <EvaluationBadge status={card.label} />
                : card.label}
            </span>
          </button>
        ))}
      </div>
      <div
        className={
          "flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 " +
          (flow.reportReturned
            ? "border-rose-200 bg-rose-50 text-rose-900"
            : "border-sky-100 bg-sky-50 text-sky-900")
        }
      >
        <strong className="min-w-0 break-words">
          {readOnly
            ? <><EvaluationBadge status="只读">校级只读核查</EvaluationBadge>{" "}{flow.reportReturned ? "退回意见 · " + (cycle.reportReturnReason || "请查看审核记录") : "可查看各步骤材料及审核记录，审核和发布由学院办理。"}</>
            : flow.submitted && !reviewer
              ? "本人提交的结果须由其他院级管理员复核"
              : flow.submitted
                ? reviewing
                  ? "审核通过并发布后，" +
                    flow.required.length +
                    " 门支撑课程将同步通过。"
                  : "请先受理本批次，再统一审核报告与课程证据。"
                : flow.reportReturned
                  ? "退回意见" +
                    (review?.returnPoint
                      ? " · 指标点 " + review.returnPoint
                      : "") +
                    "　" +
                    (cycle.reportReturnReason || "请查看审核记录")
                  : flow.published || flow.historical
                    ? <EvaluationBadge status={flow.stage} />
                    : review?.revocationReason
                      ? "已撤销发布，等待专业修改后重新送审"
                    : cycle.attainment?.withdrawn
                      ? "专业已撤回送审，等待重新提交"
                      : "等待专业提交达成度报告"}
        </strong>
        <div className="flex flex-wrap gap-2">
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
          {!readOnly && canUnpublish(cycle) && currentUserId !== cycle.submittedBy && (
            <button type="button" className={danger} disabled={busy} onClick={() => void unpublish()}>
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
      </div>
      {flow.reportReturned && review?.returnIssues?.length ? (
        <ol className="space-y-2 rounded-xl bg-rose-50 p-3 text-rose-950">
          {review.returnIssues.map((i, j) => (
            <li key={j} className="break-words">
              {j + 1}. {locationLabel(i)} · {i.reason}
            </li>
          ))}
        </ol>
      ) : null}
      {entries.some((e) => e.issues?.length) && (
        <details className="rounded-lg border border-slate-200 p-3">
          <summary className="cursor-pointer font-semibold text-sky-800">
            历次退回补正清单
          </summary>
          {entries
            .filter((e) => e.issues?.length)
            .map((e) => (
              <div className="mt-3 space-y-1" key={e.id}>
                <b>
                  {e.version ? "报告 V" + e.version : e.label} ·{" "}
                  {new Date(e.createdAt).toLocaleString("zh-CN")}
                </b>
                {e.issues?.map((i, j) => (
                  <p className="break-words" key={j}>
                    {j + 1}. {locationLabel(i)} · {i.reason}
                  </p>
                ))}
              </div>
            ))}
        </details>
      )}
      {draft && reviewer && (
        <CollegeReturnIssues
          identity={identity}
          busy={busy}
          state={state}
          initial={draft}
          onClose={() => setDraft(undefined)}
          onReturn={(issues) =>
            save(
              "return",
              issues.length === 1
                ? issues[0].reason
                : issues
                    .map(
                      (i, j) =>
                        j + 1 + ". " + locationLabel(i) + "：" + i.reason,
                    )
                    .join("；")
                    .slice(0, 500),
              { pointId: issues.find((i) => i.pointId)?.pointId, issues },
            )
          }
        />
      )}
      <ReviewFindings
        busy={busy}
        items={findings}
        onReturn={reviewer ? setDraft : undefined}
      />
      {reviewing && blockedCourses.length > 0 && (
        <p className="text-amber-800">
          暂不能发布，{blockedCourses.length}{" "}
          门课程需核对，请展开核对清单查看详情。
        </p>
      )}
      {reviewing && pendingLow.length > 0 && (
        <p className="text-amber-800">
          毕业要求 {pendingLow.map((r) => r.id).join("、")}{" "}
          未达标，请逐项填写改进意见后再发布。
        </p>
      )}
      {flow.submitted && flow.issues.length > 0 && (
        <p className="text-amber-800">
          {flow.issues.join("、")}{readOnly ? "，需由学院和专业核对。" : "，请退回专业补正。"}
        </p>
      )}
      {step < 4 ? (
        <CollegeReviewMaterials
          key={step}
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
              : "达成度报告 · 已确认 " +
                rows.filter((r) => confirmed(r.id)).length +
                " / " +
                rows.length +
                " 项毕业要求"}
          </h3>
          {current ? (
            <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(185px,30%)_1fr]">
              <div className="space-y-1">
                {rows.map((r) => (
                  <button
                    key={r.id}
                    aria-pressed={current.id === r.id}
                    onClick={() => setSelected(r.id)}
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
                      {confirmed(r.id) ? (
                        <EvaluationBadge status="已确认" compact />
                      ) : r.value != null && r.value < state.threshold ? (
                        <span className="text-amber-700">未达标</span>
                      ) : (
                        <EvaluationBadge status={flow.submitted ? "待审核" : "试算"} compact />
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
                  <p className="rounded-lg bg-amber-50 p-3 text-amber-800">
                    最低指标点 {current.minimum.join("、")}{" "}
                    未达标，需单独记录改进意见。
                  </p>
                )}
                {report.points
                  .filter((p) => current.points.includes(p.id))
                  .map((p) => (
                    <article
                      key={p.id}
                      className="space-y-2 rounded-xl border p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <b className="text-slate-900">
                          指标点 {p.id} · {p.value?.toFixed(4) ?? "待出分"}
                        </b>
                        {reviewer && (
                          <button
                            className="text-rose-700"
                            disabled={busy}
                            onClick={() => void sendBack(p.id)}
                          >
                            退回此指标点
                          </button>
                        )}
                      </div>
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
                              return (
                                <tr
                                  key={d.course}
                                  className="border-b border-slate-100"
                                >
                                  <td className="p-1">
                                    {d.course}
                                    {step === 4 && (
                                      <div className="text-[11px] text-slate-500">
                                        {relation?.support.level ||
                                          "未标注等级"}{" "}
                                        ·{" "}
                                        {!cycle.submitted[d.course]
                                          ? "待报送"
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
                  (blockers(current.id).length ? (
                    <p className="text-amber-800">
                      {[...new Set(blockers(current.id))].join("、")}
                    </p>
                  ) : (
                    <button
                      disabled={busy || !!flow.issues.length}
                      className={primary}
                      onClick={() => void confirm([current.id])}
                    >
                      确认本项及证据
                    </button>
                  ))}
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
