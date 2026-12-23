import React from "react";
import Link from "next/link";
import { ArrowRight, Plus } from "lucide-react";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { PageHeader } from "./page-header";
const themes = [
  {
    color: "#3384df",
    style: "border-[#c8def7] to-[#e1efff] text-[#1267c9]",
  },
  {
    color: "#9265de",
    style: "border-[#ded1f8] to-[#eee6ff] text-[#7748cf]",
  },
  {
    color: "#16aa92",
    style: "border-[#bfe7dc] to-[#d9f6ed] text-[#008675]",
  },
] as const;

type Entry = { label: string; href: string; count: number };
type Props = {
  kind: "作业" | "考试";
  cards: (Entry & {
    active: number;
    secondary: number;
    illustration: React.ReactNode;
  })[];
  statuses: Entry[];
  actions: React.ReactNode;
  allHref: string;
  newHref: string;
  focus: Entry;
};
export function TeachingCategoryCards({
  kind,
  cards: groups,
  statuses,
  actions,
  allHref,
  newHref,
  focus,
}: Props) {
  const exam = kind === "考试",
    unit = exam ? "场" : "份";
  const cards = groups.map((card, i) => ({ ...card, ...themes[i] }));
  const total = cards.reduce((n, c) => n + c.count, 0);
  const percent = (n: number) => (total ? (100 * n) / total : 0);
  let offset = 0;
  const segments = statuses.map((s, i) => {
    const start = offset;
    const share = percent(s.count);
    offset += share;
    const color = [
      "#0369a1",
      "#94a3b8",
      "#7c3aed",
      "#059669",
      "#d97706",
      "#db2777",
      "#475569",
    ][i];
    return {
      ...s,
      color,
      start,
      share,
      stop: color + " " + start + "% " + offset + "%",
    };
  });
  return (
    <section className="@container space-y-4">
      <PageHeader
        title={kind + "管理"}
        description={
          exam
            ? "查看考试安排与考务状态，按类型进入考试列表。"
            : "查看当前作业与批改进度，按分类进入作业列表。"
        }
      />
      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white px-5 py-5 shadow-xs @5xl:px-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <p className="text-xs font-medium text-slate-500">当前{kind}数量</p>
            <div className="mt-1 flex flex-wrap items-center gap-3 text-xs font-semibold">
              <span className="text-slate-500">
                <strong className="mr-1.5 text-3xl tracking-tight text-slate-950 tabular-nums">
                  <AnimatedNumber value={total} />
                </strong>
                {unit}
              </span>
              <span className="rounded-full bg-sky-50 px-2.5 py-1 text-sky-700">
                {cards.length} 种类型
              </span>
              {focus.count > 0 ? (
                <Link
                  href={focus.href}
                  className="rounded-full bg-amber-50 px-2.5 py-1 text-amber-800 hover:underline"
                >
                  {focus.label} <AnimatedNumber value={focus.count} /> {unit}
                </Link>
              ) : total > 0 ? (
                <span className="rounded-full bg-emerald-50 px-2.5 py-1 font-medium text-emerald-700">
                  {exam ? "暂无即将开考" : "已全部批改"}
                </span>
              ) : null}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {actions}
            <Link className="tt-btn-cta" href={newHref}>
              <Plus className="size-4" />
              {exam ? "新建考试" : "创建作业"}
            </Link>
            <Link className="tt-btn-line" href={allHref}>
              全部{kind}
              <ArrowRight className="size-4" />
            </Link>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <h2 className="font-bold text-slate-800">{kind}分类数据汇总</h2>
          <span className="text-slate-500">选择分类查看列表</span>
        </div>
        <div className="grid gap-4 @3xl:grid-cols-3">
          {cards.map((c, idx) => (
            <Link
              key={c.label}
              data-chart-motion="true"
              href={c.href}
              style={{
                animation: `slFadeSlide 420ms cubic-bezier(0.22, 1, 0.36, 1) ${idx * 60}ms both`,
              }}
              className={`group relative isolate overflow-hidden rounded-2xl border bg-linear-to-br from-white p-5 transition hover:border-current hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 @5xl:px-6 ${c.style}`}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 160 135"
                className="absolute top-[5%] right-[4%] -z-10 h-[67%] w-[39%] motion-safe:transition-transform motion-safe:group-hover:-translate-y-1 motion-safe:group-hover:rotate-3 motion-safe:group-focus-visible:-translate-y-1 motion-safe:group-focus-visible:rotate-3"
              >
                <circle
                  cx="80"
                  cy="67"
                  r="63"
                  fill="currentColor"
                  opacity=".045"
                />
                <circle
                  cx="19"
                  cy="62"
                  r="5"
                  fill="currentColor"
                  opacity=".3"
                />
                <path
                  d="M130 26h14m-7-7v14M17 92h9m-4-4v9"
                  stroke="currentColor"
                  strokeWidth="3"
                  opacity=".45"
                  strokeLinecap="round"
                />
                {c.illustration}
              </svg>
              <h3 className="text-lg font-semibold">{c.label}</h3>
              <div className="mt-3 mb-5 text-xs text-slate-500">
                <strong className="mr-2 text-4xl font-semibold text-slate-950 tabular-nums">
                  <AnimatedNumber value={c.count} />
                </strong>
                {exam ? "场" : "份"}
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-current/15 pt-3 text-xs">
                <span className="text-slate-600">
                  进行中{" "}
                  <b>
                    <AnimatedNumber value={c.active} />
                  </b>
                </span>
                <span className="text-slate-600">
                  {exam ? "未开始" : "待批改"}{" "}
                  <b>
                    <AnimatedNumber value={c.secondary} />
                  </b>
                </span>
                <span className="ml-auto flex items-center gap-1 font-semibold">
                  <span className="hidden @5xl:inline">进入</span>
                  <ArrowRight aria-hidden className="size-4" />
                </span>
              </div>
            </Link>
          ))}
        </div>
      </section>

      <div className="grid gap-4 @4xl:grid-cols-[0.92fr_1.28fr]">
        <section className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div>
            <h2 className="text-sm font-bold">
              {exam ? "考务" : "作业"}状态分布
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              {total
                ? "按当前状态查看" + kind
                : "暂无" + kind + "，可从上方开始创建。"}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <div className="relative size-36 shrink-0" aria-hidden="true">
              <svg className="size-full" viewBox="0 0 140 140">
                <circle
                  cx="70"
                  cy="70"
                  fill="none"
                  r="52"
                  stroke="#e2e8f0"
                  strokeWidth="16"
                />
                {total > 0
                  ? segments.map((s, idx) =>
                      s.share > 0 ? (
                        <circle
                          key={s.label}
                          cx="70"
                          cy="70"
                          data-chart-motion="true"
                          fill="none"
                          pathLength="100"
                          r="52"
                          stroke={s.color}
                          strokeDasharray={`${s.share} 100`}
                          strokeWidth="16"
                          style={{
                            animation: `chartRingDraw 750ms cubic-bezier(0.22, 1, 0.36, 1) ${idx * 80}ms both`,
                          }}
                          transform={`rotate(${s.start * 3.6 - 90} 70 70)`}
                        />
                      ) : null,
                    )
                  : null}
              </svg>
              <div className="pointer-events-none absolute inset-0 grid place-content-center text-center">
                <strong className="text-3xl text-slate-950 tabular-nums">
                  <AnimatedNumber value={total} />
                </strong>
                <span className="text-xs text-slate-500">{kind}总数</span>
              </div>
            </div>
            <div className="min-w-36 flex-1 space-y-2">
              {segments.map((s) => (
                <Link
                  key={s.label}
                  className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs hover:border-sky-300 hover:bg-sky-50"
                  href={s.href}
                >
                  <span
                    className="size-2 rounded-full"
                    style={{ background: s.color }}
                  />
                  {s.label}
                  <b className="ml-auto tabular-nums">
                    <AnimatedNumber value={s.count} /> {unit}
                  </b>
                </Link>
              ))}
            </div>
          </div>
          {focus.count > 0 ? (
            <Link
              href={focus.href}
              className="from-brand-strong to-brand flex flex-wrap items-center justify-between gap-2 rounded-xl bg-linear-to-br p-4 text-sm font-semibold text-white! hover:brightness-110"
            >
              <span>
                {exam ? "核对即将开考的场次" : "集中处理待批改作业"}（
                <AnimatedNumber value={focus.count} /> {unit}）
              </span>
              <span className="text-brand-strong flex items-center gap-2 rounded-lg bg-white px-3 py-2">
                {exam ? "查看安排" : "去批改"}
                <ArrowRight className="size-4" />
              </span>
            </Link>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
              <div>
                <p className="font-semibold text-slate-800">
                  {exam ? "暂无即将开始的考试" : "当前无待批改作业"}
                </p>
                <p className="mt-0.5 text-slate-500">
                  {exam
                    ? "可以新建考试或复核历史场次成绩"
                    : "所有已提交作业均已处理完毕"}
                </p>
              </div>
              <Link
                href={exam ? newHref : allHref}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 font-semibold text-slate-700 transition hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700"
              >
                {exam ? "新建考试" : "全部作业"}
                <ArrowRight className="size-3.5" />
              </Link>
            </div>
          )}
        </section>
        <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div>
            <h2 className="text-sm font-bold">{kind}类型与数量对比</h2>
            <p className="mt-1 text-xs text-slate-500">
              查看各类型的数量及占比
            </p>
          </div>
          {cards.map((c, idx) => (
            <Link
              key={c.label}
              href={c.href}
              className="flex flex-1 flex-col justify-center gap-2 rounded-xl p-3 text-sm hover:bg-sky-50"
            >
              <div className="flex justify-between">
                <b>{c.label}</b>
                <span className="text-xs text-slate-600 tabular-nums">
                  <AnimatedNumber value={c.count} /> {unit}　
                  <AnimatedNumber
                    decimals={1}
                    suffix="%"
                    value={percent(c.count)}
                  />
                </span>
              </div>
              <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
                <div
                  data-chart-motion="true"
                  className="h-full rounded-full"
                  style={{
                    width: percent(c.count) + "%",
                    background: c.color,
                    transformOrigin: "left",
                    animation: `chartGrowX 650ms cubic-bezier(0.22, 1, 0.36, 1) ${idx * 60}ms both`,
                  }}
                />
              </div>
            </Link>
          ))}
        </section>
      </div>
    </section>
  );
}
