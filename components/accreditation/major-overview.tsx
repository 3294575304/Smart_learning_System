"use client";
import { EvaluationBadge } from "./evaluation-status";

import { useState, type CSSProperties } from "react";
import { ChevronRight } from "lucide-react";
import { AdminModal } from "@/components/ui/admin-modal";
import type { Report } from "@/services/accreditation/calculation.mjs";
import type { Cycle, State } from "@/services/accreditation/schemas";
import { courseProgress } from "@/services/accreditation/helpers";
import { awaitingPlan } from "@/services/accreditation/evaluation-cycles";
import styles from "./major-overview.module.css";

type Props = {
  state: State;
  cycle: Cycle;
  report: Report;
  published: boolean;
  historical: boolean;
  open: (tab: string) => void;
};

const link =
  "inline-flex items-center gap-1 py-1 text-xs font-semibold text-sky-800 hover:underline";
const score = (value: number | null) =>
  value == null ? "待出分" : value.toFixed(4);

export function MajorOverview({
  state,
  cycle,
  report,
  published,
  historical,
  open,
}: Props) {
  const [detailId, setDetailId] = useState<number>();
  const { requirements, points } = report;
  const selected = requirements.find((r) => r.id === detailId);
  const selectedPoints = selected
    ? points.filter((p) => selected.points.includes(p.id))
    : [];
  const { threshold } = state;
  const { received, total } = courseProgress(state, cycle);
  const ready = points.filter((p) => p.value != null).length;
  const scored = requirements.filter((r) => r.value != null);
  const passed = scored.filter((r) => r.value! >= threshold).length;
  const complete = scored.length === requirements.length && scored.length > 0;
  const lowest = complete ? Math.min(...scored.map((r) => r.value!)) : null;
  const focus =
    lowest == null
      ? requirements.find((r) => r.value == null)
      : requirements.find((r) => r.value === lowest);
  const gap = lowest == null ? null : lowest - threshold;
  const pending = !historical && !published && awaitingPlan(state);
  const metrics = [
    { name: "课程数据收集进度", count: received, total, tab: "courses" },
    { name: "指标点出分", count: ready, total: points.length, tab: "points" },
    {
      name: "要求达标",
      count: passed,
      total: requirements.length,
      tab: "overview",
    },
  ];
  const label = historical ? "历史补录" : cycle.locked ? "已归档" : published ? "正式结果" : "试算";
  return (
    <section
      aria-label="毕业要求达成情况"
      className="min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-4 text-sm sm:px-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-base font-bold text-slate-900">
            毕业要求达成情况
          </h2>
          {!pending && (
            <EvaluationBadge status={label} />
          )}
        </div>
        {!pending && (
          <button
            type="button"
            className={link}
            onClick={() => open("improvement")}
          >
            查看历届对比 <ChevronRight size={15} aria-hidden />
          </button>
        )}
      </div>
      {pending || !requirements.length ? (
        <p className="py-7 text-center text-sm text-slate-600">
          {pending
            ? "上传培养方案后，这里将显示课程报送和毕业要求达成情况。"
            : "本批次暂无毕业要求数据。"}
        </p>
      ) : (
        <>
          {!historical && (
            <div className="my-4 grid grid-cols-3 divide-x divide-slate-200 border-y border-slate-100 py-3">
              {metrics.map((m, i) => (
                <button
                  type="button"
                  key={m.tab}
                  onClick={() => open(m.tab)}
                  className="group flex min-w-0 flex-col items-center justify-center gap-1 px-1 py-1 text-xs text-slate-600 sm:text-sm lg:flex-row lg:gap-3"
                >
                  <span className="group-hover:text-sky-800 group-hover:underline">
                    {m.name}
                  </span>
                  <span className="tabular-nums">
                    <b
                      className={
                        "text-lg sm:text-2xl " +
                        (i === 2 && complete
                          ? passed === requirements.length
                            ? "text-emerald-700"
                            : "text-orange-700"
                          : "text-slate-900")
                      }
                    >
                      {m.count}
                    </b>{" "}
                    / {m.total}
                  </span>
                </button>
              ))}
            </div>
          )}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span className="inline-flex items-center gap-2">
              <span className="w-6 border-t-2 border-dashed border-red-500" />
              达标线 {threshold.toFixed(2)}
              {passed < scored.length && (
                <b className="text-orange-800">
                  {scored.length - passed} 项未达标
                </b>
              )}
            </span>
            <span>
              {historical ? "仅展示已补录的数据" : "点击柱形查看指标点"}
            </span>
          </div>
          <div
            className={styles.plot}
            style={
              {
                "--limit": threshold * 100 + "%",
                "--groups": requirements.length,
              } as CSSProperties
            }
          >
            <div className={styles.chart} data-many={requirements.length > 14}>
              <div className={styles.guide} aria-hidden="true">
                {[1, threshold, 0].map((v, i) => (
                  <span
                    key={i}
                    className={i === 1 ? styles.cut : undefined}
                    style={{ bottom: v * 100 + "%" }}
                  >
                    {v.toFixed(2)}
                  </span>
                ))}
              </div>
              {requirements.map((r) => {
                const warn = r.value != null && r.value < threshold;
                const status =
                  r.value == null
                    ? "待出分"
                    : warn
                      ? "未达标"
                      : r.value === lowest
                        ? "最低项"
                        : "达标";
                const name =
                  "GR" +
                  r.id +
                  " " +
                  r.name +
                  " · " +
                  score(r.value) +
                  (r.value == null ? "" : " · " + status);
                return (
                  <button
                    type="button"
                    key={r.id}
                    className={styles.column}
                    aria-haspopup="dialog"
                    aria-label={name}
                    title={name}
                    onClick={() => setDetailId(r.id)}
                    style={
                      { "--score": (r.value ?? 0) * 100 + "%" } as CSSProperties
                    }
                  >
                    <span className={styles.barSpace}>
                      <span className={styles.bar} data-state={status} />
                      <strong className={styles.value}>{score(r.value)}</strong>
                    </span>
                    <span className="font-semibold">GR{r.id}</span>
                  </button>
                );
              })}
            </div>
          </div>
          {focus && (
            <div
              className={
                "mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg px-3 py-2 text-sm " +
                (gap != null && gap < 0
                  ? "bg-orange-50 text-orange-900"
                  : "bg-sky-50 text-sky-900")
              }
            >
              <div className="flex min-w-0 flex-1 basis-64 flex-wrap items-center gap-x-3 gap-y-1">
                <span className="text-xs">
                  {lowest == null
                    ? requirements.length - scored.length + " 项待出分"
                    : "最低项"}
                </span>
                <strong className="wrap-anywhere">
                  GR{focus.id} {focus.name.split(/[：:]/)[0]}
                </strong>
                {gap != null && (
                  <>
                    <b className="tabular-nums">{score(lowest)}</b>
                    <span className="text-xs">
                      {gap === 0
                        ? "达到达标线"
                        : (gap < 0 ? "低于达标线 " : "高出达标线 ") +
                          Math.abs(gap).toFixed(4)}
                    </span>
                  </>
                )}
              </div>
              <button
                type="button"
                className={link}
                aria-haspopup="dialog"
                onClick={() => setDetailId(focus.id)}
              >
                查看明细 <ChevronRight size={14} />
              </button>
            </div>
          )}
        </>
      )}
      {selected && (
        <AdminModal
          open
          title={"GR" + selected.id + " " + selected.name}
          description={
            cycle.name + " · " + state.name + " · " + state.version + "培养方案"
          }
          onClose={() => setDetailId(undefined)}
          footer={
            <>
              <button
                type="button"
                className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
                onClick={() => setDetailId(undefined)}
              >
                关闭
              </button>
              {!historical && (
                <button
                  type="button"
                  className="rounded-lg bg-sky-700 px-3 py-2 text-xs font-semibold text-white"
                  onClick={() => open("overview")}
                >
                  查看达成度矩阵
                </button>
              )}
            </>
          }
        >
          <div className="flex flex-wrap justify-between gap-2 text-sm">
            <b>
              {label} · {score(selected.value)}
            </b>
            <span>达标线 {threshold.toFixed(2)}</span>
          </div>
          <p className="mt-2 text-xs text-slate-600">
            {historical
              ? "历史补录只展示已有数据。"
              : "各指标点全部出分后，取其中的最低值作为该项毕业要求达成度。"}
          </p>
          <ul className="mt-4 divide-y divide-slate-100 text-sm">
            {selectedPoints.map((p) => (
              <li key={p.id} className="py-3">
                <div className="flex flex-wrap items-baseline justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <b>指标点 {p.id}</b>
                    {selected.minimum.includes(p.id) && (
                      <span className="ml-2 rounded bg-sky-50 px-2 py-1 text-xs text-sky-800">
                        最低项
                      </span>
                    )}
                    {p.description && (
                      <p className="mt-1 text-xs leading-5 wrap-anywhere text-slate-600">
                        {p.description}
                      </p>
                    )}
                  </div>
                  <span className="font-semibold tabular-nums">
                    {score(p.value)}
                  </span>
                </div>
                {p.value == null &&
                  p.issues?.map((msg, i) => (
                    <p key={i} className="mt-1 text-xs text-amber-800">
                      {msg}
                    </p>
                  ))}
              </li>
            ))}
          </ul>
          {!selectedPoints.length && (
            <p className="mt-4 text-sm text-slate-600">本项暂无指标点明细。</p>
          )}
        </AdminModal>
      )}
    </section>
  );
}
