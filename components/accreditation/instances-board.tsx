"use client";

import { useMemo, useState } from "react";
import { ArrowRight, CalendarRange, Plus } from "lucide-react";
import { evaluate } from "@/services/accreditation/calculation.mjs";
import type { Plan, State } from "@/services/accreditation/schemas";

const btn =
  "inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-sky-300 hover:bg-sky-50 disabled:opacity-40";
const primaryBtn =
  "inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-700 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-sky-800 disabled:opacity-40";

export function InstancesBoard({
  state,
  activeCycleId,
  busy,
  onSelectCycle,
  onNavigateCourses,
  onNavigateOverview,
  onCreateCycle,
}: {
  state: State;
  activeCycleId: string;
  busy: boolean;
  onSelectCycle: (cycleId: string) => void;
  onNavigateCourses: (cycleId: string) => void;
  onNavigateOverview: (cycleId: string) => void;
  onCreateCycle: (name: string, reason: string) => Promise<boolean>;
}) {
  const [focusedId, setFocusedId] = useState(
    activeCycleId || state.cycles[0]?.id || "",
  );
  const [viewMode, setViewMode] = useState<"recent3" | "all">("recent3");
  const [showNew, setShowNew] = useState(false);
  const [newName, setNewName] = useState("");
  const [newReason, setNewReason] = useState("");

  const summaries = useMemo(() => {
    return state.cycles.map((c) => {
      const submittedCount = Object.values(c.submitted ?? {}).filter(Boolean).length;
      const pct = state.courses.length
        ? Math.round((submittedCount / state.courses.length) * 100)
        : 0;
      let rep = c.archivedReport;
      if (!rep) {
        try {
          rep = evaluate(state as unknown as Plan, c.id);
        } catch {
          rep = undefined;
        }
      }
      const passReqs = rep
        ? rep.requirements.filter(
            (r) => r.value !== null && r.value >= state.threshold,
          ).length
        : 0;
      const minVal = rep?.minimum ?? null;
      return { cycle: c, submittedCount, pct, rep, passReqs, minVal };
    });
  }, [state]);

  const focused =
    summaries.find((s) => s.cycle.id === focusedId) ?? summaries[0];
  // 默认只展示最近 3 届实例卡片，避免多年份后卡片多行堆叠；更多历史届次在「历年全部」表中纵览
  const recentSummaries = useMemo(() => {
    const base = summaries.slice(0, 3);
    if (
      focused &&
      !base.some((item) => item.cycle.id === focused.cycle.id)
    ) {
      return [focused, ...base.slice(0, 2)];
    }
    return base;
  }, [summaries, focused]);

  const focusedCourseRows = useMemo(() => {
    if (!focused) return [];
    const c = focused.cycle;
    return state.courses
      .map((course) => {
        const scores = c.scores[course.name] ?? {};
        const firstSupport = state.points
          .flatMap((p) => p.supports)
          .find((s) => s.course === course.name);
        const objList = course.goals.map((g) => {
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
          objList.length > 0 &&
          objList.every((o) => o.alpha !== null && o.score !== null)
            ? objList.reduce(
                (acc, o) => acc + (o.alpha ?? 0) * (o.score ?? 0),
                0,
              )
            : null;
        const cohortEntry = c.cohort?.find((co) => co.course === course.name);
        return {
          name: course.name,
          submitted: Boolean(c.submitted[course.name]),
          objList,
          weighted,
          participants: cohortEntry?.count ?? null,
        };
      })
      .sort((a, b) => Number(b.submitted) - Number(a.submitted));
  }, [focused, state.courses, state.points]);

  return (
    <div className="space-y-5">
      {/* 顶部标题与最近三年 / 历年全部切换 */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
            <CalendarRange className="size-4 text-sky-700" />
            专业实例看板（共 {state.cycles.length} 届）
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            默认聚焦展示最近 3 年专业评价实景卡片，更早的历史届次可一键切至「历年全部」检索查阅。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setViewMode("recent3")}
              className={
                "rounded-lg px-3 py-1.5 text-xs font-bold transition " +
                (viewMode === "recent3"
                  ? "bg-white text-sky-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900")
              }
            >
              最近三年实景
            </button>
            <button
              type="button"
              onClick={() => setViewMode("all")}
              className={
                "rounded-lg px-3 py-1.5 text-xs font-bold transition " +
                (viewMode === "all"
                  ? "bg-white text-sky-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900")
              }
            >
              历年全部 ({state.cycles.length} 届)
            </button>
          </div>
          <button
            type="button"
            className={primaryBtn}
            onClick={() => setShowNew((v) => !v)}
          >
            <Plus className="size-3.5" />
            {showNew ? "收起新建" : "新建年度实例"}
          </button>
        </div>
      </div>

      {showNew && (
        <div className="rounded-2xl border border-sky-200 bg-sky-50/60 p-4">
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="text"
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-sky-500"
              placeholder="批次名称（如 2027级）"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
            />
            <input
              type="text"
              className="min-w-60 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-sky-500"
              placeholder="创建依据（如 启动 2027 级专业毕业要求达成评价）"
              value={newReason}
              onChange={(e) => setNewReason(e.target.value)}
            />
            <button
              type="button"
              disabled={busy || !newName.trim() || !newReason.trim()}
              className={primaryBtn}
              onClick={async () => {
                const ok = await onCreateCycle(newName.trim(), newReason.trim());
                if (ok) {
                  setNewName("");
                  setNewReason("");
                  setShowNew(false);
                }
              }}
            >
              确认创建实例
            </button>
          </div>
        </div>
      )}

      {viewMode === "all" ? (
        <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              历年全部专业实例总览表（{summaries.length} 届）
            </h3>
            <span className="text-xs text-slate-500">
              点击任意届次即可查看其年度实景快照
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-y border-slate-200 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">年级批次</th>
                  <th className="px-3 py-2.5 font-semibold">绑定方案</th>
                  <th className="px-3 py-2.5 font-semibold">状态</th>
                  <th className="px-3 py-2.5 font-semibold">课程归集</th>
                  <th className="px-3 py-2.5 font-semibold">最低达成度</th>
                  <th className="px-3 py-2.5 font-semibold">达标项</th>
                  <th className="px-3 py-2.5 text-right font-semibold">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {summaries.map(
                  ({ cycle, submittedCount, pct, passReqs, minVal }) => (
                    <tr key={cycle.id} className="hover:bg-slate-50/60">
                      <td className="px-3 py-3 font-bold text-slate-900">
                        {cycle.name} · {state.name}
                      </td>
                      <td className="px-3 py-3 text-slate-600">
                        {state.version}
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className={
                            "rounded-full px-2 py-0.5 font-bold " +
                            (cycle.locked
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-sky-100 text-sky-800")
                          }
                        >
                          {cycle.locked ? "已归档" : cycle.phase ?? "评价中"}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-slate-600 tabular-nums">
                        {submittedCount}/{state.courses.length}（{pct}%）
                      </td>
                      <td className="px-3 py-3 font-bold tabular-nums">
                        {minVal !== null ? minVal.toFixed(4) : "待完成"}
                      </td>
                      <td className="px-3 py-3 tabular-nums">
                        {passReqs} / {state.requirements.length}
                      </td>
                      <td className="px-3 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setFocusedId(cycle.id);
                            onSelectCycle(cycle.id);
                            setViewMode("recent3");
                          }}
                          className="font-semibold text-sky-700 hover:underline"
                        >
                          查看实景快照
                        </button>
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        /* 最近三年实景卡片网格（固定最多 3 列，清爽不溢出） */
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {recentSummaries.map(
            ({ cycle, submittedCount, pct, passReqs, minVal }) => {
              const active = focused?.cycle.id === cycle.id;
              return (
                <button
                  key={cycle.id}
                  type="button"
                  onClick={() => {
                    setFocusedId(cycle.id);
                    onSelectCycle(cycle.id);
                  }}
                  className={
                    "rounded-2xl border-[1.5px] p-5 text-left transition-all " +
                    (active
                      ? "border-sky-600 bg-gradient-to-b from-sky-50/70 to-white shadow-md"
                      : "border-slate-200/90 bg-white hover:-translate-y-0.5 hover:border-sky-300 hover:shadow-xs")
                  }
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={
                        "rounded-full px-2.5 py-0.5 text-[11px] font-bold " +
                        (cycle.locked
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-sky-100 text-sky-800")
                      }
                    >
                      {cycle.locked ? "已归档快照" : cycle.phase ?? "评价中"}
                    </span>
                    <span className="text-[11px] font-medium text-slate-400">
                      绑定：{state.version}
                    </span>
                  </div>
                  <div className="mt-2.5 text-base font-extrabold text-slate-900">
                    {cycle.name} · {state.name}
                  </div>
                  <div className="mt-3 flex items-center justify-between text-xs text-slate-600">
                    <span>
                      最低达成度：
                      <strong
                        className={
                          "ml-1 tabular-nums " +
                          (minVal === null
                            ? "text-slate-400"
                            : minVal >= state.threshold
                              ? "text-emerald-700"
                              : "text-rose-700")
                        }
                      >
                        {minVal !== null ? minVal.toFixed(3) : "待完成"}
                      </strong>
                    </span>
                    <span className="tabular-nums">
                      达标{" "}
                      <strong>
                        {passReqs} / {state.requirements.length}
                      </strong>
                    </span>
                  </div>
                  <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-sky-600 to-emerald-500 transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="mt-1.5 flex justify-between text-[11px] text-slate-500 tabular-nums">
                    <span>课程目标达成数据归集</span>
                    <span>
                      {submittedCount} / {state.courses.length} 门（{pct}%）
                    </span>
                  </div>
                </button>
              );
            },
          )}
        </div>
      )}

      {/* 选中年度的实景快照明细 */}
      {focused && (
        <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                {focused.cycle.name} · {state.name} 年度实景快照
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                展示该届支撑课程关联的课程目标（OBJ）占比、参评人数与当年课程达成度。
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={primaryBtn}
                onClick={() => onNavigateCourses(focused.cycle.id)}
              >
                进入课程目标达成数据
                <ArrowRight className="size-3.5" />
              </button>
              <button
                type="button"
                className={btn}
                onClick={() => onNavigateOverview(focused.cycle.id)}
              >
                查看该届毕业要求达成度
                <ArrowRight className="size-3.5" />
              </button>
            </div>
          </div>

          <div className="max-h-[420px] overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">支撑课程</th>
                  <th className="px-3 py-2.5 font-semibold">
                    关联课程目标（OBJ）及占比
                  </th>
                  <th className="px-3 py-2.5 font-semibold">有效参评人数</th>
                  <th className="px-3 py-2.5 text-right font-semibold">
                    当年课程达成度
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {focusedCourseRows.slice(0, 20).map((row) => (
                  <tr key={row.name} className="hover:bg-slate-50/50">
                    <td className="px-3 py-2.5 font-semibold text-slate-800">
                      {row.name}
                    </td>
                    <td className="px-3 py-2.5">
                      {row.objList.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {row.objList.map((o) => (
                            <span
                              key={o.id}
                              className="rounded-md bg-indigo-50 px-2 py-0.5 font-medium text-indigo-800 tabular-nums"
                            >
                              {o.id}
                              {o.alpha !== null
                                ? ` (${Math.round(o.alpha * 100)}%)`
                                : ""}
                              {o.score !== null ? ` · ${o.score.toFixed(2)}` : ""}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="text-slate-400">尚未配置 OBJ</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600 tabular-nums">
                      {row.participants !== null ? `${row.participants} 人` : "—"}
                    </td>
                    <td className="px-3 py-2.5 text-right font-bold tabular-nums">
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
                        <span className="text-slate-400">待录入</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {focusedCourseRows.length > 20 && (
            <p className="mt-2 text-right text-[11px] text-slate-400">
              仅展示前 20 门课程预览，完整 {focusedCourseRows.length} 门课程请点击右上角「进入课程目标达成数据」。
            </p>
          )}
        </section>
      )}
    </div>
  );
}
