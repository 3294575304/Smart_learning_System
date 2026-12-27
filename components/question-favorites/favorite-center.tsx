"use client";
import { SlidersHorizontal, X } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { requestApi } from "@/components/courses/request-api";
import { SystemSelect } from "@/components/ui/system-select";
import { QuestionType } from "@prisma/client";
import { questionTypeLabel } from "@/components/recommendations/recommendation-presenters";
import type {
  FavoriteList,
  FavoriteView,
} from "@/services/question-favorites/schemas";
import {
  announceFavoriteChange,
  FavoriteRemovalDialog,
} from "./favorite-button";
import { FavoritePracticeButton } from "./favorite-practice-button";
import { completePlaceholderExampleOnTab } from "@/components/ui/complete-placeholder-example";
function FavoriteRow({
  item,
  onChange,
  returnTo,
}: {
  item: FavoriteView;
  onChange: () => void;
  returnTo: string;
}) {
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [note, setNote] = useState(item.note);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    setBusy(true);
    setError("");
    const response = await requestApi<unknown>(
      `/api/student/question-favorites/${encodeURIComponent(item.questionId)}`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ note, expectedRevision: item.revision }),
      },
    );
    setBusy(false);
    if (!response.success) {
      setError(response.error);
      return;
    }
    setEditing(false);
    announceFavoriteChange(item.questionId, true);
    onChange();
  }
  async function remove() {
    if (busy) return;
    setBusy(true);
    const response = await requestApi<unknown>(
      `/api/student/question-favorites/${encodeURIComponent(item.questionId)}`,
      { method: "DELETE" },
    );
    setConfirming(false);
    setBusy(false);
    if (!response.success) {
      setError(response.error);
      return;
    }
    announceFavoriteChange(item.questionId, false);
    onChange();
  }
  return (
    <article className="st-favorite-row space-y-2 px-4 py-4 transition-colors hover:bg-slate-50/60 sm:px-5">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
          <p className="text-xs text-slate-500">
            {item.courseName} · {questionTypeLabel(item.type)}
          </p>
          <Link
            className="mt-1 block text-sm font-medium break-words hover:text-sky-700 sm:text-base"
            href={`/student/question-favorites/${item.questionId}?returnTo=${encodeURIComponent(returnTo)}`}
          >
            {item.title}
          </Link>
          <p className="mt-1 text-xs text-slate-500">
            {item.knowledgePoints.map((point) => point.name).join(" · ") ||
              "暂未关联知识点"}{" "}
            · 收藏于 {new Date(item.createdAt).toLocaleDateString("zh-CN")}
          </p>
          {item.wrongQuestion && (
            <Link
              className="mt-2 inline-flex rounded-full bg-amber-50 px-2 py-1 text-xs text-amber-800 hover:bg-amber-100"
              href={`/student/wrong-questions/${item.wrongQuestion.id}`}
            >
              错题 · {item.wrongQuestion.isMastered ? "已掌握" : "待巩固"} →
            </Link>
          )}
          {!item.available && (
            <p className="mt-2 text-xs text-amber-700">
              暂不可练习：{item.unavailableReason}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <FavoritePracticeButton
            questionId={item.questionId}
            disabled={!item.available || busy}
          />
          <button
            disabled={busy}
            type="button"
            className="rounded-lg border px-3 py-2 text-xs text-slate-600"
            onClick={() => {
              setEditing(!editing);
              setNote(item.note);
              setError("");
            }}
          >
            {editing ? "取消编辑" : "备注"}
          </button>
          <button
            disabled={busy}
            type="button"
            className="text-xs text-slate-500"
            onClick={() => (item.note ? setConfirming(true) : void remove())}
          >
            取消收藏
          </button>
        </div>
      </div>
      {confirming && (
        <FavoriteRemovalDialog
          busy={busy}
          onCancel={() => setConfirming(false)}
          onConfirm={() => void remove()}
        />
      )}
      {!editing && item.note && (
        <p className="rounded-lg bg-amber-50/70 px-3 py-2 text-xs leading-6 whitespace-pre-wrap text-slate-600">
          我的备注：{item.note}
        </p>
      )}
      {editing && (
        <div className="space-y-2">
          <textarea
            aria-label={`题目“${item.title}”的个人备注`}
            maxLength={1000}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            onKeyDown={(event) =>
              completePlaceholderExampleOnTab(event, setNote)
            }
            disabled={busy}
            className="min-h-24 w-full rounded-lg border p-3 text-sm"
            placeholder="例如：列表切片边界容易混淆，下次再练一次。（Tab 补全）"
          />
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-400">
              {note.length}/1000 · 仅自己可见
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={() => void save()}
              className="rounded-lg bg-sky-700 px-3 py-2 text-xs text-white"
            >
              {busy ? "保存中…" : "保存备注"}
            </button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="text-xs text-red-700">
          {error}
        </p>
      )}
    </article>
  );
}
export function FavoriteCenter({ enabled }: { enabled: boolean }) {
  const params = useSearchParams();
  const initialUrl = useRef(true);
  const [page, setPage] = useState(() =>
    Math.max(1, Number(params.get("page")) || 1),
  );
  const [chapter, setChapter] = useState(params.get("chapterId") ?? "");
  const [result, setResult] = useState<FavoriteList | null>(null);
  const [course, setCourse] = useState(params.get("courseId") ?? "");
  const [point, setPoint] = useState(params.get("knowledgePointId") ?? "");
  const [type, setType] = useState(params.get("type") ?? "");
  const [search, setSearch] = useState(params.get("keyword") ?? "");
  const [querySearch, setQuerySearch] = useState(params.get("keyword") ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [moreOpen, setMoreOpen] = useState(() => Boolean(chapter || point));
  useEffect(() => {
    const restore = () => window.location.reload();
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const controller = new AbortController();
    setBusy(true);
    setError("");
    const query = new URLSearchParams({ page: String(page) });
    if (course) query.set("courseId", course);
    if (chapter) query.set("chapterId", chapter);
    if (point) query.set("knowledgePointId", point);
    if (type) query.set("type", type);
    if (querySearch) query.set("search", querySearch);
    void requestApi<FavoriteList>(`/api/student/question-favorites?${query}`, {
      method: "GET",
      signal: controller.signal,
    }).then((response) => {
      if (!alive) return;
      setBusy(false);
      if (response.success) {
        if (!response.data.items.length && page > 1) {
          setPage(page - 1);
          return;
        }
        setResult(response.data);
      } else setError(response.error);
    });
    return () => {
      alive = false;
      controller.abort();
    };
  }, [enabled, course, chapter, point, type, querySearch, revision, page]);
  useEffect(() => {
    if (!enabled) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("view") !== "favorites") return;
    const filters = {
      courseId: course,
      chapterId: chapter,
      knowledgePointId: point,
      type,
      keyword: querySearch,
    };
    for (const [name, value] of Object.entries(filters)) {
      if (value) url.searchParams.set(name, value);
      else url.searchParams.delete(name);
    }
    url.searchParams.set("view", "favorites");
    url.searchParams.set("page", String(page));
    if (url.href !== window.location.href) {
      const method = initialUrl.current ? "replaceState" : "pushState";
      window.history[method](null, "", url);
    }
    initialUrl.current = false;
  }, [enabled, course, chapter, point, type, querySearch, page]);
  useEffect(() => {
    const update = () => setRevision((value) => value + 1);
    window.addEventListener("question-favorites-changed", update);
    return () =>
      window.removeEventListener("question-favorites-changed", update);
  }, []);
  return (
    <section className="space-y-4" aria-label="我的收藏">
      <div className="st-favorite-filter st-study-filter space-y-3 rounded-2xl border border-slate-900/[0.08] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.035),0_10px_26px_-16px_rgba(15,23,42,0.12)]">
        {/* 第一行：1 个课程下拉 + 搜索框 + 白底搜索按钮 + 更多筛选 */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="w-full sm:w-52">
            <SystemSelect
              ariaLabel="收藏课程"
              disabled={busy}
              onChange={(next) => {
                setPage(1);
                setCourse(next);
                setChapter("");
                setPoint("");
              }}
              options={[
                { value: "", label: "全部课程" },
                ...(result?.courses ?? []).map((item) => ({
                  value: item.id,
                  label: item.name,
                })),
              ]}
              prefixLabel="课程"
              value={course}
            />
          </div>

          <form
            className="flex min-w-[200px] flex-1 items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              setPage(1);
              setQuerySearch(search.trim());
              setRevision((value) => value + 1);
            }}
          >
            <input
              aria-label="搜索收藏"
              value={search}
              maxLength={100}
              onChange={(e) => setSearch(e.target.value)}
              className="h-9 min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-900 shadow-xs outline-none placeholder:text-slate-400 focus:border-sky-400 focus:ring-2 focus:ring-sky-500/15"
              placeholder="搜索题目标题或个人备注..."
            />
            <button
              disabled={busy}
              type="submit"
              className="h-9 shrink-0 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 shadow-xs transition hover:border-sky-300 hover:bg-sky-50/60 hover:text-sky-700 disabled:opacity-60"
            >
              搜索
            </button>
          </form>

          <button
            aria-expanded={moreOpen}
            className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition ${
              moreOpen || Boolean(chapter || point)
                ? "border-sky-200 bg-sky-50 text-sky-700"
                : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900"
            }`}
            onClick={() => setMoreOpen((open) => !open)}
            type="button"
          >
            <SlidersHorizontal aria-hidden="true" className="size-3.5" />
            更多筛选
            {Number(Boolean(chapter)) + Number(Boolean(point)) > 0 ? (
              <span className="py-0.2 rounded-full bg-sky-600 px-1.5 text-[10px] font-bold text-white tabular-nums">
                {Number(Boolean(chapter)) + Number(Boolean(point))}
              </span>
            ) : null}
          </button>
        </div>

        {/* 第二行：题型直达分段胶囊（告别下拉框） */}
        <div
          aria-label="按题型筛选"
          className="flex flex-wrap items-center gap-1.5"
          role="group"
        >
          <span className="mr-1 text-[11.5px] font-medium text-slate-400">
            题型
          </span>
          {[
            { value: "", label: "全部" },
            ...Object.values(QuestionType).map((item) => ({
              value: item,
              label: questionTypeLabel(item),
            })),
          ].map((option) => {
            const active = type === option.value;
            return (
              <button
                aria-pressed={active}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                  active
                    ? "bg-sky-100 text-sky-800 shadow-[inset_0_0_0_1px_rgba(2,132,199,0.28)]"
                    : "bg-slate-100/80 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900"
                }`}
                disabled={busy}
                key={option.value || "all"}
                onClick={() => {
                  setPage(1);
                  setType(option.value);
                }}
                type="button"
              >
                {option.label}
              </button>
            );
          })}
        </div>

        {/* 可展开区：章节与知识点胶囊（无原生下拉） */}
        {moreOpen ? (
          <div
            className="space-y-2.5 rounded-xl border border-slate-100 bg-slate-50/70 p-3"
            style={{
              animation:
                "slStateSwap 190ms cubic-bezier(0.22, 1, 0.36, 1) both",
            }}
          >
            {!course ? (
              <p className="text-xs text-slate-500">
                请先在上方选择一门课程，即可按章节与知识点进一步筛选。
              </p>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="mr-1 text-[11.5px] font-medium text-slate-500">
                    章节
                  </span>
                  <button
                    aria-pressed={!chapter}
                    className={`rounded-full px-2.5 py-1 text-xs font-medium transition ${
                      !chapter
                        ? "bg-sky-600 text-white"
                        : "bg-white text-slate-600 ring-1 ring-slate-200 hover:text-slate-900"
                    }`}
                    disabled={busy}
                    onClick={() => {
                      setPage(1);
                      setChapter("");
                      setPoint("");
                    }}
                    type="button"
                  >
                    全部章节
                  </button>
                  {(result?.chapters ?? []).map((item) => {
                    const active = chapter === item.id;
                    return (
                      <button
                        aria-pressed={active}
                        className={`rounded-full px-2.5 py-1 text-xs font-medium transition ${
                          active
                            ? "bg-sky-600 text-white"
                            : "bg-white text-slate-600 ring-1 ring-slate-200 hover:text-slate-900"
                        }`}
                        disabled={busy}
                        key={item.id}
                        onClick={() => {
                          setPage(1);
                          setChapter(item.id);
                          setPoint("");
                        }}
                        type="button"
                      >
                        {item.name}
                      </button>
                    );
                  })}
                </div>

                {(result?.knowledgePoints ?? []).length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-200/70 pt-2.5">
                    <span className="mr-1 text-[11.5px] font-medium text-slate-500">
                      知识点
                    </span>
                    <button
                      aria-pressed={!point}
                      className={`rounded-full px-2.5 py-1 text-xs font-medium transition ${
                        !point
                          ? "bg-sky-600 text-white"
                          : "bg-white text-slate-600 ring-1 ring-slate-200 hover:text-slate-900"
                      }`}
                      disabled={busy}
                      onClick={() => {
                        setPage(1);
                        setPoint("");
                      }}
                      type="button"
                    >
                      全部知识点
                    </button>
                    {(result?.knowledgePoints ?? [])
                      .slice(0, 16)
                      .map((item) => {
                        const active = point === item.id;
                        return (
                          <button
                            aria-pressed={active}
                            className={`rounded-full px-2.5 py-1 text-xs font-medium transition ${
                              active
                                ? "bg-sky-600 text-white"
                                : "bg-white text-slate-600 ring-1 ring-slate-200 hover:text-slate-900"
                            }`}
                            disabled={busy}
                            key={item.id}
                            onClick={() => {
                              setPage(1);
                              setPoint(item.id);
                            }}
                            type="button"
                          >
                            {item.name}
                          </button>
                        );
                      })}
                  </div>
                ) : null}
              </>
            )}
          </div>
        ) : null}

        {/* 已选条件标签条 */}
        {course || chapter || point || type || querySearch ? (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2.5 text-xs">
            <span className="text-slate-400">已选条件：</span>
            {course ? (
              <button
                className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2.5 py-0.5 font-medium text-sky-700 hover:bg-sky-100"
                onClick={() => {
                  setPage(1);
                  setCourse("");
                  setChapter("");
                  setPoint("");
                }}
                type="button"
              >
                课程：
                {result?.courses.find((c) => c.id === course)?.name ?? "已选"}
                <X aria-hidden="true" className="size-3" />
              </button>
            ) : null}
            {type ? (
              <button
                className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2.5 py-0.5 font-medium text-sky-700 hover:bg-sky-100"
                onClick={() => {
                  setPage(1);
                  setType("");
                }}
                type="button"
              >
                题型：{questionTypeLabel(type as QuestionType)}
                <X aria-hidden="true" className="size-3" />
              </button>
            ) : null}
            {chapter ? (
              <button
                className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2.5 py-0.5 font-medium text-sky-700 hover:bg-sky-100"
                onClick={() => {
                  setPage(1);
                  setChapter("");
                  setPoint("");
                }}
                type="button"
              >
                章节：
                {result?.chapters?.find((c) => c.id === chapter)?.name ??
                  "已选"}
                <X aria-hidden="true" className="size-3" />
              </button>
            ) : null}
            {point ? (
              <button
                className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2.5 py-0.5 font-medium text-sky-700 hover:bg-sky-100"
                onClick={() => {
                  setPage(1);
                  setPoint("");
                }}
                type="button"
              >
                知识点：
                {result?.knowledgePoints.find((p) => p.id === point)?.name ??
                  "已选"}
                <X aria-hidden="true" className="size-3" />
              </button>
            ) : null}
            {querySearch ? (
              <button
                className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2.5 py-0.5 font-medium text-sky-700 hover:bg-sky-100"
                onClick={() => {
                  setPage(1);
                  setSearch("");
                  setQuerySearch("");
                }}
                type="button"
              >
                关键词：{querySearch}
                <X aria-hidden="true" className="size-3" />
              </button>
            ) : null}
            <button
              className="ml-auto text-xs font-medium text-slate-500 hover:text-sky-700"
              disabled={busy}
              onClick={() => {
                setPage(1);
                setCourse("");
                setChapter("");
                setPoint("");
                setType("");
                setSearch("");
                setQuerySearch("");
                setRevision((value) => value + 1);
              }}
              type="button"
            >
              清空全部
            </button>
          </div>
        ) : null}
      </div>
      {busy && !result ? (
        <div aria-label="正在加载收藏" className="space-y-2.5" role="status">
          {[0, 1, 2].map((i) => (
            <div
              className="space-y-2 rounded-2xl border border-slate-900/[0.08] bg-white p-5"
              key={i}
            >
              <div className="h-3.5 w-1/4 animate-pulse rounded bg-slate-100" />
              <div className="h-4.5 w-2/3 animate-pulse rounded bg-slate-100" />
              <div className="h-3.5 w-1/2 animate-pulse rounded bg-slate-100" />
            </div>
          ))}
        </div>
      ) : null}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}{" "}
          <button
            type="button"
            className="underline"
            onClick={() => setRevision((value) => value + 1)}
          >
            重试
          </button>
        </p>
      )}
      {result && !result.items.length && !busy && (
        <div
          className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-slate-200 bg-white px-6 py-10 text-center"
          data-chart-motion="true"
          style={{
            animation: "slStateSwap 220ms cubic-bezier(0.22, 1, 0.36, 1) both",
          }}
        >
          <p className="text-sm font-semibold text-slate-800">
            {course || chapter || point || type || querySearch
              ? "没有符合筛选条件的收藏题目"
              : "还没有收藏任何题目"}
          </p>
          <p className="text-xs text-slate-500">
            {course || chapter || point || type || querySearch
              ? "可以清空筛选条件查看全部收藏，或更换关键词重新检索。"
              : "在作业、错题本或自主练习中点击题目右上角「收藏」，即可在这里集中复习。"}
          </p>
          <div className="mt-1 flex flex-wrap items-center justify-center gap-2.5">
            {course || chapter || point || type || querySearch ? (
              <button
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 shadow-xs transition hover:border-sky-300 hover:bg-sky-50/60 hover:text-sky-700"
                onClick={() => {
                  setPage(1);
                  setCourse("");
                  setChapter("");
                  setPoint("");
                  setType("");
                  setSearch("");
                  setQuerySearch("");
                  setRevision((value) => value + 1);
                }}
                type="button"
              >
                清空筛选条件
              </button>
            ) : (
              <>
                <Link
                  className="bg-brand hover:bg-brand-strong inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold text-white shadow-xs transition"
                  href="/student/recommendations?view=generate"
                >
                  去自主练习找题 →
                </Link>
                <Link
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 shadow-xs transition hover:border-sky-300 hover:bg-sky-50/60 hover:text-sky-700"
                  href="/student/wrong-questions?view=wrong"
                >
                  查看错题本 →
                </Link>
              </>
            )}
          </div>
        </div>
      )}
      <div className="st-favorite-list divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        {result?.items.map((item) => (
          <FavoriteRow
            key={`${item.id}:${item.revision}`}
            item={item}
            returnTo={`/student/wrong-questions?${new URLSearchParams({ view: "favorites", page: String(page), ...Object.fromEntries(Object.entries({ courseId: course, chapterId: chapter, knowledgePointId: point, type, keyword: querySearch }).filter(([, value]) => value)) })}`}
            onChange={() => setRevision((value) => value + 1)}
          />
        ))}
      </div>
      {result && (page > 1 || result.nextPage) ? (
        <nav
          aria-label="收藏分页"
          className="flex items-center justify-between text-sm"
        >
          <button
            type="button"
            disabled={busy || page === 1}
            onClick={() => setPage(page - 1)}
            className="rounded-lg border bg-white px-3 py-2 disabled:opacity-40"
          >
            上一页
          </button>
          <span>
            第 {page} 页 · 共 {result.total} 道
          </span>
          <button
            type="button"
            disabled={busy || !result.nextPage}
            onClick={() => setPage(page + 1)}
            className="rounded-lg border bg-white px-3 py-2 disabled:opacity-40"
          >
            下一页
          </button>
        </nav>
      ) : null}
    </section>
  );
}
