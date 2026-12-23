import type { QuestionType } from "@prisma/client";
import Link from "next/link";
import { BookOpenCheck, SearchX, Sparkles } from "lucide-react";

const QUESTION_TYPE_DOT_CLASS: Record<QuestionType, string> = {
  SINGLE_CHOICE: "bg-sky-600",
  MULTIPLE_CHOICE: "bg-blue-600",
  TRUE_FALSE: "bg-emerald-500",
  FILL_BLANK: "bg-amber-500",
  SHORT_ANSWER: "bg-slate-500",
  PYTHON_PROGRAMMING: "bg-slate-900",
};
import { EmptyState } from "@/components/dashboard/empty-state";
import { ClickableCard } from "@/components/ui/clickable-card";
import { questionContentReview } from "@/services/questions/content-review";
import { QuestionActions } from "@/components/questions/question-actions";
import { QuestionObjectiveRetry } from "@/components/questions/question-objective-retry";
import {
  QUESTION_ORIGIN_LABELS,
  QUESTION_TYPE_LABELS,
} from "@/services/questions/constants";
import type { QuestionListItem } from "@/services/questions/types";

function compactStemSummary(content: string): string {
  return content
    .replace(/```[\s\S]*?```/g, (block) =>
      block.replace(/```[a-zA-Z]*\s*/g, " ").replace(/\s+/g, " "),
    )
    .replace(/\s*\n+\s*/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function objectiveText(question: QuestionListItem): string {
  if (question.courseObjectives?.length) {
    return question.courseObjectives
      .map(({ code, title }) => (title ? `${code} · ${title}` : code))
      .join(" / ");
  }
  if (question.courseObjectives !== undefined) return "待分类";
  if (question.defaultObjectiveKind === "KNOWLEDGE") return "OBJ-1 · 知识";
  if (question.defaultObjectiveKind === "ABILITY") return "OBJ-2 · 能力";
  if (question.defaultObjectiveKind === "LITERACY") return "OBJ-3 · 素养";
  return "待分类";
}

export function QuestionList({
  items,
  courseId = null,
  returnQuery,
  hasFilters = false,
  scopeLabel = null,
  resetHref = "/teacher/questions?view=manage",
  selectedIds = [],
  onToggleSelect,
}: {
  items: QuestionListItem[];
  courseId?: string | null;
  returnQuery?: string;
  hasFilters?: boolean;
  scopeLabel?: string | null;
  resetHref?: string;
  selectedIds?: string[];
  onToggleSelect?: (id: string) => void;
}) {
  if (!items.length)
    return hasFilters ? (
      scopeLabel ? (
        <EmptyState
          action={
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Link className="tt-btn" href="/teacher/questions/new">
                创建题目
              </Link>
              <Link
                className="tt-btn-ai"
                href={
                  courseId
                    ? "/teacher/questions/ai?courseId=" +
                      encodeURIComponent(courseId)
                    : "/teacher/questions/ai"
                }
              >
                AI 出题
              </Link>
              <Link className="tt-btn-line" href={resetHref}>
                清除筛选条件
              </Link>
            </div>
          }
          description="该范围内尚未收录题目，可以直接创建、批量导入或使用 AI 出题，也可以清空筛选查看全部题库。"
          icon={BookOpenCheck}
          title={`「${scopeLabel}」暂无题目`}
        />
      ) : (
        <EmptyState
          action={
            <Link className="tt-btn-line" href={resetHref}>
              清除筛选条件
            </Link>
          }
          description="当前筛选条件下未找到匹配题目，可调整筛选条件或一键清空查看全部。"
          icon={SearchX}
          title="没有符合条件的题目"
        />
      )
    ) : (
      <EmptyState
        action={
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Link className="tt-btn" href="/teacher/questions/new">
              创建题目
            </Link>
            <Link className="tt-btn-line" href="/teacher/questions/import">
              批量导入
            </Link>
          </div>
        }
        description="创建第一道题目或批量导入后，即可在作业与考试中复用。"
        icon={BookOpenCheck}
        title="暂无题目"
      />
    );

  const selectedSet = new Set(selectedIds);
  const selectable = Boolean(onToggleSelect);

  return (
    <div className="flex flex-col gap-2.5">
      {items.map((question) => {
        const review = questionContentReview(question.content);
        const href =
          `/teacher/questions/${question.id}` +
          (returnQuery ? "?" + new URLSearchParams({ returnQuery }) : "");
        const isSelected = selectedSet.has(question.id);
        const stem = compactStemSummary(question.content);
        const visibleTags = question.tags.slice(0, 3);
        const extraTagCount = Math.max(0, question.tags.length - 3);
        const concepts = question.courseGraphConcepts ?? [];

        return (
          <ClickableCard
            as="article"
            href={href}
            key={question.id}
            data-question-type={question.type}
            className={`group flex flex-col gap-2.5 rounded-[14px] border bg-white px-5 py-4 shadow-[0_1px_2px_rgb(15_23_42/0.025)] transition duration-200 hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-[0_10px_24px_-14px_rgb(15_23_42/0.12)] ${
              isSelected
                ? "border-slate-900 bg-slate-50/50"
                : "border-slate-200/90"
            }`}
          >
            {/* 第 1 层：勾选 + 题型微标 + 题目标题 + 右侧轻操作 */}
            <div className="flex items-start justify-between gap-3.5">
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                {selectable ? (
                  <input
                    aria-label={`选择题目：${question.title}`}
                    checked={isSelected}
                    className="size-4 shrink-0 cursor-pointer rounded accent-slate-900"
                    onChange={() => onToggleSelect?.(question.id)}
                    onClick={(event) => event.stopPropagation()}
                    type="checkbox"
                  />
                ) : null}
                <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11.5px] font-semibold text-slate-800">
                  <span
                    aria-hidden="true"
                    className={`size-1.5 shrink-0 rounded-full ${QUESTION_TYPE_DOT_CLASS[question.type]}`}
                  />
                  {QUESTION_TYPE_LABELS[question.type]}
                </span>
                {question.origin !== "MANUAL" ? (
                  <span
                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-violet-300 bg-violet-100 px-2.5 py-1 text-[11px] font-bold text-violet-900"
                    title={QUESTION_ORIGIN_LABELS[question.origin]}
                  >
                    <Sparkles aria-hidden="true" className="size-3.5" />
                    AI 生成题目 · 已审核
                  </span>
                ) : null}
                <Link
                  className="min-w-0 text-[15px] leading-snug font-bold tracking-[-0.01em] text-slate-900 transition-colors hover:text-slate-700"
                  href={href}
                >
                  {question.title}
                </Link>
              </div>
              <div className="shrink-0">
                <QuestionActions compact questionId={question.id} />
              </div>
            </div>

            {/* 第 2 层：流畅双行题干摘要（与题型左对齐） */}
            {stem ? (
              <p
                className={`line-clamp-2 text-[13px] leading-relaxed text-slate-600 ${
                  selectable ? "pl-6" : ""
                }`}
              >
                {stem}
              </p>
            ) : null}

            {review.length > 0 ? (
              <p
                className={`rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-1.5 text-xs text-amber-800 ${
                  selectable ? "ml-6" : ""
                }`}
              >
                待核对题干 · {review.join("；")}
              </p>
            ) : null}

            {/* 第 3 层：底部分割微线 + 左侧核心徽章 + 右侧克制元信息 */}
            <div
              className={`flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-100 pt-2.5 ${
                selectable ? "ml-6" : ""
              }`}
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center rounded-md border border-slate-200 bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-600">
                  {objectiveText(question)}
                </span>
                {(question.courseObjectives?.length === 0 ||
                  (question.courseObjectives === undefined &&
                    !question.defaultObjectiveKind)) && (
                  <QuestionObjectiveRetry
                    questionId={question.id}
                    courseId={
                      question.courseObjectives?.length === 0 ? courseId : null
                    }
                  />
                )}
                {concepts.slice(0, 2).map((point) => (
                  <span
                    className="inline-flex items-center rounded-md border border-slate-200/80 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600"
                    key={point.id}
                  >
                    {point.code} · {point.name}
                  </span>
                ))}
                {visibleTags.map((tag) => (
                  <span
                    className="inline-flex items-center rounded-md border border-slate-100 bg-slate-50 px-1.5 py-0.5 text-[11.5px] text-slate-500"
                    key={tag}
                  >
                    #{tag}
                  </span>
                ))}
                {extraTagCount > 0 ? (
                  <span className="text-[11px] text-slate-400">
                    +{extraTagCount}
                  </span>
                ) : null}
                {question.courseGraphConcepts &&
                question.courseGraphConcepts.length === 0 ? (
                  <span className="text-[11px] text-amber-700">
                    未绑定课程知识点
                  </span>
                ) : null}
              </div>

              <div className="flex items-center gap-2.5 text-[11.5px] text-slate-400 tabular-nums">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className={`size-1.5 rounded-full ${
                      question.status === "ACTIVE"
                        ? "bg-emerald-500"
                        : question.status === "DRAFT"
                          ? "bg-amber-500"
                          : "bg-slate-400"
                    }`}
                  />
                  {question.status === "ACTIVE"
                    ? "使用中"
                    : question.status === "DRAFT"
                      ? "草稿"
                      : "已归档"}
                </span>
                <span
                  aria-hidden="true"
                  className="size-0.5 rounded-full bg-slate-300"
                />
                <span>{question.questionCategoryName ?? "未关联课程"}</span>
                <span
                  aria-hidden="true"
                  className="size-0.5 rounded-full bg-slate-300"
                />
                <span>引用 {question.assignmentReferenceCount} 次</span>
              </div>
            </div>
          </ClickableCard>
        );
      })}
    </div>
  );
}
