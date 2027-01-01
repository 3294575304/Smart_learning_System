"use client";
import { useState } from "react";
import { ClipboardCheck } from "lucide-react";
import type { Cycle } from "@/services/accreditation/schemas";
const status = (task: NonNullable<Cycle["tasks"]>[number]) =>
  task.done ? "已验收" : task.feedback ? "待验收" : "待教师反馈";

export function ImprovementTasks({
  cycle,
  busy,
  readOnly,
  onAccept,
}: {
  cycle: Cycle;
  busy: boolean;
  readOnly: boolean;
  onAccept: (course: string, id: string) => void;
}) {
  const tasks = cycle.tasks ?? [];
  const [filter, setFilter] = useState("全部");
  const visible = tasks.filter(
    (t) => filter === "全部" || filter === status(t),
  );
  const today = new Date().toLocaleDateString("sv-SE");
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 text-xs shadow-xs sm:p-5">
      <h3 className="mb-3 text-base font-bold">{cycle.name}改进任务</h3>
      <div className="mb-2 flex w-fit flex-wrap gap-1 rounded-lg bg-slate-100 p-1">
        {["全部", "待教师反馈", "待验收", "已验收"].map((f) => (
          <button
            type="button"
            key={f}
            onClick={() => setFilter(f)}
            aria-pressed={f === filter}
            className={
              "rounded-md px-2.5 py-1.5 font-medium " +
              (f === filter
                ? "bg-sky-700 text-white"
                : "text-slate-700 hover:bg-white")
            }
          >
            {f}{" "}
            {f === "全部"
              ? tasks.length
              : tasks.filter((t) => f === status(t)).length}
          </button>
        ))}
      </div>
      <div className="divide-y divide-slate-100">
        {visible.map((t) => {
          const late = !t.done && !t.feedback && t.due < today;
          return (
            <article
              key={t.id}
              className="flex flex-wrap items-center justify-between gap-3 py-4"
            >
              <div className="min-w-0 flex-1 space-y-1.5 leading-relaxed wrap-anywhere">
                <div className="flex flex-wrap items-center gap-2">
                  <ClipboardCheck className="size-4 text-sky-700" />
                  <b className="text-sm">{t.course}</b>
                  <span
                    className={
                      "rounded-full px-2 py-0.5 " +
                      (late
                        ? "bg-rose-50 text-rose-700"
                        : t.done
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-sky-50 text-sky-800")
                    }
                  >
                    {late ? "逾期待反馈" : status(t)}
                  </span>
                </div>
                <p>{t.description}</p>
                <p className="text-slate-500">截止 {t.due}</p>
                {!!t.feedback && (
                  <p className="text-sky-800">教师反馈　{t.feedback}</p>
                )}
              </div>
              {t.feedback && !t.done && !readOnly && (
                <button
                  type="button"
                  className="rounded-lg bg-sky-700 px-3 py-2 font-medium text-white hover:bg-sky-800 disabled:opacity-50"
                  disabled={busy}
                  onClick={() => onAccept(t.course, t.id)}
                >
                  验收任务
                </button>
              )}
            </article>
          );
        })}
      </div>
      {!visible.length && (
        <p className="py-8 text-center text-slate-500">
          {tasks.length
            ? "当前筛选下没有任务。"
            : "本届暂无改进任务。可在未达标或达成度下降的毕业要求明细中分派任务。"}
        </p>
      )}
    </section>
  );
}
