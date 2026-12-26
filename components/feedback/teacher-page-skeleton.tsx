export type TeacherPageSkeletonVariant =
  | "table"
  | "cards"
  | "interactive"
  | "wizard"
  | "analytics";

export function TeacherPageSkeleton({
  label,
  variant = "table",
}: {
  label: string;
  variant?: TeacherPageSkeletonVariant;
}) {
  return (
    <section
      aria-busy="true"
      aria-label={label}
      className="tt-stepper-content-in w-full min-w-0 space-y-5"
    >
      {/* 顶部标题区骨架 */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <div className="h-7 w-52 animate-pulse rounded-lg bg-slate-200/80" />
          <div className="h-4 w-80 max-w-full animate-pulse rounded-md bg-slate-100" />
        </div>
        <div className="h-9 w-24 animate-pulse rounded-lg border border-slate-200 bg-white" />
      </div>

      {/* 向导版型：顶部 3 步步骤条 + 表单卡片 */}
      {variant === "wizard" ? (
        <>
          <div className="grid grid-cols-3 gap-2 rounded-xl border border-slate-200/80 bg-white p-2 shadow-xs">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className={`flex items-center gap-2.5 rounded-lg px-3 py-2.5 ${
                  idx === 0 ? "bg-sky-50/80" : "bg-slate-50/70"
                }`}
              >
                <div className="size-7 shrink-0 animate-pulse rounded-full bg-slate-200/80" />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="h-3.5 w-20 animate-pulse rounded bg-slate-200/80" />
                  <div className="h-2.5 w-28 max-w-full animate-pulse rounded bg-slate-100" />
                </div>
              </div>
            ))}
          </div>
          <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
            <div className="flex items-center gap-2">
              <span className="size-2 animate-pulse rounded-full bg-sky-500" />
              <span className="text-xs font-medium text-sky-700">{label}</span>
            </div>
            <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {[0, 1, 2, 3, 4, 5].map((idx) => (
                <div key={idx} className="space-y-2">
                  <div className="h-3.5 w-20 animate-pulse rounded bg-slate-100" />
                  <div className="h-10 w-full animate-pulse rounded-lg bg-slate-50" />
                </div>
              ))}
            </div>
            <div className="mt-6 flex justify-end gap-2.5 border-t border-slate-100 pt-4">
              <div className="h-9 w-24 animate-pulse rounded-lg bg-slate-100" />
              <div className="h-9 w-28 animate-pulse rounded-lg bg-sky-100/80" />
            </div>
          </div>
        </>
      ) : variant === "analytics" ? (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
            {[0, 1, 2, 3, 4].map((idx) => (
              <div
                key={idx}
                className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs"
              >
                <div className="h-3.5 w-20 animate-pulse rounded bg-slate-100" />
                <div className="mt-2.5 h-7 w-24 animate-pulse rounded-md bg-slate-200/80" />
                <div className="mt-2 h-3 w-28 animate-pulse rounded bg-slate-100" />
              </div>
            ))}
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
              <div className="flex items-center gap-2">
                <span className="size-2 animate-pulse rounded-full bg-sky-500" />
                <span className="text-xs font-medium text-sky-700">
                  {label}
                </span>
              </div>
              <div className="mt-4 space-y-2.5">
                {[0, 1, 2, 3, 4].map((idx) => (
                  <div
                    key={idx}
                    className="h-9 w-full animate-pulse rounded-lg bg-slate-50"
                  />
                ))}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
              <div className="h-4 w-32 animate-pulse rounded bg-slate-200/80" />
              <div className="mt-4 space-y-2.5">
                {[0, 1, 2, 3, 4].map((idx) => (
                  <div
                    key={idx}
                    className="h-9 w-full animate-pulse rounded-lg bg-slate-50"
                  />
                ))}
              </div>
            </div>
          </div>
        </>
      ) : (
        <>
          {/* 顶部指标/筛选条骨架 */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[0, 1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs"
              >
                <div className="h-3.5 w-20 animate-pulse rounded bg-slate-100" />
                <div className="mt-2.5 h-7 w-24 animate-pulse rounded-md bg-slate-200/80" />
                <div className="mt-2 h-3 w-28 animate-pulse rounded bg-slate-100" />
              </div>
            ))}
          </div>

          {/* 主工作区骨架 */}
          {variant === "interactive" ? (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
                <div className="flex items-center gap-2">
                  <span className="size-2 animate-pulse rounded-full bg-sky-500" />
                  <span className="text-xs font-medium text-sky-700">
                    {label}
                  </span>
                </div>
                <div className="mt-4 h-36 animate-pulse rounded-xl bg-slate-50" />
                <div className="mt-4 h-10 w-full animate-pulse rounded-lg bg-sky-100/70" />
              </div>
              <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
                <div className="h-4 w-36 animate-pulse rounded bg-slate-200/80" />
                <div className="mt-4 space-y-2.5">
                  <div className="h-10 w-full animate-pulse rounded-lg bg-slate-50" />
                  <div className="h-10 w-full animate-pulse rounded-lg bg-slate-50" />
                  <div className="h-10 w-4/5 animate-pulse rounded-lg bg-slate-50" />
                </div>
              </div>
            </div>
          ) : variant === "cards" ? (
            <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
              <div className="flex items-center gap-2">
                <span className="size-2 animate-pulse rounded-full bg-sky-500" />
                <span className="text-xs font-medium text-sky-700">
                  {label}
                </span>
              </div>
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {[0, 1, 2].map((idx) => (
                  <div
                    key={idx}
                    className="h-28 animate-pulse rounded-xl border border-slate-100 bg-slate-50/80"
                  />
                ))}
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="size-2 animate-pulse rounded-full bg-sky-500" />
                  <span className="text-xs font-medium text-sky-700">
                    {label}
                  </span>
                </div>
                <div className="h-8 w-44 animate-pulse rounded-lg bg-slate-100" />
              </div>
              <div className="mt-5 space-y-2.5">
                {[0, 1, 2, 3, 4].map((idx) => (
                  <div
                    key={idx}
                    className="h-11 w-full animate-pulse rounded-lg bg-slate-50"
                  />
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
