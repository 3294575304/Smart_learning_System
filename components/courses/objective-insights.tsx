"use client";
import { compareObjective } from "@/services/course-analytics/objective-comparison";
import { useState, useEffect } from "react";
import { requestApi } from "./request-api";
import type {
  CourseObjectiveAnalytics,
  ObjectiveMetricMode,
} from "@/services/course-analytics/objective-calculations";
import type {
  diagnoseCourse,
  previousCourse,
} from "@/services/course-analytics/course-insights";
type Props = {
  courseId: string;
  mode: ObjectiveMetricMode;
  objectives: CourseObjectiveAnalytics["objectives"];
};
function useInsight<T>(courseId: string, mode: ObjectiveMetricMode) {
  const [busy, setBusy] = useState(false);
  const [data, setData] = useState<T>();
  const [error, setError] = useState("");
  async function run() {
    setBusy(true);
    setError("");
    const result = await requestApi<T>("/api/teacher/results/insights", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ courseId, mode, action: "diagnose" }),
    });
    setBusy(false);
    if (result.success) setData(result.data);
    else setError(result.error);
  }
  return { busy, data, error, run };
}
export function Diagnosis({ courseId, mode, objectives }: Props) {
  const { busy, data, error, run } = useInsight<
    Awaited<ReturnType<typeof diagnoseCourse>>
  >(courseId, mode);
  const [open, setOpen] = useState(false);
  const label = (text: string) =>
    text.replace(
      /目标\s*(\d+)/gu,
      (full, n) => objectives[Number(n) - 1]?.code ?? full,
    );
  const ranked = objectives
    .filter((o) => o.byMode[mode].all !== null)
    .sort(
      (a, b) =>
        a.byMode[mode].all! -
        a.thresholdIndex -
        (b.byMode[mode].all! - b.thresholdIndex),
    );
  const target = ranked[0];
  if (!target) return null;
  const weak = target.weakConcepts.find(
    (k) => k.averageMastery !== null && k.averageMastery < 75,
  );
  return (
    <div className="ml-auto text-sm">
      <button
        type="button"
        className="tt-btn"
        onClick={() => {
          setOpen(true);
          if (!data && !busy) void run();
        }}
      >
        AI 课程诊断
      </button>
      {open && (
        <dialog
          aria-label="AI 课程诊断"
          ref={(el) => {
            if (el && !el.open) el.showModal();
          }}
          onClose={() => setOpen(false)}
          className="fixed inset-0 m-auto w-[min(92vw,34rem)] space-y-4 rounded-2xl p-6 text-slate-800 shadow-xl backdrop:bg-slate-900/30"
        >
          <div className="flex items-center justify-between">
            <strong className="text-lg">全课程诊断</strong>
            <button
              className="tt-btn-line"
              type="button"
              onClick={() => setOpen(false)}
            >
              关闭
            </button>
          </div>
          <p role="status" className="font-semibold text-sky-800">
            {busy
              ? "正在分析，先查看规则建议"
              : data
                ? "AI 建议 · 待核对"
                : (error || "AI 暂不可用") + " · 规则建议"}
          </p>
          {data ? (
            <>
              <p>
                <b>课程诊断　</b>
                {label(data.finding)}
              </p>
              <p>
                <b>改进措施　</b>
                {label(data.action)}
              </p>
              <p>
                <b>复测方法　</b>
                {label(data.check)}
              </p>
            </>
          ) : (
            <>
              <p>
                {target.code} 距达标线的余量最小，
                {target.distributionByMode[mode].fail} 人未达标。
              </p>
              <p>
                {weak
                  ? "先讲解「" + weak.name + "」的典型错题，再布置变式练习。"
                  : "先核对未达标学生的提交记录与答题证据。"}
              </p>
              <p>下次同目标测验后，复核未达标人数与参评覆盖率。</p>
            </>
          )}
        </dialog>
      )}
    </div>
  );
}
type Baseline = Awaited<ReturnType<typeof previousCourse>>;
export function History({ courseId, mode, objectives }: Props) {
  const [baseline, setBaseline] = useState<Baseline>();
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void requestApi<Baseline>("/api/teacher/results/insights", {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ courseId, mode: "blended", action: "history" }),
    }).then((res) => {
      if (controller.signal.aborted) return;
      if (res.success) setBaseline(res.data);
      else setError(true);
    });
    return () => controller.abort();
  }, [courseId, retry]);
  const rows = objectives.map((o) => {
    const current = o.byMode[mode].all;
    return {
      o,
      current,
      ...compareObjective(o, current, mode, baseline?.rows),
    };
  });
  if (!error && !rows.some((r) => r.delta !== null)) return null;
  return (
    <div className="w-full min-w-0 space-y-4 text-sm">
      {error ? (
        <button
          type="button"
          className="tt-btn-line"
          onClick={() => {
            setError(false);
            setRetry((n) => n + 1);
          }}
        >
          往期数据加载失败，重试
        </button>
      ) : (
        <section className="min-w-0 space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <h4 className="font-bold text-slate-900">历届 OBJ 达成度对比</h4>
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full min-w-[560px] text-right tabular-nums">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  {[
                    "课程目标",
                    "上届 · " + baseline?.term,
                    "本届",
                    "变化",
                    "本届状态",
                  ].map((title, i) => (
                    <th
                      scope="col"
                      key={title}
                      className={
                        "px-4 py-3 font-medium " + (i === 0 ? "text-left" : "")
                      }
                    >
                      {title}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map(({ o, current, previous, delta, status }) => (
                  <tr key={o.code}>
                    <th
                      scope="row"
                      title={o.title}
                      className="px-4 py-3 text-left"
                    >
                      {o.code}
                    </th>
                    {[previous, current].map((v, i) => (
                      <td className="px-4 py-3" key={i}>
                        <div className="flex items-center justify-end gap-3">
                          <div
                            aria-hidden="true"
                            className="hidden h-2 w-20 overflow-hidden rounded-full bg-slate-100 md:block"
                          >
                            {v !== null && (
                              <div
                                className={
                                  "h-full rounded-full " +
                                  (i ? "bg-sky-700" : "bg-slate-400")
                                }
                                style={{ width: Math.min(100, v * 100) + "%" }}
                              />
                            )}
                          </div>
                          {v?.toFixed(4) ?? "—"}
                        </div>
                      </td>
                    ))}
                    <td
                      className={
                        "px-4 py-3 font-semibold " +
                        (!delta
                          ? "text-slate-500"
                          : delta > 0
                            ? "text-teal-700"
                            : "text-rose-700")
                      }
                    >
                      {delta === null
                        ? "—"
                        : delta === 0
                          ? "持平"
                          : (delta > 0 ? "↑ +" : "↓ ") + delta.toFixed(4)}
                    </td>
                    <td
                      className={
                        "px-4 py-3 " +
                        (status === "未达标"
                          ? "font-semibold text-rose-700"
                          : "")
                      }
                    >
                      {status}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
