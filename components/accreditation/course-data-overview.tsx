import type { ReactNode } from "react";
import {
  ArrowRight,
  BookOpen,
  CircleAlert,
  CircleCheck,
  ClipboardList,
  Database,
  FileText,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import {
  completionLabel,
  completionPercent,
} from "@/services/accreditation/course-scope";
import {
  reportStatus,
  type CourseDataFilter,
  type CourseDataSummary,
} from "@/services/accreditation/course-data";
import type { Cycle } from "@/services/accreditation/schemas";
import { StatusIcon } from "./evaluation-status";

export function SummaryMetric({
  icon: Icon,
  title,
  children,
  note,
  tone = "text-slate-900",
}: {
  icon: LucideIcon;
  title: string;
  children: ReactNode;
  note: ReactNode;
  tone?: string;
}) {
  return (
    <div className="flex min-w-0 flex-col justify-between gap-1 border-slate-200 px-3 py-3 even:border-l sm:px-5 lg:border-l lg:py-0 lg:first:border-l-0">
      <h2 className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 sm:text-[13px]">
        <Icon size={16} aria-hidden className="hidden shrink-0 sm:block" />
        <span className="text-xs sm:text-[13px]">{title}</span>
      </h2>
      <div
        className={
          "flex min-h-8 flex-wrap items-baseline gap-1 text-xl font-bold tabular-nums sm:text-2xl " +
          tone
        }
      >
        {children}
      </div>
      <div className="flex min-h-6 flex-wrap items-center gap-1.5 text-xs text-slate-600">
        {note}
      </div>
    </div>
  );
}

export function CollectionMetric({
  count,
  total,
  unit = "门",
}: {
  count: number;
  total: number;
  unit?: string;
}) {
  return (
    <SummaryMetric
      icon={Database}
      title="课程数据收集进度"
      tone="text-sky-700"
      note={
        <>
          <div
            className="h-1.5 max-w-44 min-w-6 flex-1 overflow-hidden rounded-full bg-slate-100"
            aria-hidden
          >
            <div
              className="h-full rounded-full bg-sky-700"
              style={{ width: completionPercent(count, total) + "%" }}
            />
          </div>
          <span className="font-semibold text-sky-700">
            {completionLabel(count, total)}
          </span>
        </>
      }
    >
      {count}
      <span className="text-sm font-medium text-slate-600">
        / {total} {unit}
      </span>
    </SummaryMetric>
  );
}

export function CourseDataFilters({
  summary,
  value,
  onChange,
  includeOptional = true,
}: {
  summary: CourseDataSummary;
  includeOptional?: boolean;
  value: CourseDataFilter;
  onChange: (value: CourseDataFilter) => void;
}) {
  const filters: CourseDataFilter[] = ["全部", "已收齐", "待补齐", "需补正"];
  if (includeOptional && summary.counts.非支撑课) filters.push("非支撑课");
  return (
    <div
      role="group"
      aria-label="按数据状态筛选"
      className="flex flex-wrap items-center gap-1.5"
    >
      {filters.map((key) => (
        <button
          key={key}
          type="button"
          onClick={() => onChange(key)}
          aria-pressed={value === key}
          className={
            [
              "inline-flex min-h-8 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors",
              key === "需补正"
                ? "sm:relative sm:ml-3 sm:before:absolute sm:before:-left-2.5 sm:before:h-4 sm:before:w-px sm:before:bg-slate-200"
                : "",
              value === key ? "bg-sky-700 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200",
            ].join(" ")
          }
        >
          {key !== "全部" && key !== "非支撑课" && (
            <StatusIcon status={key} selected={value === key} />
          )}
          {key} {summary.counts[key]}
        </button>
      ))}
    </div>
  );
}

export function CourseDataOverview({
  summary,
  cycle,
  threshold,
  onLocate,
  onReport,
  busy,
}: {
  summary: CourseDataSummary;
  cycle: Cycle;
  threshold: number;
  busy: boolean;
  onLocate: (filter: CourseDataFilter) => void;
  onReport?: () => void;
}) {
  const { counts, materials } = summary;
  const missing = counts.待补齐;
  const status = reportStatus(cycle);
  const historical = status === "历史补录";
  const returned = status === "已退回";
  const corrective = counts.需补正;
  const action = historical
    ? "查看历届对比"
    : returned
      ? "查看退回意见"
      : status === "院级审核中"
        ? "查看送审稿"
        : status === "已发布"
          ? "查看正式报告"
          : status === "已归档"
            ? "查看归档报告"
            : missing
              ? "查看报告进度"
              : "前往第五步";
  const tone = returned
    ? "text-rose-700"
    : status === "已发布"
      ? "text-emerald-700"
      : cycle.locked
        ? "text-slate-700"
        : "text-sky-700";
  const gapText = [
    materials.missingReportCourses.length &&
      "缺数据 " + materials.missingReportCourses.length + " 门",
    materials.invalidReportCourses.length &&
      "缺完整 OBJ " + materials.invalidReportCourses.length + " 门",
  ]
    .filter(Boolean)
    .join(" · ");
  const issues = cycle.attainment?.returnIssues ?? [];
  const saved = cycle.attainment?.correctedCourses;
  const resaved =
    returned &&
    issues.length > 0 &&
    issues.every(
      (issue) =>
        issue.step === 3 && issue.course && saved?.includes(issue.course),
    );
  return (
    <>
      <section
        aria-label="课程与报告概况"
        className="grid grid-cols-2 rounded-xl border border-slate-200 bg-white shadow-xs lg:grid-cols-4 lg:py-4"
      >
        <SummaryMetric
          icon={BookOpen}
          title="支撑课程"
          note={"达标阈值 " + threshold.toFixed(2)}
        >
          {historical ? "—" : counts.全部}
          <span className="text-sm font-medium">门</span>
        </SummaryMetric>
        <CollectionMetric
          count={historical ? 0 : counts.已收齐}
          total={historical ? 0 : counts.全部}
        />
        <SummaryMetric
          icon={ClipboardList}
          title="待补齐课程"
          tone={missing && !historical ? "text-amber-800" : "text-emerald-700"}
          note={
            historical ? (
              "仅保留历史汇总"
            ) : !counts.全部 ? (
              "暂无支撑课程"
            ) : missing ? (
              gapText
            ) : (
              <>
                <CircleCheck
                  aria-hidden
                  size={14}
                  className="text-emerald-700"
                />
                课程数据已齐
              </>
            )
          }
        >
          {historical || !counts.全部 ? "—" : missing}
          <span className="text-sm font-medium">门</span>
        </SummaryMetric>
        <SummaryMetric
          icon={FileText}
          title="达成度报告"
          tone={tone}
          note={
            onReport ? (
              <button
                type="button"
                disabled={busy}
                onClick={onReport}
                className="inline-flex min-h-6 items-center gap-1 font-semibold text-sky-700 hover:underline disabled:opacity-50"
              >
                {action}
                <ArrowRight aria-hidden size={14} />
              </button>
            ) : (
              "只读预览"
            )
          }
        >
          <span className="inline-flex items-center gap-1.5 text-base sm:text-lg">
            <StatusIcon status={status} />
            {status}
          </span>
        </SummaryMetric>
      </section>
      {!historical && (!!missing || returned || !!corrective) && (
        <div
          className={
            "flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-xs " +
            (returned || corrective
              ? "border-rose-100 bg-rose-50/50 text-rose-800"
              : "border-amber-100 bg-amber-50/50 text-amber-900")
          }
        >
          <div className="flex min-w-0 flex-1 basis-56 items-start gap-2 leading-5">
            {returned || corrective ? (
              <Undo2 aria-hidden size={15} className="mt-0.5 shrink-0" />
            ) : (
              <CircleAlert aria-hidden size={15} className="mt-0.5 shrink-0" />
            )}
            <span className="wrap-anywhere">
              {returned &&
                (corrective
                  ? "学院退回了报告，"
                  : resaved && !missing
                    ? "已重新保存相关课程数据，请前往第五步核对并重新送审。"
                    : "学院退回了报告，请查看退回意见。")}
              {!!corrective && <>请核对 {corrective} 门课程的数据。</>}
              {!!missing && <>还有 {missing} 门课程的数据待补齐。</>}
            </span>
          </div>
          {(["待补齐", "需补正"] as const).map(
            (key) =>
              counts[key] > 0 && (
                <button
                  key={key}
                  type="button"
                  onClick={() => onLocate(key)}
                  className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 font-semibold text-sky-800 hover:bg-sky-50"
                >
                  {key === "需补正" ? "前往补正" : "定位课程"}
                  <ArrowRight aria-hidden size={14} />
                </button>
              ),
          )}
        </div>
      )}
    </>
  );
}
