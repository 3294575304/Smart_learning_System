import React from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  Plus,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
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

export function TeachingCategoryCards({
  kind,
  allHref,
  cards: groups,
  stats,
  period,
  links,
  empty,
  banner,
}: {
  kind: "作业" | "考试";
  allHref: string;
  cards: Array<{
    label: string;
    href: string;
    count: number;
    active: number;
    secondary: number;
    illustration: React.ReactNode;
  }>;
  stats: readonly (readonly [string, number])[];
  period: string;
  links: Array<{ href: string; label: string; Icon: LucideIcon }>;
  empty: string;
  banner: { title: string; description: string; href: string; action: string };
}) {
  const exam = kind === "考试";
  const summary = exam ? "考务状态一览" : "作业与批改概况";
  const cards = groups.map((card, i) => ({
    ...card,
    ...themes[i % themes.length],
  }));
  const total = cards.reduce((sum, c) => sum + c.count, 0);
  return (
    <div className="@container space-y-5">
      <section aria-label={kind + "分类"} className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900">{kind}分类</h2>
          <Link
            href={allHref}
            scroll={false}
            className="inline-flex items-center gap-2 text-sm font-semibold text-sky-700 hover:underline"
          >
            全部{kind} <ArrowRight aria-hidden className="size-4" />
          </Link>
        </div>
        <div className="grid gap-4 @3xl:grid-cols-3">
          {cards.map((c) => (
            <Link
              key={c.label}
              href={c.href}
              scroll={false}
              className={`group relative isolate overflow-hidden rounded-2xl border bg-linear-to-br from-white p-5 transition hover:border-current hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 @5xl:px-6 ${c.style}`}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 160 135"
                className="absolute top-[5%] right-[4%] -z-10 h-[67%] w-[39%] motion-safe:transition-transform motion-safe:group-hover:-translate-y-1 motion-safe:group-hover:rotate-3"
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
                  {c.count}
                </strong>
                {exam ? "场" : "份"}
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-current/15 pt-3 text-xs">
                <span className="text-slate-600">
                  进行中 <b>{c.active}</b>
                </span>
                <span className="text-slate-600">
                  {exam ? "即将开考" : "待批改"} <b>{c.secondary}</b>
                </span>
                <span className="ml-auto flex items-center gap-1 font-semibold">
                  <span className="hidden @5xl:inline">查看列表</span>
                  <ArrowRight aria-hidden className="size-4" />
                </span>
              </div>
            </Link>
          ))}
        </div>
      </section>
      <div className="grid gap-5 @3xl:grid-cols-[1.7fr_1fr]">
        <section
          aria-label={summary}
          className="flex flex-col justify-between gap-5 rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold">{summary}</h2>
            <span className="text-xs text-slate-500">{period}</span>
          </div>
          <dl className="grid grid-cols-2 gap-y-3 @2xl:grid-cols-4">
            {stats.map(([label, n]) => (
              <div
                key={label}
                className="border-l border-slate-200 pl-4 first:border-0 first:pl-0"
              >
                <dt className="text-xs text-slate-500">{label}</dt>
                <dd className="mt-1 text-2xl font-semibold tabular-nums">
                  {n}
                </dd>
              </div>
            ))}
          </dl>
          {total ? (
            <div>
              <div
                className="flex h-2.5 gap-1 overflow-hidden rounded-full"
                aria-hidden
              >
                {cards
                  .filter((c) => c.count)
                  .map((c) => (
                    <span
                      key={c.label}
                      style={{ background: c.color, flex: c.count }}
                    />
                  ))}
              </div>
              <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-xs text-slate-600">
                {cards.map((c) => (
                  <span
                    key={c.label}
                    className="inline-flex items-center gap-2"
                  >
                    <i
                      className="size-2 rounded-xs"
                      style={{ background: c.color }}
                    />
                    {c.label} {((100 * c.count) / total).toFixed(1)}%
                  </span>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-sm text-slate-500">{empty}</p>
          )}
        </section>
        <section className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="mb-1 text-base font-bold">
            {exam ? "考务快捷操作" : "快捷操作"}
          </h2>
          {links.map(({ href, label, Icon }) => (
            <Link
              key={href}
              href={href}
              className="flex flex-1 items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700 hover:bg-sky-50 hover:text-sky-700"
            >
              <Icon aria-hidden className="size-4 text-slate-500" />
              {label}
              <ChevronRight aria-hidden className="ml-auto size-4" />
            </Link>
          ))}
        </section>
      </div>
      <div className="flex flex-wrap items-center gap-4 rounded-2xl bg-linear-to-r from-slate-900 via-[#1b2851] to-indigo-900 p-5 text-white">
        <Sparkles
          aria-hidden
          className="hidden size-12 rounded-xl bg-white/10 p-3 text-violet-200 @xl:block"
        />
        <div>
          <h2 className="font-bold text-white!">{banner.title}</h2>
          <p className="mt-1 text-xs text-slate-100!">{banner.description}</p>
        </div>
        <Link
          className="inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-sky-50 @xl:ml-auto"
          href={banner.href}
        >
          <Plus aria-hidden className="size-4" />
          {banner.action}
        </Link>
      </div>
    </div>
  );
}

export function CategoryBack({ href, label }: { href: string; label: string }) {
  return (
    <div className="flex items-center gap-4">
      <Link
        href={href}
        scroll={false}
        className="inline-flex items-center gap-1 text-sm font-medium text-sky-700 hover:underline"
      >
        <ArrowLeft aria-hidden className="size-4" />
        返回分类
      </Link>
      <h2 className="border-l border-slate-200 pl-4 font-semibold">{label}</h2>
    </div>
  );
}
