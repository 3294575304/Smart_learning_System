"use client";
import { useState } from "react";
import { AdminModal } from "@/components/ui/admin-modal";
import type { State, Cycle } from "@/services/accreditation/schemas";
import type { Report } from "@/services/accreditation/calculation.mjs";
import type { ApprovalEntry } from "@/services/accreditation/approval-flow";

type Row = {
  course: State["courses"][number];
  avg: number | null;
  status: string;
  source: string;
  canReview: boolean;
  block: string;
};
const pct = (v: number) => Number((100 * v).toFixed(3)) + "%";
const button =
  "rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-sky-800 disabled:opacity-50";

export function CollegeCourseMatrix({
  rows,
  cycle,
  state,
  report,
  busy,
  review,
  entries,
}: {
  rows: Row[];
  cycle: Cycle;
  state: State;
  report: Report;
  busy: boolean;
  entries: ApprovalEntry[];
  review?: (name: string, approve: boolean) => Promise<boolean>;
}) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState("");
  const [exceptions, setExceptions] = useState(false);
  const visible = rows.filter(
    (r) =>
      r.course.name.toLowerCase().includes(query.trim().toLowerCase()) &&
      (!exceptions || r.status === "退回" || (r.status !== "通过" && r.block)),
  );
  const row = rows.find((r) => r.course.name === selected);
  const next = visible.find((r) => r.canReview && r.course.name !== selected);
  const supports = state.points.flatMap((p) =>
    p.supports.filter((s) => s.course === selected).map((s) => ({ p, s })),
  );
  const history = entries.filter((e) => e.courses?.includes(selected));
  async function decide(approve: boolean, advance = false) {
    if (!review || busy || !row || (approve && !row.canReview)) return;
    if (await review(selected, approve))
      setSelected(advance && next ? next.course.name : "");
  }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <input
          className="rounded-lg border border-slate-200 px-3 py-2"
          aria-label="搜索支撑课程"
          placeholder="搜索支撑课程"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {review && (
          <label className="flex items-center gap-1">
            <input
              type="checkbox"
              checked={exceptions}
              onChange={(e) => setExceptions(e.target.checked)}
            />
            只看异常及需他人处理的课程
          </label>
        )}
        <span className="text-slate-500">
          {visible.length} 门 · 点击查看大纲、权重与计算明细
        </span>
      </div>
      <div className="grid max-h-[30rem] gap-2 overflow-auto sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {visible.map((r) => (
          <button
            type="button"
            key={r.course.name}
            onClick={() => setSelected(r.course.name)}
            className={
              "space-y-2 rounded-xl border p-3 text-left text-xs transition hover:border-sky-400 focus-visible:ring-2 focus-visible:ring-sky-500 " +
              (r.status === "通过"
                ? "border-emerald-200 bg-emerald-50/50"
                : r.status === "退回"
                  ? "border-rose-200 bg-rose-50"
                  : "border-slate-200 bg-slate-50/70")
            }
          >
            <span className="flex items-start justify-between gap-2">
              <strong className="break-words text-slate-900">
                {r.course.name}
              </strong>
              <span
                className={
                  "shrink-0 " +
                  (r.status === "退回"
                    ? "text-rose-800"
                    : r.status === "通过"
                      ? "text-emerald-800"
                      : "text-amber-800")
                }
              >
                {r.status}
              </span>
            </span>
            <span className="block text-slate-600">
              {r.course.goals.length} 个 OBJ ·{" "}
              {r.course.syllabusTargets?.length ? "已关联大纲" : "未关联大纲"} ·
              均值 {r.avg?.toFixed(4) ?? "—"}
            </span>
            <span className="block font-semibold text-sky-700">
              {review && r.status === "待复核" && r.block
                ? r.block
                : review && r.canReview
                  ? "查看并复核 ›"
                  : "查看明细 ›"}
            </span>
          </button>
        ))}
        {!visible.length && (
          <p className="p-3 text-xs text-slate-500">当前筛选下暂无课程。</p>
        )}
      </div>
      <AdminModal
        open={!!row}
        title={selected + " · " + (review ? "课程复核" : "方案核对")}
        placement="right"
        size="xl"
        busy={busy}
        onClose={() => setSelected("")}
        description={cycle.name + " · " + row?.source + " · " + row?.status}
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              className={button}
              disabled={busy}
              onClick={() => setSelected("")}
            >
              关闭
            </button>
            {review &&
              row &&
              (row.canReview || (row.status === "通过" && !row.block)) && (
                <button
                  type="button"
                  disabled={busy}
                  className={button + " text-rose-700"}
                  onClick={() => void decide(false)}
                >
                  退回补正
                </button>
              )}
            {review && row?.canReview && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  className={button}
                  onClick={() => void decide(true)}
                >
                  复核通过
                </button>
                {next && (
                  <button
                    type="button"
                    disabled={busy}
                    className="rounded-xl bg-sky-700 px-3 py-2 text-xs font-semibold text-white"
                    onClick={() => void decide(true, true)}
                  >
                    通过并查看下一门
                  </button>
                )}
              </>
            )}
          </div>
        }
      >
        {row && (
          <div className="space-y-4 text-sm text-slate-700">
            {row.block && review && (
              <p className="rounded-lg bg-amber-50 p-3 text-amber-900">
                {row.block}
              </p>
            )}
            <h4 className="font-bold text-slate-900">报送成绩与教学大纲</h4>
            {row.course.goals.map((g) => {
              const target = row.course.syllabusTargets?.find(
                (t) => t.id === g.id,
              );
              return (
                <div key={g.id} className="rounded-xl bg-slate-50 p-3">
                  <strong className="float-right text-sky-800">
                    {cycle.scores[selected]?.[g.id]?.toFixed(4) ?? "待出分"}
                  </strong>
                  <b>{g.id}</b>　{g.name}
                  {target && (
                    <p className="mt-1 text-xs leading-5 text-slate-600">
                      大纲目标　{target.name} · {target.points.join("、")}{" "}
                      {target.evidence}
                    </p>
                  )}
                </div>
              );
            })}
            <h4 className="font-bold text-slate-900">
              指标点支撑关系 · 课程权重 W × 目标加权值
            </h4>
            {supports.map(({ p, s }) => {
              const detail = report.points
                .find((x) => x.id === p.id)
                ?.details.find((x) => x.course === selected);
              return (
                <article
                  key={p.id}
                  className="space-y-2 rounded-xl border border-slate-200 p-3 text-xs leading-5"
                >
                  <strong>
                    指标点 {p.id} · W {pct(s.weight)}{" "}
                    {s.equalObjFallback ? "· 自动等权" : ""}
                  </strong>
                  <p>{p.description}</p>
                  <p>
                    {s.goals
                      .map(
                        (g) =>
                          g.id +
                          " (" +
                          (cycle.scores[selected]?.[g.id]?.toFixed(4) ?? "—") +
                          ") × α " +
                          pct(g.weight),
                      )
                      .join(" + ") || "待核对目标映射"}
                  </p>
                  <p className="font-semibold text-sky-800">
                    {detail?.value != null
                      ? "贡献值 " +
                        pct(s.weight) +
                        " × " +
                        detail.value.toFixed(4) +
                        " = " +
                        (detail.value * s.weight).toFixed(4)
                      : detail?.errors.join("、") || "待计算"}
                  </p>
                </article>
              );
            })}
            <h4 className="font-bold text-slate-900">课程复核意见</h4>
            {history.map((e) => (
              <p key={e.id} className="text-xs break-words">
                {new Date(e.createdAt).toLocaleString("zh-CN")} · {e.label} ·{" "}
                {e.reason}
              </p>
            ))}
            {!history.length && (
              <p>{cycle.reviews?.[selected]?.reason ?? "暂无复核意见"}</p>
            )}
          </div>
        )}
      </AdminModal>
    </div>
  );
}
