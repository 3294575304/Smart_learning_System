"use client";
import Link from "next/link";
import { practiceListQuery } from "@/services/practice-sets/navigation";
import { useEffect, useRef, useState } from "react";
import { requestApi } from "@/components/courses/request-api";
import type {
  PracticeSetList,
  practiceSetQuerySchema,
} from "@/services/practice-sets/types";
import type { z } from "zod";
import { PracticeManagementActions } from "./practice-management-actions";
import type { PracticeManagementAction } from "@/services/practice-sets/management-schemas";
import { summarizePracticeScores } from "@/services/recommendations/scoring";
type Query = z.output<typeof practiceSetQuerySchema>;
export function PracticeSetCenter({
  initialResult,
  initialQuery,
}: {
  initialResult: PracticeSetList;
  initialQuery?: Query;
}) {
  const [result, setResult] = useState(initialResult),
    [query, setQuery] = useState<Query>(
      initialQuery ?? { page: 1, section: initialResult.section ?? "ACTIVE" },
    ),
    [keyword, setKeyword] = useState(initialQuery?.keyword ?? ""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [selected, setSelected] = useState<string[]>([]),
    [notice, setNotice] = useState("");
  const sequence = useRef(0),
    controller = useRef<AbortController | null>(null),
    requested = useRef(query);
  const noticeTimeout = useRef<number | undefined>(undefined);
  useEffect(
    () => () => {
      sequence.current++;
      controller.current?.abort();
      window.clearTimeout(noticeTimeout.current);
    },
    [],
  );
  useEffect(() => {
    const restore = () => {
      const parsed = practiceListQuery(window.location.search);
      if (parsed.success) {
        setKeyword(parsed.data.keyword ?? "");
        void load(parsed.data, false);
      }
    };
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
    // load owns the request sequence; history restoration reads only the URL.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  async function load(next: Query = query, push = true) {
    const version = ++sequence.current;
    requested.current = next;
    controller.current?.abort();
    controller.current = new AbortController();
    setBusy(true);
    setError("");
    setSelected([]);
    const params = new URLSearchParams({
      page: String(next.page),
      section: next.section ?? "ACTIVE",
    });
    for (const key of ["courseId", "status", "keyword"] as const)
      if (next[key]) params.set(key, next[key]);
    const response = await requestApi<PracticeSetList>(
      `/api/student/practice-sets?${params}`,
      { method: "GET", signal: controller.current.signal },
    );
    if (version !== sequence.current) return;
    setBusy(false);
    if (!response.success) {
      setError(response.error);
      return;
    }
    const current = {
      ...next,
      page: response.data.page ?? next.page,
      section: response.data.section ?? next.section,
    };
    setQuery(current);
    setResult(response.data);
    const url = new URL(window.location.href);
    for (const key of ["page", "section", "courseId", "status", "keyword"]) {
      url.searchParams.delete(key);
      const value = current[key as keyof Query];
      if (value !== undefined && value !== "")
        url.searchParams.set(key, String(value));
    }
    const historyMethod =
      push && url.href !== window.location.href ? "pushState" : "replaceState";
    window.history[historyMethod](window.history.state, "", url);
  }
  function changed(action?: PracticeManagementAction) {
    window.clearTimeout(noticeTimeout.current);
    setNotice(action === "PURGE" ? "练习已永久删除。" : "练习记录已更新。");
    if (action === "PURGE") {
      noticeTimeout.current = window.setTimeout(() => setNotice(""), 3000);
    }
    void load(query, false);
  }
  const returnParams = new URLSearchParams({ view: "recommended" });
  for (const [key, value] of Object.entries(query))
    if (value !== undefined) returnParams.set(key, String(value));
  const returnTo = `/student/recommendations?${returnParams}`;
  const detailHref = (id: string) =>
    `/student/recommendations/${id}/practice?returnTo=${encodeURIComponent(returnTo)}`;
  const section = query.section ?? result.section ?? "ACTIVE";
  const selectedItems = result.items
    .filter((item) => selected.includes(item.id))
    .map((item) => ({
      id: item.id,
      expectedRevision: item.management?.revision ?? 0,
    }));
  return (
    <section
      className="st-practice-library"
      aria-label="我的练习组"
      aria-busy={busy}
    >
      <div className="st-practice-library-head">
        <p className="st-practice-scope">
          当前范围：
          {query.courseId === "GENERAL"
            ? "通用历史练习"
            : (result.courses.find((course) => course.id === query.courseId)
                ?.name ?? "全部课程")}
          {query.keyword ? ` · 搜索“${query.keyword}”` : ""}
        </p>
        <nav className="st-practice-status-tabs" aria-label="练习分区">
          {(
            [
              ["ACTIVE", "进行中"],
              ["HISTORY", "历史记录"],
              ["TRASH", "回收站"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              disabled={busy}
              aria-pressed={section === value}
              onClick={() =>
                void load({
                  ...query,
                  section: value,
                  status: undefined,
                  page: 1,
                })
              }
              className={`rounded-lg border px-4 py-2 text-sm transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 ${value === "TRASH" ? "ml-2" : ""} ${section === value ? "border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-800"}`}
            >
              {label}
              {result.counts ? ` ${result.counts[value]}` : ""}
            </button>
          ))}
        </nav>
        <form
          className="st-study-filter st-practice-filter"
          onSubmit={(event) => {
            event.preventDefault();
            void load({
              ...query,
              keyword: keyword.trim() || undefined,
              page: 1,
            });
          }}
        >
          <label className="w-full text-sm sm:w-52">
            课程
            <select
              disabled={busy}
              value={query.courseId ?? ""}
              onChange={(event) =>
                void load({
                  ...query,
                  courseId: event.target.value || undefined,
                  page: 1,
                })
              }
              className="mt-1 w-full min-w-0 rounded-lg border p-2"
            >
              <option value="">全部课程</option>
              {initialResult.courses.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.name}
                </option>
              ))}
              <option value="GENERAL">通用历史练习</option>
            </select>
          </label>
          <label className="w-full min-w-0 text-sm sm:w-72">
            搜索
            <input
              className="mt-1 w-full min-w-0 rounded-lg border p-2"
              placeholder="练习名称、课程或题目"
              maxLength={100}
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              disabled={busy}
            />
          </label>
          <button
            disabled={busy}
            className="rounded-lg border px-3 py-2 text-sm"
          >
            搜索
          </button>
          {section !== "ACTIVE" ? (
            <label className="text-sm">
              状态
              <select
                className="mt-1 w-full min-w-0 rounded-lg border p-2"
                disabled={busy}
                value={query.status ?? ""}
                onChange={(event) =>
                  void load({
                    ...query,
                    status: (event.target.value ||
                      undefined) as Query["status"],
                    page: 1,
                  })
                }
              >
                <option value="">全部状态</option>
                <option value="COMPLETED">已完成</option>
                <option value="EXPIRED">已结束</option>
              </select>
            </label>
          ) : null}
        </form>
      </div>
      {section === "TRASH" ? (
        <p className="text-sm text-slate-600">
          可以恢复记录或永久删除。恢复后的练习可在历史记录中回看。
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="text-sm text-emerald-700">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-red-700">
          {error}{" "}
          <button
            type="button"
            className="underline"
            onClick={() => void load(requested.current)}
          >
            重试
          </button>
        </p>
      ) : null}
      {busy ? (
        <p role="status" className="text-sm text-slate-500">
          正在加载练习组…
        </p>
      ) : null}
      <div className="st-practice-batch">
        <label className="text-sm">
          <input
            type="checkbox"
            disabled={busy || !result.items.length}
            checked={
              Boolean(result.items.length) &&
              selected.length === result.items.length
            }
            onChange={(event) =>
              setSelected(
                event.target.checked ? result.items.map((item) => item.id) : [],
              )
            }
          />{" "}
          选择本页 · 共 {result.total} 组
        </label>
        <div
          className="flex flex-wrap items-center gap-2"
          hidden={!selectedItems.length}
        >
          <PracticeManagementActions
            id="batch"
            title="所选练习"
            active={false}
            onChange={changed}
            batch={{
              action: section === "TRASH" ? "RESTORE" : "TRASH",
              items: selectedItems,
            }}
          />
          {section === "TRASH" && (
            <PracticeManagementActions
              id="batch-purge"
              title="所选练习"
              active={false}
              onChange={changed}
              batch={{ action: "PURGE", items: selectedItems }}
            />
          )}
        </div>
      </div>
      {!result.items.length && !busy ? (
        <p className="rounded-xl border bg-white p-8 text-center text-sm text-slate-500">
          {section === "TRASH"
            ? "回收站为空。"
            : "暂无符合条件的练习，可调整筛选或前往生成练习。"}
        </p>
      ) : null}
      <div inert={busy} className="st-practice-list">
        {result.items.map((item) => {
          const score = summarizePracticeScores(item.questions);
          return (
            <article key={item.id} className="st-practice-row">
              <input
                type="checkbox"
                aria-label={`选择${item.title}`}
                disabled={busy}
                checked={selected.includes(item.id)}
                onChange={(event) =>
                  setSelected((previous) =>
                    event.target.checked
                      ? [...previous, item.id]
                      : previous.filter((id) => id !== item.id),
                  )
                }
              />
              <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
                <p className="text-xs text-slate-500">
                  {item.courseName} ·{" "}
                  {new Date(item.generatedAt).toLocaleString("zh-CN")}
                </p>
                <h2 className="mt-1 font-semibold [overflow-wrap:anywhere] break-words">
                  {item.title} · {item.total} 道题
                </h2>
                <p className="mt-1 line-clamp-2 text-xs text-slate-500">
                  {item.knowledgePoints.join(" · ") || "按近期学习情况推荐"}
                </p>
              </div>
              <div className="st-practice-progress text-sm text-slate-600">
                <p>
                  {item.management?.trashedAt
                    ? "已移入回收站"
                    : item.status === "COMPLETED"
                      ? "已完成"
                      : item.status === "ACTIVE"
                        ? "进行中"
                        : "已结束"}{" "}
                  · 已完成 {item.completed}/{item.total}
                </p>
                <p className="mt-1 text-xs">
                  {score.complete
                    ? `${score.percentage} 分`
                    : score.gradedCount
                      ? `已评 ${score.gradedScore} 分 · 待判 ${score.pendingCount}`
                      : "暂无成绩"}
                </p>
              </div>
              <Link
                className="st-btn-cta rounded-lg bg-sky-700 px-4 py-2 text-sm text-white"
                href={detailHref(item.entryId)}
              >
                {item.status === "ACTIVE"
                  ? item.completed
                    ? "继续练习"
                    : "开始练习"
                  : "查看记录"}
              </Link>
              <div className="st-practice-management">
                <PracticeManagementActions
                  id={item.id}
                  title={item.title}
                  management={item.management}
                  primaryRestore={Boolean(item.management?.trashedAt)}
                  active={item.status === "ACTIVE"}
                  onChange={changed}
                />
              </div>
              <details className="st-practice-questions text-xs text-slate-500">
                <summary className="cursor-pointer">查看本组题目</summary>
                <ol className="mt-2 space-y-2">
                  {item.questions.map((question, index) => (
                    <li key={question.id} className="flex gap-2">
                      <span>{index + 1}.</span>
                      <Link
                        className="min-w-0 flex-1 break-words hover:text-sky-700"
                        href={detailHref(question.id)}
                      >
                        {question.title}
                      </Link>
                      <span>
                        {question.status === "COMPLETED"
                          ? "已完成"
                          : question.readOnly
                            ? "只读"
                            : "待完成"}
                      </span>
                    </li>
                  ))}
                </ol>
              </details>
            </article>
          );
        })}
      </div>
      <nav className="st-study-pagination" aria-label="练习组分页">
        <button
          type="button"
          className="rounded-lg border bg-white px-3 py-2 disabled:opacity-40"
          disabled={busy || query.page <= 1}
          onClick={() => void load({ ...query, page: query.page - 1 })}
        >
          上一页
        </button>
        <span>第 {query.page} 页</span>
        <button
          type="button"
          className="rounded-lg border bg-white px-3 py-2 disabled:opacity-40"
          disabled={busy || !result.nextPage}
          onClick={() =>
            void load({ ...query, page: result.nextPage ?? query.page })
          }
        >
          下一页
        </button>
      </nav>
    </section>
  );
}
