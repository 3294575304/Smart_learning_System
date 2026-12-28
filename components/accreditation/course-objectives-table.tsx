"use client";

import { useMemo, useState } from "react";
import { CheckCircle2, Search, Sparkles } from "lucide-react";
import { AdminModal } from "@/components/ui/admin-modal";
import type { Cycle, Plan } from "@/services/accreditation/schemas";
import { CourseReportObjPanel } from "./incremental-editors";

const aiBtn =
  "inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-sky-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:brightness-105 disabled:opacity-40";

export function CourseObjectivesTable({
  state,
  cycle,
  statuses,
  sourceProblems,
  locked,
  busy,
  onGoWizardBatch,
  onSaveCourseObj,
  onOpenLegacyBinding,
}: {
  state: Plan;
  cycle: Cycle;
  statuses: Record<string, string>;
  sourceProblems: string[];
  locked: boolean;
  busy: boolean;
  onGoWizardBatch: () => void;
  onSaveCourseObj: (
    courseName: string,
    objectives: Array<{ id: string; name: string; alpha: number; score: number }>,
    reason: string,
  ) => Promise<boolean>;
  onOpenLegacyBinding: (courseName: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<
    "ALL" | "SUBMITTED" | "PENDING" | "APPROVED"
  >("ALL");
  const [editingCourse, setEditingCourse] = useState<string | null>(null);

  const rows = useMemo(() => {
    return state.courses.map((course) => {
      const linkedPoints = state.points
        .filter((p) => p.supports.some((s) => s.course === course.name))
        .map((p) => p.id);
      const firstSupport = state.points
        .flatMap((p) => p.supports)
        .find((s) => s.course === course.name);
      const scores = cycle.scores[course.name] ?? {};
      const objs = course.goals.map((g) => {
        const alpha =
          firstSupport?.goals.find((x) => x.id === g.id)?.weight ?? null;
        const score = scores[g.id];
        return {
          id: g.id,
          alpha,
          score: typeof score === "number" ? score : null,
        };
      });
      const weighted =
        objs.length > 0 &&
        objs.every((o) => o.alpha !== null && o.score !== null)
          ? objs.reduce((sum, o) => sum + (o.alpha ?? 0) * (o.score ?? 0), 0)
          : null;
      const submitted = Boolean(cycle.submitted[course.name]);
      const reviewStatus =
        statuses[course.name] ?? (submitted ? "待复核" : "待补录");
      const sourceLabel = cycle.bindings?.[course.name]
        ? "平台台账直连"
        : submitted
          ? "报告 / 手工录入"
          : "未录入";
      return {
        course,
        linkedPoints,
        objs,
        weighted,
        submitted,
        reviewStatus,
        sourceLabel,
      };
    });
  }, [state.courses, state.points, cycle, statuses]);

  const counts = useMemo(() => {
    const submitted = rows.filter((r) => r.submitted).length;
    const approved = rows.filter((r) => r.reviewStatus === "通过").length;
    return {
      all: rows.length,
      submitted,
      pending: rows.length - submitted,
      approved,
    };
  }, [rows]);

  const visibleRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (statusFilter === "SUBMITTED" && !r.submitted) return false;
      if (statusFilter === "PENDING" && r.submitted) return false;
      if (statusFilter === "APPROVED" && r.reviewStatus !== "通过")
        return false;
      if (q) {
        const hay = (
          r.course.name +
          " " +
          r.linkedPoints.join(" ")
        ).toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, statusFilter, search]);

  const activeCourseObj = editingCourse
    ? state.courses.find((c) => c.name === editingCourse) ?? null
    : null;

  const editModal = activeCourseObj ? (
    <AdminModal
      open
      onClose={() => setEditingCourse(null)}
      title={`${activeCourseObj.name} · 课程目标（OBJ）达成度编辑与报告解析`}
      description="支持手工微调单课 OBJ 达成度与 α 分配比例，或上传单课教学质量报告由 AI 自动提取。"
      size="xl"
      busy={busy}
    >
      <CourseReportObjPanel
        key={activeCourseObj.name + cycle.id}
        course={activeCourseObj}
        state={state}
        cycle={cycle}
        disabled={locked}
        busy={busy}
        onSaveCourseObj={async (name, objectives, reason) => {
          const ok = await onSaveCourseObj(name, objectives, reason);
          if (ok) setEditingCourse(null);
          return ok;
        }}
      />
    </AdminModal>
  ) : null;

  return (
    <div className="space-y-4">
      {/* 顶部 4 张进度 KPI */}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500">总支撑课程</div>
          <div className="mt-1 text-2xl font-extrabold text-slate-900 tabular-nums">
            {counts.all} 门
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500">
            已录入 OBJ 数据
          </div>
          <div className="mt-1 text-2xl font-extrabold text-sky-700 tabular-nums">
            {counts.submitted} / {counts.all}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500">已复核通过</div>
          <div className="mt-1 text-2xl font-extrabold text-emerald-700 tabular-nums">
            {counts.approved} 门
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500">待补录课程</div>
          <div className="mt-1 text-2xl font-extrabold text-amber-700 tabular-nums">
            {counts.pending} 门
          </div>
        </div>
      </div>

      {sourceProblems.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-6 text-amber-800">
          {sourceProblems.map((p) => (
            <p key={p}>• {p}</p>
          ))}
        </div>
      )}

      {/* 统一清爽数据工作台 */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ["ALL", `全部 (${counts.all})`],
                ["SUBMITTED", `已录入 (${counts.submitted})`],
                ["PENDING", `待补录 (${counts.pending})`],
                ["APPROVED", `已通过 (${counts.approved})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                className={
                  "rounded-lg px-3 py-1.5 text-xs font-semibold transition " +
                  (statusFilter === key
                    ? "bg-slate-900 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-sky-50 hover:text-sky-800")
                }
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜索支撑课程或观测点…"
                className="w-52 rounded-xl border border-slate-200 bg-slate-50/70 py-1.5 pr-3 pl-8 text-xs outline-none focus:border-sky-500 focus:bg-white"
              />
            </div>
            <button type="button" className={aiBtn} onClick={onGoWizardBatch}>
              <Sparkles className="size-3.5" />
              上传汇总报告 AI 识别
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] text-left text-xs">
            <thead className="border-y border-slate-200 bg-slate-50 text-slate-500">
              <tr>
                <th className="whitespace-nowrap px-3 py-2.5 font-semibold">
                  支撑课程
                </th>
                <th className="whitespace-nowrap px-3 py-2.5 font-semibold">
                  关联观测点
                </th>
                <th className="px-3 py-2.5 font-semibold">
                  课程目标（OBJ）达成度与占比
                </th>
                <th className="whitespace-nowrap px-3 py-2.5 font-semibold">
                  综合达成度
                </th>
                <th className="whitespace-nowrap px-3 py-2.5 font-semibold">
                  来源 / 状态
                </th>
                <th className="whitespace-nowrap px-3 py-2.5 text-right font-semibold">
                  操作
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleRows.map((row) => (
                <tr key={row.course.name} className="hover:bg-slate-50/60">
                  <td className="px-3 py-3 font-bold text-slate-900">
                    {row.course.name}
                  </td>
                  <td className="px-3 py-3">
                    <div className="flex flex-wrap gap-1">
                      {row.linkedPoints.map((pid) => (
                        <span
                          key={pid}
                          className="rounded bg-sky-50 px-1.5 py-0.5 font-mono text-[11px] font-bold text-sky-800"
                        >
                          {pid}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    {row.objs.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {row.objs.map((o) => (
                          <span
                            key={o.id}
                            className={
                              "rounded-md px-2 py-0.5 font-medium tabular-nums " +
                              (o.score !== null && o.score < state.threshold
                                ? "bg-rose-50 text-rose-800"
                                : "bg-indigo-50 text-indigo-800")
                            }
                          >
                            {o.id} ·{" "}
                            {o.score !== null ? o.score.toFixed(2) : "—"}
                            {o.alpha !== null
                              ? ` (${Math.round(o.alpha * 100)}%)`
                              : ""}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span className="text-slate-400">暂未录入 OBJ 达成度</span>
                    )}
                  </td>
                  <td className="px-3 py-3 font-extrabold tabular-nums">
                    {row.weighted !== null ? (
                      <span
                        className={
                          row.weighted >= state.threshold
                            ? "text-emerald-700"
                            : "text-rose-700"
                        }
                      >
                        {row.weighted.toFixed(4)}
                      </span>
                    ) : (
                      <span className="font-normal text-slate-400">待完成</span>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={
                          "inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-bold " +
                          (row.reviewStatus === "通过"
                            ? "bg-emerald-100 text-emerald-800"
                            : row.submitted
                              ? "bg-sky-100 text-sky-800"
                              : "bg-amber-100 text-amber-800")
                        }
                      >
                        {row.reviewStatus === "通过" && (
                          <CheckCircle2 className="size-3" />
                        )}
                        {row.reviewStatus}
                      </span>
                      <span className="text-[11px] text-slate-400">
                        {row.sourceLabel}
                      </span>
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-right">
                    <div className="inline-flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        disabled={locked}
                        onClick={() => setEditingCourse(row.course.name)}
                        className="whitespace-nowrap rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 font-semibold text-sky-800 transition hover:bg-sky-100 disabled:opacity-40"
                      >
                        {row.submitted ? "编辑 / 重传" : "录入 OBJ"}
                      </button>
                      <button
                        type="button"
                        title="直连教师端已发布的形成性评价成绩台账，自动抓取 OBJ 达成度"
                        onClick={() => onOpenLegacyBinding(row.course.name)}
                        className="whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-600 transition hover:border-sky-300 hover:text-sky-700"
                      >
                        关联成绩台账
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {editModal}
    </div>
  );
}
