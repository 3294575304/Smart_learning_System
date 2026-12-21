import {
  Activity,
  Bot,
  ClipboardList,
  ScrollText,
  Sparkles,
  UserPlus,
} from "lucide-react";
import Link from "next/link";

import {
  DashboardPanel,
  SectionEmpty,
  SectionError,
  SectionLoading,
} from "@/components/admin/dashboard/section-state";
import type {
  DashboardActivities,
  DashboardActivityType,
} from "@/services/admin/dashboard/types";

const LABELS: Record<Exclude<DashboardActivityType, "ALL">, string> = {
  USER_CREATED: "新增用户",
  ASSIGNMENT_PUBLISHED: "作业发布",
  ANALYSIS_GENERATED: "学情分析",
  RECOMMENDATION_GENERATED: "推荐生成",
  ADMIN_AUDIT: "管理审计",
  AI_FAILURE: "AI 异常",
};
const ICONS = {
  USER_CREATED: UserPlus,
  ASSIGNMENT_PUBLISHED: ClipboardList,
  ANALYSIS_GENERATED: Activity,
  RECOMMENDATION_GENERATED: Sparkles,
  ADMIN_AUDIT: ScrollText,
  AI_FAILURE: Bot,
} as const;
const TONES: Record<
  Exclude<DashboardActivityType, "ALL">,
  { icon: string; badge: string }
> = {
  USER_CREATED: {
    icon: "bg-sky-50 text-sky-700 ring-1 ring-sky-100",
    badge: "text-sky-700",
  },
  ASSIGNMENT_PUBLISHED: {
    icon: "bg-teal-50 text-teal-700 ring-1 ring-teal-100",
    badge: "text-teal-700",
  },
  ANALYSIS_GENERATED: {
    icon: "bg-indigo-50 text-indigo-700 ring-1 ring-indigo-100",
    badge: "text-indigo-700",
  },
  RECOMMENDATION_GENERATED: {
    icon: "bg-violet-50 text-violet-700 ring-1 ring-violet-100",
    badge: "text-violet-700",
  },
  ADMIN_AUDIT: {
    icon: "bg-amber-50 text-amber-700 ring-1 ring-amber-100",
    badge: "text-amber-700",
  },
  AI_FAILURE: {
    icon: "bg-rose-50 text-rose-700 ring-1 ring-rose-100",
    badge: "font-medium text-rose-700",
  },
};

export function ActivityPanel({
  data,
  error,
  loading,
}: {
  data: DashboardActivities | null;
  error: string | null;
  loading: boolean;
}) {
  return (
    <DashboardPanel
      description="最多展示 5 条必要摘要，不包含审计详情、提示词或原始 AI 错误。"
      title="最近动态"
    >
      {loading && !data ? (
        <SectionLoading label="正在读取最近动态" />
      ) : error && !data ? (
        <SectionError message={error} />
      ) : !data || data.items.length === 0 ? (
        <SectionEmpty message="暂无可展示的最近动态。" />
      ) : (
        <ol className="divide-y divide-slate-100">
          {data.items.map((item, index) => {
            const Icon = ICONS[item.type];
            const tone = TONES[item.type];
            const content = (
              <div className="flex gap-3 px-1.5 py-3">
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${tone.icon}`}
                >
                  <Icon aria-hidden="true" className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className={`text-xs ${tone.badge}`}>
                      {LABELS[item.type]}
                    </span>
                    <time
                      className="text-muted-foreground text-xs tabular-nums"
                      dateTime={item.occurredAt}
                    >
                      {new Date(item.occurredAt).toLocaleString("zh-CN", {
                        timeZone: "Asia/Shanghai",
                      })}
                    </time>
                  </div>
                  <p className="mt-1 text-sm leading-5 text-slate-800">
                    {item.summary}
                  </p>
                </div>
              </div>
            );
            return (
              <li
                key={item.id}
                data-chart-motion="true"
                style={{
                  animation: `slFadeSlide 340ms cubic-bezier(0.22, 1, 0.36, 1) ${index * 50}ms both`,
                }}
              >
                {item.href ? (
                  <Link
                    className="block rounded-lg transition-colors hover:bg-sky-50/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600"
                    href={item.href}
                  >
                    {content}
                  </Link>
                ) : (
                  content
                )}
              </li>
            );
          })}
        </ol>
      )}
      {error && data ? (
        <p className="mt-3 text-xs text-amber-700">
          刷新失败，当前显示上一次成功数据。
        </p>
      ) : null}
    </DashboardPanel>
  );
}
