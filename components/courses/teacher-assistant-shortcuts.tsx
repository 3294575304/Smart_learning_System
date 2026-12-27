import {
  ArrowRight,
  ArrowUpRight,
  BellRing,
  ChartNoAxesCombined,
  ChevronRight,
  FileText,
} from "lucide-react";
import Link from "next/link";
import type { TeacherAssistantAlert } from "@/services/course-analytics/evaluation-state";
import { assistantStarters } from "@/services/course-analytics/teacher-assistant-catalog";

const tools = [
  {
    title: "教学质量报告",
    detail: "上传模板和成绩，问卷可选",
    href: "/teacher/quality-reports/standalone",
    Icon: FileText,
    color:
      "from-violet-50 to-indigo-50/60 text-violet-700 hover:border-violet-300",
  },
  {
    title: "学生学情分析",
    detail: "查看学习情况与薄弱点预警",
    href: "/teacher/results?openAnalysis=1",
    Icon: ChartNoAxesCombined,
    color: "from-sky-50 to-blue-50/60 text-sky-700 hover:border-sky-300",
  },
];

export function TeacherAssistantShortcuts({
  alerts,
  busy,
  onNavigate,
  onAsk,
}: {
  alerts: TeacherAssistantAlert[];
  busy: boolean;
  onNavigate: () => void;
  onAsk: (text: string) => void;
}) {
  return (
    <>
      {alerts.length > 0 ? (
        <section className="rounded-2xl border border-amber-200/70 bg-amber-50/70 px-4 py-(--assistant-padding)">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-amber-900">
            <BellRing aria-hidden="true" className="size-4 text-amber-600" />
            教学提醒
            <span className="rounded-full bg-amber-100 px-2 text-xs leading-5">
              {alerts.length} 项
            </span>
          </h3>
          <div className="divide-y divide-amber-200/70">
            {alerts.map((alert) => (
              <Link
                key={alert.id}
                href={alert.href}
                onNavigate={onNavigate}
                className="group flex items-center justify-between gap-2 py-2 last:pb-0"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900">
                    {alert.title}
                  </p>
                  <p className="mt-0.5 text-xs leading-5 text-slate-600">
                    {alert.detail}
                  </p>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1 text-[13px] font-semibold text-amber-900 group-hover:underline">
                  {alert.cta}
                  <ArrowRight aria-hidden="true" className="size-3.5" />
                </span>
              </Link>
            ))}
          </div>
        </section>
      ) : (
        <div>
          <p className="text-lg font-semibold text-slate-950">
            老师好，今天想做什么？
          </p>
          <p className="mt-1.5 text-sm leading-6 text-slate-600">
            直接告诉我你要办的事或遇到的问题，我会帮你找到对应页面和操作步骤。
          </p>
        </div>
      )}

      <section>
        <h3 className="mb-(--assistant-gap) text-[15px] font-semibold text-slate-950">
          常用工具
        </h3>
        <div className="grid grid-cols-2 gap-3">
          {tools.map(({ title, detail, href, Icon, color }) => (
            <Link
              key={href}
              href={href}
              onNavigate={onNavigate}
              className={`rounded-2xl border border-slate-200/60 bg-linear-to-br p-(--assistant-padding) transition-colors ${color}`}
            >
              <span className="mb-(--assistant-gap) flex items-start justify-between">
                <Icon className="size-6" aria-hidden="true" />
                <ArrowUpRight className="size-4" aria-hidden="true" />
              </span>
              <span className="block text-sm font-semibold text-slate-950">
                {title}
              </span>
              <span className="mt-1 block text-xs leading-5 text-balance text-slate-600">
                {detail}
              </span>
            </Link>
          ))}
        </div>
      </section>

      <section>
        <h3 className="mb-(--assistant-gap) text-[15px] font-semibold text-slate-950">
          试着问我
        </h3>
        <div className="grid gap-(--assistant-gap)">
          {assistantStarters.map((starter, idx) => (
            <button
              key={starter.label}
              style={{ "--ai-stagger": idx + 1 } as React.CSSProperties}
              type="button"
              className="ai-stagger-item group flex w-full items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3 py-(--assistant-padding) text-left text-sm text-slate-800 transition-all duration-150 hover:translate-x-0.5 hover:border-sky-300 hover:bg-sky-50/50 hover:text-sky-800 disabled:opacity-50"
              disabled={busy}
              onClick={() => onAsk(starter.text)}
            >
              <span className="w-16 shrink-0 rounded-md bg-sky-50 py-1 text-center text-xs font-semibold text-sky-700">
                {starter.label}
              </span>
              {starter.text}
              <ChevronRight
                className="ml-auto size-4 shrink-0 text-slate-400 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-sky-600"
                aria-hidden="true"
              />
            </button>
          ))}
        </div>
      </section>
    </>
  );
}
