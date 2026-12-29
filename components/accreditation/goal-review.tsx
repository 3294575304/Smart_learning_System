"use client";
import { useState } from "react";
import type { Plan, Cycle } from "@/services/accreditation/schemas";
import type { inspectMappings } from "@/services/accreditation/goal-matching";

type Row = ReturnType<typeof inspectMappings>[number];
export type SaveMappings = (
  course: string,
  mappings: { pointId: string; goals: { id: string; weight: number }[] }[],
) => Promise<boolean>;
const button =
  "rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-sky-800 disabled:opacity-50";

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
  const [message, setMessage] = useState("");
  const names = [...new Set(rows.map((r) => r.support.course))];
  const name = names.includes(selected) ? selected : names[0];
  const current = rows.filter((r) => r.support.course === name);
  const course = current[0]?.course;
  return (
    <div className="space-y-3 rounded-xl border border-sky-200 bg-sky-50/50 p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-bold">
          课程目标映射 · {names.length} 门课程有 {rows.length} 条待核对
        </h3>
        <select
          className={button + " max-w-full"}
          aria-label="待核对课程"
          disabled={busy}
          value={name}
          onChange={(e) => {
            setSelected(e.target.value);
            setMessage("");
          }}
        >
          {names.map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </div>
      <p className="text-xs text-slate-600">
        已自动匹配唯一课程目标或明确标注观测点编号的目标。请按教学大纲核对其余关联，每个观测点的目标权重合计为
        100%。保存后自动切换到下一门。
      </p>
      {message && (
        <p role="status" className="text-xs text-sky-800">
          {message}
        </p>
      )}
      {course?.goals.length ? (
        <CourseReview
          key={name}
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
        <p>尚无课程目标，请先在步骤 3 导入本课程的目标与成绩。</p>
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
  const [draft, setDraft] = useState<Record<string, string[]>>({});
  const mappings = rows.map(({ point }) => ({
    pointId: point.id,
    goals: course.goals
      .map((g, i) => ({
        id: g.id,
        weight: Number(draft[point.id]?.[i] || 0) / 100,
      }))
      .filter((g) => g.weight !== 0),
  }));
  const valid = mappings.every(
    (m) =>
      m.goals.every((g) => g.weight > 0 && g.weight <= 1) &&
      Math.abs(m.goals.reduce((s, g) => s + g.weight, 0) - 1) <= 1e-6,
  );
  return (
    <div className="space-y-3">
      {rows.map(({ point }) => {
        const values = draft[point.id] ?? course.goals.map(() => "");
        const update = (weights: string[]) =>
          setDraft((prev) => ({ ...prev, [point.id]: weights }));
        return (
          <div
            className="rounded-lg border border-slate-200 bg-white p-3"
            key={point.id}
          >
            <p className="mb-3 text-xs leading-5">
              <b className="mr-2 text-sky-800">{point.id}</b>
              {point.description}
            </p>
            <div className="flex flex-wrap items-end gap-3">
              {course.goals.map((g, i) => (
                <div key={g.id} className="max-w-full text-xs">
                  <p className="mb-1 text-slate-600">
                    {g.name === g.id ? g.id : g.id + " · " + g.name}　得分{" "}
                    {scores[g.id]?.toFixed(4) ?? "—"}
                  </p>
                  <input
                    aria-label={point.id + " " + g.id + " 权重百分比"}
                    className="w-24 rounded-lg border border-slate-300 px-2 py-2"
                    type="number"
                    min="0"
                    max="100"
                    step="any"
                    placeholder="0"
                    value={values[i] ?? ""}
                    onChange={(e) =>
                      update(
                        values.map((v, j) => (j === i ? e.target.value : v)),
                      )
                    }
                  />{" "}
                  %
                  <button
                    type="button"
                    className="ml-2 text-sky-700 underline"
                    onClick={() =>
                      update(
                        course.goals.map((_, j) => (i === j ? "100" : "0")),
                      )
                    }
                  >
                    仅此目标
                  </button>
                </div>
              ))}
              <button
                type="button"
                className={button}
                onClick={() => {
                  const part = Math.floor(10000 / course.goals.length);
                  update(
                    course.goals.map((_, i) =>
                      String(
                        (i === 0
                          ? 10000 - part * (course.goals.length - 1)
                          : part) / 100,
                      ),
                    ),
                  );
                }}
              >
                本行均分
              </button>
              <span className="py-2 text-xs">
                合计 {values.reduce((s, v) => s + Number(v), 0).toFixed(2)}%
              </span>
            </div>
          </div>
        );
      })}
      <button
        type="button"
        className="rounded-lg bg-sky-700 px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
        disabled={busy || !valid}
        onClick={() => void save(course.name, mappings)}
      >
        保存本门映射并继续
      </button>
    </div>
  );
}
