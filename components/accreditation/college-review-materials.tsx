"use client";
import { useMemo, useState } from "react";
import type { Cycle, State } from "@/services/accreditation/schemas";
import type { FiveStepSummary } from "@/services/accreditation/five-step-summary";
import { inspectMappings } from "@/services/accreditation/goal-matching";
import { ObjectiveLink } from "./objective-detail";
import { locationLabel, type Issue } from "./college-return-issues";
import { stepLabels } from "./college-five-overview";

export function reviewFindings(
  state: State,
  s: FiveStepSummary,
  problems: string[],
  blocks: Map<string, string>,
) {
  const items: Issue[] = [];
  if (!s.planUploaded) return [{step:1 as const,reason:"待上传培养方案"}];
  for (const p of state.points) {
    const sum = p.supports.reduce((v, a) => v + a.weight, 0);
    if (Math.abs(sum - 1) > 1e-6)
      items.push({
        step: 1,
        pointId: p.id,
        reason: "课程权重合计为 " + sum.toFixed(6) + "，请核对",
      });
    for (const a of p.supports)
      if (a.level === "待核对")
        items.push({
          step: 1,
          course: a.course,
          pointId: p.id,
          reason: "支撑等级待核对",
        });
  }
  for (const course of s.missingSyllabusCourses)
    items.push({ step: 2, course, reason: "缺少大纲目标与指标点对应关系" });
  for (const course of s.missingReportCourses)
    items.push({ step: 3, course, reason: "课程质量报告未报送" });
  for (const course of s.invalidReportCourses)
    items.push({ step: 3, course, reason: "课程目标达成度待核对" });
  for (const { course, pointId } of s.invalidMappings)
    items.push({ step: 4, course, pointId, reason: "OBJ 映射无效或缺失" });
  for (const [course, reason] of blocks)
    if (
      reason &&
      !(reason === "待报送" && s.missingReportCourses.includes(course))
    )
      items.push({ step: 3, course, reason });
  for (const problem of problems) {
    const course = state.courses.find((c) =>
      problem.startsWith(c.name + "："),
    )?.name;
    items.push({ step: 3, course, reason: problem });
  }
  return items.sort((a, b) => a.step - b.step);
}
const button =
  "rounded-lg border border-slate-200 bg-white px-3 py-2 font-medium text-sky-800 hover:bg-sky-50 disabled:opacity-50";
export function ReviewFindings({
  items,
  onReturn,
  busy,
}: {
  items: Issue[];
  onReturn?: (items: Issue[]) => void;
  busy: boolean;
}) {
  const [selected, setSelected] = useState<Issue[]>([]);
  const [filter, setFilter] = useState(0);
  const selectedItems = items.filter((i) =>
    selected.some(
      (s) =>
        s.step === i.step &&
        s.course === i.course &&
        s.pointId === i.pointId &&
        s.reason === i.reason,
    ),
  );
  const visible = items.filter((i) => !filter || i.step === filter);
  if (!items.length) return null;
  return (
    <details className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-900">
      <summary className="cursor-pointer font-semibold">
        材料与数据核对清单 · {items.length} 项
      </summary>
      <div className="my-2 flex flex-wrap items-center gap-2">
        <select
          aria-label="按步骤筛选问题"
          className={button}
          value={filter}
          onChange={(e) => setFilter(Number(e.target.value))}
        >
          <option value={0}>全部步骤</option>
          {stepLabels.slice(0, 4).map((label, i) => (
            <option key={label} value={i + 1}>
              {label}
            </option>
          ))}
        </select>
        {onReturn && (
          <button
            type="button"
            className={button}
            disabled={busy || !selectedItems.length}
            onClick={() =>
              onReturn(
                selectedItems.map((i) => ({
                  ...i,
                  reason: i.reason.slice(0, 300),
                })),
              )
            }
          >
            退回所选问题（{selectedItems.length}/20）
          </button>
        )}
      </div>
      <div className="max-h-72 divide-y divide-amber-100 overflow-y-auto rounded-lg bg-white text-slate-700">
        {visible.map((i, index) => (
          <label key={index} className="flex items-start gap-2 p-2">
            {onReturn && (
              <input
                type="checkbox"
                disabled={
                  busy ||
                  (!selectedItems.includes(i) && selectedItems.length >= 20)
                }
                checked={selectedItems.includes(i)}
                onChange={(e) =>
                  setSelected(
                    e.target.checked
                      ? [...selectedItems, i]
                      : selectedItems.filter((v) => v !== i),
                  )
                }
              />
            )}
            <span className="break-words">
              <strong>{locationLabel(i)}</strong> · {i.reason}
            </span>
          </label>
        ))}
        {!visible.length && <p className="p-2">本步骤暂无待核对问题。</p>}
      </div>
    </details>
  );
}

export function CollegeReviewMaterials({
  state,
  cycle,
  step,
  items,
  onReturn,
  busy,
}: {
  state: State;
  cycle: Cycle;
  step: number;
  items: Issue[];
  onReturn?: (items: Issue[]) => void;
  busy: boolean;
}) {
  const [q, setQuery] = useState("");
  const [only, setOnly] = useState(false);
  const mappings = useMemo(() => inspectMappings(state), [state]);
  const contains = (text: string) =>
    text.toLowerCase().includes(q.toLowerCase().trim());
  const issues = items.filter((i) => i.step === step);
  const courses = state.courses.filter(
    (c) =>
      (!only || issues.some((i) => i.course === c.name)) &&
      contains(
        [
          c.name,
          c.syllabusName,
          ...c.goals.map((g) => g.id),
          ...mappings.filter((r) => r.course === c).map((r) => r.point.id),
        ].join(" "),
      ),
  );
  const points = state.points.filter(
    (p) =>
      (!only || issues.some((i) => i.pointId === p.id)) &&
      contains(
        [p.id, p.description, ...p.supports.map((a) => a.course)].join(" "),
      ),
  );
  const plan = step === 1;
  const syllabus = step === 2;
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-slate-900">
          {stepLabels[step - 1]} ·{" "}
          {plan ? points.length + " 个指标点" : courses.length + " 门课程"}
        </h3>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-1">
            <input
              type="checkbox"
              checked={only}
              onChange={(e) => setOnly(e.target.checked)}
            />
            仅看待核对
          </label>
          <input
            type="search"
            aria-label="检索审核材料"
            placeholder="课程或指标点"
            className="max-w-full min-w-0 rounded-lg border px-3 py-2"
            value={q}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>
      {plan && (
        <p className="break-words text-slate-500">
          来源文档 · {state.source || "未记录"}　达标阈值 {state.threshold}
        </p>
      )}
      <div className="max-h-[35rem] divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
        {plan
          ? points.map((p) => {
              const sum = p.supports.reduce((s, r) => s + r.weight, 0);
              return (
                <article key={p.id} className="space-y-2 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong>
                      指标点 {p.id} ·{" "}
                      {state.requirements[Number(p.id.split("-")[0]) - 1]}
                    </strong>
                    <span
                      className={
                        Math.abs(sum - 1) > 1e-6
                          ? "text-rose-700"
                          : "text-emerald-700"
                      }
                    >
                      权重和 {Number(sum.toFixed(6))}
                      {Math.abs(sum - 1) > 1e-6 && " · 异常"}
                    </span>
                    {onReturn && (
                      <button
                        disabled={busy}
                        className="text-rose-700"
                        onClick={() =>
                          onReturn([{ step: 1, pointId: p.id, reason: "" }])
                        }
                      >
                        退回此项
                      </button>
                    )}
                  </div>
                  <p>
                    {p.description}
                    {p.page ? " · 原文 P" + p.page : ""}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {p.supports.map((a) => (
                      <span
                        key={a.course}
                        className={
                          "rounded-md px-2 py-1 " +
                          (a.level === "待核对"
                            ? "bg-amber-50 text-amber-800"
                            : "bg-slate-50")
                        }
                      >
                        {a.course} · {+(100 * a.weight).toFixed(4)}% {a.level}
                      </span>
                    ))}
                  </div>
                </article>
              );
            })
          : courses.map((c) => {
              const rows = mappings.filter((r) => r.course === c);
              const submitted = !!cycle.submitted[c.name];
              return (
                <article key={c.name} className="space-y-2 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong className="text-slate-900">{c.name}</strong>
                    <span className="min-w-0 flex-1 break-words text-slate-500">
                      {syllabus
                        ? c.syllabusName || "未记录大纲文件名"
                        : !submitted
                          ? "待报送"
                          : cycle.bindings?.[c.name]
                            ? "平台正式成绩"
                            : "课程报告 / 手工录入"}
                    </span>
                    {onReturn && (
                      <button
                        disabled={busy}
                        className="text-rose-700"
                        onClick={() =>
                          onReturn([
                            {
                              step: syllabus ? 2 : 3,
                              course: c.name,
                              reason: "",
                            },
                          ])
                        }
                      >
                        退回此课
                      </button>
                    )}
                  </div>
                  {issues
                    .filter((i) => i.course === c.name)
                    .map((i, n) => (
                      <p key={n} className="text-amber-700">
                        {i.reason}
                      </p>
                    ))}
                  {syllabus &&
                    c.syllabusTargets?.map((t) => (
                      <details key={t.id}>
                        <summary className="cursor-pointer text-sky-800">
                          {t.id} → {t.points.join("、") || "未关联指标点"} ·{" "}
                          {t.name}
                        </summary>
                        <p className="my-1 rounded-lg bg-slate-50 p-2 break-words">
                          {t.evidence || "无大纲原文摘录"}
                        </p>
                      </details>
                    ))}
                  {!syllabus && submitted && (
                    <div className="flex flex-wrap gap-3">
                      {c.goals.map((g) => (
                        <ObjectiveLink key={g.id} course={c.name} goal={g.id}>
                          {g.id} ·{" "}
                          {cycle.scores[c.name]?.[g.id]?.toFixed(4) ?? "待出分"}
                        </ObjectiveLink>
                      ))}
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <span>实际支撑</span>
                    {rows.length
                      ? rows.map((r) => (
                          <span
                            key={r.point.id}
                            className="rounded-md bg-slate-50 px-2 py-1"
                          >
                            {r.point.id} →{" "}
                            {r.valid ? (
                              <ObjectiveLink
                                course={c.name}
                                goal={r.support.goals[0].id}
                              />
                            ) : (
                              <span className="text-amber-700">映射待核对</span>
                            )}
                          </span>
                        ))
                      : "暂无支撑关系"}
                  </div>
                </article>
              );
            })}
        {!(plan ? points : courses).length && (
          <p className="p-4">暂无匹配材料。</p>
        )}
      </div>
    </section>
  );
}
