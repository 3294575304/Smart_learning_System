"use client";
import { StudyCard } from "@/components/dashboard/study-card";
import { EditorDialog } from "@/components/assignments/editor-dialog";
import { useSearchParams } from "next/navigation";
import { ArrowRight, RotateCcw, Sparkles } from "lucide-react";
import Link from "next/link";
import { SystemSelect } from "@/components/ui/system-select";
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
  const [batch, setBatch] = useState(false);
  const [opened, setOpened] = useState("");
  const params = useSearchParams();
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
    for (const key of ["courseId", "status", "kind", "keyword"] as const)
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
    for (const key of [
      "page",
      "section",
      "courseId",
      "status",
      "kind",
      "keyword",
    ]) {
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
  for (const key of ["returnTo", "analysisReturn"]) {
    const value = params?.get(key);
    if (value) returnParams.set(key, value);
  }
  const returnTo = `/student/recommendations?${returnParams}`;
  const detailHref = (id: string, setId: string) =>
    `/student/recommendations/${id}/practice?returnTo=${encodeURIComponent(returnTo + "#set-" + setId)}`;
  const section = query.section ?? result.section ?? "ACTIVE";
  const selectedItems = result.items
    .filter((item) => selected.includes(item.id))
    .map((item) => ({
      id: item.id,
      expectedRevision: item.management?.revision ?? 0,
    }));
  return (
    <section className="space-y-4" aria-label="我的练习组" aria-busy={busy}>
      <div className="rounded-2xl border border-slate-900/[0.08] bg-white/95 p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <nav
            className="inline-flex flex-wrap items-center gap-1 rounded-xl bg-slate-100/90 p-1"
            aria-label="练习分区"
          >
            {(
              [
                ["ACTIVE", "待完成"],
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
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 ${
                  section === value
                    ? "bg-white text-sky-800 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <span>{label}</span>
                {result.counts ? (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[11px] font-bold tabular-nums ${
                      section === value
                        ? "bg-sky-50 text-sky-700"
                        : "bg-slate-200/70 text-slate-600"
                    }`}
                  >
                    {result.counts[value]}
                  </span>
                ) : null}
              </button>
            ))}
          </nav>
          <p className="text-xs font-medium text-slate-500">
            当前范围：
            <span className="font-semibold text-slate-700">
              {result.courses.find((course) => course.id === query.courseId)
                ?.name ?? "全部课程"}
            </span>
            {query.keyword ? ` · 搜索“${query.keyword}”` : ""}
          </p>
        </div>
        <form
          className="mt-3 flex flex-wrap items-center gap-2.5"
          onSubmit={(event) => {
            event.preventDefault();
            void load({
              ...query,
              keyword: keyword.trim() || undefined,
              page: 1,
            });
          }}
        >
          {result.courses.length === 1 ? (
            <span className="px-3 text-sm font-semibold">
              {result.courses[0].name}
            </span>
          ) : (
            <div className="w-full sm:w-52">
              <SystemSelect
                ariaLabel="课程"
                disabled={busy}
                onChange={(next) =>
                  void load({
                    ...query,
                    courseId: next || undefined,
                    page: 1,
                  })
                }
                options={[
                  { value: "", label: "全部课程" },
                  ...result.courses.map((course) => ({
                    value: course.id,
                    label: course.name,
                  })),
                ]}
                prefixLabel="课程"
                value={query.courseId ?? ""}
              />
            </div>
          )}
          <div className="w-full sm:w-44">
            <SystemSelect
              ariaLabel="练习类型"
              prefixLabel="类型"
              disabled={busy}
              value={query.kind ?? ""}
              onChange={(value) =>
                void load({
                  ...query,
                  kind: (value as typeof query.kind) || undefined,
                  page: 1,
                })
              }
              options={[
                { value: "", label: "全部类型" },
                { value: "practice", label: "专项练习" },
                { value: "test", label: "章节测试" },
                { value: "recommended", label: "推荐练习" },
              ]}
            />
          </div>
          <div className="flex min-w-[200px] flex-1 items-center gap-2">
            <input
              aria-label="搜索练习"
              className="h-9 min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-900 shadow-xs outline-none placeholder:text-slate-400 focus:border-sky-400 focus:ring-2 focus:ring-sky-500/15"
              placeholder="搜索练习名称、课程或题目..."
              maxLength={100}
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              disabled={busy}
            />
            <button disabled={busy} className="study-btn" type="submit">
              搜索
            </button>
          </div>
          {section !== "ACTIVE" ? (
            <div
              aria-label="按状态筛选"
              className="inline-flex items-center gap-1 rounded-xl bg-slate-100/90 p-1"
              role="group"
            >
              {(
                [
                  ["", "全部状态"],
                  ["COMPLETED", "已完成"],
                  ["EXPIRED", "已结束"],
                ] as const
              ).map(([val, label]) => {
                const active = (query.status ?? "") === val;
                return (
                  <button
                    aria-pressed={active}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                      active
                        ? "bg-white text-sky-700 shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                    disabled={busy}
                    key={val || "all"}
                    onClick={() =>
                      void load({
                        ...query,
                        status: (val || undefined) as Query["status"],
                        page: 1,
                      })
                    }
                    type="button"
                  >
                    {label}
                  </button>
                );
              })}
            </div>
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
      {busy && !result.items.length ? (
        <div
          aria-label="正在加载练习组"
          className="grid gap-3.5 md:grid-cols-2"
          role="status"
        >
          {[0, 1].map((idx) => (
            <div
              className="space-y-3 rounded-2xl border border-slate-900/[0.08] bg-white p-5 shadow-xs"
              key={idx}
            >
              <div className="h-4 w-1/3 animate-pulse rounded bg-slate-100" />
              <div className="h-5 w-3/4 animate-pulse rounded bg-slate-100" />
              <div className="h-2.5 w-full animate-pulse rounded-full bg-slate-100" />
              <div className="flex justify-between pt-2">
                <div className="h-8 w-20 animate-pulse rounded-lg bg-slate-100" />
                <div className="h-8 w-24 animate-pulse rounded-lg bg-slate-100" />
              </div>
            </div>
          ))}
        </div>
      ) : null}
      {result.items.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2.5 px-0.5">
          <span className="text-xs font-semibold text-slate-500">
            共{" "}
            <span className="text-slate-900 tabular-nums">{result.total}</span>{" "}
            组练习
          </span>
          <button
            className="inline-flex h-9 items-center rounded-[10px] border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 transition hover:border-sky-300 hover:bg-sky-50/60 hover:text-sky-700"
            onClick={() => {
              setBatch(!batch);
              setSelected([]);
            }}
            type="button"
          >
            {batch ? "退出管理" : "批量管理"}
          </button>
        </div>
      ) : null}
      {batch && result.items.length > 0 ? (
        <div className="fixed bottom-5 left-1/2 z-50 flex -translate-x-1/2 flex-wrap items-center gap-3 rounded-2xl bg-slate-900 px-4 py-2.5 text-xs text-white shadow-xl">
          <label className="inline-flex cursor-pointer items-center gap-2 font-medium select-none">
            <input
              type="checkbox"
              className="size-3.5 rounded accent-sky-500"
              disabled={busy}
              checked={selected.length === result.items.length}
              onChange={(event) =>
                setSelected(
                  event.target.checked
                    ? result.items.map((item) => item.id)
                    : [],
                )
              }
            />
            <span>全选本页</span>
          </label>
          <span className="text-slate-300 tabular-nums">
            已选 <strong className="text-white">{selected.length}</strong> 组
          </span>
          {selectedItems.length > 0 ? (
            <div className="flex items-center gap-2">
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
          ) : null}
          <button
            className="rounded-lg bg-white/10 px-2.5 py-1 text-xs font-medium text-white transition hover:bg-white/20"
            onClick={() => {
              setBatch(false);
              setSelected([]);
            }}
            type="button"
          >
            取消
          </button>
        </div>
      ) : null}
      {!result.items.length && !busy ? (
        <div
          className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-slate-200 bg-white px-6 py-10 text-center"
          data-chart-motion="true"
          style={{
            animation: "slStateSwap 220ms cubic-bezier(0.22, 1, 0.36, 1) both",
          }}
        >
          <span
            aria-hidden="true"
            className="flex size-10 items-center justify-center rounded-full bg-sky-50 text-sky-600"
          >
            <Sparkles className="size-5" />
          </span>
          <div className="space-y-1">
            <p className="text-sm font-semibold text-slate-800">
              {section === "TRASH"
                ? "回收站为空"
                : query.courseId || query.kind || query.keyword
                  ? "暂无符合筛选条件的练习"
                  : section === "HISTORY"
                    ? "还没有已完成的练习记录"
                    : "当前没有进行中的自主练习"}
            </p>
            <p className="text-xs text-slate-500">
              {section === "TRASH"
                ? "删除的练习会暂存在这里，支持随时恢复。"
                : query.courseId || query.kind || query.keyword
                  ? "可以清空当前筛选条件，或直接按薄弱知识点生成一组新练习。"
                  : "按课程薄弱知识点生成一组针对性练习，立即开始巩固提升。"}
            </p>
          </div>
          <div className="mt-1 flex flex-wrap items-center justify-center gap-2.5">
            {section === "TRASH" ? (
              <button
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 shadow-xs transition hover:border-sky-300 hover:bg-sky-50/60 hover:text-sky-700"
                onClick={() =>
                  void load({ ...query, page: 1, section: "ACTIVE" })
                }
                type="button"
              >
                返回进行中的练习
                <ArrowRight aria-hidden="true" className="size-3.5" />
              </button>
            ) : (
              <>
                <Link
                  className="bg-brand hover:bg-brand-strong inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold text-white shadow-xs transition"
                  href={
                    query.courseId
                      ? `/student/recommendations?view=generate&courseId=${encodeURIComponent(query.courseId)}`
                      : "/student/recommendations?view=generate"
                  }
                >
                  前往生成练习
                  <ArrowRight aria-hidden="true" className="size-3.5" />
                </Link>
                {query.courseId || query.kind || query.keyword ? (
                  <button
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 shadow-xs transition hover:border-sky-300 hover:bg-sky-50/60 hover:text-sky-700"
                    onClick={() => {
                      setKeyword("");
                      void load({ page: 1, section });
                    }}
                    type="button"
                  >
                    <RotateCcw aria-hidden="true" className="size-3.5" />
                    清空筛选
                  </button>
                ) : section === "ACTIVE" ? (
                  <button
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 shadow-xs transition hover:border-sky-300 hover:bg-sky-50/60 hover:text-sky-700"
                    onClick={() =>
                      void load({ ...query, page: 1, section: "HISTORY" })
                    }
                    type="button"
                  >
                    查看历史记录
                  </button>
                ) : null}
              </>
            )}
          </div>
        </div>
      ) : null}
      {busy && result.items.length > 0 && (
        <span className="sr-only" role="status">
          正在更新练习
        </span>
      )}
      <div
        inert={busy}
        className={`grid gap-4 md:grid-cols-2 ${busy ? "opacity-60" : ""}`}
      >
        {result.items.map((item) => {
          const score = summarizePracticeScores(item.questions);
          const active =
            item.status === "ACTIVE" && !item.management?.trashedAt;
          const started =
            item.completed > 0 ||
            item.questions.some(
              (q) => q.status === "STARTED" || q.judgingStatus,
            );
          const status = item.management?.trashedAt
            ? "回收站"
            : item.status === "EXPIRED"
              ? "已结束"
              : score.complete || item.status === "COMPLETED"
                ? "已完成"
                : score.pendingCount && !score.unansweredCount
                  ? "待批改"
                  : started
                    ? "进行中"
                    : "未开始";
          const action = active
            ? status === "待批改"
              ? "查看记录"
              : started
                ? "继续练习"
                : "开始练习"
            : score.complete
              ? "查看结果"
              : "查看记录";
          const points = item.knowledgePoints;
          const baseTitle =
            !item.management?.title &&
            ["课程专项练习", "章节综合测试", "个性化推荐练习"].includes(
              item.title,
            ) &&
            points.length
              ? points.slice(0, 2).join("与") +
                (item.title.includes("测试") ? "测试" : "练习")
              : item.title;
          const date = new Date(item.generatedAt);
          const title = item.batchNumber
            ? baseTitle + " · 第" + item.batchNumber + "组"
            : baseTitle;
          const link = detailHref(item.entryId, item.id);
          const shortDate = date.toLocaleDateString("zh-CN", {
            month: "short",
            day: "numeric",
            timeZone: "Asia/Shanghai",
          });
          const progress =
            active &&
            started &&
            !score.complete &&
            (item.completed > 0 || score.gradedCount > 0);
          const isSelected = selected.includes(item.id);
          const estMinutes = Math.max(3, Math.round(item.total * 1.2));
          const doneCount = score.pendingCount
            ? score.gradedCount
            : item.completed;
          const pct =
            item.total > 0
              ? Math.min(100, Math.round((doneCount / item.total) * 100))
              : 0;
          const footerLeft = score.complete ? (
            <div className="flex flex-wrap items-baseline gap-2 text-xs">
              <strong className="text-sm font-bold text-emerald-700 tabular-nums">
                {score.percentage} 分
              </strong>
              <span className="text-slate-500 tabular-nums">
                答对 {score.correctCount} / {item.total} 题
              </span>
            </div>
          ) : progress ? (
            <div className="flex max-w-[260px] items-center gap-2.5">
              <div
                aria-label={score.pendingCount ? "判题进度" : "作答进度"}
                aria-valuemax={item.total}
                aria-valuemin={0}
                aria-valuenow={doneCount}
                className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200/80"
                role="progressbar"
              >
                <div
                  className="h-full rounded-full bg-gradient-to-r from-sky-500 to-cyan-500 transition-[width] duration-300 ease-out"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <span className="shrink-0 text-xs font-semibold text-slate-700 tabular-nums">
                {score.pendingCount
                  ? `已判 ${score.gradedCount}/${item.total}`
                  : `${item.completed}/${item.total} 题`}
              </span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 tabular-nums">
              <strong className="font-semibold text-slate-800">
                共 {item.total} 题
              </strong>
              {status === "未开始" ? (
                <span>· 预计约 {estMinutes} 分钟</span>
              ) : null}
            </div>
          );
          return (
            <StudyCard
              key={item.id}
              id={"set-" + item.id}
              course={item.courseName}
              kind={
                item.kind !== "recommended"
                  ? item.kind === "test"
                    ? "章节测试"
                    : "专项练习"
                  : "推荐练习"
              }
              status={status}
              selected={isSelected}
              leading={
                batch ? (
                  <input
                    type="checkbox"
                    aria-label={`选择${item.title}`}
                    className="mr-1 size-4 shrink-0 cursor-pointer rounded accent-sky-700"
                    disabled={busy}
                    checked={isSelected}
                    onChange={(event) =>
                      setSelected((previous) =>
                        event.target.checked
                          ? [...previous, item.id]
                          : previous.filter((id) => id !== item.id),
                      )
                    }
                  />
                ) : null
              }
              extra={
                <>
                  <time
                    className="text-xs text-slate-400 tabular-nums"
                    dateTime={item.generatedAt}
                  >
                    {shortDate}
                  </time>
                  <PracticeManagementActions
                    id={item.id}
                    title={item.management?.title ?? baseTitle}
                    management={item.management}
                    primaryRestore={Boolean(item.management?.trashedAt)}
                    active={item.status === "ACTIVE"}
                    onChange={changed}
                  />
                </>
              }
              footerLeft={footerLeft}
              detail={
                <button
                  className="inline-flex h-9 min-w-[92px] items-center justify-center rounded-[10px] border border-slate-200 bg-white px-3.5 text-[13.5px] font-semibold text-slate-700 transition hover:border-sky-300 hover:bg-sky-50/60 hover:text-sky-700"
                  type="button"
                  onClick={() => setOpened(item.id)}
                >
                  查看详情
                </button>
              }
              href={link}
              action={action}
            >
              <h2
                className="text-[15.5px] leading-snug font-bold tracking-[-0.01em] text-slate-900"
                title={title}
              >
                {title}
              </h2>
              {points.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                  {points.slice(0, 2).map((point) => (
                    <span
                      className="rounded-md border border-slate-200/80 bg-slate-50 px-2 py-0.5 text-[11.5px] font-medium text-slate-600"
                      key={point}
                    >
                      {point}
                    </span>
                  ))}
                  {points.length > 2 && (
                    <button
                      type="button"
                      className="text-[11.5px] font-medium text-sky-700 hover:underline"
                      onClick={() => setOpened(item.id)}
                    >
                      +{points.length - 2} 个知识点
                    </button>
                  )}
                </div>
              ) : null}
              {opened === item.id && (
                <EditorDialog
                  open
                  placement="right"
                  panelClassName="max-w-lg"
                  title="练习详情"
                  showCloseButton
                  closeLabel="关闭练习详情"
                  onClose={() => setOpened("")}
                >
                  <h3 className="mt-5 font-semibold break-words">{title}</h3>
                  <p className="study-meta my-3">
                    {item.courseName} · {status} ·{" "}
                    {date.toLocaleString("zh-CN", {
                      timeZone: "Asia/Shanghai",
                    })}
                  </p>
                  <p className="mb-4 text-sm">
                    {points.join(" · ") || "按近期学习情况推荐"}
                  </p>
                  <ol className="mt-4 divide-y text-sm [&_a]:text-sky-800 [&>li]:py-3">
                    {item.questions.map((question, index) => (
                      <li key={question.id} className="flex gap-2">
                        <span>{index + 1}.</span>
                        <Link
                          className="min-w-0 flex-1 break-words hover:text-sky-700"
                          href={detailHref(question.id, item.id)}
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
                  <div className="study-actions sticky bottom-0 border-t bg-white py-3">
                    <span className="mr-auto">
                      已完成 {item.completed}/{item.total}{" "}
                      {score.complete && " · " + score.percentage + " 分"}
                    </span>
                    <Link className="study-btn main" href={link}>
                      {action}
                    </Link>
                  </div>
                </EditorDialog>
              )}
            </StudyCard>
          );
        })}
      </div>
      <nav className="st-study-pagination" aria-label="练习组分页">
        <button
          type="button"
          className="study-btn"
          disabled={busy || query.page <= 1}
          onClick={() => void load({ ...query, page: query.page - 1 })}
        >
          上一页
        </button>
        <span>第 {query.page} 页</span>
        <button
          type="button"
          className="study-btn"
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
