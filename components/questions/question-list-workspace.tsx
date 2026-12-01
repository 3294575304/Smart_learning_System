"use client";

import { ArrowUpRight, LayoutGrid, List } from "lucide-react";
import Link from "next/link";
import React, { useState } from "react";

import { QuestionActions } from "@/components/questions/question-actions";
import { QuestionList } from "@/components/questions/question-list";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  QUESTION_ORIGIN_LABELS,
  QUESTION_TYPE_LABELS,
} from "@/services/questions/constants";
import type { QuestionListItem } from "@/services/questions/types";

function objectiveSummary(question: QuestionListItem): string {
  if (question.courseObjectives?.length) {
    return question.courseObjectives
      .map(({ code, title }) => (title ? `${code} · ${title}` : code))
      .join(" / ");
  }
  if (question.courseObjectives !== undefined) return "待分类";
  if (question.defaultObjectiveKind === "KNOWLEDGE") return "1 · 知识";
  if (question.defaultObjectiveKind === "ABILITY") return "2 · 能力";
  if (question.defaultObjectiveKind === "LITERACY") return "3 · 素养";
  return "待分类";
}

export function QuestionListWorkspace({
  items,
  courseId = null,
  hasFilters = false,
  scopeLabel = null,
  total,
  page,
  totalPages,
}: {
  items: QuestionListItem[];
  courseId?: string | null;
  hasFilters?: boolean;
  scopeLabel?: string | null;
  total: number;
  page: number;
  totalPages: number;
}) {
  const [viewMode, setViewMode] = useState<"card" | "compact">("card");

  return (
    <div className="space-y-3.5">
      {items.length > 0 || hasFilters ? (
        <div className="text-muted-foreground flex flex-wrap items-center justify-between gap-3 text-sm">
          <div className="flex flex-wrap items-center gap-3">
            <span>共 {total} 道题</span>
            <span aria-live="polite" className="text-xs tabular-nums">
              第 {page} / {Math.max(totalPages, 1)} 页
            </span>
          </div>
          {items.length > 0 ? (
            <div className="tt-seg-tabs" role="group" aria-label="题库展示视图">
              <button
                type="button"
                aria-pressed={viewMode === "card"}
                onClick={() => setViewMode("card")}
                className="tt-seg-tab inline-flex items-center gap-1.5"
                data-active={viewMode === "card" ? "true" : undefined}
              >
                <LayoutGrid aria-hidden="true" className="size-3.5" />
                卡片
              </button>
              <button
                type="button"
                aria-pressed={viewMode === "compact"}
                onClick={() => setViewMode("compact")}
                className="tt-seg-tab inline-flex items-center gap-1.5"
                data-active={viewMode === "compact" ? "true" : undefined}
              >
                <List aria-hidden="true" className="size-3.5" />
                紧凑列表
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {viewMode === "compact" && items.length > 0 ? (
        <div className="bg-card overflow-x-auto rounded-xl border border-slate-200">
          <table className="tt-sticky-table w-full min-w-[780px] text-left text-sm">
            <caption className="sr-only">题库紧凑列表</caption>
            <thead className="border-b bg-slate-50/85 text-xs text-slate-600">
              <tr>
                <th className="px-4 py-3 font-medium">题目</th>
                <th className="w-28 px-3 py-3 font-medium">题型</th>
                <th className="w-28 px-3 py-3 font-medium">状态</th>
                <th className="w-32 px-3 py-3 font-medium">课程目标</th>
                <th className="w-24 px-3 py-3 font-medium">引用</th>
                <th className="w-44 px-4 py-3 text-right font-medium">操作</th>
              </tr>
            </thead>
            <tbody>
              {items.map((question) => {
                const href = `/teacher/questions/${question.id}`;
                return (
                  <tr
                    key={question.id}
                    className="border-b last:border-0 hover:bg-slate-50/60"
                  >
                    <td className="px-4 py-3">
                      <Link
                        href={href}
                        className="line-clamp-1 font-medium text-slate-900 hover:text-sky-700 hover:underline"
                        title={question.title}
                      >
                        {question.title}
                      </Link>
                      <p className="mt-0.5 line-clamp-1 text-xs text-slate-500">
                        {question.questionCategoryName ?? "待补课程分类"}
                        {question.origin !== "MANUAL"
                          ? ` · ${QUESTION_ORIGIN_LABELS[question.origin]}`
                          : ""}
                        {question.tags.length
                          ? ` · ${question.tags.map((tag) => `#${tag}`).join(" ")}`
                          : ""}
                      </p>
                    </td>
                    <td className="px-3 py-3 text-xs text-slate-700">
                      {QUESTION_TYPE_LABELS[question.type]}
                    </td>
                    <td className="px-3 py-3">
                      <StatusBadge
                        tone={
                          question.status === "ACTIVE"
                            ? "success"
                            : question.status === "DRAFT"
                              ? "warning"
                              : "neutral"
                        }
                      >
                        {question.status === "ACTIVE"
                          ? "使用中"
                          : question.status === "DRAFT"
                            ? "草稿"
                            : "已归档"}
                      </StatusBadge>
                    </td>
                    <td className="px-3 py-3 text-xs text-slate-600">
                      {objectiveSummary(question)}
                    </td>
                    <td className="px-3 py-3 text-xs text-slate-600 tabular-nums">
                      {question.assignmentReferenceCount} 次
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-2">
                        <Link
                          href={href}
                          className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:text-sky-900"
                        >
                          查看
                          <ArrowUpRight
                            aria-hidden="true"
                            className="size-3.5"
                          />
                        </Link>
                        <QuestionActions compact questionId={question.id} />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <QuestionList
          items={items}
          courseId={courseId}
          hasFilters={hasFilters}
          scopeLabel={scopeLabel}
        />
      )}
    </div>
  );
}
