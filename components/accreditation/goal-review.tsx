"use client";
import { ObjectiveLink } from "./objective-detail";
import { useState } from "react";
import type { Plan, Cycle } from "@/services/accreditation/schemas";
import {
  goalResult,
  singleMapping,
  selectedGoal,
  type Mapping,
  type SupportRow,
} from "@/services/accreditation/alpha-matrix";
import { GoalSelect } from "./goal-select";

export type SaveMappings = (
  course: string,
  mappings: Mapping[],
) => Promise<boolean>;
export function GoalReview({
  plan,
  rows,
  scores,
  busy,
  save,
}: {
  plan: Plan;
  rows: SupportRow[];
  scores: Cycle["scores"];
  busy: boolean;
  save: SaveMappings;
}) {
  const [query, setQuery] = useState("");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const groups = new Map<string, SupportRow[]>();
  for (const row of rows) {
    const list = groups.get(row.point.id) ?? [];
    list.push(row);
    groups.set(row.point.id, list);
  }
  const q = query.trim().toLowerCase();
  const visible = plan.points.filter(
    (p) =>
      (!pending || groups.get(p.id)?.some((r) => !r.valid)) &&
      (!q ||
        [p.id, p.description, ...p.supports.map((s) => s.course)].some((s) =>
          s.toLowerCase().includes(q),
        )),
  );
  return (
    <div className="space-y-4 text-xs text-slate-700">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
        <span className="mr-auto">
          每门课程在一个指标点下只选一个 OBJ。修改后自动保存，原始成绩保持不变。
        </span>
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={pending}
            onChange={(e) => setPending(e.target.checked)}
          />
          只看待核对
        </label>
        <input
          className="rounded-lg border border-slate-200 bg-white px-3 py-2"
          placeholder="搜索课程或指标点"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {message && (
        <p role="status" className="rounded-lg bg-sky-50 p-2 text-sky-800">
          {message}
        </p>
      )}
      {!visible.length && (
        <p className="p-4 text-center text-slate-500">没有符合条件的指标点</p>
      )}
      {plan.requirements.map((name, i) => {
        const points = visible.filter(
          (p) => p.id.split("-")[0] === String(i + 1),
        );
        if (!points.length) return null;
        return (
          <section className="space-y-2" key={i}>
            <h3 className="text-sm font-bold text-slate-900">
              毕业要求 {i + 1}　{name}
            </h3>
            {points.map((point) => {
              const entries = (groups.get(point.id) ?? []).map((row) => ({
                row,
                ...goalResult(
                  row,
                  selectedGoal(row),
                  scores[row.support.course],
                ),
              }));
              const w = entries.reduce(
                (s, { row }) => s + row.support.weight,
                0,
              );
              const complete =
                entries.every((x) => x.contribution != null) &&
                Math.abs(w - 1) <= 1e-6;
              const total = entries.reduce(
                (s, x) => s + (x.contribution ?? 0),
                0,
              );
              const missing = entries.filter((x) => !x.row.valid).length;
              return (
                <details
                  key={point.id}
                  open
                  className="overflow-hidden rounded-xl border border-slate-200 bg-white"
                >
                  <summary className="cursor-pointer bg-slate-50 px-4 py-3 font-semibold">
                    <span className="text-sky-800">指标点 {point.id}</span>　
                    {point.description}
                    <span className="ml-3 inline-block text-slate-500">
                      权重合计 {+(w * 100).toFixed(4)}%
                    </span>
                    <span
                      className={
                        "ml-3 inline-block " +
                        (complete && total >= plan.threshold
                          ? "text-emerald-700"
                          : "text-amber-700")
                      }
                    >
                      {missing
                        ? missing + " 门待核对"
                        : Math.abs(w - 1) > 1e-6
                          ? "请核对课程权重"
                          : complete
                            ? "达成度 " +
                              total.toFixed(4) +
                              (total >= plan.threshold
                                ? " · 达标"
                                : " · 未达标")
                            : "待补成绩"}
                    </span>
                  </summary>
                  <div className="overflow-auto">
                    <table className="w-full min-w-[38rem] text-left tabular-nums">
                      <thead className="text-slate-500">
                        <tr>
                          {[
                            "支撑课程",
                            "课程权重",
                            "对应 OBJ",
                            "达成度",
                            "贡献值",
                            "状态",
                          ].map((label) => (
                            <th className="px-4 py-2" key={label}>
                              {label}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {entries.map(({ row, score, contribution }) => (
                          <tr
                            key={row.support.course}
                            className="border-t border-slate-100"
                          >
                            <td className="px-4 py-2 font-medium">
                              {row.support.course}
                            </td>
                            <td className="px-4">
                              {+(row.support.weight * 100).toFixed(4)}%
                            </td>
                            <td className="px-4 py-2">
                              <GoalSelect
                                row={row}
                                value={selectedGoal(row)}
                                disabled={busy}
                                onSelect={async (id) => {
                                  setMessage("");
                                  const ok = await save(row.support.course, [
                                    singleMapping(row, id),
                                  ]);
                                  setMessage(
                                    ok
                                      ? "已保存 " +
                                          point.id +
                                          " · " +
                                          row.support.course +
                                          " 对应的 " +
                                          id
                                      : "保存失败，请核对页面提示。",
                                  );
                                }}
                              />
                            </td>
                            <td className="px-4"><ObjectiveLink course={row.support.course} goal={selectedGoal(row)}>{score?.toFixed(4) ?? "—"}</ObjectiveLink></td>
                            <td className="px-4">
                              {contribution?.toFixed(4) ?? "—"}
                            </td>
                            <td
                              className={
                                row.valid && score != null
                                  ? "px-4 text-emerald-700"
                                  : "px-4 text-amber-700"
                              }
                            >
                              {!row.valid
                                ? "待核对"
                                : score == null
                                  ? "待补成绩"
                                  : "已匹配"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}
