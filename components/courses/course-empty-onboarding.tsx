import {
  AlertCircle,
  ArrowRight,
  BarChart3,
  BookOpenCheck,
  CalendarCheck,
  Check,
  Circle,
  ClipboardCheck,
  FileText,
  GitBranch,
  LoaderCircle,
  School,
  Users,
} from "lucide-react";
import Link from "next/link";

import { CourseSetupBlockedHint } from "@/components/courses/course-setup-guide-controls";
import type {
  CourseSetupProgress,
  SetupStepState,
} from "@/services/courses/setup-progress";

const STEP_META = [
  {
    id: "syllabus",
    num: "01",
    title: "教学大纲",
    shortTitle: "教学大纲",
    path: "syllabus",
    outcome:
      "发布正式教学大纲后，即可继续创建课程班级，并开放考核方案与知识图谱。",
    icon: FileText,
  },
  {
    id: "classrooms",
    num: "02",
    title: "创建课程班级",
    shortTitle: "课程班级",
    path: "classrooms",
    outcome: "建班后可按班导入学生名单，并继续配置考核方案。",
    icon: School,
  },
  {
    id: "assessment",
    num: "03",
    title: "考核方案",
    shortTitle: "考核方案",
    path: "assessment-scheme",
    outcome:
      "确认成绩项目与权重（合计 100%）后，即可用于形成性评价数据核算并继续构建知识图谱。",
    icon: ClipboardCheck,
  },
  {
    id: "graph",
    num: "04",
    title: "知识图谱",
    shortTitle: "知识图谱",
    path: "knowledge-graph",
    outcome:
      "正式知识图谱发布后，题目关联、学情画像与推荐练习即可生效，并进入完整授课工作区。",
    icon: GitBranch,
  },
] as const;

const STATE_BADGE: Record<
  SetupStepState,
  {
    label: string;
    badgeClass: string;
    cardClass: string;
    icon: typeof Check;
    spin?: boolean;
  }
> = {
  complete: {
    label: "已完成",
    badgeClass: "bg-emerald-50 text-emerald-700",
    cardClass: "border-emerald-200/80 bg-white hover:border-emerald-300",
    icon: Check,
  },
  pending: {
    label: "待开始",
    badgeClass: "bg-sky-50 text-sky-800",
    cardClass: "border-slate-200 bg-white hover:border-sky-300",
    icon: Circle,
  },
  processing: {
    label: "处理中",
    badgeClass: "bg-sky-50 text-sky-800",
    cardClass: "border-sky-200 bg-sky-50/35 hover:border-sky-400",
    icon: LoaderCircle,
    spin: true,
  },
  attention: {
    label: "需处理",
    badgeClass: "bg-amber-50 text-amber-800",
    cardClass: "border-amber-200 bg-amber-50/30 hover:border-amber-300",
    icon: AlertCircle,
  },
  blocked: {
    label: "需先发布大纲",
    badgeClass: "bg-slate-100 text-slate-600",
    cardClass: "border-dashed border-slate-200 bg-slate-50/70",
    icon: Circle,
  },
};

const UPCOMING_MODULES = [
  {
    order: "建议第 1 步",
    badgeClass: "bg-sky-50 text-sky-800",
    icon: BookOpenCheck,
    title: "题目关联与题库",
    purpose:
      "将课程题目批量映射至已发布的知识图谱并完成内容覆盖检查，为学情画像与推荐练习提供客观依据。",
    entry: "左侧工作区「题目与题库」标签页",
  },
  {
    order: "建议第 2 步",
    badgeClass: "bg-emerald-50 text-emerald-700",
    icon: Users,
    title: "教学管理",
    purpose:
      "按班维护学生名单与身份认领，记录出勤台账，并依据考核方案自动核算形成性评价数据与目标达成度。",
    entry: "左侧工作区「教学管理」标签页",
  },
  {
    order: "建议第 3 步",
    badgeClass: "bg-indigo-50 text-indigo-700",
    icon: CalendarCheck,
    title: "课堂活动",
    purpose:
      "面向选定教学班发起课堂签到、布置作业与安排机考、发送课程通知及开展课堂随机点名互动。",
    entry: "右侧常驻「课堂活动」快捷栏",
  },
  {
    order: "建议第 4 步",
    badgeClass: "bg-amber-50 text-amber-800",
    icon: BarChart3,
    title: "评价分析与报告",
    purpose:
      "持续追踪班级与学生学情画像、发放结课匿名问卷，并一键导出待审查的教学质量 DOCX 报告。",
    entry: "左侧工作区「评价分析」标签页",
  },
] as const;

function resolveFocusOutcome(
  focusId: string | undefined,
  stepById: Map<string, CourseSetupProgress["steps"][number]>,
  remainingCount: number,
  fallback: string,
): string {
  if (remainingCount === 1) {
    if (focusId === "classrooms") {
      return "创建课程班级（或在「班级管理」直接关联已有班级）后，即可完成全部准备并进入完整授课工作区。";
    }
    return "完成这最后一项基础准备后，即可自动进入完整授课工作区（左侧切换教学管理/评价分析/题库，右侧常驻课堂活动）。";
  }
  if (focusId === "classrooms") {
    const nextPending: string[] = [];
    if (stepById.get("assessment")?.state !== "complete")
      nextPending.push("03 考核方案");
    if (stepById.get("graph")?.state !== "complete")
      nextPending.push("04 知识图谱");
    if (nextPending.length > 0) {
      return `建班或关联已有班级并导入名单后，可继续完成 ${nextPending.join("与")}。`;
    }
  }
  return fallback;
}

export function CourseEmptyOnboarding({
  courseId,
  courseName,
  progress,
}: {
  courseId: string;
  courseName: string;
  progress: CourseSetupProgress;
}) {
  const stepById = new Map(progress.steps.map((step) => [step.id, step]));
  const focusStep = progress.nextStep ?? progress.steps[0];
  const focusMeta =
    STEP_META.find((item) => item.id === focusStep?.id) ?? STEP_META[0];
  const remainingCount = Math.max(
    progress.totalCount - progress.completedCount,
    0,
  );
  const syllabusCompleted = stepById.get("syllabus")?.state === "complete";
  const sharedAssetLabels = progress.steps
    .flatMap((step) => (step.sharedAsset ? [step.sharedAsset.badgeLabel] : []))
    .join("、");
  const hasSharedAssets = sharedAssetLabels.length > 0;
  const focusOutcome = resolveFocusOutcome(
    focusStep?.id,
    stepById,
    remainingCount,
    focusMeta.outcome,
  );
  const roadmapHeading = !syllabusCompleted
    ? "开课准备四步路线图（发布 01 正式教学大纲后，即可继续 03 考核方案与 04 知识图谱）"
    : remainingCount === 1 && focusStep
      ? `开课准备四步路线图（仅剩最后 1 项「${focusMeta.num} ${focusMeta.title}」，完成后自动进入完整授课工作区）`
      : `开课准备四步路线图（已完成 ${progress.completedCount} / ${progress.totalCount} 项，按剩余项逐一完成即可）`;
  const progressBarWidth = Math.max(progress.percentage, 4);

  return (
    <div
      aria-label="空课程基础建设引导"
      className="space-y-6"
      data-course-onboarding="true"
    >
      {/* 主引导画布：全尺寸舒展排版 + 微极光光晕 + 多层柔和投影 */}
      <section className="tt-onboarding-hero p-6 sm:p-8">
        <div className="space-y-7">
          <div className="flex flex-wrap items-start justify-between gap-6">
            <div className="max-w-2xl space-y-2.5">
              <div className="inline-flex items-center gap-2 rounded-full bg-sky-50 px-3 py-1 text-xs font-semibold text-sky-800">
                <span
                  aria-hidden="true"
                  className="size-2 rounded-full bg-sky-600"
                />
                开课准备向导 · 完成 4 项基础准备后自动进入完整授课工作区
              </div>
              <h2 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                欢迎开启「{courseName}」课程建设
              </h2>
              <p className="text-sm leading-6 text-slate-600">
                {hasSharedAssets
                  ? `检测到同校教师已发布可复用的${sharedAssetLabels}。您可以进入对应步骤载入副本、核对并发布，同时独立创建并管理本人的教学班与学生名单。`
                  : "为避免课程尚未就绪时页面功能入口分散，系统为您聚焦核心开课准备流程。完成以下四项基础准备后，完整授课工作区（左侧教学管理／评价分析／题目与题库、右侧常驻课堂活动）将自动开放。"}
              </p>
            </div>

            <div className="bg-card min-w-[210px] space-y-2 rounded-xl border border-slate-200 px-5 py-4">
              <div className="flex items-baseline justify-between gap-4">
                <span className="text-xs font-medium text-slate-500">
                  当前准备进度
                </span>
                <span className="text-2xl font-bold text-sky-800 tabular-nums">
                  {progress.completedCount} / {progress.totalCount}
                </span>
              </div>
              <div
                aria-label="课程建设进度"
                aria-valuemax={progress.totalCount}
                aria-valuemin={0}
                aria-valuenow={progress.completedCount}
                aria-valuetext={`已完成 ${progress.completedCount} 项，共 ${progress.totalCount} 项`}
                className="bg-brand-soft h-2 overflow-hidden rounded-full"
                role="progressbar"
              >
                <div
                  className="bg-brand h-full rounded-full transition-[width] duration-300"
                  style={{ width: `${progressBarWidth}%` }}
                />
              </div>
              <p className="text-xs text-slate-500">
                {focusStep
                  ? `当前焦点：${focusMeta.num} ${focusMeta.shortTitle}`
                  : "基础准备已全部完成"}
              </p>
            </div>
          </div>

          {/* 强调性主舞台：当前建议执行步骤 */}
          {focusStep ? (
            <div className="tt-onboarding-spotlight flex flex-wrap items-center justify-between gap-5 p-5 sm:p-6">
              <div className="flex max-w-2xl items-start gap-4">
                <span
                  aria-hidden="true"
                  className="grid size-12 shrink-0 place-items-center rounded-xl border border-sky-200 bg-sky-50 text-lg font-bold text-sky-800 tabular-nums"
                >
                  {focusMeta.num}
                </span>
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="rounded-md bg-sky-700 px-2.5 py-0.5 text-xs font-semibold text-white">
                      当前建议执行
                    </span>
                    <h3 className="text-lg font-bold text-slate-900">
                      {focusStep.title}
                    </h3>
                    {focusStep.sharedAsset ? (
                      <span className="rounded-[3px] border border-sky-200 bg-sky-50 px-2 py-0.5 text-xs font-medium text-sky-800">
                        {focusStep.sharedAsset.badgeLabel} ·{" "}
                        {focusStep.sharedAsset.teacherName} v
                        {focusStep.sharedAsset.versionNumber}
                      </span>
                    ) : null}
                  </div>
                  <p className="text-sm leading-6 text-slate-600">
                    {focusStep.detail}
                  </p>
                  <p className="text-xs font-medium text-sky-800">
                    → {focusOutcome}
                  </p>
                </div>
              </div>
              <Link
                className="tt-btn shrink-0 px-6 py-3 text-sm"
                href={focusStep.href}
              >
                {focusStep.action}
                <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
            </div>
          ) : null}

          {/* 四步建设路线图（2x2 大卡片） */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-700">
                {roadmapHeading}
              </h3>
              <span className="text-xs text-slate-500">
                完成后此引导页自动收起，不再重复弹出
              </span>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {STEP_META.map((meta) => {
                const step = stepById.get(meta.id);
                const state: SetupStepState = step?.state ?? "pending";
                const pres = STATE_BADGE[state];
                const StatusIcon = pres.icon;
                const isFocus = focusStep?.id === meta.id;
                const isBlocked = state === "blocked";
                const href =
                  step?.href ?? `/teacher/courses/${courseId}/${meta.path}`;
                return (
                  <div
                    key={meta.id}
                    className={`flex flex-col justify-between rounded-xl border p-5 transition-colors ${
                      isFocus ? "border-sky-400 bg-sky-50/35" : pres.cardClass
                    }`}
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div className="min-w-0 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`text-xs font-bold tabular-nums ${
                              state === "complete"
                                ? "text-emerald-700"
                                : isFocus
                                  ? "text-sky-700"
                                  : "text-slate-400"
                            }`}
                          >
                            {meta.num}
                          </span>
                          <h4 className="text-[15px] font-semibold text-slate-900">
                            {meta.title}
                          </h4>
                          <span
                            className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium ${pres.badgeClass}`}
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
                        <p className="text-xs leading-5 text-slate-600">
                          {step?.detail ?? meta.outcome}
                        </p>
                      </div>
                      <Link
                        className={`shrink-0 ${
                          isFocus
                            ? "tt-btn"
                            : isBlocked
                              ? "inline-flex min-h-8 items-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-500 hover:border-slate-300 hover:text-slate-700"
                              : "tt-btn-line"
                        }`}
                        href={href}
                      >
                        {state === "complete"
                          ? "查看"
                          : (step?.action ?? "进入")}
                      </Link>
                    </div>
                    {isBlocked ? (
                      <CourseSetupBlockedHint
                        courseId={courseId}
                        stepNumber={meta.num}
                        stepTitle={meta.shortTitle}
                      />
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* 下方功能导览：清晰说明用途、推荐顺序与操作入口（准备期间禁用防误操作） */}
      <section
        aria-label="开课后可用功能导览"
        className="bg-card space-y-5 rounded-xl border border-slate-200 p-6 sm:p-7"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h3 className="text-base font-bold text-slate-900">
                开课后可用功能导览
              </h3>
              <span className="rounded-md bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                完成 4 / 4 基础准备后自动开放
              </span>
            </div>
            <p className="mt-1 text-sm text-slate-500">
              以下为日常授课工作区的四大核心模块，现按推荐教学顺序为您预览用途与操作入口；基础准备完成前暂不可操作。
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {UPCOMING_MODULES.map(
            ({ order, badgeClass, icon: Icon, title, purpose, entry }) => (
              <div
                key={title}
                aria-disabled="true"
                className="flex flex-col justify-between space-y-3 rounded-xl border border-slate-200/85 bg-slate-50/70 p-5 opacity-85 select-none"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`rounded-md px-2.5 py-0.5 text-xs font-semibold ${badgeClass}`}
                    >
                      {order}
                    </span>
                    <span className="grid size-8 place-items-center rounded-lg border border-slate-200 bg-white text-slate-400">
                      <Icon aria-hidden="true" className="size-4" />
                    </span>
                  </div>
                  <div>
                    <h4 className="text-[15px] font-semibold text-slate-800">
                      {title}
                    </h4>
                    <p className="mt-1.5 text-xs leading-6 text-slate-600">
                      {purpose}
                    </p>
                  </div>
                </div>
                <div className="border-t border-slate-200/70 pt-3 text-xs text-slate-500">
                  操作入口：{entry}
                </div>
              </div>
            ),
          )}
        </div>
      </section>
    </div>
  );
}
