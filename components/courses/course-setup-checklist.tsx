import {
  AlertCircle,
  BookOpenCheck,
  Check,
  CheckCircle2,
  ChevronRight,
  Circle,
  ClipboardCheck,
  FileText,
  GitBranch,
  ListChecks,
  LoaderCircle,
  PackageOpen,
  School,
} from "lucide-react";
import Link from "next/link";

import {
  CourseSetupBlockedHint,
  CourseSetupNextStepPopover,
} from "@/components/courses/course-setup-guide-controls";
import { courseQuestionWorkbenchHref } from "@/lib/teacher-workbench-course";
import type {
  CourseSetupProgress,
  CourseSetupStep,
  SetupStepState,
} from "@/services/courses/setup-progress";

const CONSTRUCTION_ITEMS = [
  {
    id: "syllabus",
    stepNumber: "01",
    title: "教学大纲",
    shortTitle: "教学大纲",
    description: "上传、解析、审核并发布课程大纲",
    action: "查看大纲工作区",
    path: "syllabus",
    icon: FileText,
  },
  {
    id: "classrooms",
    stepNumber: "02",
    title: "创建课程班级",
    shortTitle: "课程班级",
    description: "创建课程班级并按班导入名单、开展教学任务",
    action: "创建班级",
    path: "classrooms",
    icon: School,
  },
  {
    id: "assessment",
    stepNumber: "03",
    title: "考核方案",
    shortTitle: "考核方案",
    description: "配置考核项目、权重与评分标准",
    action: "查看考核方案",
    path: "assessment-scheme",
    icon: ClipboardCheck,
  },
  {
    id: "graph",
    stepNumber: "04",
    title: "知识图谱",
    shortTitle: "知识图谱",
    description: "构建知识结构，审核与发布图谱",
    action: "查看知识图谱",
    path: "knowledge-graph",
    icon: GitBranch,
  },
] as const;

const STATE_PRESENTATION: Record<
  SetupStepState,
  {
    label: string;
    icon: typeof CheckCircle2;
    badgeClass: string;
    cardClass: string;
    spin?: boolean;
  }
> = {
  complete: {
    label: "已完成",
    icon: CheckCircle2,
    badgeClass: "bg-emerald-50 text-emerald-700",
    cardClass: "border-slate-200 bg-white hover:border-sky-300",
  },
  pending: {
    label: "待开始",
    icon: Circle,
    badgeClass: "bg-sky-50 text-sky-800",
    cardClass: "border-sky-200/90 bg-white hover:border-sky-400",
  },
  processing: {
    label: "处理中",
    icon: LoaderCircle,
    badgeClass: "bg-sky-50 text-sky-800",
    cardClass: "border-sky-200 bg-sky-50/35 hover:border-sky-400",
    spin: true,
  },
  attention: {
    label: "需处理",
    icon: AlertCircle,
    badgeClass: "bg-amber-50 text-amber-800",
    cardClass: "border-amber-200 bg-amber-50/30 hover:border-amber-300",
  },
  blocked: {
    label: "需先发布大纲",
    icon: Circle,
    badgeClass: "bg-slate-100 text-slate-600",
    cardClass: "border-slate-200/80 bg-slate-50/60 hover:border-slate-300",
  },
};

function summarizeChip(entryId: string, step?: CourseSetupStep): string | null {
  if (!step) return null;
  if (entryId === "classrooms") {
    const match = step.detail.match(/(\d+)\s*个开课班级/u);
    return match ? `开课班级 ${match[1]}` : "班级已建";
  }
  const ver = step.detail.match(/第\s*(\d+)\s*版/u);
  if (entryId === "syllabus") return ver ? `大纲 v${ver[1]}` : "大纲已发布";
  if (entryId === "graph") return ver ? `图谱 v${ver[1]}` : "图谱已发布";
  if (entryId === "assessment")
    return ver ? `考核方案 v${ver[1]}` : "考核方案已发布";
  return null;
}

export function CourseSetupChecklist({
  courseId,
  progress,
  section = "all",
  embedded = false,
  hideClassroomChip = false,
}: {
  courseId: string;
  progress: CourseSetupProgress;
  section?: "all" | "construction" | "questions";
  embedded?: boolean;
  hideClassroomChip?: boolean;
}) {
  const stepById = new Map(progress.steps.map((step) => [step.id, step]));

  // Preserve all 4 entries in canonical order; if progress has custom entries, include them safely.
  const allEntries = CONSTRUCTION_ITEMS.map(({ path, ...item }) => {
    const step = stepById.get(item.id);
    const href = step?.href ?? `/teacher/courses/${courseId}/${path}`;
    return {
      ...item,
      path,
      href,
      step,
      state: step?.state ?? ("pending" as SetupStepState),
    };
  });

  const isComplete =
    progress.totalCount > 0 && progress.completedCount === progress.totalCount;
  const orderedEntries = allEntries;

  const questionTools = [
    {
      id: "question-mapping",
      title: "题目关联",
      description: "知识点批量关联与确认",
      href: `/teacher/courses/${courseId}/question-mapping`,
      icon: ListChecks,
    },
    {
      id: "question-bank",
      title: "题库管理",
      description: "维护本课程题库题目",
      href: courseQuestionWorkbenchHref(courseId),
      icon: BookOpenCheck,
    },
    {
      id: "course-content-coverage",
      title: "内容覆盖检查",
      description: "检查绑题与评分覆盖",
      href: `/teacher/courses/${courseId}/content-coverage`,
      icon: PackageOpen,
    },
  ];

  const summaryChips = allEntries
    .filter((entry) => !(hideClassroomChip && entry.id === "classrooms"))
    .map((entry) => summarizeChip(entry.id, entry.step))
    .filter((chip): chip is string => Boolean(chip));

  const renderEntry = (entry: (typeof allEntries)[number]) => {
    const {
      id,
      stepNumber,
      title,
      shortTitle,
      description,
      action,
      href,
      icon: Icon,
      step,
      state,
    } = entry;
    const isNext = !isComplete && progress.nextStep?.id === id;
    const pres = STATE_PRESENTATION[state];
    const StatusIcon = pres.icon;
    const isBlocked = state === "blocked";
    return (
      <div
        key={id}
        className={`flex min-w-0 flex-col rounded-xl border p-3.5 transition-colors ${pres.cardClass} ${
          isNext ? "border-sky-400 ring-1 ring-sky-200/80" : ""
        }`}
      >
        <Link
          href={href}
          className="group flex min-w-0 items-start gap-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600"
        >
          <span
            className={`mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg border ${
              state === "complete"
                ? "border-emerald-100 bg-emerald-50 text-emerald-700"
                : isBlocked
                  ? "border-slate-200 bg-slate-100 text-slate-400"
                  : "border-sky-100 bg-sky-50 text-sky-700"
            }`}
          >
            {state === "complete" ? (
              <Check aria-hidden="true" className="size-4" strokeWidth={2.4} />
            ) : (
              <Icon aria-hidden="true" className="size-4" />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold text-slate-400 tabular-nums">
                {stepNumber}
              </span>
              <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
              <span
                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium ${pres.badgeClass}`}
              >
                <StatusIcon
                  aria-hidden="true"
                  className={`size-3 ${pres.spin ? "animate-spin" : ""}`}
                />
                {pres.label}
              </span>
              {step?.sharedAsset ? (
                <span className="inline-flex items-center rounded-[3px] border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[11px] font-medium text-sky-800">
                  {step.sharedAsset.badgeLabel}
                </span>
              ) : null}
            </div>
            <p className="text-muted-foreground mt-1.5 text-xs leading-5">
              {step?.detail ?? description}
            </p>
          </div>
          <span
            className={`ml-auto inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              isNext
                ? "tt-btn"
                : isBlocked
                  ? "border border-slate-200 bg-white text-slate-500"
                  : "tt-btn-line"
            }`}
          >
            {step?.action ?? action}
            <ChevronRight aria-hidden="true" className="size-3.5" />
          </span>
        </Link>
        {isBlocked ? (
          <CourseSetupBlockedHint
            courseId={courseId}
            stepNumber={stepNumber}
            stepTitle={shortTitle}
          />
        ) : null}
      </div>
    );
  };

  return (
    <>
      {section !== "questions" ? (
        <section
          aria-labelledby="course-setup-title"
          data-course-ready-bar={
            embedded && isComplete && !progress.archived ? "true" : undefined
          }
          className={
            embedded
              ? "border-t border-slate-100 bg-slate-50/75 px-5 py-3"
              : "tc-foundation-card bg-card rounded-xl border border-slate-200 p-5"
          }
        >
          {isComplete && !progress.archived ? (
            <details
              id="course-construction-details"
              key="complete"
              className="group/construction"
            >
              <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 [&::-webkit-details-marker]:hidden">
                <div className="flex min-w-0 flex-wrap items-center gap-2.5">
                  <span
                    aria-hidden="true"
                    className={`grid shrink-0 place-items-center border border-emerald-100 bg-emerald-50 text-emerald-700 ${
                      embedded
                        ? "size-6 rounded-md"
                        : "size-9 rounded-lg"
                    }`}
                  >
                    <Check
                      className={embedded ? "size-3.5" : "size-4"}
                      strokeWidth={2.4}
                    />
                  </span>
                  <div
                    className={
                      embedded
                        ? "flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1"
                        : "min-w-0"
                    }
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <h2
                        className="text-sm font-semibold text-slate-900"
                        id="course-setup-title"
                      >
                        课程建设
                      </h2>
                      <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 tabular-nums">
                        已完成 {progress.completedCount} / {progress.totalCount}{" "}
                        项基础准备
                      </span>
                    </div>
                    {summaryChips.length > 0 ? (
                      <p
                        className={`flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-slate-500 ${
                          embedded ? "" : "mt-1"
                        }`}
                      >
                        {embedded ? (
                          <span aria-hidden="true" className="text-slate-300">
                            |
                          </span>
                        ) : null}
                        {summaryChips.map((chip, index) => (
                          <span
                            key={chip}
                            className="inline-flex items-center gap-2.5"
                          >
                            {index > 0 ? (
                              <span
                                aria-hidden="true"
                                className="text-slate-300"
                              >
                                {embedded ? "·" : "|"}
                              </span>
                            ) : null}
                            <span className="text-slate-600">{chip}</span>
                          </span>
                        ))}
                      </p>
                    ) : null}
                  </div>
                </div>
                <span className="tt-btn-line shrink-0">
                  <span className="group-open/construction:hidden">
                    管理建设项
                  </span>
                  <span className="hidden group-open/construction:inline">
                    收起建设项
                  </span>
                  <ChevronRight
                    aria-hidden="true"
                    className="size-3.5 transition-transform group-open/construction:rotate-90"
                  />
                </span>
              </summary>
              <div className="mt-4 grid gap-2.5 border-t border-slate-100 pt-4 md:grid-cols-2">
                {orderedEntries.map(renderEntry)}
              </div>
              <p className="text-muted-foreground mt-3 text-xs leading-5">
                基础准备已齐全，可按教学安排继续教学；修订大纲、图谱或考核方案可在上方各入口查看版本。
              </p>
            </details>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2
                    className="text-base font-semibold text-slate-900"
                    id="course-setup-title"
                  >
                    课程建设
                  </h2>
                  <p className="text-muted-foreground mt-0.5 text-xs">
                    已完成 {progress.completedCount} / {progress.totalCount}{" "}
                    项基础准备
                  </p>
                </div>
                {!progress.archived && progress.totalCount > 0 ? (
                  <span className="text-xs font-medium text-slate-500 tabular-nums">
                    {progress.percentage}%
                  </span>
                ) : null}
              </div>
              {!isComplete && progress.totalCount > 0 && (
                <div
                  aria-label="课程建设进度"
                  aria-valuemax={progress.totalCount}
                  aria-valuemin={0}
                  aria-valuenow={progress.completedCount}
                  aria-valuetext={`已完成 ${progress.completedCount} 项，共 ${progress.totalCount} 项`}
                  className="bg-brand-soft mt-3 h-1.5 overflow-hidden rounded-full"
                  role="progressbar"
                >
                  <div
                    className="bg-brand h-full rounded-full transition-[width] duration-300"
                    style={{ width: `${progress.percentage}%` }}
                  />
                </div>
              )}
              {progress.archived ? (
                <p className="text-muted-foreground mt-3 text-sm">
                  课程已归档，以下显示保留的准备记录。
                </p>
              ) : progress.nextStep ? (
                <CourseSetupNextStepPopover
                  completedCount={progress.completedCount}
                  courseId={courseId}
                  nextStep={progress.nextStep}
                  totalCount={progress.totalCount}
                />
              ) : null}
              <details
                id="course-construction-details"
                key="incomplete"
                open
                className="group/construction mt-4"
              >
                <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 [&::-webkit-details-marker]:hidden">
                  <span className="text-xs text-slate-500">
                    基础准备清单（共 {progress.totalCount} 项 ·
                    点击任意卡片进入对应工作区）
                  </span>
                  <span className="tt-btn-line shrink-0">
                    <span className="group-open/construction:hidden">
                      展开 {progress.totalCount} 项建设步骤
                    </span>
                    <span className="hidden group-open/construction:inline">
                      收起建设步骤
                    </span>
                    <ChevronRight
                      aria-hidden="true"
                      className="size-3.5 transition-transform group-open/construction:rotate-90"
                    />
                  </span>
                </summary>
                <div className="mt-3 grid gap-2.5 md:grid-cols-2">
                  {orderedEntries.map(renderEntry)}
                </div>
                <p className="text-muted-foreground mt-3 text-xs leading-5">
                  四项基础准备完成后自动折叠为摘要条；题目关联、题库管理及课件等可在右侧工作区随时维护。
                </p>
              </details>
            </>
          )}
        </section>
      ) : null}
      {section !== "construction" ? (
        <section
          aria-labelledby="course-question-tools-title"
          className="tc-foundation-card bg-card rounded-xl border border-slate-200 p-5"
        >
          <h2
            className="text-base font-semibold text-slate-900"
            id="course-question-tools-title"
          >
            题目与题库
          </h2>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {questionTools.map(
              ({ id, title, description, href, icon: Icon }) => (
                <Link
                  key={id}
                  id={id === "course-content-coverage" ? id : undefined}
                  href={href}
                  prefetch={
                    id === "course-content-coverage" ? false : undefined
                  }
                  className="group flex min-w-0 scroll-mt-24 items-center gap-3 rounded-lg border border-slate-200 bg-white p-3 transition-colors hover:border-sky-300 hover:bg-sky-50/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600"
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-sky-100 bg-sky-50 text-sky-700">
                    <Icon aria-hidden="true" className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-slate-900">
                      {title}
                    </span>
                    <span className="text-muted-foreground mt-0.5 block text-xs leading-5">
                      {description}
                    </span>
                  </span>
                  <ChevronRight
                    aria-hidden="true"
                    className="size-4 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-sky-700"
                  />
                </Link>
              ),
            )}
          </div>
        </section>
      ) : null}
    </>
  );
}
