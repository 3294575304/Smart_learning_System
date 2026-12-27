"use client";
import type { QuestionType } from "@prisma/client";
import { useEffect, useState } from "react";
import type { WrongQuestionListQuery } from "@/services/wrong-questions/schemas";
import {
  retainReviewOrigin,
  wrongQuestionFilterUrl,
} from "@/services/wrong-questions/filter-url";
import { FavoriteButton } from "@/components/question-favorites/favorite-button";
import { BookOpenCheck, MoreHorizontal } from "lucide-react";
import Link from "next/link";

import { EmptyState } from "@/components/dashboard/empty-state";
import { MasteryToggleButton } from "@/components/wrong-questions/mastery-toggle-button";
import { QUESTION_TYPE_LABELS } from "@/services/questions/constants";
import type { WrongQuestionListItem } from "@/services/wrong-questions/types";

const QUESTION_TYPE_DOT_CLASS: Record<QuestionType, string> = {
  SINGLE_CHOICE: "bg-sky-600",
  MULTIPLE_CHOICE: "bg-blue-600",
  TRUE_FALSE: "bg-emerald-500",
  FILL_BLANK: "bg-amber-500",
  SHORT_ANSWER: "bg-slate-500",
  PYTHON_PROGRAMMING: "bg-slate-900",
};

function sourceHref(item: WrongQuestionListItem): string {
  return item.sourceType === "ASSIGNMENT"
    ? `/student/submissions/${item.sourceRecordId}/result`
    : `/student/recommendations/${item.sourceRecordId}`;
}

export function WrongQuestionList({
  studentId = "",
  eligibleIds,
  total,
  query,
  items,
  hasFilters,
  returnTo,
}: {
  studentId?: string;
  eligibleIds?: string[];
  total?: number;
  query: WrongQuestionListQuery;
  items: WrongQuestionListItem[];
  hasFilters: boolean;
  returnTo?: string;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [batchMode, setBatchMode] = useState(false);
  const [sortMode, setSortMode] = useState<"recent" | "mostWrong" | "repeated">(
    "recent",
  );
  const scope =
    "review:" +
    studentId +
    ":" +
    JSON.stringify({ ...query, page: undefined, group: undefined });
  const [changed, setChanged] = useState<Record<string, boolean>>({});
  const [notice, setNotice] = useState("");
  function saveQueue(user: string, ids: string[]) {
    try {
      sessionStorage.setItem("review-queue:" + user, JSON.stringify(ids));
      return true;
    } catch {
      setNotice("无法保存队列，请每次选择不超过50题");
      return false;
    }
  }
  function save(key: string, value: unknown) {
    try {
      sessionStorage.setItem(scope + key, JSON.stringify(value));
      return true;
    } catch {
      setNotice("浏览器存储不可用，无法跨页保留选择");
      return false;
    }
  }
  function choose(ids: string[]) {
    setSelected(ids);
    save(":selection", ids);
  }
  useEffect(() => {
    try {
      const ids: unknown = JSON.parse(
        sessionStorage.getItem(scope + ":selection") ?? "null",
      );
      if (Array.isArray(ids))
        setSelected(ids.filter((id) => eligibleIds?.includes(id)));
    } catch {
      setNotice("无法恢复上次选择，请重新选择");
    }
  }, [scope, eligibleIds, studentId]);
  useEffect(() => {
    setChanged({});
  }, [items]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 5000);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    const delta = items.reduce(
      (n, item) =>
        n +
        Number(changed[item.id] ?? item.isMastered) -
        Number(item.isMastered),
      0,
    );
    window.dispatchEvent(
      new CustomEvent("study-mastery-delta", { detail: delta }),
    );
  }, [items, changed]);
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (!id.startsWith("wrong-")) return;
    const frame = requestAnimationFrame(() =>
      document.getElementById(id)?.scrollIntoView({ block: "center" }),
    );
    return () => cancelAnimationFrame(frame);
  }, [items]);
  if (items.length === 0) {
    return (
      <EmptyState
        action={
          hasFilters ? (
            <Link
              className="text-sm font-medium underline"
              href={retainReviewOrigin("/student/wrong-questions", returnTo)}
            >
              清除筛选
            </Link>
          ) : (
            <Link
              className="text-sm font-medium underline"
              href="/student/assignments"
            >
              查看我的作业
            </Link>
          )
        }
        description={
          hasFilters
            ? "没有找到符合当前筛选条件的错题。"
            : "完成作业或推荐练习后，已经公开结果的错题会出现在这里。"
        }
        icon={BookOpenCheck}
        title={hasFilters ? "没有匹配的错题" : "错题本还是空的"}
      />
    );
  }

  const labels = {
    assignment: "课程作业",
    exam: "课程考试",
    practice: "自主练习",
    recommended: "推荐练习",
  };
  const baseRows = items.map((item) => ({
    ...item,
    isMastered: changed[item.id] ?? item.isMastered,
  }));
  const rows =
    sortMode === "mostWrong"
      ? [...baseRows].sort(
          (a, b) =>
            b.wrongCount - a.wrongCount ||
            new Date(b.lastWrongAt).getTime() -
              new Date(a.lastWrongAt).getTime(),
        )
      : sortMode === "repeated"
        ? baseRows
            .filter((item) => item.wrongCount >= 2)
            .sort((a, b) => b.wrongCount - a.wrongCount)
        : baseRows;
  const grouped = query.group === "source";
  const groups = new Map<string, typeof rows>();
  for (const item of rows) {
    const key = grouped
      ? JSON.stringify([item.course?.id, item.sourceCategory, item.sourceGroup])
      : "all";
    const group = groups.get(key) ?? [];
    group.push(item);
    groups.set(key, group);
  }
  const repeatedCount = baseRows.filter((item) => item.wrongCount >= 2).length;
  function filter(name: "group" | "knowledgePointId", value: string) {
    return retainReviewOrigin(
      wrongQuestionFilterUrl(query, name, value, query.keyword ?? ""),
      returnTo,
    );
  }
  function href(id: string, queue?: string[]) {
    const params = new URLSearchParams({
      returnTo:
        (returnTo || "/student/wrong-questions?view=list") +
        (items.some((item) => item.id === id) ? "#wrong-" + id : ""),
    });
    if (queue) {
      params.set("mode", "retry");
      params.set("queue", queue.join(","));
    }
    return "/student/wrong-questions/" + id + "?" + params;
  }
  const eligible = rows
    .filter((item) => item.type !== "PYTHON_PROGRAMMING")
    .map((item) => item.id);

  function begin(event: React.MouseEvent<HTMLAnchorElement>, ids: string[]) {
    if (event.ctrlKey || event.metaKey || event.shiftKey) return;
    const url = new URL(event.currentTarget.href);
    const run = Date.now().toString(36);
    url.searchParams.set("run", run);
    if (ids.length > 50) {
      if (!saveQueue(studentId + ":" + run, ids)) {
        event.preventDefault();
        return;
      }
      url.searchParams.set("batch", "1");
    }
    event.preventDefault();
    window.location.assign(url.href);
  }
  const all = eligibleIds ?? eligible;
  const pageSelected =
    eligible.length > 0 && eligible.every((id) => selected.includes(id));

  return (
    <div className="space-y-3">
      {/* 轻量透明工具行：总数 + 高价值排序胶囊 + 批量巩固开关（默认隐藏勾选框） */}
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-3 px-0.5 text-xs text-slate-500">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="tabular-nums">
            共{" "}
            <strong className="font-semibold text-slate-900">
              {sortMode === "repeated" ? rows.length : (total ?? items.length)}
            </strong>{" "}
            道错题
          </span>
          <div
            aria-label="错题排序方式"
            className="inline-flex flex-wrap items-center gap-1.5"
            role="group"
          >
            {(
              [
                ["recent", "最近出错"],
                ["mostWrong", "错误最多"],
                ["repeated", `反复出错 (${repeatedCount})`],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                aria-pressed={sortMode === mode}
                className={`rounded-full border px-2.5 py-1 text-[11.5px] font-semibold transition ${
                  sortMode === mode
                    ? "border-sky-200 bg-sky-50 text-sky-800"
                    : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900"
                }`}
                onClick={() => setSortMode(mode)}
                type="button"
              >
                {label}
              </button>
            ))}
          </div>
          {(total ?? items.length) > all.length ? (
            <span className="text-slate-400">
              · 含 {(total ?? items.length) - all.length}{" "}
              道编程题（需回原作业判题）
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            aria-label="错题浏览方式"
            className="inline-flex rounded-[10px] border border-slate-200 bg-slate-100/80 p-0.5 text-xs"
            role="group"
          >
            <Link
              aria-current={!grouped ? "page" : undefined}
              className={`inline-flex h-8 items-center rounded-lg px-2.5 font-semibold transition ${
                !grouped
                  ? "bg-white text-sky-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
              href={filter("group", "question")}
            >
              逐题浏览
            </Link>
            <Link
              aria-current={grouped ? "page" : undefined}
              className={`inline-flex h-8 items-center rounded-lg px-2.5 font-semibold transition ${
                grouped
                  ? "bg-white text-sky-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
              href={filter("group", "source")}
            >
              按所属任务分组
            </Link>
          </div>

          <button
            className={`inline-flex h-9 items-center rounded-[10px] border px-3.5 text-xs font-semibold transition ${
              batchMode
                ? "border-sky-700 bg-sky-700 text-white"
                : "border-sky-200 bg-sky-50/75 text-sky-800 hover:border-sky-300 hover:bg-sky-100/70"
            }`}
            disabled={!all.length}
            onClick={() => {
              if (batchMode) {
                setBatchMode(false);
                choose([]);
              } else {
                setBatchMode(true);
              }
            }}
            type="button"
          >
            {batchMode ? "退出批量" : "批量巩固"}
          </button>
        </div>
      </div>

      {/* 顶部引导式批量巩固操作条 */}
      {batchMode ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-200 bg-sky-50/90 px-4 py-3 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-semibold text-sky-900">
              批量巩固模式：勾选下方需要一起重练的错题
            </span>
            {eligible.length > 0 ? (
              <label className="inline-flex cursor-pointer items-center gap-1.5 font-semibold text-slate-700 select-none">
                <input
                  aria-label="全选本页可巩固题目"
                  checked={pageSelected}
                  className="size-3.5 cursor-pointer rounded accent-sky-700"
                  onChange={() =>
                    choose(
                      pageSelected
                        ? selected.filter((id) => !eligible.includes(id))
                        : [...new Set([...selected, ...eligible])],
                    )
                  }
                  type="checkbox"
                />
                <span>全选本页</span>
              </label>
            ) : null}
            {all.length > selected.length ? (
              <button
                className="font-semibold text-sky-700 underline-offset-2 hover:underline"
                onClick={() => choose(all)}
                type="button"
              >
                全选可练（{all.length} 题）
              </button>
            ) : null}
            <span className="text-slate-600 tabular-nums">
              已选 <strong className="text-sky-800">{selected.length}</strong> 题
            </span>
          </div>
          <div className="flex items-center gap-2">
            {selected.length > 0 ? (
              <Link
                className="inline-flex h-8 items-center rounded-lg bg-sky-700 px-3.5 text-xs font-semibold text-white transition hover:bg-sky-800"
                href={href(selected[0], selected.slice(0, 50))}
                onClick={(event) => begin(event, selected)}
              >
                开始巩固（{selected.length} 题）→
              </Link>
            ) : (
              <span className="inline-flex h-8 items-center rounded-lg bg-slate-200/80 px-3.5 text-xs font-semibold text-slate-500">
                请先勾选题目
              </span>
            )}
            <button
              className="inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
              onClick={() => {
                setBatchMode(false);
                choose([]);
              }}
              type="button"
            >
              取消
            </button>
          </div>
        </div>
      ) : null}

      {notice && (
        <div
          role="status"
          className="fixed bottom-16 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-slate-900 px-4 py-2 text-sm text-white shadow-lg"
        >
          {notice}
        </div>
      )}

      {rows.length === 0 && sortMode === "repeated" ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-white px-6 py-10 text-center">
          <p className="text-sm font-semibold text-slate-800">
            本页暂无反复出错（≥2 次）的题目
          </p>
          <button
            className="mt-3 inline-flex h-9 items-center rounded-[10px] border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:border-sky-300 hover:text-sky-700"
            onClick={() => setSortMode("recent")}
            type="button"
          >
            查看全部本页错题
          </button>
        </div>
      ) : null}

      {/* 统一四层卡片规范：与「自主练习」保持完全一致的视觉与按钮位置 */}
      <div className="flex flex-col gap-3">
        {grouped && groups.size > 1 ? (
          <div className="flex flex-wrap items-center justify-end gap-2 text-xs">
            {[true, false].map((value) => (
              <button
                key={String(value)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-600 transition hover:border-sky-300 hover:text-sky-700"
                type="button"
                onClick={() =>
                  setOpen(
                    Object.fromEntries(
                      [...groups.keys()].map((k) => [k, value]),
                    ),
                  )
                }
              >
                {value ? "展开全部" : "收起全部"}
              </button>
            ))}
          </div>
        ) : null}
        {[...groups].map(([key, list], index) => {
          const expanded = !grouped || (open[key] ?? index === 0);
          const first = list[0];
          const ids = list
            .filter((row) => row.type !== "PYTHON_PROGRAMMING")
            .map((row) => row.id);
          return (
            <section key={key} className="flex flex-col gap-3">
              {grouped && (
                <header className="flex flex-wrap items-center gap-3 rounded-xl bg-slate-50 p-3">
                  <button
                    className="min-w-0 flex-1 text-left text-sm font-semibold"
                    type="button"
                    aria-expanded={expanded}
                    onClick={() => setOpen({ ...open, [key]: !expanded })}
                  >
                    {expanded ? "▾ " : "▸ "}
                    {first.sourceLabel} · {list.length}题
                  </button>
                  {ids.length > 0 && (
                    <Link
                      className="study-btn"
                      href={href(ids[0], ids.slice(0, 50))}
                      onClick={(e) => begin(e, ids)}
                    >
                      巩固本组（{ids.length}）
                    </Link>
                  )}
                </header>
              )}
              {expanded &&
                list.map((item) => {
                  const code = item.type === "PYTHON_PROGRAMMING";
                  const points = item.knowledgePoints;
                  const isSelected = selected.includes(item.id);
                  const shortDate = new Date(
                    item.lastWrongAt,
                  ).toLocaleDateString("zh-CN", {
                    month: "short",
                    day: "numeric",
                    timeZone: "Asia/Shanghai",
                  });
                  return (
                    <article
                      id={"wrong-" + item.id}
                      key={item.id}
                      className={`group relative flex flex-col gap-2.5 rounded-[14px] border bg-white px-5 py-4 transition-colors duration-150 focus-within:z-30 hover:z-20 hover:border-sky-300 has-[details[open]]:z-40 ${
                        isSelected
                          ? "border-sky-500 bg-sky-50/25"
                          : "border-slate-200/90"
                      }`}
                    >
                      {/* 第 1 层：顶部 3 常驻标签（课程/题型/状态） + 右上角 收藏 & 更多 [⋯] */}
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                          {batchMode ? (
                            <input
                              aria-label={"选择" + item.title}
                              checked={isSelected}
                              className="mr-1 size-4 shrink-0 cursor-pointer rounded accent-sky-700 disabled:cursor-not-allowed disabled:opacity-40"
                              disabled={code}
                              onChange={(e) =>
                                choose(
                                  e.target.checked
                                    ? [...selected, item.id]
                                    : selected.filter((id) => id !== item.id),
                                )
                              }
                              type="checkbox"
                            />
                          ) : null}
                          <span className="inline-flex shrink-0 items-center rounded-md bg-sky-50 px-2.5 py-0.5 text-[11.5px] font-semibold text-sky-800">
                            {item.course?.name}
                          </span>
                          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-slate-100 px-2.5 py-0.5 text-[11.5px] font-semibold text-slate-700">
                            <span
                              aria-hidden="true"
                              className={`size-1.5 shrink-0 rounded-full ${QUESTION_TYPE_DOT_CLASS[item.type]}`}
                            />
                            {QUESTION_TYPE_LABELS[item.type]}
                          </span>
                          <span
                            className={`inline-flex shrink-0 items-center rounded-md px-2.5 py-0.5 text-[11.5px] font-semibold ${
                              item.isMastered
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-amber-50 text-amber-700"
                            }`}
                          >
                            {item.isMastered ? "✓ 已掌握" : "待巩固"}
                          </span>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          <FavoriteButton
                            compact
                            questionId={item.questionId}
                            source={{ kind: "WRONG_QUESTION", id: item.id }}
                          />
                          <details className="relative">
                            <summary
                              aria-label="更多操作"
                              className="flex size-8 cursor-pointer list-none items-center justify-center rounded-lg border border-transparent text-slate-500 transition hover:border-slate-200 hover:bg-slate-50 hover:text-slate-800 [&::-webkit-details-marker]:hidden"
                            >
                              <MoreHorizontal
                                aria-hidden="true"
                                className="size-4"
                              />
                            </summary>
                            <div className="absolute top-9 right-0 z-40 w-44 space-y-1 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg">
                              <div className="px-1 py-0.5">
                                <MasteryToggleButton
                                  compact
                                  initialIsMastered={item.isMastered}
                                  wrongQuestionId={item.id}
                                  onMastery={(value) => {
                                    setChanged((prev) => ({
                                      ...prev,
                                      [item.id]: value,
                                    }));
                                    setNotice(
                                      value
                                        ? "已标记掌握，可在「⋯」中撤销"
                                        : "已取消掌握标记",
                                    );
                                  }}
                                />
                              </div>
                              <Link
                                className="block rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 hover:text-sky-700"
                                href={sourceHref(item)}
                              >
                                查看原始作答（{labels[item.sourceCategory]}）
                              </Link>
                            </div>
                          </details>
                        </div>
                      </div>

                      {/* 第 2 层：题目标题 + 两行题干摘要 */}
                      <div className="space-y-1">
                        <Link
                          className="block text-[15.5px] leading-snug font-bold tracking-[-0.01em] text-slate-900 transition-colors hover:text-sky-700"
                          href={href(item.id)}
                        >
                          {item.title}
                        </Link>
                        <p className="line-clamp-2 text-[13px] leading-relaxed text-slate-600">
                          {code ? "编程任务 · " + item.summary : item.summary}
                        </p>
                      </div>

                      {/* 第 3 层：底部左侧精简元信息 + 右侧最多 2 个 36px 规范按钮 */}
                      <div className="mt-0.5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                          {points.slice(0, 2).map((point) => (
                            <Link
                              className="inline-flex items-center rounded-md border border-slate-200/80 bg-slate-50 px-2 py-0.5 text-[11.5px] font-medium text-slate-600 transition hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700"
                              key={point.id}
                              href={filter("knowledgePointId", point.id)}
                            >
                              {point.name}
                            </Link>
                          ))}
                          {points.length > 2 && (
                            <Link
                              className="text-[11.5px] text-slate-400 hover:text-sky-700"
                              href={href(item.id)}
                            >
                              +{points.length - 2}
                            </Link>
                          )}
                          <span className="tabular-nums">
                            {item.isMastered
                              ? `曾错 ${item.wrongCount} 次`
                              : `错误 ${item.wrongCount} 次`}
                          </span>
                          <span>· {shortDate}</span>
                          {!grouped && (
                            <span className="max-w-56 truncate">
                              · {item.sourceLabel}
                            </span>
                          )}
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          <Link
                            className="inline-flex h-9 min-w-[92px] items-center justify-center rounded-[10px] border border-slate-200 bg-white px-3.5 text-[13.5px] font-semibold text-slate-700 transition hover:border-sky-300 hover:bg-sky-50/60 hover:text-sky-700"
                            href={href(item.id)}
                          >
                            查看详情
                          </Link>
                          <Link
                            className="bg-brand hover:bg-brand-strong inline-flex h-9 min-w-[92px] items-center justify-center rounded-[10px] px-3.5 text-[13.5px] font-semibold text-white transition"
                            href={
                              code ? sourceHref(item) : href(item.id, [item.id])
                            }
                          >
                            {code
                              ? "查看原作答"
                              : item.isMastered
                                ? "再次练习"
                                : "重新练习"}
                          </Link>
                        </div>
                      </div>
                    </article>
                  );
                })}
            </section>
          );
        })}
      </div>
    </div>
  );
}
