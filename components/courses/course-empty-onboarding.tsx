import {
  AlertCircle,
  ArrowRight,
  BarChart3,
  BookOpenCheck,
  CalendarCheck,
  Check,
  ClipboardCheck,
  FileText,
  GitBranch,
  LoaderCircle,
  Lock,
  School,
  Sparkles,
  Users,
} from "lucide-react";
import Link from "next/link";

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
    shortDesc: "上传 PDF 解析目标与章节结构",
    icon: FileText,
  },
  {
    id: "classrooms",
    num: "02",
    title: "授课班级",
    shortTitle: "授课班级",
    path: "classrooms",
    shortDesc: "创建或关联本学期教学班",
    icon: School,
  },
  {
    id: "assessment",
    num: "03",
    title: "考核方案",
    shortTitle: "考核方案",
    path: "assessment-scheme",
    shortDesc: "核对平时、实验与考试权重",
    icon: ClipboardCheck,
  },
  {
    id: "graph",
    num: "04",
    title: "知识图谱",
    shortTitle: "知识图谱",
    path: "knowledge-graph",
    shortDesc: "基于大纲生成课程知识图谱",
    icon: GitBranch,
  },
] as const;

const UPCOMING_MODULES = [
  {
    icon: BookOpenCheck,
    iconBg: "bg-emerald-50 text-emerald-700",
    title: "题库与 AI 出题",
    sub: "建题、导入与知识点关联",
  },
  {
    icon: Users,
    iconBg: "bg-sky-50 text-sky-700",
    title: "作业与考试",
    sub: "组卷发布与自动批改",
  },
  {
    icon: CalendarCheck,
    iconBg: "bg-cyan-50 text-cyan-700",
    title: "课堂互动",
    sub: "签到点名与课程公告",
  },
  {
    icon: BarChart3,
    iconBg: "bg-amber-50 text-amber-700",
    title: "学情与质量报告",
    sub: "达成度核算与一键报告",
  },
] as const;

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
  const sharedAssetLabels = progress.steps
    .flatMap((step) => (step.sharedAsset ? [step.sharedAsset.badgeLabel] : []))
    .join("、");
  const hasSharedAssets = sharedAssetLabels.length > 0;
  const totalCount = Math.max(progress.totalCount, 1);
  const completedCount = progress.completedCount;
  const ringCircumference = 113.1;
  const ringOffset = ringCircumference * (1 - completedCount / totalCount);
  const railProgressPct =
    completedCount <= 0
      ? 0
      : completedCount >= totalCount
        ? 75
        : Math.min(75, (completedCount / Math.max(totalCount - 1, 1)) * 75);

  return (
    <div
      aria-label="空课程基础建设引导"
      className="space-y-5"
      data-course-onboarding="true"
    >
      <section className="tt-onboarding-hero tt-onboarding-expand overflow-hidden rounded-[20px] border border-sky-200/80 bg-white shadow-[0_18px_40px_-28px_rgb(15_23_42/0.18)]">
        {/* 浅蓝白学术风格顶栏 + 圆环进度卡 */}
        <div
          className="relative flex flex-wrap items-center justify-between gap-5 border-b border-sky-100/90 px-6 py-6 sm:px-7"
          style={{
            background:
              "radial-gradient(560px 220px at 8% 0%, rgba(14,165,233,0.12), transparent 72%), radial-gradient(460px 200px at 94% 100%, rgba(56,189,248,0.09), transparent 70%), linear-gradient(135deg, #eef7ff 0%, #f8fbff 56%, #ffffff 100%)",
          }}
        >
          <div className="relative z-10 flex min-w-0 items-center gap-4">
            <span
              aria-hidden="true"
              className="grid size-12 shrink-0 place-items-center rounded-[13px] bg-gradient-to-br from-sky-500 to-sky-700 text-white shadow-[0_8px_18px_-8px_rgb(3_105_161/0.45)]"
            >
              <Sparkles className="size-5" />
            </span>
            <div className="min-w-0">
              <p className="text-[11px] font-bold tracking-wide text-sky-700">
                开课准备向导
              </p>
              <h2 className="mt-0.5 text-xl font-bold tracking-tight text-slate-900">
                欢迎开启「{courseName}」课程建设
              </h2>
              <p className="mt-1 text-xs text-slate-600 sm:text-sm">
                {hasSharedAssets
                  ? `检测到同校可复用${sharedAssetLabels}，可进入对应步骤载入并发布。`
                  : "依次完成 4 项核心准备，自动开放完整授课工作区。"}
              </p>
            </div>
          </div>

          <div
            aria-label="课程建设进度"
            aria-valuemax={totalCount}
            aria-valuemin={0}
            aria-valuenow={completedCount}
            aria-valuetext={`已完成 ${completedCount} 项，共 ${totalCount} 项`}
            role="progressbar"
            className="relative z-10 flex items-center gap-3.5 rounded-2xl border border-sky-200/80 bg-white/90 px-4 py-2.5 shadow-[0_6px_16px_-10px_rgb(3_105_161/0.16)] backdrop-blur-sm"
          >
            <svg
              aria-hidden="true"
              className="size-11 -rotate-90"
              viewBox="0 0 44 44"
            >
              <circle
                cx="22"
                cy="22"
                r="18"
                fill="none"
                stroke="#e2e8f0"
                strokeWidth="4"
              />
              <circle
                cx="22"
                cy="22"
                r="18"
                fill="none"
                stroke={completedCount >= totalCount ? "#10b981" : "#0284c7"}
                strokeWidth="4"
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                strokeDashoffset={ringOffset}
                className="transition-[stroke-dashoffset] duration-500 ease-out"
              />
            </svg>
            <div className="min-w-0">
              <p className="text-[15px] leading-tight font-bold text-slate-900 tabular-nums">
                {completedCount} / {totalCount} 已完成
              </p>
              <p className="mt-0.5 text-xs font-semibold text-sky-700">
                {focusStep
                  ? `下一步：${focusMeta.num} ${focusMeta.shortTitle}`
                  : "基础准备已全部就绪"}
              </p>
            </div>
          </div>
        </div>

        {/* 连续四步轨道 + 四列高光卡片 */}
        <div className="px-6 py-6 sm:px-7">
          <div
            aria-hidden="true"
            className="relative mb-4 hidden grid-cols-4 items-center lg:grid"
          >
            <div className="absolute right-[12.5%] left-[12.5%] top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-slate-200" />
            <div
              className="absolute left-[12.5%] top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-gradient-to-r from-emerald-500 to-sky-600 transition-[width] duration-500"
              style={{ width: `${railProgressPct}%` }}
            />
            {STEP_META.map((meta) => {
              const state: SetupStepState =
                stepById.get(meta.id)?.state ?? "pending";
              const isFocus = focusStep?.id === meta.id;
              const isDone = state === "complete";
              return (
                <div
                  key={meta.id}
                  className="relative z-10 flex justify-center"
                >
                  <span
                    className={`grid size-7 place-items-center rounded-full border-2 text-[11px] font-bold transition-all ${
                      isDone
                        ? "border-emerald-500 bg-emerald-500 text-white"
                        : isFocus
                          ? "scale-110 border-sky-600 bg-sky-600 text-white shadow-[0_0_0_5px_rgb(2_132_199/0.16)]"
                          : "border-slate-300 bg-white text-slate-400"
                    }`}
                  >
                    {isDone ? <Check className="size-3.5" /> : meta.num}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {STEP_META.map((meta, idx) => {
              const step = stepById.get(meta.id);
              const state: SetupStepState = step?.state ?? "pending";
              const StepIcon = meta.icon;
              const isFocus = focusStep?.id === meta.id;
              const isDone = state === "complete";
              const isBlocked = state === "blocked";
              const isProcessing = state === "processing";
              const isAttention = state === "attention";
              const href =
                step?.href ?? `/teacher/courses/${courseId}/${meta.path}`;
              const desc = isBlocked
                ? "需先发布 01 教学大纲"
                : step?.detail || meta.shortDesc;

              return (
                <article
                  key={meta.id}
                  style={{ animationDelay: `${idx * 45}ms` }}
                  className={`tt-onboarding-card-rise group relative flex flex-col justify-between gap-4 overflow-hidden rounded-2xl border p-4 transition-all duration-200 ${
                    isFocus
                      ? "tt-onboarding-spotlight -translate-y-0.5 border-sky-400 bg-gradient-to-b from-sky-50/90 via-white to-white shadow-[0_14px_30px_-18px_rgb(3_105_161/0.42),0_0_0_3px_rgb(56_189_248/0.14)]"
                      : isDone
                        ? "border-emerald-200 bg-gradient-to-b from-emerald-50/50 via-white to-white hover:border-emerald-300"
                        : isBlocked
                          ? "border-slate-200 bg-slate-50/80 opacity-80"
                          : "border-slate-200 bg-white hover:border-sky-300"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none absolute right-3 bottom-12 text-4xl leading-none font-extrabold select-none ${
                      isFocus ? "text-sky-600/10" : "text-slate-900/[0.04]"
                    }`}
                  >
                    {meta.num}
                  </span>

                  <div className="relative z-10 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        aria-hidden="true"
                        className={`grid size-9 place-items-center rounded-xl transition-colors ${
                          isFocus
                            ? "bg-gradient-to-br from-sky-500 to-sky-700 text-white shadow-[0_6px_14px_-6px_rgb(3_105_161/0.55)]"
                            : isDone
                              ? "bg-emerald-100 text-emerald-700"
                              : "bg-slate-100 text-slate-500"
                        }`}
                      >
                        <StepIcon className="size-4" />
                      </span>

                      {isDone ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                          <Check aria-hidden="true" className="size-3" />
                          已完成
                        </span>
                      ) : isFocus ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-100 px-2.5 py-0.5 text-[11px] font-semibold text-sky-800">
                          <span
                            aria-hidden="true"
                            className="size-1.5 animate-pulse rounded-full bg-sky-600"
                          />
                          当前步骤
                        </span>
                      ) : isProcessing ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2.5 py-0.5 text-[11px] font-semibold text-sky-700">
                          <LoaderCircle
                            aria-hidden="true"
                            className="size-3 animate-spin"
                          />
                          处理中
                        </span>
                      ) : isAttention ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                          <AlertCircle aria-hidden="true" className="size-3" />
                          需处理
                        </span>
                      ) : isBlocked ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-500">
                          <Lock aria-hidden="true" className="size-3" />
                          待前置
                        </span>
                      ) : (
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
                          可进行
                        </span>
                      )}
                    </div>

                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="text-[15px] font-bold text-slate-900">
                          {meta.title}
                        </h3>
                        {step?.sharedAsset ? (
                          <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800 ring-1 ring-sky-200/80">
                            {step.sharedAsset.badgeLabel}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 line-clamp-2 min-h-[2.25rem] text-xs leading-5 text-slate-500">
                        {desc}
                      </p>
                    </div>
                  </div>

                  <Link
                    href={href}
                    prefetch
                    className={`relative z-10 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-all ${
                      isFocus
                        ? "tt-btn shadow-[0_6px_14px_-8px_rgb(3_105_161/0.6)]"
                        : isBlocked
                          ? "border border-slate-200 bg-white/80 text-slate-500 hover:border-slate-300 hover:text-slate-700"
                          : "border border-slate-200 bg-white text-slate-700 hover:border-sky-200 hover:bg-sky-50/50 hover:text-sky-800"
                    }`}
                  >
                    <span>
                      {isDone ? "查看" : (step?.action ?? "进入")}
                    </span>
                    {isFocus ? (
                      <ArrowRight
                        aria-hidden="true"
                        className="size-3.5 transition-transform duration-150 group-hover:translate-x-0.5"
                      />
                    ) : null}
                  </Link>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* 底部紧凑功能预览：有包装感但不啰嗦 */}
      <section
        aria-label="开课后可用功能导览"
        className="bg-card rounded-2xl border border-slate-200/90 px-6 py-4"
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900">
            完成准备后自动开放
          </h3>
          <span className="text-xs text-slate-500">
            4 项基础准备就绪后进入完整授课工作区
          </span>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {UPCOMING_MODULES.map(({ icon: Icon, iconBg, title, sub }) => (
            <div
              key={title}
              aria-disabled="true"
              className="flex items-center justify-between gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/55 px-3.5 py-3 select-none"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span
                  aria-hidden="true"
                  className={`grid size-9 shrink-0 place-items-center rounded-lg ${iconBg}`}
                >
                  <Icon className="size-4" />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-semibold text-slate-800">
                    {title}
                  </p>
                  <p className="truncate text-xs text-slate-500">{sub}</p>
                </div>
              </div>
              <Lock
                aria-hidden="true"
                className="size-3.5 shrink-0 text-slate-400"
              />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
