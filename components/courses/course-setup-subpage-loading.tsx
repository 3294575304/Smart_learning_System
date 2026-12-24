import { ArrowRight, Sparkles } from "lucide-react";

const LOADING_STEPS = [
  { id: "syllabus", num: "01", label: "教学大纲", hint: "正在准备教学大纲解析与审核…" },
  { id: "classrooms", num: "02", label: "授课班级", hint: "正在准备课程班级与名单管理…" },
  { id: "assessment", num: "03", label: "考核方案", hint: "正在准备课程考核方案配置…" },
  { id: "graph", num: "04", label: "知识图谱", hint: "正在准备课程知识图谱工作区…" },
] as const;

export type CourseSetupLoadingStepId = (typeof LOADING_STEPS)[number]["id"];

export function CourseSetupSubpageLoading({
  currentStepId,
}: {
  currentStepId: CourseSetupLoadingStepId;
}) {
  const current =
    LOADING_STEPS.find((item) => item.id === currentStepId) ?? LOADING_STEPS[0];

  return (
    <section
      aria-busy="true"
      aria-label={`正在进入 ${current.num} ${current.label}`}
      className="w-full min-w-0 space-y-5"
    >
      {/* 顶部标题区骨架（与 PageHeader 高度对齐，避免加载完跳动） */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <div className="h-7 w-56 animate-pulse rounded-lg bg-slate-200/80" />
          <div className="h-4 w-80 max-w-full animate-pulse rounded-md bg-slate-100" />
        </div>
        <div className="h-9 w-24 animate-pulse rounded-lg border border-slate-200 bg-white" />
      </div>

      {/* 顶部收起后的步骤条：立即承接四步引导页的缩小过渡动效 */}
      <nav
        aria-label="课程建设步骤"
        className="tt-stepper-morph overflow-hidden rounded-[14px] border border-sky-200/80 bg-white shadow-[0_8px_22px_-16px_rgb(3_105_161/0.16)]"
      >
        <div
          className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5"
          style={{
            background:
              "radial-gradient(460px 140px at 8% 0%, rgba(14,165,233,0.1), transparent 72%), linear-gradient(135deg, #eef7ff 0%, #f8fbff 55%, #ffffff 100%)",
          }}
        >
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <span
              aria-hidden="true"
              className="grid size-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-sky-500 to-sky-700 text-white"
            >
              <Sparkles className="size-4" />
            </span>
            <ol className="flex flex-wrap items-center gap-1.5 text-xs">
              {LOADING_STEPS.map((item, idx) => {
                const isCurrent = item.id === currentStepId;
                return (
                  <li key={item.id} className="inline-flex items-center gap-1.5">
                    {idx > 0 ? (
                      <ArrowRight
                        aria-hidden="true"
                        className="size-3 text-slate-300"
                      />
                    ) : null}
                    <span
                      aria-current={isCurrent ? "step" : undefined}
                      className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 font-semibold transition-all duration-200 ${
                        isCurrent
                          ? "border-sky-600 bg-sky-700 text-white shadow-[0_6px_14px_-6px_rgb(3_105_161/0.55),0_0_0_3px_rgb(56_189_248/0.18)]"
                          : "border-slate-200 bg-white/90 text-slate-500"
                      }`}
                    >
                      <span className="tabular-nums opacity-85">{item.num}</span>
                      <span>{item.label}</span>
                    </span>
                  </li>
                );
              })}
            </ol>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <div className="inline-flex items-center gap-2 rounded-lg border border-sky-200/80 bg-white/90 px-2.5 py-1">
              <span className="size-5 animate-pulse rounded-full border-2 border-sky-300 border-t-sky-600" />
              <span className="h-3.5 w-8 animate-pulse rounded bg-slate-200/80" />
            </div>
            <div className="h-8 w-20 animate-pulse rounded-lg border border-slate-200 bg-white/90" />
          </div>
        </div>
      </nav>

      {/* 主工作区柔和入场骨架 */}
      <div className="tt-stepper-content-in space-y-4">
        <div className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <span className="size-2 animate-pulse rounded-full bg-sky-500" />
                <span className="text-xs font-medium text-sky-700">
                  {current.hint}
                </span>
              </div>
              <div className="h-5 w-44 animate-pulse rounded-md bg-slate-200/80" />
            </div>
            <div className="h-9 w-28 animate-pulse rounded-lg bg-sky-100/80" />
          </div>

          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="h-24 animate-pulse rounded-xl border border-slate-100 bg-slate-50/80" />
            <div className="h-24 animate-pulse rounded-xl border border-slate-100 bg-slate-50/80" />
            <div className="h-24 animate-pulse rounded-xl border border-slate-100 bg-slate-50/80" />
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
          <div className="h-4 w-36 animate-pulse rounded bg-slate-200/80" />
          <div className="mt-4 space-y-2.5">
            <div className="h-3.5 w-full animate-pulse rounded bg-slate-100" />
            <div className="h-3.5 w-5/6 animate-pulse rounded bg-slate-100" />
            <div className="h-3.5 w-2/3 animate-pulse rounded bg-slate-100" />
          </div>
        </div>
      </div>
    </section>
  );
}
