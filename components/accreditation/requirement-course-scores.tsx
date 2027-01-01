"use client";
import { courseDataSummary } from "@/services/accreditation/course-data";
import { EvaluationBadge } from "./evaluation-status";
import type { State, Cycle } from "@/services/accreditation/schemas";
import type { Report } from "@/services/accreditation/calculation.mjs";
import { ObjectiveLink } from "./objective-detail";

export function RequirementCourseScores({
  state,
  cycle,
  report,
  visible,
  edit,
  disabled,
}: {
  state: State;
  cycle: Cycle;
  report: Report;
  visible: State["courses"];
  edit?: (name: string) => void;
  disabled: boolean;
}) {
  const summary = courseDataSummary(state, cycle, {});
  const names = new Set(visible.map((c) => c.name));
  const points = state.points
    .map((p) => ({
      ...p,
      supports: p.supports.filter((s) => names.has(s.course)),
    }))
    .filter((p) => p.supports.length);
  const listed = new Set(
    points.flatMap((p) => p.supports.map((s) => s.course)),
  );
  const extra = visible.filter((c) => !listed.has(c.name));
  return (
    <>
      {report.requirements.map((r) => {
        const group = points.filter((p) => r.points.includes(p.id));
        if (!group.length) return null;
        return (
          <details
            key={r.id}
            open={group[0] === points[0] || names.size < 5}
            className="rounded-xl border border-slate-200 bg-white text-xs"
          >
            <summary className="cursor-pointer px-4 py-3 font-bold text-slate-900">
              毕业要求 {r.id} · {r.name}
              <span className="ml-2 font-medium text-slate-500">
                {group.length} 个指标点 · {r.value?.toFixed(4) ?? "待出分"}
              </span>
            </summary>
            {group.map((p) => (
              <div key={p.id} className="border-t border-slate-100 px-4 py-3">
                <div className="mb-2 flex gap-2">
                  <b className="shrink-0 text-sky-800">{p.id}</b>
                  <span>{p.description}</span>
                </div>
                {p.supports.map((s) => {
                  const goal = s.goals.length === 1 ? s.goals[0].id : null;
                  const score = goal ? cycle.scores[s.course]?.[goal] : null;
                  return (
                    <div
                      className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-100 py-2 tabular-nums"
                      key={s.course}
                    >
                      <span className="min-w-32 flex-1 font-semibold">
                        {s.course}
                      </span>
                      <span className="w-20 text-slate-500">
                        权重 {+(s.weight * 100).toFixed(3)}%
                      </span>
                      <span className="min-w-28">
                        {goal ? (
                          <ObjectiveLink course={s.course} goal={goal}>
                            {goal} · {score?.toFixed(4) ?? "待出分"}
                          </ObjectiveLink>
                        ) : (
                          "目标待核对"
                        )}
                      </span>
                      <span className="min-w-20">
                        {cycle.bindings[s.course] ? (
                          "平台成绩"
                        ) : edit ? (
                          <button
                            disabled={disabled}
                            onClick={() => edit(s.course)}
                            className="font-semibold text-sky-700"
                          >
                            {cycle.submitted[s.course]
                              ? "修改成绩"
                              : "单课补录"}
                          </button>
                        ) : (
                          <EvaluationBadge status={summary.label(s.course)} compact />
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>
            ))}
          </details>
        );
      })}
      {!!extra.length && (
        <div className="flex flex-wrap gap-2 rounded-lg bg-amber-50 p-3 text-xs">
          尚未关联指标点
          {extra.map((c) => (
            <button
              disabled={!edit || disabled || !!cycle.bindings[c.name]}
              key={c.name}
              onClick={() => edit?.(c.name)}
            >
              {c.name}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
