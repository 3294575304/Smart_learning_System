"use client";
import { EvaluationBadge } from "@/components/accreditation/evaluation-status";
import { useState } from "react";
import { ClipboardCheck, RefreshCw } from "lucide-react";
import type { Cycle } from "@/services/accreditation/schemas";
import {
  buildImprovementRows,
  filterImprovementRows,
  type ImprovementFilter,
} from "@/services/accreditation/improvement-tasks";
import {
  chinaDate,
  type SupervisionTask,
  type Operation,
} from "@/services/accreditation/supervision";
import {
  SupervisionTaskItem,
  SupervisionActionDialog,
  type useSupervisionData,
} from "./supervision-board";
const status = (task: NonNullable<Cycle["tasks"]>[number]) =>
  task.done ? "已验收" : task.feedback ? "待验收" : "待教师反馈";

const filters: [ImprovementFilter, string][] = [
  ["all", "全部"],
  ["mine", "待我处理"],
  ["teacher", "待教师反馈"],
  ["acceptance", "待验收"],
  ["overdue", "已逾期"],
  ["closed", "已办结"],
];
export function ImprovementTasks({
  cycle,
  busy,
  readOnly,
  onAccept,
  supervision,
  focusId,
  onRefresh,
}: {
  cycle: Cycle;
  busy: boolean;
  readOnly: boolean;
  onAccept: (course: string, id: string) => void;
  supervision?: ReturnType<typeof useSupervisionData>;
  focusId?: string | null;
  onRefresh: () => void;
}) {
  const [filter, setFilter] = useState<ImprovementFilter>("all");
  const [query, setQuery] = useState("");
  const [dialog, setDialog] = useState<{
    task: SupervisionTask;
    operation: Operation;
  }>();
  const [notice, setNotice] = useState("");
  const data = supervision?.data;
  const loading = supervision?.loading;
  const error = supervision?.error;
  const tasks = buildImprovementRows(
    cycle.tasks ?? [],
    data?.tasks ?? [],
    data?.today ?? chinaDate(),
  );
  const visible = filterImprovementRows(tasks, filter, query);
  function refresh() {
    supervision?.refresh();
    onRefresh();
  }
  return (
    <section
      aria-label="改进任务列表"
      className="min-w-0 space-y-4 rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-700 shadow-xs sm:p-5"
    >
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1">
          {filters.map(([id, label]) => (
            <button
              type="button"
              key={id}
              onClick={() => setFilter(id)}
              aria-pressed={id === filter}
              className={
                "rounded-md px-2.5 py-1.5 text-xs font-medium " +
                (id === filter
                  ? "bg-sky-700 text-white"
                  : "text-slate-700 hover:bg-white")
              }
            >
              {label} {filterImprovementRows(tasks, id, "").length}
            </button>
          ))}
        </div>
        <div className="ml-auto flex w-full items-center gap-2 sm:w-auto">
          <input
            type="search"
            aria-label="搜索改进任务"
            placeholder="搜索课程、任务或反馈"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-xs sm:w-56"
          />
          <button
            type="button"
            disabled={busy || loading}
            onClick={refresh}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw size={14} />
            刷新
          </button>
        </div>
      </div>
      {notice && (
        <p role="status" className="text-emerald-700">
          {notice}
        </p>
      )}
      {loading && !data && (
        <p role="status" className="text-xs text-slate-500">
          正在读取上级任务…
        </p>
      )}
      {error && (
        <p role="alert" className="text-rose-700">
          上级任务读取失败，{error}{" "}
          <button
            type="button"
            className="text-sky-700 underline"
            onClick={supervision?.refresh}
          >
            重试
          </button>
        </p>
      )}
      {focusId && data && !data.tasks.some((t) => t.taskId === focusId) && (
        <p role="status" className="text-amber-700">
          当前届次未找到通知中的任务，请核对专业、届次和授权。
        </p>
      )}
      <div className="max-h-[42rem] divide-y divide-slate-100 overflow-y-auto">
        {visible.map((row) => {
          if (row.kind === "supervision")
            return (
              <SupervisionTaskItem
                key={"supervision-" + row.task.taskId}
                role="major"
                task={row.task}
                focusId={focusId}
                overdue={row.overdue}
                loading={busy || !!loading || readOnly}
                onAction={(operation) =>
                  setDialog({ operation, task: row.task })
                }
              />
            );
          const t = row.task;
          const late = row.overdue;
          return (
            <article
              key={"course-" + t.id}
              className="flex flex-wrap items-center justify-between gap-3 py-4"
            >
              <div className="min-w-0 flex-1 space-y-1.5 leading-relaxed wrap-anywhere">
                <div className="flex flex-wrap items-center gap-2">
                  <ClipboardCheck className="size-4 text-sky-700" />
                  <span className="text-slate-500">课程改进</span>
                  <b className="text-sm">{t.course}</b>
                  <EvaluationBadge status={late ? "逾期待反馈" : status(t)} compact />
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
        {!visible.length &&
          !loading &&
          !error &&
          !(focusId && !tasks.length) && (
            <p className="rounded-xl bg-slate-50 px-3 py-8 text-center text-sm text-slate-500">
              {tasks.length
                ? "没有符合条件的任务。"
                : cycle.name +
                  "暂无改进任务。可在未达标或达成度下降的毕业要求明细中分派任务。"}
            </p>
          )}
      </div>
      {dialog && data && (
        <SupervisionActionDialog
          {...dialog}
          data={data}
          close={() => setDialog(undefined)}
          done={(msg) => {
            setDialog(undefined);
            setNotice(msg);
            setFilter("all");
            setQuery("");
            supervision?.refresh();
          }}
        />
      )}
    </section>
  );
}
