"use client";

import { useMemo, useState } from "react";
import {
  BookOpen,
  CheckCircle2,
  Download,
  FileCheck2,
  RotateCcw,
  Search,
  ShieldCheck,
} from "lucide-react";
import { adminPrompt } from "@/components/ui/admin-dialog";
import type { Cycle, State } from "@/services/accreditation/schemas";

interface MajorSummaryItem {
  id: string;
  name: string;
  version: string;
  plan: string;
  cycleId: string;
}

interface Props {
  state: State;
  cycle: Cycle;
  workspaceId: string;
  collegeMajors: MajorSummaryItem[];
  currentUserId: string;
  collegeManager: boolean;
  busy: boolean;
  onSelectMajor: (workspaceId: string, cycleId: string) => void;
  onExportPlan: () => void;
  onDecision: (approve: boolean, reason: string) => Promise<boolean>;
  onGoApprovalWizard: (step: "1" | "2" | "3" | "4") => void;
}

const COLORS = [
  "bg-sky-600",
  "bg-indigo-500",
  "bg-emerald-500",
  "bg-amber-500",
  "bg-rose-500",
  "bg-cyan-600",
];

const btnCls =
  "inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800 disabled:cursor-not-allowed disabled:opacity-40";
const primaryBtn =
  "inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-700 px-4 py-2 text-xs font-semibold text-white transition hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-40";
const dangerBtn =
  "inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3.5 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40";

const CATEGORY_LABEL: Record<"CORE" | "PRACTICE" | "PUBLIC", string> = {
  CORE: "本院核心课",
  PRACTICE: "本院实践环节",
  PUBLIC: "外院公共课",
};

export function CollegePlanReviewBoard({
  state,
  cycle,
  workspaceId,
  collegeMajors,
  collegeManager,
  busy,
  onSelectMajor,
  onExportPlan,
  onDecision,
  onGoApprovalWizard,
}: Props) {
  const [subTab, setSubTab] = useState<"matrix" | "syllabus">("matrix");
  const [onlyIssues, setOnlyIssues] = useState(false);
  const [query, setQuery] = useState("");
  const [reviewReason, setReviewReason] = useState(
    `经核对 ${state.name}（${state.version}）指标点权重矩阵与课程大纲映射准确无误，准予通过。`,
  );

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
  const coursesWithGoalsCount = useMemo(
    () => state.courses.filter((c) => c.goals.length > 0).length,
    [state.courses],
  );

  const groupedPoints = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.requirements
      .map((reqTitle, idx) => {
        const reqNo = idx + 1;
        const pts = state.points
          .filter((pt) => Number(pt.id.split("-")[0]) === reqNo)
          .filter((pt) => {
            const sum = pt.supports.reduce((a, s) => a + s.weight, 0);
            const hasIssue =
              Math.abs(sum - 1) > 1e-6 ||
              pt.supports.some((s) => s.level === "待核对");
            if (onlyIssues && !hasIssue) return false;
            if (!q) return true;
            return (
              pt.id.toLowerCase().includes(q) ||
              pt.description.toLowerCase().includes(q) ||
              pt.supports.some((s) => s.course.toLowerCase().includes(q))
            );
          });
        return { reqNo, reqTitle, pts };
      })
      .filter((g) => g.pts.length > 0);
  }, [state.requirements, state.points, onlyIssues, query]);

  const enrichedCourses = useMemo(
    () =>
      state.courses.map((c) => {
        const linkedPoints = state.points
          .filter((pt) => pt.supports.some((s) => s.course === c.name))
          .map((pt) => pt.id);
        const category = c.category ?? "CORE";
        return { ...c, linkedPoints, effectiveCategory: category };
      }),
    [state.courses, state.points],
  );

  const planPending = state.approval?.status === "待审核";
  const planApproved =
    state.approval?.status === "已通过" && Boolean(state.approval.submittedBy);

  return (
    <div className="space-y-5">
      {/* 1. 本院多专业方案审核快速切换条（仅本院包含 2 个及以上专业时展示，避免单专业冗余） */}
      {collegeMajors.length > 1 && (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {collegeMajors.map((m) => {
            const active = m.id === workspaceId;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onSelectMajor(m.id, m.cycleId)}
                className={
                  "flex items-center justify-between gap-3 rounded-2xl border-[1.5px] px-4 py-3 text-left transition " +
                  (active
                    ? "border-sky-600 bg-gradient-to-b from-sky-50/70 to-white shadow-xs"
                    : "border-slate-200/90 bg-white hover:border-sky-300")
                }
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-extrabold text-slate-900">
                      {m.name} · {m.version}
                    </span>
                    <span
                      className={
                        "rounded-full px-2 py-0.5 text-[10.5px] font-bold " +
                        (m.plan === "已通过"
                          ? "bg-emerald-100 text-emerald-800"
                          : m.plan === "待审核"
                            ? "bg-amber-100 text-amber-800"
                            : "bg-slate-100 text-slate-600")
                      }
                    >
                      {m.plan}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {active ? "当前正在审查该专业培养方案" : "点击切换审查"}
                  </p>
                </div>
                <span className="shrink-0 text-xs font-semibold text-sky-700">
                  {active ? "当前" : "切换 →"}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* 2. 方案合规体检 4 卡 */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500">
            方案版本与适用届次
          </div>
          <div className="mt-1.5 text-xl font-extrabold text-slate-900">
            {state.version}
          </div>
          <p className="mt-0.5 text-[11px] text-slate-500">
            适用 {cycle.name} · 达标阈值 {state.threshold.toFixed(2)}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500">
            指标点权重校验
          </div>
          <div
            className={
              "mt-1.5 text-xl font-extrabold tabular-nums " +
              (badWeightPoints.length === 0
                ? "text-emerald-700"
                : "text-rose-700")
            }
          >
            {state.points.length - badWeightPoints.length} /{" "}
            {state.points.length}
          </div>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {badWeightPoints.length === 0
              ? "全部指标点权重之和严格 = 1.00"
              : `${badWeightPoints.length} 项权重异常待退回修正`}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500">
            附表原始异常项
          </div>
          <div
            className={
              "mt-1.5 text-xl font-extrabold tabular-nums " +
              (unresolvedLevelCount === 0
                ? "text-emerald-700"
                : "text-amber-700")
            }
          >
            {unresolvedLevelCount} 项
          </div>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {unresolvedLevelCount === 0
              ? "无「待核对」支撑等级项"
              : "存在未核对的附表支撑等级"}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500">
            课程大纲与 OBJ 齐备度
          </div>
          <div className="mt-1.5 text-xl font-extrabold text-sky-700 tabular-nums">
            {coursesWithGoalsCount} / {state.courses.length}
          </div>
          <p className="mt-0.5 text-[11px] text-slate-500">
            纯院级只读审查视角（审评职责分离）
          </p>
        </div>
      </div>

      {/* 3. 纯院级审查双标签 + 快捷跳转向导 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="培养方案审查子标签"
          className="inline-flex flex-wrap rounded-xl bg-slate-200/75 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "matrix"}
            onClick={() => setSubTab("matrix")}
            className={
              "inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold transition " +
              (subTab === "matrix"
                ? "bg-white text-sky-700 shadow-xs"
                : "text-slate-600 hover:text-slate-900")
            }
          >
            <FileCheck2 className="size-3.5" />
            ① 指标点与权重矩阵审查（{state.points.length} 项）
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "syllabus"}
            onClick={() => setSubTab("syllabus")}
            className={
              "inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold transition " +
              (subTab === "syllabus"
                ? "bg-white text-sky-700 shadow-xs"
                : "text-slate-600 hover:text-slate-900")
            }
          >
            <BookOpen className="size-3.5" />
            ② 课程大纲与 OBJ 齐备性核对（{state.courses.length} 门）
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            className={btnCls}
            onClick={onExportPlan}
          >
            <Download className="size-3.5" />
            导出方案 JSON
          </button>
          <button
            type="button"
            className={primaryBtn}
            onClick={() => onGoApprovalWizard("1")}
          >
            <ShieldCheck className="size-3.5" />
            前往 4 步院级审批向导 →
          </button>
        </div>
      </div>

      {/* Sub 1：指标点与权重矩阵只读审查 */}
      {subTab === "matrix" && (
        <section className="space-y-4 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setOnlyIssues(false)}
                className={
                  "rounded-full px-3 py-1 text-xs font-bold transition " +
                  (!onlyIssues
                    ? "bg-sky-700 text-white shadow-xs"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200")
                }
              >
                全部指标点 ({state.points.length})
              </button>
              <button
                type="button"
                onClick={() => setOnlyIssues(true)}
                className={
                  "rounded-full px-3 py-1 text-xs font-bold transition " +
                  (onlyIssues
                    ? "bg-rose-600 text-white"
                    : "bg-rose-50 text-rose-700 hover:bg-rose-100")
                }
              >
                仅看异常项 ({badWeightPoints.length + unresolvedLevelCount})
              </button>
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute top-2.5 left-3 size-3.5 text-slate-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索指标点编号、描述或课程…"
                className="w-60 rounded-xl border border-slate-200 bg-slate-50/70 py-1.5 pr-3 pl-8 text-xs text-slate-800 outline-none focus:border-sky-500 focus:bg-white"
              />
            </div>
          </div>

          {groupedPoints.length === 0 ? (
            <p className="rounded-xl border border-emerald-100 bg-emerald-50/50 py-6 text-center text-xs font-medium text-emerald-800">
              {onlyIssues
                ? "当前培养方案无权重异常或待核对异常项 ✓"
                : "未检索到匹配的指标点"}
            </p>
          ) : (
            <div className="space-y-4">
              {groupedPoints.map(({ reqNo, reqTitle, pts }) => (
                <div
                  key={reqNo}
                  className="rounded-2xl border border-slate-200/80 bg-slate-50/40 p-4"
                >
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="rounded-lg bg-sky-700 px-2 py-0.5 text-[11px] font-extrabold text-white">
                        GR{reqNo}
                      </span>
                      <h3 className="text-sm font-bold text-slate-900">
                        {reqTitle}
                      </h3>
                    </div>
                    <span className="text-[11px] font-semibold text-slate-500">
                      {pts.length} 个指标点
                    </span>
                  </div>
                  <div className="space-y-2.5">
                    {pts.map((pt) => {
                      const sum = pt.supports.reduce((a, s) => a + s.weight, 0);
                      const weightOk = Math.abs(sum - 1) <= 1e-6;
                      return (
                        <div
                          key={pt.id}
                          className="rounded-xl border border-slate-200/80 bg-white p-3.5"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <span className="rounded-md bg-sky-50 px-2 py-0.5 text-[11px] font-extrabold text-sky-800">
                                {pt.id}
                              </span>
                              {pt.page && (
                                <span className="ml-2 text-[11px] text-slate-400">
                                  原文 P{pt.page}
                                </span>
                              )}
                              <p className="mt-1 text-xs leading-5 text-slate-700">
                                {pt.description}
                              </p>
                            </div>
                            <span
                              className={
                                "shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold tabular-nums " +
                                (weightOk
                                  ? "bg-emerald-50 text-emerald-700"
                                  : "bg-rose-50 text-rose-700")
                              }
                            >
                              合计 {sum.toFixed(2)} {weightOk ? "✓" : "异常"}
                            </span>
                          </div>
                          <div className="mt-2.5 flex h-2 overflow-hidden rounded-full bg-slate-100">
                            {pt.supports.map((s, idx) => (
                              <div
                                key={s.course}
                                className={COLORS[idx % COLORS.length]}
                                style={{
                                  width: `${Math.max(4, Math.round(s.weight * 100))}%`,
                                }}
                                title={`${s.course} ${Math.round(s.weight * 100)}%`}
                              />
                            ))}
                          </div>
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {pt.supports.map((s) => (
                              <span
                                key={s.course}
                                className={
                                  "inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-semibold " +
                                  (s.level === "待核对"
                                    ? "border-amber-300 bg-amber-50 text-amber-800"
                                    : "border-slate-200 bg-slate-50 text-slate-700")
                                }
                              >
                                {s.course}{" "}
                                <strong className="tabular-nums">
                                  {Math.round(s.weight * 100)}%
                                </strong>
                                {s.level && (
                                  <span className="text-[10px] opacity-75">
                                    · {s.level}
                                  </span>
                                )}
                              </span>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Sub 2：课程大纲与 OBJ 齐备性只读核对 */}
      {subTab === "syllabus" && (
        <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
          <div className="mb-3">
            <h3 className="text-[15px] font-bold text-slate-900">
              课程大纲与 OBJ 映射只读核对清单（{enrichedCourses.length} 门）
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              仅用于院级合规核查；课程大纲上传与下发建课由专业管理员在专业端完成。
            </p>
          </div>
          <div className="max-h-[480px] overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 border-y border-slate-200 bg-slate-50 text-[11px] text-slate-500">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">课程名称</th>
                  <th className="px-3 py-2.5 font-semibold">课程归类</th>
                  <th className="px-3 py-2.5 font-semibold">支撑指标点</th>
                  <th className="px-3 py-2.5 font-semibold">教学大纲文档</th>
                  <th className="px-3 py-2.5 font-semibold">课程目标（OBJ）</th>
                  <th className="px-3 py-2.5 font-semibold">责任教师</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {enrichedCourses.map((c) => (
                  <tr key={c.name} className="hover:bg-slate-50/60">
                    <td className="px-3 py-2.5 font-bold text-slate-900">
                      {c.name}
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] font-semibold text-slate-600">
                        {CATEGORY_LABEL[c.effectiveCategory]}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-slate-600">
                      {c.linkedPoints.join("、") || "—"}
                    </td>
                    <td className="px-3 py-2.5">
                      {c.syllabusName ? (
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-700">
                          {c.syllabusName}
                        </span>
                      ) : (
                        <span className="text-slate-400">尚未上传</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600">
                      {c.goals.length > 0
                        ? `${c.goals.length} 项（${c.goals.map((g) => g.id).join("、")}）`
                        : "待配置"}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600">
                      {c.effectiveCategory === "PUBLIC"
                        ? "外院统筹"
                        : c.teacher || "待分配"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* 4. 底部院级审定结论栏 */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-200 bg-gradient-to-r from-slate-50 to-sky-50/70 p-4 shadow-xs">
        {planPending && collegeManager ? (
          <>
            <div className="flex min-w-[260px] flex-1 items-center gap-2.5">
              <span className="shrink-0 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                待院级审定
              </span>
              <input
                type="text"
                value={reviewReason}
                onChange={(e) => setReviewReason(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-sky-500"
                placeholder="填写院级审核意见…"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                className={dangerBtn}
                onClick={async () => {
                  const reason = await adminPrompt({
                    title: "退回培养方案修订",
                    label: "退回理由与修改要求",
                    inputType: "textarea",
                    placeholder: "请填写具体修订要求…",
                    confirmLabel: "确认退回",
                  });
                  if (reason) void onDecision(false, reason);
                }}
              >
                <RotateCcw className="size-3.5" />
                退回专业修订
              </button>
              <button
                type="button"
                disabled={busy}
                className={primaryBtn}
                onClick={() =>
                  void onDecision(
                    true,
                    reviewReason.trim() || "院级审核通过培养方案",
                  )
                }
              >
                <CheckCircle2 className="size-3.5" />
                审核通过培养方案
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
              <span
                className={
                  "rounded-full px-2.5 py-0.5 text-[11px] font-bold " +
                  (planApproved
                    ? "bg-emerald-100 text-emerald-800"
                    : "bg-slate-200 text-slate-700")
                }
              >
                {planApproved
                  ? "培养方案已通过院级审核"
                  : `当前状态：${state.approval?.status ?? "草稿（待专业提交）"}`}
              </span>
              {state.approval?.reason && (
                <span className="text-slate-500">
                  说明：{state.approval.reason}
                </span>
              )}
            </div>
            <button
              type="button"
              className={btnCls}
              onClick={() => onGoApprovalWizard(planApproved ? "2" : "1")}
            >
              在 4 步审批向导中继续 →
            </button>
          </>
        )}
      </section>
    </div>
  );
}
