"use client";
import { EvaluationBadge, StatusIcon } from "@/components/accreditation/evaluation-status";
import { useState } from "react";
import { ArrowRight, Inbox } from "lucide-react";
import { archivePaused } from "@/services/accreditation/attainment-review";
import { newestFirst } from "@/services/accreditation/evaluation-cycles";
import type { readAccreditation } from "@/services/accreditation/service";

type Data = Awaited<ReturnType<typeof readAccreditation>>;
type Task = {
  workspace: string;
  cycle: string;
  batch: string;
  name: string;
  version: string;
  type: "达成度报告" | "报告归档" | "院务";
  status: string;
  action: string;
  target: "approval" | "permissions";
  returned?: boolean;
  reason?: string;
  point?: string;
  round?: number;
  details?: string;
};

export function collegeTasks(data: Data, collegeId?: string) {
  const result: Task[] = [];
  for (const w of data.workspaces.filter((w) => w.collegeId === collegeId)) {
    const rows = data.summaries.filter((r) => r.id === w.id);
    for (const r of rows) {
      const base = {
        workspace: w.id,
        cycle: r.cycleId,
        name: w.name,
        batch: r.name,
        version: r.version,
      };
      const report = {
        ...base,
        type: "达成度报告",
        target: "approval",
        round: r.reviewVersion,
        details: r.steps
          ? "大纲 " +
            r.steps.syllabusCount +
            "/" +
            r.steps.totalCourses +
            " · 课程数据 " +
            r.steps.reportCount +
            "/" +
            r.steps.totalCourses +
            " · OBJ 映射 " +
            r.steps.validMappingCount +
            "/" +
            r.steps.supportCount
          : undefined,
      } as const;
      if (r.phase === "院级审核") {
        result.push({
          ...report,
          status: r.progress ?? "待学院受理",
          action:
            r.progress === "待发布"
              ? "核对发布"
              : r.progress === "待学院受理"
                ? "进入审核"
                : "继续审核",
        });
      } else if (r.phase === "已退回") {
        result.push({
          ...report,
          status: "已退回 · 待补正",
          returned: true,
          reason: r.reportReturn,
          point: r.returnPoint,
          action: "查看意见",
        });
      } else if (
        r.phase === "已发布" &&
        !archivePaused({ id: r.cycleId, name: r.name })
      ) {
        result.push({
          ...report,
          type: "报告归档",
          status: "已发布 · 待归档",
          action: "查看归档",
        });
      }
    }
    const first = rows[0];
    if (first && !first.managers.length)
      result.push({
        workspace: w.id,
        cycle: first.cycleId,
        name: w.name,
        batch: "",
        version: "",
        type: "院务",
        target: "permissions",
        action: "去授权",
        status: "未指定专业管理员",
      });
  }
  return result.sort(
    (a, b) =>
      Number(!!a.returned) - Number(!!b.returned) ||
      newestFirst({ name: a.batch }, { name: b.batch }) ||
      a.name.localeCompare(b.name, "zh-CN"),
  );
}

const field =
  "max-w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-700";
export function CollegeReviewInbox({
  tasks,
  open,
  crossCount = 0,
  crossInbox,
}: {
  crossCount?: number;
  crossInbox?: React.ReactNode;
  tasks: Task[];
  open: (
    target: string,
    workspace: string,
    cycle: string,
    params?: Record<string, string>,
  ) => void;
}) {
  const [batch, setBatch] = useState("");
  const [major, setMajor] = useState("");
  const [kind, setKind] = useState("");
  const [view, setView] = useState<"pending" | "returned" | "cross">("pending");
  const cross = view === "cross";
  const returned = view === "returned";
  const byFilter = tasks.filter(
    (t) =>
      (!batch || batch === t.batch) &&
      (!major || major === t.workspace) &&
      (!kind || kind === t.type),
  );
  const count = (flag: boolean) =>
    byFilter.filter((t) => !!t.returned === flag).length;
  const options = [
    ...new Map(tasks.map((t) => [t.workspace, t.name])).entries(),
  ];
  const visible = byFilter.filter((t) => !!t.returned === returned);
  return (
    <section
      id="college-review-inbox"
      className="scroll-mt-24 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
          <Inbox size={18} className="text-sky-700" />
          全院待办
        </h2>
        <div className={cross ? "hidden" : "flex flex-wrap gap-2"}>
          <select
            aria-label="筛选待办批次"
            className={field}
            value={batch}
            onChange={(e) => setBatch(e.target.value)}
          >
            <option value="">全部批次</option>
            {[...new Set(tasks.map((t) => t.batch).filter(Boolean))].map(
              (b) => (
                <option key={b}>{b}</option>
              ),
            )}
            {batch && !tasks.some((t) => t.batch === batch) && (
              <option>{batch}</option>
            )}
          </select>
          <select
            aria-label="筛选待办专业"
            className={field}
            value={major}
            onChange={(e) => setMajor(e.target.value)}
          >
            <option value="">全部专业</option>
            {options.map(([id, n]) => (
              <option key={id} value={id}>
                {n}
              </option>
            ))}
            {major && !options.some(([id]) => id === major) && (
              <option value={major}>所选专业</option>
            )}
          </select>
          <select
            aria-label="筛选待办类型"
            className={field}
            value={kind}
            onChange={(e) => setKind(e.target.value)}
          >
            <option value="">全部类型</option>
            <option>达成度报告</option>
            <option>报告归档</option>
            <option>院务</option>
          </select>
          {(batch || kind || major) && (
            <button
              type="button"
              className="px-2 text-xs text-sky-700"
              onClick={() => {
                setKind("");
                setMajor("");
                setBatch("");
              }}
            >
              重置
            </button>
          )}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 border-b border-slate-100 pb-3">
        {[false, true].map((flag) => (
          <button
            type="button"
            key={String(flag)}
            aria-pressed={!cross && returned === flag}
            onClick={() => setView(flag ? "returned" : "pending")}
            className={
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold " +
              (!cross && returned === flag
                ? "bg-sky-700 text-white"
                : "bg-slate-100 text-slate-600 hover:bg-sky-50")
            }
          >
            <StatusIcon status={flag ? "已退回" : "待我院处理"} selected={!cross && returned === flag} />
            {flag ? "已退回 · 等待专业处理" : "待我院处理"} {count(flag)}
          </button>
        ))}
        <button
          type="button"
          aria-pressed={cross}
          onClick={() => setView("cross")}
          className={
            "rounded-lg px-3 py-1.5 text-xs font-semibold " +
            (cross
              ? "bg-sky-700 text-white"
              : "bg-slate-100 text-slate-600 hover:bg-sky-50 hover:text-sky-800")
          }
        >
          跨院协作 {crossCount}
        </button>
        <span className="ml-auto text-xs text-slate-500">
          {cross ? "所有批次的跨院申请" : "独立筛选，不受上方评价批次限制"}
        </span>
      </div>
      <div hidden={!cross}>
        {crossCount ? (
          crossInbox
        ) : (
          <p className="py-6 text-center text-sm text-slate-500">
            暂无跨院协作申请
          </p>
        )}
      </div>
      <div
        hidden={cross}
        className="max-h-[32rem] divide-y divide-slate-100 overflow-auto"
      >
        {!visible.length && (
          <p className="py-6 text-center text-sm text-slate-500">
            {returned ? "当前范围暂无已退回事项" : "当前范围暂无待处理事项"}
          </p>
        )}
        {(["达成度报告", "报告归档", "院务"] as const).map((type) => {
          const rows = visible.filter((t) => t.type === type);
          return (
            rows.length > 0 && (
              <section key={type} aria-label={type}>
                <h3 className="sticky top-0 z-10 bg-slate-50 px-2 py-2 text-xs font-bold text-slate-700">
                  {type === "达成度报告" ? returned ? "已退回报告" : "达成度报告审核" : type} · {rows.length} 项
                </h3>
                <div className="divide-y divide-slate-100">
                  {rows.map((t) => (
                    <article
                      key={JSON.stringify([t.workspace, t.cycle, t.type])}
                      className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 pr-1 text-xs"
                    >
                      <div className="min-w-0 flex-1 basis-56">
                        <h3 className="text-sm font-bold text-slate-900">
                          {t.batch && t.batch + " · "}
                          {t.name}
                        </h3>
                        <p className="mt-1 text-slate-500">
                          {t.version ? t.version + "培养方案" : "专业授权"}
                          {t.round ? " · 报告 V" + t.round : ""}
                        </p>
                        {t.details && (
                          <p className="mt-1 text-slate-600">{t.details}</p>
                        )}
                        {t.returned && (
                          <p className="mt-1 line-clamp-2 break-words text-rose-800">
                            {t.point ? "指标点 " + t.point + " · " : ""}
                            {t.reason || "查看退回详情"}
                          </p>
                        )}
                      </div>
                      <span className="min-w-28">
                        <EvaluationBadge status={t.status} />
                      </span>
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 font-semibold text-sky-800 hover:bg-sky-100"
                        onClick={() =>
                          open(
                            t.target,
                            t.workspace,
                            t.cycle,
                            t.target === "approval" ? { step: "5",...(t.returned?{review:"corrections"}:{}) } : undefined,
                          )
                        }
                      >
                        {t.action}
                        <ArrowRight size={14} />
                      </button>
                    </article>
                  ))}
                </div>
              </section>
            )
          );
        })}
      </div>
    </section>
  );
}
