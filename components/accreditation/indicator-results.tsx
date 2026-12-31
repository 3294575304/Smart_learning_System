"use client";
import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import type { Cycle, Plan } from "@/services/accreditation/schemas";
import { fillCertainMappings } from "@/services/accreditation/goal-matching";
import {
  evaluate,
  type Report,
} from "@/services/accreditation/calculation.mjs";

type Pending = {
  matchedCourse: string;
  saved: boolean;
  objectives: { id: string; name: string; score: number }[];
};

export function IndicatorResults({
  plan,
  cycle,
  report,
  items,
}: {
  plan: Plan;
  cycle: Cycle;
  report: Report;
  items: Pending[];
}) {
  const [onlyIssues, setOnly] = useState(false);
  const [query, setQuery] = useState("");
  const [selectedReqId, setSelectedReqId] = useState<number | null>(null);

  const { preview, scores, points, changed } = useMemo(() => {
    const incoming = items.filter((i) => !i.saved && i.matchedCourse);
    const changed = new Set<string>();
    if (!incoming.length)
      return {
        preview: report,
        scores: cycle.scores,
        points: plan.points,
        changed,
      };
    const draft = {
      ...plan,
      courses: structuredClone(plan.courses),
      points: structuredClone(plan.points),
    };
    const scores = { ...cycle.scores },
      submitted = { ...cycle.submitted };
    for (const item of incoming) {
      const name = item.matchedCourse;
      const course = draft.courses.find((c) => c.name === name);
      if (!course || cycle.bindings?.[name]) continue;
      changed.add(name);
      if (
        incoming.filter((i) => i.matchedCourse === name).length > 1 ||
        new Set(item.objectives.map((o) => o.id)).size !==
          item.objectives.length ||
        (course.goals.length &&
          (course.goals.length !== item.objectives.length ||
            course.goals.some(
              (g) => !item.objectives.some((o) => o.id === g.id),
            )))
      ) {
        delete submitted[name];
        delete scores[name];
        continue;
      }
      if (!course.goals.length)
        course.goals = item.objectives.map(({ id, name }) => ({ id, name }));
      scores[name] = Object.fromEntries(
        item.objectives.map((o) => [o.id, o.score]),
      );
      submitted[name] = "preview";
    }
    fillCertainMappings(draft);
    const preview = evaluate(
      { ...draft, cycles: [{ ...cycle, plan: draft, scores, submitted }] },
      cycle.id,
    );
    return { preview, scores, points: draft.points, changed };
  }, [plan, cycle, report, items]);

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    return preview.requirements
      .map((req) => ({
        req,
        rows: preview.points.filter(
          (pt) =>
            req.points.includes(pt.id) &&
            (!onlyIssues || pt.issues.length > 0) &&
            (!q ||
              [
                `gr${req.id}`,
                req.name,
                pt.id,
                pt.id.replace("-", "."),
                pt.description,
                ...pt.details.map((d) => d.course),
              ]
                .join(" ")
                .toLowerCase()
                .includes(q)),
        ),
      }))
      .filter((g) => g.rows.length > 0);
  }, [preview, onlyIssues, query]);

  const activeGroup =
    groups.find((g) => g.req.id === selectedReqId) ?? groups[0] ?? null;

  return (
    <div className="space-y-3">
      {/* 顶部工具栏 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-2">
          <h3 className="text-sm font-bold text-slate-900">毕业要求与指标点</h3>
          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
            {changed.size ? "含未保存试算" : "已保存数据"} · 阈值{" "}
            {plan.threshold}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setOnly((v) => !v)}
            className={
              "rounded-lg border px-3 py-1.5 font-medium transition " +
              (onlyIssues
                ? "border-amber-300 bg-amber-50 text-amber-800"
                : "border-slate-200 bg-white text-slate-600 hover:border-sky-300 hover:text-slate-900")
            }
          >
            {onlyIssues ? "✓ 仅看待补齐" : "仅看待补齐"}
          </button>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-slate-400" />
            <input
              className="w-48 rounded-lg border border-slate-200 bg-white py-1.5 pr-3 pl-8 text-xs outline-none focus:border-sky-500"
              aria-label="搜索指标点"
              placeholder="搜索指标点、课程…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        </div>
      </div>

      {!groups.length ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 py-10 text-center text-xs text-slate-500">
          暂无匹配指标点，请调整筛选条件。
        </div>
      ) : (
        /* 方案 1：左右分栏固定屏高，彻底取消多层折叠拉长页面 */
        <div className="grid overflow-hidden rounded-xl border border-slate-200 bg-white md:h-[520px] md:grid-cols-[260px_1fr]">
          {/* 左侧：12 项毕业要求独立滚动清单 */}
          <div className="max-h-56 divide-y divide-slate-100 overflow-y-auto border-b border-slate-200 bg-slate-50/60 md:max-h-none md:border-r md:border-b-0">
            {groups.map(({ req, rows }) => {
              const active = activeGroup?.req.id === req.id;
              const readyCount = rows.filter((r) => r.value !== null).length;
              const below = req.value !== null && req.value < plan.threshold;
              return (
                <button
                  key={req.id}
                  type="button"
                  onClick={() => setSelectedReqId(req.id)}
                  className={
                    "flex w-full items-center justify-between gap-2 px-3.5 py-3 text-left text-xs transition " +
                    (active
                      ? "bg-sky-50/90 font-semibold text-sky-900"
                      : "text-slate-700 hover:bg-white")
                  }
                >
                  <div className="min-w-0">
                    <div className="truncate">
                      <span className="mr-1 font-mono text-slate-400">
                        GR{req.id}
                      </span>
                      {req.name.split(/[：:]/)[0]}
                    </div>
                    <div className="mt-0.5 text-[11px] font-normal text-slate-500 tabular-nums">
                      指标点 {readyCount} / {rows.length}
                    </div>
                  </div>
                  <span
                    className={
                      "shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-semibold tabular-nums " +
                      (req.value === null
                        ? "bg-amber-100/80 text-amber-800"
                        : below
                          ? "bg-orange-100 text-orange-800"
                          : "bg-emerald-50 text-emerald-700")
                    }
                  >
                    {req.value === null ? "待补" : req.value.toFixed(3)}
                  </span>
                </button>
              );
            })}
          </div>

          {/* 右侧：当前选中毕业要求的全部指标点明细（独立滚动） */}
          <div className="overflow-y-auto p-4">
            {activeGroup && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">
                      GR{activeGroup.req.id} ·{" "}
                      {activeGroup.req.name.split(/[：:]/)[0]}
                    </h4>
                    <p className="mt-0.5 text-xs text-slate-500">
                      共 {activeGroup.rows.length} 个指标点 · 已出分{" "}
                      {
                        activeGroup.rows.filter((r) => r.value !== null).length
                      }{" "}
                      个
                    </p>
                  </div>
                  <span
                    className={
                      "rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums " +
                      (activeGroup.req.value === null
                        ? "bg-amber-50 text-amber-800"
                        : activeGroup.req.value < plan.threshold
                          ? "bg-orange-50 text-orange-700"
                          : "bg-emerald-50 text-emerald-700")
                    }
                  >
                    {activeGroup.req.value === null
                      ? "待补齐"
                      : `${activeGroup.req.value.toFixed(4)} · ${
                          activeGroup.req.value < plan.threshold
                            ? "低于阈值"
                            : "达标"
                        }`}
                  </span>
                </div>

                {activeGroup.rows.map((pt) => (
                  <div
                    key={pt.id}
                    className="space-y-2.5 rounded-xl border border-slate-200/90 bg-slate-50/40 p-3.5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2 text-xs">
                      <div className="min-w-0 flex-1">
                        <span className="mr-2 inline-block rounded-md bg-sky-100/80 px-2 py-0.5 font-mono font-bold text-sky-900">
                          指标点 {pt.id.replace("-", ".")}
                        </span>
                        <span className="text-slate-700">{pt.description}</span>
                      </div>
                      <span
                        className={
                          "shrink-0 font-bold tabular-nums " +
                          (pt.value === null
                            ? "text-amber-700"
                            : pt.value < plan.threshold
                              ? "text-orange-700"
                              : "text-sky-700")
                        }
                      >
                        {pt.value?.toFixed(4) ?? "待补齐"}
                      </span>
                    </div>

                    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                      <table className="w-full border-collapse text-left text-xs leading-5">
                        <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                          <tr>
                            <th className="px-3 py-2 font-medium whitespace-nowrap">
                              支撑课程
                            </th>
                            <th className="px-2.5 py-2 text-right font-medium whitespace-nowrap">
                              权重
                            </th>
                            <th className="px-3 py-2 font-medium whitespace-nowrap">
                              对应 OBJ · 权重 · 达成值
                            </th>
                            <th className="px-2.5 py-2 text-right font-medium whitespace-nowrap">
                              目标达成值
                            </th>
                            <th className="px-3 py-2 text-right font-medium whitespace-nowrap">
                              加权结果
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {pt.details.map((d) => {
                            const support = points
                              .find((p) => p.id === pt.id)
                              ?.supports.find((s) => s.course === d.course);
                            const targets = plan.courses
                              .find((c) => c.name === d.course)
                              ?.syllabusTargets?.filter((t) =>
                                t.points.includes(pt.id),
                              );
                            return (
                              <tr
                                className="align-top hover:bg-slate-50/60"
                                key={d.course}
                              >
                                <td className="px-3 py-2 font-medium text-slate-900">
                                  {d.course}
                                  {changed.has(d.course) && (
                                    <span className="ml-1.5 rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700">
                                      未保存
                                    </span>
                                  )}
                                </td>
                                <td className="px-2.5 py-2 text-right text-slate-600 tabular-nums whitespace-nowrap">
                                  {support?.level && support.level !== "待核对"
                                    ? support.level + " · "
                                    : ""}
                                  {pt.sum === 0
                                    ? "待核定"
                                    : +(d.weight * 100).toFixed(4) + "%"}
                                </td>
                                <td className="px-3 py-2">
                                  {support?.goals.length ? (
                                    <div className="flex flex-wrap gap-1">
                                      {support.goals.map((g) => (
                                        <span
                                          key={g.id}
                                          className="inline-flex items-center rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] text-slate-700"
                                        >
                                          {g.id} · {+(g.weight * 100).toFixed(0)}
                                          % ·{" "}
                                          {scores[d.course]?.[g.id]?.toFixed(
                                            3,
                                          ) ?? "待补报"}
                                        </span>
                                      ))}
                                    </div>
                                  ) : (
                                    <span className="text-amber-800">
                                      {targets?.length
                                        ? "大纲 " +
                                          targets.map((t) => t.id).join("、")
                                        : "缺少目标映射"}
                                      {Object.keys(scores[d.course] ?? {})
                                        .length > 0 && (
                                        <span className="ml-1.5 font-mono text-[11px] text-slate-600">
                                          {Object.entries(
                                            scores[d.course] ?? {},
                                          )
                                            .map(
                                              ([k, v]) =>
                                                `${k} ${v?.toFixed(3)}`,
                                            )
                                            .join(" · ")}
                                        </span>
                                      )}
                                    </span>
                                  )}
                                  {d.errors.length > 0 && (
                                    <p className="mt-1 text-[11px] text-amber-800">
                                      {[...new Set(d.errors)].join("、")}
                                    </p>
                                  )}
                                </td>
                                <td className="px-2.5 py-2 text-right tabular-nums text-slate-700">
                                  {d.value?.toFixed(4) ?? "—"}
                                </td>
                                <td className="px-3 py-2 text-right font-semibold tabular-nums text-slate-900">
                                  {d.value === null || pt.sum === 0
                                    ? "—"
                                    : (d.weight * d.value).toFixed(4)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {pt.issues.length > 0 && (
                      <p className="text-xs font-medium text-amber-800">
                        提示：{pt.issues[0]}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
