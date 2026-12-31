"use client";
import { useState } from "react";
import { adminConfirm, adminPrompt } from "@/components/ui/admin-dialog";
import {
  approvalFlow,
  reviewBlock,
} from "@/services/accreditation/approval-flow";
import { archivePaused } from "@/services/accreditation/attainment-review";
import type { Cycle, State } from "@/services/accreditation/schemas";
import type { Report } from "@/services/accreditation/calculation.mjs";
import { ObjectiveLink } from "./objective-detail";

const button =
  "rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-sky-800 hover:bg-sky-50 disabled:opacity-50";
const primary =
  "rounded-full bg-gradient-to-r from-indigo-600 to-sky-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50";
const danger =
  "rounded-xl border border-rose-200 bg-white px-3 py-2 text-xs font-semibold text-rose-700 disabled:opacity-50";

export function CollegeApprovalWizard({
  state,
  cycle,
  report,
  statuses,
  sourceProblems,
  currentUserId,
  busy,
  onMutate,
  onExportReport,
  onNavigate,
}: {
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
  const flow = approvalFlow(state, cycle, report, statuses, sourceProblems);
  const review = cycle.attainment;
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
  const reviewer = flow.submitted && currentUserId !== cycle.submittedBy;
  const reviewing = reviewer && !!review?.acceptedAt;
  const blockers = (id: number) =>
    state.points
      .filter((p) => p.id.startsWith(id + "-"))
      .flatMap((p) =>
        p.supports.map((s) => {
          const course = state.courses.find((c) => c.name === s.course);
          const reason = course
            ? reviewBlock(course, cycle, currentUserId, sourceProblems)
            : "缺少课程";
          return reason ? s.course + " · " + reason : "";
        }),
      )
      .filter(Boolean);
  const batch = rows
    .filter(
      (r) =>
        !confirmed(r.id) &&
        r.value != null &&
        r.value >= state.threshold &&
        !blockers(r.id).length,
    )
    .map((r) => r.id);
  const blockedCourses = flow.required.flatMap((name) => {
    const course = state.courses.find((c) => c.name === name);
    const reason = course
      ? reviewBlock(course, cycle, currentUserId, sourceProblems)
      : "缺少课程";
    return reason ? [name + " · " + reason] : [];
  });
  const pendingLow = rows.filter(
    (r) => !confirmed(r.id) && r.value != null && r.value < state.threshold,
  );
  const save = (step: string, reason: string, data = {}) =>
    onMutate({ action: "workflow", cycleId: cycle.id, step, reason, ...data });
  async function sendBack(pointId?: string) {
    const reason = await adminPrompt({
      title: "退回专业补正" + (pointId ? " · 指标点 " + pointId : ""),
      message: identity,
      label: "退回意见",
      inputType: "textarea",
      required: true,
      confirmLabel: "确认退回",
    });
    if (reason?.trim()) await save("return", reason.trim(), { pointId });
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
          <h2 className="text-base font-bold text-slate-900">{identity}</h2>
          <p className="mt-1">
            {flow.stage} · {rows.length} 项毕业要求 · {report.points.length}{" "}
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
              onNavigate("overview", { view: "detail", subTab: "coordination" })
            }
          >
            协作与学籍核对
          </button>
          {flow.published && (
            <button className={button} onClick={onExportReport}>
              导出报告
            </button>
          )}
        </div>
      </div>
      <div
        className={
          "flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 " +
          (flow.reportReturned
            ? "border-amber-200 bg-amber-50 text-amber-900"
            : "border-sky-100 bg-sky-50 text-sky-900")
        }
      >
        <strong>
          {flow.submitted && !reviewer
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
                  ? flow.stage
                  : state.approval?.status === "待审核"
                    ? "培养方案已送审，达成度报告尚未提交"
                    : "等待专业提交达成度报告"}
        </strong>
        <div className="flex flex-wrap gap-2">
          {!cycle.phase && state.approval?.status === "待审核" && (
            <button
              className={button}
              onClick={() => onNavigate("plan", { view: "detail" })}
            >
              审核培养方案
            </button>
          )}
          {reviewer && (
            <button
              disabled={busy}
              className={danger}
              onClick={() => void sendBack()}
            >
              退回补正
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
          {cycle.phase === "已发布" &&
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
      {reviewing && blockedCourses.length > 0 && (
        <p className="text-amber-800">
          暂不能发布，请核对 {blockedCourses.slice(0, 3).join("、")}
          {blockedCourses.length > 3
            ? "等 " + blockedCourses.length + " 门课程"
            : ""}
          。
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
          {flow.issues.join("、")}，请退回专业补正。
        </p>
      )}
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
                  <span
                    className={
                      confirmed(r.id)
                        ? "text-emerald-700"
                        : r.value != null && r.value < state.threshold
                          ? "text-amber-700"
                          : "text-slate-500"
                    }
                  >
                    {confirmed(r.id)
                      ? "已确认"
                      : r.value != null && r.value < state.threshold
                        ? "未达标"
                        : flow.submitted
                          ? "待审核"
                          : "试算"}
                  </span>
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
                <article key={p.id} className="space-y-2 rounded-xl border p-3">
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
                  <div className="overflow-x-auto">
                    <table className="w-full text-left leading-6 tabular-nums">
                      <thead className="bg-slate-50">
                        <tr>
                          {["支撑课程", "权重", "目标", "达成度", "贡献值"].map(
                            (t) => (
                              <th className="px-1" key={t}>
                                {t}
                              </th>
                            ),
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        {p.details.map((d) => {
                          const ids =
                            state.points
                              .find((s) => s.id === p.id)
                              ?.supports.find((s) => s.course === d.course)
                              ?.goals ?? [];
                          return (
                            <tr
                              key={d.course}
                              className="border-b border-slate-100"
                            >
                              <td className="p-1">{d.course}</td>
                              <td>{+(100 * d.weight).toFixed(3)}%</td>
                              <td>
                                {ids.map((g) => (
                                  <ObjectiveLink
                                    key={g.id}
                                    course={d.course}
                                    goal={g.id}
                                  />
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
            {reviewing &&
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
    </section>
  );
}
