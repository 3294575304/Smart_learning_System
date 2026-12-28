"use client";

export function AiTaskProgressCard({
  title,
  progress,
  stages = [],
  statusLabel,
  subtitle,
}: {
  title: string;
  progress: number;
  stages?: string[];
  statusLabel?: string;
  subtitle?: string;
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(progress)));
  const activeIndex =
    stages.length > 0
      ? Math.min(stages.length - 1, Math.floor((clamped / 100) * stages.length))
      : 0;

  return (
    <div
      aria-live="off"
      className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 space-y-1.5">
          <div
            role="status"
            className="inline-flex items-center gap-2 text-xs font-semibold text-[#0369a1]"
          >
            <span
              aria-hidden="true"
              className="relative inline-flex size-2.5 items-center justify-center"
            >
              {clamped < 100 && (
                <span className="absolute -inset-0.5 animate-ping rounded-full bg-sky-400/50 motion-reduce:animate-none" />
              )}
              <span
                className={`relative size-2 rounded-full ${clamped >= 100 ? "bg-emerald-600" : "bg-[#0369a1]"}`}
              />
            </span>
            <span>
              {statusLabel ??
                (clamped >= 100
                  ? "初稿已就绪 · 即将进入审核"
                  : "AI 正在生成报告")}
            </span>
          </div>
          <h3 className="text-base font-bold tracking-tight text-slate-900 sm:text-lg">
            {title}
          </h3>
        </div>

        <div className="flex items-baseline gap-0.5 font-sans tabular-nums">
          <span className="text-3xl leading-none font-bold tracking-tight text-slate-900 sm:text-4xl">
            {clamped}
          </span>
          <span className="text-sm font-semibold text-slate-500">%</span>
        </div>
      </div>

      {/* 极细光点领跑进度尺 + 流光扫光 */}
      <div
        role="progressbar"
        aria-label={title}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={clamped}
        className="relative h-1 w-full rounded-full bg-slate-200"
      >
        <div
          className="relative h-full rounded-full bg-gradient-to-r from-[#0369a1] via-sky-500 to-sky-400 transition-[width] duration-150 ease-linear motion-reduce:transition-none"
          style={{ width: `${clamped}%` }}
        >
          <span
            aria-hidden="true"
            className="absolute top-1/2 -right-0.5 size-2.5 -translate-y-1/2 rounded-full bg-sky-400 shadow-[0_0_10px_rgba(14,165,233,0.85),0_0_4px_#ffffff]"
          />
          {clamped < 100 && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 overflow-hidden rounded-full motion-reduce:hidden"
            >
              <span
                className="block h-full w-full bg-gradient-to-r from-transparent via-white/75 to-transparent"
                style={{ animation: "aiShimmer 1.6s ease-in-out infinite" }}
              />
            </span>
          )}
        </div>
      </div>

      {/* 01–05 横向网格索引 */}
      {stages.length > 0 ? (
        <div className="grid gap-2.5 border-t border-slate-100 pt-4 sm:grid-cols-5">
          {stages.map((label, idx) => {
            const done = clamped >= 100 || idx < activeIndex;
            const now = clamped < 100 && idx === activeIndex;
            return (
              <div
                key={label}
                className={`flex flex-col gap-1 rounded-lg px-2.5 py-2 transition-all duration-300 ${
                  now
                    ? "-translate-y-0.5 bg-[#f0f9ff]"
                    : done
                      ? "bg-transparent"
                      : "bg-transparent"
                }`}
              >
                <span
                  className={`text-[11px] font-semibold tabular-nums ${
                    done
                      ? "text-emerald-600"
                      : now
                        ? "text-[#0369a1]"
                        : "text-slate-400"
                  }`}
                >
                  0{idx + 1}
                </span>
                <span
                  className={`text-xs font-semibold ${
                    done
                      ? "text-slate-900"
                      : now
                        ? "text-[#0369a1]"
                        : "text-slate-500"
                  }`}
                >
                  {label}
                </span>
                <div className="mt-0.5 flex items-center gap-1.5 text-[11px] font-semibold">
                  {done ? (
                    <>
                      <span className="inline-flex size-3.5 items-center justify-center rounded-[4px] bg-gradient-to-br from-emerald-500 to-emerald-600 text-white shadow-[0_0_8px_rgba(16,185,129,0.35)]">
                        <svg
                          viewBox="0 0 12 12"
                          fill="none"
                          className="size-2.5"
                          aria-hidden="true"
                        >
                          <path
                            d="M2.5 6.2L5 8.7L9.5 3.5"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </span>
                      <span className="text-emerald-700">已完成</span>
                    </>
                  ) : now ? (
                    <>
                      <span
                        className="inline-flex h-3 items-end gap-0.5"
                        aria-hidden="true"
                      >
                        <i
                          className="block w-0.5 rounded-full bg-[#0369a1]"
                          style={{
                            animation: "aiEqBar 0.9s ease-in-out infinite",
                          }}
                        />
                        <i
                          className="block w-0.5 rounded-full bg-[#0369a1]"
                          style={{
                            animation:
                              "aiEqBar 0.9s ease-in-out 0.18s infinite",
                          }}
                        />
                        <i
                          className="block w-0.5 rounded-full bg-[#0369a1]"
                          style={{
                            animation:
                              "aiEqBar 0.9s ease-in-out 0.36s infinite",
                          }}
                        />
                      </span>
                      <span className="text-[#0369a1]">处理中</span>
                    </>
                  ) : (
                    <>
                      <span
                        className="inline-block size-1.5 rotate-45 rounded-[1.5px] border border-slate-300"
                        aria-hidden="true"
                      />
                      <span className="text-slate-400">待命</span>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      {subtitle ? <p className="text-xs text-slate-500">{subtitle}</p> : null}
    </div>
  );
}
