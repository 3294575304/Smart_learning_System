import type { QuestionType } from "@prisma/client";
import {
  ArrowRight,
  BookOpenCheck,
  FileUp,
  Pencil,
  Plus,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import React from "react";

import { QUESTION_TYPE_LABELS } from "@/services/questions/constants";
import type { QuestionListResult } from "@/services/questions/types";

const questionTypes: QuestionType[] = [
  "SINGLE_CHOICE",
  "MULTIPLE_CHOICE",
  "TRUE_FALSE",
  "FILL_BLANK",
  "SHORT_ANSWER",
  "PYTHON_PROGRAMMING",
];

export function QuestionBankWorkbench({
  result,
  returnOriginParams,
}: {
  result: QuestionListResult;
  returnOriginParams: Record<string, string>;
}) {
  function manageHref(type?: QuestionType) {
    const params = new URLSearchParams({
      view: "manage",
      ...returnOriginParams,
    });
    if (type) params.set("type", type);
    return `/teacher/questions?${params.toString()}`;
  }
  const aiCount =
    (result.originCounts?.AI_GENERATED ?? 0) +
    (result.originCounts?.AI_ASSISTED ?? 0);
  const nonAiCount = result.originCounts?.MANUAL ?? 0;

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex flex-wrap items-end justify-between gap-5">
          <div>
            <p className="text-sm font-medium text-slate-500">当前题目数量</p>
            <p className="mt-2 text-5xl font-semibold tracking-tight text-slate-950 tabular-nums">
              {result.pagination.total}
            </p>
            <p className="mt-3 text-sm text-slate-500">教师可访问的题库题目</p>
          </div>
          <Link className="tt-btn-line" href={manageHref()}>
            查看全部题目 <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>
      </section>

      <section aria-label="题目来源统计" className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border border-violet-300 bg-violet-50 p-6 shadow-sm">
          <div className="flex items-center gap-2 text-sm font-semibold text-violet-800">
            <Sparkles className="size-5" aria-hidden="true" />
            AI 生成题目
          </div>
          <p className="mt-4 text-4xl font-semibold text-violet-950 tabular-nums">
            {aiCount}
          </p>
          <p className="mt-1 text-xs text-violet-700">
            含 AI 生成与 AI 辅助并已入库的题目
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-violet-200 bg-white/80 p-3.5">
            <p className="max-w-sm text-xs leading-5 font-medium text-violet-900">
              想快速扩充题库？按课程内容生成候选题，逐题审核后再入库。
            </p>
            <Link
              href="/teacher/questions/ai"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-violet-700 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-violet-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-700"
            >
              <Sparkles className="size-4" aria-hidden="true" />
              立即 AI 出题
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-700">
            <Pencil className="size-5" aria-hidden="true" />非 AI 生成题目
          </div>
          <p className="mt-4 text-4xl font-semibold text-slate-950 tabular-nums">
            {nonAiCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">人工创建或导入的题目</p>
        </div>
      </section>

      <section aria-labelledby="question-type-heading">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2
              id="question-type-heading"
              className="text-lg font-semibold text-slate-900"
            >
              按题型查看
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              选择题型，进入题目列表查看与编辑。
            </p>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {questionTypes.map((type) => (
            <Link
              key={type}
              href={manageHref(type)}
              className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-slate-400 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-medium text-slate-600">
                  {QUESTION_TYPE_LABELS[type]}
                </span>
                <ArrowRight
                  className="size-4 text-slate-400 transition group-hover:translate-x-1"
                  aria-hidden="true"
                />
              </div>
              <p className="mt-5 text-3xl font-semibold text-slate-950 tabular-nums">
                {result.typeCounts?.[type] ?? 0}
              </p>
              <p className="mt-1 text-xs text-slate-500">道题目</p>
            </Link>
          ))}
        </div>
      </section>

      <section aria-labelledby="question-actions-heading">
        <h2
          id="question-actions-heading"
          className="mb-4 text-lg font-semibold text-slate-900"
        >
          题库操作
        </h2>
        <div className="grid gap-3 md:grid-cols-3">
          <Link
            href={manageHref()}
            className="group flex items-start gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm hover:border-slate-400"
          >
            <Pencil
              className="mt-0.5 size-5 text-slate-700"
              aria-hidden="true"
            />
            <span>
              <strong className="block text-sm text-slate-900">
                创建 / 编辑题目
              </strong>
              <span className="mt-1 block text-xs leading-5 text-slate-500">
                进入题目列表，查找并编辑已有题目，也可创建新题。
              </span>
            </span>
          </Link>
          <Link
            href="/teacher/questions/import"
            className="flex items-start gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm hover:border-slate-400"
          >
            <FileUp
              className="mt-0.5 size-5 text-slate-700"
              aria-hidden="true"
            />
            <span>
              <strong className="block text-sm text-slate-900">批量导入</strong>
              <span className="mt-1 block text-xs leading-5 text-slate-500">
                从 Excel 或 Word 导入题目。
              </span>
            </span>
          </Link>
          <Link
            href="/teacher/questions/ai"
            className="flex items-start gap-4 rounded-2xl border border-violet-200 bg-violet-50/50 p-5 shadow-sm hover:border-violet-400"
          >
            <Sparkles
              className="mt-0.5 size-5 text-violet-700"
              aria-hidden="true"
            />
            <span>
              <strong className="block text-sm text-slate-900">AI 出题</strong>
              <span className="mt-1 block text-xs leading-5 text-slate-500">
                生成候选题，审核后入库。
              </span>
            </span>
          </Link>
        </div>
        {result.pagination.total === 0 ? (
          <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-slate-300 p-5 text-sm text-slate-600">
            <BookOpenCheck className="size-5" aria-hidden="true" />
            题库暂无题目。
            <Link
              href="/teacher/questions/new"
              className="inline-flex items-center gap-1 font-semibold text-slate-900 underline underline-offset-4"
            >
              <Plus className="size-4" aria-hidden="true" />
              创建第一道题目
            </Link>
          </div>
        ) : null}
      </section>
    </div>
  );
}
