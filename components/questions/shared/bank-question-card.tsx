"use client";
import Link from "next/link";
import { useState } from "react";
import { ExternalLink } from "lucide-react";
import { QUESTION_TYPE_LABELS } from "@/services/questions/constants";

type Objective = { code: string; title: string };
type Item = {
  title: string;
  type: keyof typeof QUESTION_TYPE_LABELS;
  content?: string;
  options?: Array<{ label: string; content: string }>;
};
const tones = [
  "bg-sky-50 text-sky-800",
  "bg-teal-50 text-teal-800",
  "bg-violet-50 text-violet-800",
];

export function ObjectiveTags({
  codes,
  objectives,
  onFilter,
}: {
  codes: string[];
  objectives: Objective[];
  onFilter?: (code: string) => void;
}) {
  if (!codes.length)
    return (
      <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
        未关联 OBJ
      </span>
    );
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5 align-middle">
      {Array.from(new Set(codes)).map((code) => {
        const index = objectives.findIndex((o) => o.code === code);
        const title = objectives[index]?.title?.trim();
        const label =
          title && title !== code && title.length <= 10
            ? code + " · " + title
            : code;
        const cls =
          "rounded-md px-2 py-0.5 text-xs font-medium " +
          (tones[index % tones.length] ?? "bg-slate-100 text-slate-700");
        return onFilter && index >= 0 ? (
          <button
            type="button"
            key={code}
            className={cls + " hover:underline"}
            title={"按课程目标筛选 · " + (title || code)}
            onClick={() => onFilter(code)}
          >
            {label}
          </button>
        ) : (
          <span key={code} title={title} className={cls}>
            {label}
          </span>
        );
      })}
    </span>
  );
}

export function BankTypeFilter({
  items,
  value,
  onChange,
}: {
  items: Item[];
  value: string;
  onChange: (type: string) => void;
}) {
  const counts = new Map<string, number>();
  for (const item of items)
    counts.set(item.type, (counts.get(item.type) ?? 0) + 1);
  return (
    <div
      role="group"
      aria-label="题型筛选"
      className="flex flex-wrap items-center gap-1.5 text-xs"
    >
      <span className="text-slate-500">题型</span>
      {Object.entries({ "": "全部", ...QUESTION_TYPE_LABELS }).map(
        ([id, label]) => {
          const n = id ? (counts.get(id) ?? 0) : items.length;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={value === id}
              disabled={!!id && !n && value !== id}
              onClick={() => onChange(value === id ? "" : id)}
              className={
                "rounded-full border px-2.5 py-1 transition-colors disabled:opacity-50 " +
                (id === value
                  ? "border-sky-700 bg-sky-700 font-medium text-white"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50")
              }
            >
              {label} {n}
            </button>
          );
        },
      )}
    </div>
  );
}

export function BankQuestionCard({
  item,
  href,
  codes,
  objectives,
  onFilter,
  added,
  blocked = false,
  onToggle,
  category,
}: {
  item: Item;
  href: string;
  codes: string[];
  objectives: Objective[];
  onFilter: (code: string) => void;
  added: boolean;
  blocked?: boolean;
  onToggle: () => void;
  category?: string;
}) {
  const [open, setOpen] = useState(false);
  const stem = item.content?.trim();
  return (
    <div
      className={
        "rounded-xl border p-3.5 transition-colors " +
        (blocked
          ? "border-slate-200 bg-slate-50"
          : added
            ? "border-sky-200 bg-sky-50/60"
            : "border-slate-200 bg-white hover:border-sky-300")
      }
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-60 space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <Link
              href={href}
              prefetch={false}
              target="_blank"
              rel="noopener noreferrer"
              className="max-w-full text-sm leading-6 font-semibold [overflow-wrap:anywhere] text-sky-900 hover:underline"
            >
              {item.title}
              <ExternalLink aria-hidden="true" className="ml-1 inline size-3" />
            </Link>
            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-700">
              {QUESTION_TYPE_LABELS[item.type]}
            </span>
            <ObjectiveTags
              codes={codes}
              objectives={objectives}
              onFilter={onFilter}
            />
            {category && (
              <span className="text-xs text-slate-500">{category}</span>
            )}
            {added && (
              <span className="text-xs font-medium text-emerald-700">
                ✓ 已选
              </span>
            )}
          </div>
          {stem && (
            <p
              className={
                "text-xs leading-5 [overflow-wrap:anywhere] whitespace-pre-wrap text-slate-600 " +
                (open ? "" : "line-clamp-2")
              }
            >
              {stem}
            </p>
          )}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {stem || item.options?.length ? (
            <button
              type="button"
              aria-expanded={open}
              onClick={() => setOpen(!open)}
              className="h-8 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 hover:bg-slate-50"
            >
              {open ? "收起" : "预览"}
            </button>
          ) : null}
          {blocked ? (
            <span className="rounded-md bg-slate-100 px-2 py-1 text-xs text-slate-600">
              三年禁重
            </span>
          ) : (
            <button
              type="button"
              aria-label={(added ? "移出" : "加入") + "：" + item.title}
              onClick={onToggle}
              className={
                "h-8 min-w-16 rounded-lg border px-3 text-xs font-semibold " +
                (added
                  ? "border-rose-200 bg-white text-rose-700 hover:bg-rose-50"
                  : "border-sky-700 bg-sky-700 text-white hover:bg-sky-800")
              }
            >
              {added ? "移出" : "＋ 加入"}
            </button>
          )}
        </div>
      </div>
      {open && !!item.options?.length && (
        <ul className="mt-2 space-y-1 border-t border-slate-200 pt-2 text-sm text-slate-700">
          {item.options.map((o) => (
            <li
              className="[overflow-wrap:anywhere] whitespace-pre-wrap"
              key={o.label}
            >
              {o.label}. {o.content}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
