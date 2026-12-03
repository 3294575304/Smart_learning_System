import type { ReactNode } from "react";

interface AssessmentWorkspaceHeaderProps {
  kind: "assignment" | "exam";
  title: string;
  badges?: ReactNode;
  meta?: ReactNode[];
  actions?: ReactNode;
  description?: ReactNode;
  footer?: ReactNode;
}

/**
 * 作业与考试详情工作区共享头部：统一 4 个 Tab 的标题位置、状态徽标、右置操作与返回入口，
 * 避免切换 Tab 时页头结构跳变或上下堆叠重复信息卡片。
 */
export function AssessmentWorkspaceHeader({
  kind,
  title,
  badges,
  meta,
  actions,
  description,
  footer,
}: AssessmentWorkspaceHeaderProps) {
  const accentClass = kind === "exam" ? "tt-hero-exam" : "tt-hero-assignment";

  return (
    <header className={`tt-hero-card ${accentClass}`}>
      <div className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1 basis-64">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="min-w-0 text-xl font-semibold tracking-tight [overflow-wrap:anywhere] text-slate-900 sm:text-2xl">
                {title}
              </h1>
              {badges}
            </div>
            {meta && meta.length > 0 ? (
              <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-600">
                {meta.map((item, index) => (
                  <span
                    className="inline-flex max-w-full items-center gap-3 text-slate-600"
                    key={index}
                  >
                    {index > 0 ? (
                      <span
                        aria-hidden="true"
                        className="h-3 w-px shrink-0 bg-slate-200"
                      />
                    ) : null}
                    <span className="inline-flex max-w-full items-center gap-1.5">
                      {item}
                    </span>
                  </span>
                ))}
              </div>
            ) : null}
          </div>
          {actions ? (
            <div className="ms-auto flex shrink-0 flex-wrap items-center justify-end gap-2">
              {actions}
            </div>
          ) : null}
        </div>
        {description ? <div className="mt-3.5">{description}</div> : null}
      </div>
      {footer ? (
        <div className="border-t border-slate-100 bg-slate-50/75 px-5 py-3">
          {footer}
        </div>
      ) : null}
    </header>
  );
}
