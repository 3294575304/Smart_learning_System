"use client";

import { ChevronDown, ChevronUp, HelpCircle, Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { requestApi } from "@/components/courses/request-api";
import { planKnowledgePointBindingChange } from "@/components/courses/knowledge-point-binding-change";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { StatusBadge } from "@/components/ui/status-badge";
import type {
  GraphConceptQuestions,
  GraphQuestionPoint,
  QuestionGraphBindingState,
} from "@/services/question-graph-bindings/types";
import {
  QUESTION_TYPE_LABELS,
  QUESTION_STATUS_LABELS,
} from "@/services/questions/constants";

type QuestionItem = GraphConceptQuestions["items"][number];

export function KnowledgePointQuestionPanel({
  courseId,
  graphVersionId,
  point,
  onChanged,
  embedded = false,
  versionHint,
}: {
  courseId: string;
  graphVersionId: string;
  point: GraphQuestionPoint;
  onChanged: () => void;
  embedded?: boolean;
  versionHint?: string;
}) {
  const [mode, setMode] = useState<"BOUND" | "AVAILABLE">("BOUND");
  const [keyword, setKeyword] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [result, setResult] = useState<GraphConceptQuestions | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [selected, setSelected] = useState<QuestionItem | null>(null);
  const [showRuleHint, setShowRuleHint] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    const query = new URLSearchParams({
      graphVersionId,
      mode,
      keyword: search,
      page: String(page),
      pageSize: "6",
    });
    void requestApi<GraphConceptQuestions>(
      `/api/teacher/courses/${courseId}/knowledge-graph/concepts/${point.conceptId}/questions?${query}`,
      { signal: controller.signal },
    ).then((response) => {
      if (controller.signal.aborted) return;
      setLoading(false);
      if (response.success) setResult(response.data);
      else {
        setResult(null);
        setError(response.error);
      }
    });
    return () => controller.abort();
  }, [courseId, point.conceptId, graphVersionId, mode, search, page, refresh]);

  return (
    <section
      className={
        embedded
          ? "space-y-3"
          : "mt-4 space-y-3 border-t border-slate-200/80 pt-4"
      }
      aria-label="知识点关联题目"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className="inline-flex rounded-[7px] border border-slate-200 bg-slate-50 p-0.5"
          role="group"
          aria-label="题目范围"
        >
          {(
            [
              ["BOUND", `已关联 (${point.questionCount})`],
              ["AVAILABLE", "从题库添加"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={mode === value}
              className={`rounded-[5px] px-2.5 py-1 text-xs font-medium transition-colors ${
                mode === value
                  ? "bg-white text-sky-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
              onClick={() => {
                setMode(value);
                setPage(1);
                setSelected(null);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            aria-expanded={showRuleHint}
            className="inline-flex items-center gap-1 rounded-[6px] border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
            onClick={() => setShowRuleHint((prev) => !prev)}
            type="button"
          >
            <HelpCircle
              aria-hidden="true"
              className="size-3.5 text-slate-400"
            />
            说明
            {showRuleHint ? (
              <ChevronUp aria-hidden="true" className="size-3" />
            ) : (
              <ChevronDown aria-hidden="true" className="size-3" />
            )}
          </button>
          <Link
            className="inline-flex items-center rounded-[6px] border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-medium text-sky-800 transition-colors hover:border-sky-300 hover:bg-sky-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600"
            href={`/teacher/courses/${courseId}/question-mapping?from=knowledge-graph`}
            target="_blank"
            rel="noreferrer"
          >
            一键批量关联 ↗
          </Link>
        </div>
      </div>

      {showRuleHint ? (
        <div className="space-y-1 rounded-[8px] border border-sky-200/80 bg-sky-50/70 px-3 py-2 text-xs leading-5 text-sky-900">
          {versionHint ? <p>{versionHint}</p> : null}
          <p>
            AI
            或教师确认的课程知识点关联会作为独立标签展示，不会覆盖题目原有教师标签。题目可关联多个知识点，区分主要考查与次要涉及。
          </p>
        </div>
      ) : null}

      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          setSearch(keyword.trim());
          setPage(1);
          setRefresh((value) => value + 1);
        }}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2 rounded-[8px] border border-slate-200 bg-white px-2.5 focus-within:border-sky-500 focus-within:ring-2 focus-within:ring-sky-500/15">
          <Search
            aria-hidden="true"
            className="size-3.5 shrink-0 text-slate-400"
          />
          <input
            aria-label="搜索题目标题或题干"
            placeholder="搜索题目标题或题干关键词"
            className="min-h-8 w-full min-w-0 bg-transparent py-1.5 text-xs text-slate-900 outline-none"
            maxLength={120}
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="rounded-[8px] border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-wait disabled:opacity-60"
        >
          {loading ? "查找中…" : "查找"}
        </button>
      </form>

      {notice ? (
        <p
          role="status"
          className="rounded-[8px] border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800"
        >
          {notice}
        </p>
      ) : null}
      {error ? (
        <div
          role="alert"
          className="rounded-[8px] border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
        >
          {error}
          <button
            type="button"
            className="ml-2 font-medium underline"
            onClick={() => {
              onChanged();
              setRefresh((value) => value + 1);
            }}
          >
            刷新重试
          </button>
        </div>
      ) : null}

      {loading ? (
        <div className="space-y-2 py-2">
          <div className="h-14 animate-pulse rounded-[8px] bg-slate-100" />
          <div className="h-14 animate-pulse rounded-[8px] bg-slate-100" />
        </div>
      ) : result ? (
        <>
          {result.items.length === 0 ? (
            <p className="rounded-[8px] border border-dashed border-slate-200 bg-slate-50/60 p-4 text-center text-xs leading-6 text-slate-500">
              {search
                ? "没有找到匹配题目，请换一个关键词。"
                : mode === "BOUND"
                  ? "该知识点尚未关联题目，可切至「从题库添加」或点击右上角「一键批量关联」。"
                  : "暂无可添加的题目。可先维护共享题库，再按课程知识图谱确认关联。"}
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 overflow-hidden rounded-[8px] border border-slate-200 bg-white">
              {result.items.map((question) => {
                const isSelected = selected?.id === question.id;
                return (
                  <li
                    className={`px-3 py-2.5 transition-colors ${isSelected ? "bg-sky-50/40" : "hover:bg-slate-50/70"}`}
                    key={question.id}
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Link
                            href={`/teacher/questions/${question.id}`}
                            target="_blank"
                            rel="noreferrer"
                            className="truncate text-xs leading-5 font-semibold text-sky-800 hover:underline"
                          >
                            {question.title} ↗
                          </Link>
                          <StatusBadge tone="neutral">
                            {QUESTION_TYPE_LABELS[question.type]}
                          </StatusBadge>
                          {question.bindingType ? (
                            <StatusBadge
                              tone={
                                question.bindingType === "PRIMARY"
                                  ? "success"
                                  : "info"
                              }
                            >
                              {question.bindingType === "PRIMARY"
                                ? "主要考查"
                                : "次要涉及"}{" "}
                              · v{question.sourceVersionNumber}
                            </StatusBadge>
                          ) : (
                            <span className="text-[11px] text-slate-400">
                              {QUESTION_STATUS_LABELS[question.status]}
                            </span>
                          )}
                        </div>
                        <p className="mt-1 line-clamp-1 text-xs text-slate-500">
                          {question.content}
                        </p>
                      </div>
                      <button
                        type="button"
                        aria-pressed={isSelected}
                        className={`shrink-0 rounded-[6px] border px-2.5 py-1 text-xs font-medium transition-colors ${
                          isSelected
                            ? "border-sky-600 bg-sky-700 text-white"
                            : "border-slate-200 bg-white text-slate-700 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800"
                        }`}
                        onClick={() => {
                          setSelected(isSelected ? null : question);
                          setNotice(null);
                        }}
                      >
                        {isSelected
                          ? "收起"
                          : question.bindingType
                            ? "调整关联"
                            : "关联此题"}
                      </button>
                    </div>
                    {isSelected ? (
                      <div className="mt-2.5">
                        <PointBindingEditor
                          key={question.id}
                          courseId={courseId}
                          graphVersionId={graphVersionId}
                          point={point}
                          question={question}
                          onCancel={() => setSelected(null)}
                          onSaved={() => {
                            setSelected(null);
                            setNotice(
                              "题目关联已保存，历史作业与成绩不受影响。",
                            );
                            setPage(1);
                            setRefresh((value) => value + 1);
                            onChanged();
                          }}
                        />
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 tabular-nums">
            <span>
              共 {result.pagination.total} 道 · 第 {page} /{" "}
              {Math.max(1, result.pagination.totalPages)} 页
            </span>
            <div className="flex gap-1.5">
              <button
                type="button"
                disabled={page <= 1}
                className="rounded-[6px] border border-slate-200 bg-white px-2.5 py-1 text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                onClick={() => {
                  setSelected(null);
                  setPage((value) => value - 1);
                }}
              >
                上一页
              </button>
              <button
                type="button"
                disabled={page >= result.pagination.totalPages}
                className="rounded-[6px] border border-slate-200 bg-white px-2.5 py-1 text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                onClick={() => {
                  setSelected(null);
                  setPage((value) => value + 1);
                }}
              >
                下一页
              </button>
            </div>
          </div>
        </>
      ) : null}
    </section>
  );
}

function PointBindingEditor({
  courseId,
  graphVersionId,
  point,
  question,
  onCancel,
  onSaved,
}: {
  courseId: string;
  graphVersionId: string;
  point: GraphQuestionPoint;
  question: QuestionItem;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const [binding, setBinding] = useState<QuestionGraphBindingState | null>(
    null,
  );
  const [type, setType] = useState<"PRIMARY" | "SECONDARY">("SECONDARY");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setBinding(null);
    setError(null);
    void requestApi<QuestionGraphBindingState>(
      `/api/teacher/questions/${question.id}/knowledge-graph-bindings?courseId=${courseId}`,
      { signal: controller.signal },
    ).then((response) => {
      if (controller.signal.aborted) return;
      if (!response.success) return setError(response.error);
      setBinding(response.data);
      setType(
        response.data.bindings.find(
          (item) => item.conceptId === point.conceptId,
        )?.type ??
          (response.data.bindings.some((item) => item.type === "PRIMARY")
            ? "SECONDARY"
            : "PRIMARY"),
      );
    });
    return () => controller.abort();
  }, [courseId, question.id, point.conceptId, refresh]);

  const current = binding?.bindings.find(
    (item) => item.conceptId === point.conceptId,
  );
  const otherPrimary = binding?.bindings.find(
    (item) => item.type === "PRIMARY" && item.conceptId !== point.conceptId,
  );
  const needsReview = binding?.bindings.some((item) => !item.currentNode);
  async function save(remove: boolean) {
    if (!binding || saving) return;
    setError(null);
    let input;
    try {
      input = planKnowledgePointBindingChange(
        binding,
        courseId,
        graphVersionId,
        point,
        remove ? null : type,
      );
    } catch (reason) {
      setConfirmRemove(false);
      setError(reason instanceof Error ? reason.message : "请检查关联信息。");
      return;
    }
    setSaving(true);
    const response = await requestApi<QuestionGraphBindingState>(
      `/api/teacher/questions/${question.id}/knowledge-graph-bindings`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      },
    );
    setSaving(false);
    setConfirmRemove(false);
    if (!response.success) return setError(response.error);
    onSaved();
  }
  return (
    <div
      className="space-y-2.5 rounded-[8px] border border-sky-200 bg-sky-50/70 p-3 text-xs"
      aria-label="确认知识点关联"
      aria-busy={saving || !binding}
    >
      {!binding && !error ? (
        <p className="text-slate-600">正在读取已有知识点关联…</p>
      ) : null}
      {binding ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex min-w-0 flex-1 items-center gap-2 text-slate-700">
              <span className="shrink-0 font-medium">考查关系</span>
              <select
                className="min-w-0 flex-1 rounded-[6px] border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-sky-500 focus:outline-none"
                value={type}
                disabled={saving}
                onChange={(event) =>
                  setType(event.target.value as "PRIMARY" | "SECONDARY")
                }
              >
                <option value="PRIMARY">主要考查（每题一个）</option>
                <option value="SECONDARY">次要涉及（可多个）</option>
              </select>
            </label>
          </div>
          {type === "PRIMARY" && otherPrimary ? (
            <p className="leading-5 text-amber-800">
              保存后，原主要知识点“
              {otherPrimary.currentNode?.name ?? otherPrimary.sourceNode.name}
              ”将改为次要涉及。
            </p>
          ) : null}
          <p className="leading-5 text-slate-600">
            本题在本课已有 {binding.bindings.length}{" "}
            个关联，保存保留其余知识点关联。
          </p>
          {needsReview ? (
            <p className="text-amber-800">
              有历史知识点未解析到当前版本，请先
              <Link
                className="font-medium underline"
                href={`/teacher/questions/${question.id}/edit`}
                target="_blank"
                rel="noreferrer"
              >
                进入题目编辑页审核 ↗
              </Link>
              。
            </p>
          ) : null}
        </>
      ) : null}
      {error ? (
        <p role="alert" className="text-red-700">
          {error}{" "}
          <button
            type="button"
            className="font-medium underline"
            disabled={saving}
            onClick={() => setRefresh((value) => value + 1)}
          >
            重新读取
          </button>
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        <button
          type="button"
          disabled={!binding || saving || needsReview}
          className="rounded-[6px] bg-sky-700 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-sky-800 disabled:cursor-wait disabled:opacity-50"
          onClick={() => void save(false)}
        >
          {saving ? "保存中…" : current ? "保存关联" : "确认绑定"}
        </button>
        {current ? (
          <button
            type="button"
            disabled={saving || needsReview}
            className="rounded-[6px] border border-red-200 bg-white px-2.5 py-1.5 text-xs font-medium text-red-700 transition-colors hover:bg-red-50 disabled:cursor-wait disabled:opacity-50"
            onClick={() => setConfirmRemove(true)}
          >
            移除关联
          </button>
        ) : null}
        <button
          type="button"
          disabled={saving}
          className="rounded-[6px] border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
          onClick={onCancel}
        >
          取消
        </button>
      </div>
      <ConfirmDialog
        busy={saving}
        busyLabel="正在移除…"
        confirmLabel="确认移除关联"
        onCancel={() => {
          if (!saving) setConfirmRemove(false);
        }}
        onConfirm={() => void save(true)}
        open={confirmRemove}
        title="移除知识点关联"
        tone="danger"
      >
        <p>
          确认移除“{question.title}”与“{point.name}
          ”的关联？其他知识点关联将保留。
        </p>
      </ConfirmDialog>
    </div>
  );
}
