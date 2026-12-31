"use client";
import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import type { Plan, Cycle } from "@/services/accreditation/schemas";
import type { inspectMappings } from "@/services/accreditation/goal-matching";

import {
  equalSelected,
  inspectEdits,
  type Edits,
} from "@/services/accreditation/alpha-matrix";
import { GoalWeightInput } from "./goal-weight-input";
type Row = ReturnType<typeof inspectMappings>[number];
export type SaveMappings = (
  course: string,
  mappings: { pointId: string; goals: { id: string; weight: number }[] }[],
) => Promise<boolean>;

const chipBtn =
  "rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:border-sky-300 hover:text-sky-700 disabled:opacity-40";

export function GoalReview({
  rows,
  scores,
  busy,
  save,
}: {
  rows: Row[];
  scores: Cycle["scores"];
  busy: boolean;
  save: SaveMappings;
}) {
  const [selected, setSelected] = useState("");
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");

  const courseSummaries = useMemo(() => {
    const map = new Map<
      string,
      { name: string; total: number; pending: number }
    >();
    for (const r of rows) {
      const name = r.support.course;
      const entry = map.get(name) ?? { name, total: 0, pending: 0 };
      entry.total += 1;
      if (!r.valid) entry.pending += 1;
      map.set(name, entry);
    }
    return Array.from(map.values());
  }, [rows]);

  const names = useMemo(
    () => courseSummaries.map((c) => c.name),
    [courseSummaries],
  );
  const name = names.includes(selected) ? selected : names[0];
  const visibleCourses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return courseSummaries.filter(
      (c) => !q || c.name.toLowerCase().includes(q),
    );
  }, [courseSummaries, search]);

  const current = rows.filter((r) => r.support.course === name);
  const course = current[0]?.course;

  return (
    <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/50 p-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900">
            课程目标映射核对 · {names.length} 门课程 · {rows.length} 条关联
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            增减勾选会将当前指标点的已选 OBJ
            自动等分，也可手动调整百分比，合计须为 100%。
          </p>
        </div>
        {names.length > 8 && (
          <div className="relative w-full sm:w-52">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="筛选待核对课程..."
              className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pr-2.5 pl-8 text-xs text-slate-900 outline-none focus:border-sky-500"
            />
          </div>
        )}
      </div>

      {/* 课程胶囊直选（替代原生 <select> 下拉框） */}
      <div
        role="tablist"
        aria-label="待核对课程"
        className="flex max-h-36 flex-wrap gap-2 overflow-y-auto py-0.5"
      >
        {visibleCourses.map((c) => {
          const active = c.name === name;
          return (
            <button
              key={c.name}
              type="button"
              role="tab"
              aria-selected={active}
              disabled={busy}
              onClick={() => {
                setSelected(c.name);
                setMessage("");
              }}
              className={
                "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition disabled:opacity-50 " +
                (active
                  ? "border-sky-500 bg-sky-50 text-sky-800 shadow-sm"
                  : "border-slate-200 bg-white text-slate-700 hover:border-sky-300")
              }
            >
              <span className="max-w-[14rem] truncate">{c.name}</span>
              <span
                className={
                  "rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums " +
                  (c.pending > 0
                    ? "bg-amber-100 text-amber-800"
                    : "bg-emerald-100 text-emerald-700")
                }
              >
                {c.pending > 0 ? c.pending : "✓"}
              </span>
            </button>
          );
        })}
        {visibleCourses.length === 0 && (
          <span className="text-xs text-slate-400">无匹配课程</span>
        )}
      </div>

      {message && (
        <p
          role="status"
          className="rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-800"
        >
          {message}
        </p>
      )}

      {course?.goals.length ? (
        <CourseReview
          key={JSON.stringify([
            name,
            current.map((r) => [r.point.id, r.support.goals]),
          ])}
          course={course}
          rows={current}
          scores={scores[name] ?? {}}
          busy={busy}
          save={async (n, values) => {
            const ok = await save(n, values);
            setMessage(
              ok
                ? "已保存《" + n + "》的映射，课程成绩保持不变。"
                : "保存失败，请查看页面提示后重试。",
            );
            if (ok) setSelected("");
            return ok;
          }}
        />
      ) : (
        <p className="rounded-lg border border-dashed border-slate-300 bg-white px-4 py-3 text-xs text-slate-500">
          尚无课程目标，请先上传教学大纲或导入课程质量报告。
        </p>
      )}
    </div>
  );
}

function CourseReview({
  course,
  rows,
  scores,
  busy,
  save,
}: {
  course: Plan["courses"][number];
  rows: Row[];
  scores: Cycle["scores"][string];
  busy: boolean;
  save: SaveMappings;
}) {
  const [draft, setDraft] = useState<Edits>({});
  const entries = inspectEdits({ course, rows, status: "pending" }, draft);
  const mappings = entries.map(({ row, weights }) => ({
    pointId: row.point.id,
    goals: course.goals
      .map((g, i) => ({ id: g.id, weight: weights[i] }))
      .filter((g) => g.weight > 0),
  }));
  const valid = entries.every((e) => e.valid);

  return (
    <div className="space-y-3">
      {entries.map(
        ({
          row: { point },
          values,
          valid: totalOk,
          before,
          sum,
          count,
          completed,
          invalid,
        }) => {
          const update = (weights: Edits[string]) =>
            setDraft((prev) => ({ ...prev, [point.id]: weights }));
          const total = sum * 100;

          return (
            <div
              className="space-y-3 rounded-xl border border-slate-200 bg-white p-3.5"
              key={point.id}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="shrink-0 rounded-md bg-sky-50 px-2 py-0.5 font-mono font-semibold text-sky-800">
                    指标点 {point.id}
                  </span>
                  <p
                    className="truncate text-xs text-slate-600"
                    title={point.description}
                  >
                    {point.description}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span
                    className={
                      "font-semibold tabular-nums " +
                      (totalOk ? "text-emerald-700" : "text-amber-700")
                    }
                  >
                    {!count
                      ? "请勾选 OBJ"
                      : invalid
                        ? "请输入大于 0 且不超过 100 的权重"
                        : "合计 " +
                          Number(total.toFixed(6)) +
                          "%" +
                          (totalOk ? " ✓" : "")}
                  </span>
                  <button
                    type="button"
                    className={chipBtn}
                    disabled={busy || !completed}
                    onClick={() => completed && update(completed)}
                  >
                    补齐末项
                  </button>
                  <button
                    type="button"
                    className={chipBtn}
                    disabled={busy || !count}
                    onClick={() => update(equalSelected(values))}
                  >
                    已选等权
                  </button>
                </div>
              </div>

              {/* 精简 OBJ 权重胶囊：仅突出 OBJ 编号、得分与百分比输入 */}
              <div className="flex flex-wrap gap-2">
                {course.goals.map((g, i) => (
                  <div
                    key={g.id}
                    title={g.name !== g.id ? `${g.id} · ${g.name}` : g.id}
                    className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-1.5"
                  >
                    <span className="font-mono font-semibold text-slate-900">
                      {g.id}
                    </span>
                    <span className="text-[11px] text-slate-500 tabular-nums">
                      {scores[g.id]?.toFixed(3) ?? "—"}
                    </span>
                    <GoalWeightInput
                      pointId={point.id}
                      goal={g}
                      index={i}
                      values={values}
                      original={before[i]}
                      disabled={busy}
                      onEdit={update}
                    />
                  </div>
                ))}
              </div>
            </div>
          );
        },
      )}
      <div className="flex justify-end">
        <button
          type="button"
          className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-sky-700 disabled:opacity-40"
          disabled={busy || !valid}
          onClick={() => void save(course.name, mappings)}
        >
          保存《{course.name}》映射并继续
        </button>
      </div>
    </div>
  );
}
