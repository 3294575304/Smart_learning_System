"use client";

import { QuestionGraphBindingType } from "@prisma/client";
import { useEffect, useState } from "react";
import { requestQuestionApi } from "@/components/questions/request-api";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

type Course = {
  id: string;
  name: string;
  courseNo: string;
  term: string;
  currentPublishedKnowledgeGraphVersionId: string | null;
};
type Node = {
  id: string;
  conceptId: string;
  name: string;
  code: string;
  nodeType: string;
  importance: string | null;
  isKeyTopic: boolean;
  isDifficultTopic: boolean;
  sourceRefs: unknown;
  sourcePath: string | null;
  parent: { id: string; name: string } | null;
};
type BindingState = {
  revision: number;
  sourceVersionNumber: number | null;
  currentVersionId: string | null;
  needsReview: boolean;
  bindings: Array<{
    conceptId: string;
    type: QuestionGraphBindingType;
    sourceNodeId: string;
    sourceNode: Node;
    currentNode: { id: string; name: string; code: string } | null;
    status:
      | "CURRENT"
      | "RESOLVED_TO_CURRENT_VERSION"
      | "MISSING_FROM_CURRENT_VERSION";
  }>;
};

function sourceSummary(value: unknown): string {
  if (!Array.isArray(value)) return "正式来源证据";
  const refs = value
    .filter((item): item is { page?: unknown; quote?: unknown } =>
      Boolean(item && typeof item === "object"),
    )
    .slice(0, 2)
    .map((item) => {
      const page =
        typeof item.page === "number" ? `第 ${item.page} 页` : "来源";
      const quote =
        typeof item.quote === "string" ? `：${item.quote.slice(0, 80)}` : "";
      return `${page}${quote}`;
    });
  return refs.join("；") || "正式来源证据";
}

export function QuestionGraphBindingPanel({
  questionId,
  courses,
  initialCourseId,
  initialKeyword,
  onChanged,
  onClose,
}: {
  questionId: string;
  courses: Course[];
  initialCourseId?: string;
  initialKeyword?: string;
  onChanged?: () => void;
  onClose?: () => void;
}) {
  const initialCourse = courses.find((course) => course.id === initialCourseId);
  const [courseId, setCourseId] = useState(
    initialCourse?.id ?? courses[0]?.id ?? "",
  );
  const [keyword, setKeyword] = useState(
    initialCourse ? (initialKeyword?.slice(0, 120) ?? "") : "",
  );
  const [nodes, setNodes] = useState<Node[]>([]);
  const [graphVersionId, setGraphVersionId] = useState<string | null>(null);
  const [versionNumber, setVersionNumber] = useState<number | null>(null);
  const [binding, setBinding] = useState<BindingState | null>(null);
  const [selected, setSelected] = useState<
    Array<{
      conceptId: string;
      publishedNodeId: string;
      type: QuestionGraphBindingType;
    }>
  >([]);
  const [status, setStatus] = useState<"idle" | "loading" | "saving">("idle");
  const [message, setMessage] = useState<string | null>(null);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);

  async function load() {
    if (!courseId) return;
    setStatus("loading");
    setMessage(null);
    const [nodeResult, bindingResult] = await Promise.all([
      requestQuestionApi<{
        graphVersionId: string;
        versionNumber: number;
        nodes: Node[];
      }>(
        `/api/teacher/courses/${courseId}/knowledge-graph/bindable-nodes?keyword=${encodeURIComponent(keyword)}`,
      ),
      requestQuestionApi<BindingState>(
        `/api/teacher/questions/${questionId}/knowledge-graph-bindings?courseId=${courseId}`,
      ),
    ]);
    if (!nodeResult.success) {
      setNodes([]);
      setGraphVersionId(null);
      setMessage(nodeResult.error);
    } else {
      setNodes(nodeResult.data.nodes);
      setGraphVersionId(nodeResult.data.graphVersionId);
      setVersionNumber(nodeResult.data.versionNumber);
    }
    if (bindingResult.success) {
      setBinding(bindingResult.data);
      setSelected(
        bindingResult.data.bindings
          .filter((item) => item.currentNode)
          .map((item) => ({
            conceptId: item.conceptId,
            publishedNodeId: item.currentNode?.id ?? item.sourceNodeId,
            type: item.type,
          })),
      );
    } else setMessage((current) => current ?? bindingResult.error);
    setStatus("idle");
  }
  useEffect(() => {
    void load();
  }, [courseId]); // eslint-disable-line react-hooks/exhaustive-deps

  function select(
    node: Node,
    type: QuestionGraphBindingType,
    checked: boolean,
  ) {
    setSelected((current) => {
      const without = current.filter(
        (item) =>
          item.conceptId !== node.conceptId &&
          (type !== QuestionGraphBindingType.PRIMARY ||
            item.type !== QuestionGraphBindingType.PRIMARY),
      );
      return checked
        ? [
            ...without,
            { conceptId: node.conceptId, publishedNodeId: node.id, type },
          ]
        : current.filter(
            (item) =>
              !(item.conceptId === node.conceptId && item.type === type),
          );
    });
  }
  async function save() {
    if (!graphVersionId) return;
    setStatus("saving");
    setMessage(null);
    const result = await requestQuestionApi<BindingState>(
      `/api/teacher/questions/${questionId}/knowledge-graph-bindings`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courseId,
          graphVersionId,
          expectedRevision: binding?.revision ?? 0,
          bindings: selected,
        }),
      },
    );
    if (result.success) {
      setBinding(result.data);
      setMessage("课程知识图谱绑定已保存。");
      onChanged?.();
    } else setMessage(result.error);
    setStatus("idle");
  }
  async function executeClear() {
    setStatus("saving");
    const result = await requestQuestionApi<{
      cleared: boolean;
      revision: number;
    }>(`/api/teacher/questions/${questionId}/knowledge-graph-bindings`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        courseId,
        expectedRevision: binding?.revision ?? 0,
      }),
    });
    setClearConfirmOpen(false);
    if (result.success) {
      setBinding({
        revision: 0,
        sourceVersionNumber: null,
        currentVersionId: graphVersionId,
        needsReview: false,
        bindings: [],
      });
      setSelected([]);
      setMessage("已清空该课程下的知识点绑定。");
      onChanged?.();
    } else setMessage(result.error);
    setStatus("idle");
  }
  const nodeNameByConcept = new Map<string, { name: string; code: string }>();
  for (const item of binding?.bindings ?? []) {
    nodeNameByConcept.set(item.conceptId, {
      name: item.currentNode?.name ?? item.sourceNode.name,
      code: item.currentNode?.code ?? item.sourceNode.code,
    });
  }
  for (const node of nodes) {
    nodeNameByConcept.set(node.conceptId, { name: node.name, code: node.code });
  }
  const sortedNodes = [...nodes].sort((a, b) => {
    const aChosen = selected.some((item) => item.conceptId === a.conceptId)
      ? 0
      : 1;
    const bChosen = selected.some((item) => item.conceptId === b.conceptId)
      ? 0
      : 1;
    return aChosen - bChosen;
  });
  return (
    <section
      id="question-graph-binding"
      className="scroll-mt-24 space-y-4 rounded-lg border border-slate-200 bg-white p-4"
    >
      {courses.length === 0 ? (
        <p className="text-sm text-slate-600">暂无可管理的课程知识图谱。</p>
      ) : (
        <>
          <label className="block text-xs font-medium text-slate-700">
            选择课程
            <select
              className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              value={courseId}
              onChange={(event) => setCourseId(event.target.value)}
            >
              {courses.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.name} · {course.term}
                </option>
              ))}
            </select>
          </label>

          {/* 当前已选知识点汇总区，一眼看清绑定状态 */}
          <div className="rounded-lg border border-sky-100 bg-sky-50/60 p-3 text-xs">
            <div className="flex items-center justify-between gap-2 font-medium text-slate-800">
              <span>当前已选知识点（{selected.length} 个）</span>
              {graphVersionId && versionNumber ? (
                <span className="font-normal text-slate-500">
                  正式图谱 v{versionNumber}
                </span>
              ) : null}
            </div>
            {selected.length === 0 ? (
              <p className="mt-1.5 text-slate-500">
                暂未勾选本课程知识点，请在下方列表中选择主知识点或次要知识点。
              </p>
            ) : (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {selected.map((item) => {
                  const info = nodeNameByConcept.get(item.conceptId);
                  const isPrimary =
                    item.type === QuestionGraphBindingType.PRIMARY;
                  return (
                    <span
                      key={`${item.conceptId}-${item.type}`}
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs ${
                        isPrimary
                          ? "border-sky-300 bg-sky-100 font-medium text-sky-900"
                          : "border-slate-200 bg-white text-slate-700"
                      }`}
                    >
                      <span>{isPrimary ? "主" : "次"}</span>
                      <span>
                        {info ? `${info.code} ${info.name}` : item.conceptId}
                      </span>
                      <button
                        type="button"
                        aria-label={`移除${info?.name ?? "知识点"}`}
                        onClick={() =>
                          setSelected((prev) =>
                            prev.filter(
                              (entry) => entry.conceptId !== item.conceptId,
                            ),
                          )
                        }
                        className="ml-0.5 text-slate-400 hover:text-rose-600"
                      >
                        ×
                      </button>
                    </span>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex gap-2">
            <input
              className="flex-1 rounded-md border border-slate-300 px-3 py-1.5 text-sm outline-none focus:border-sky-600"
              placeholder="搜索知识点名称或编号"
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
            />
            <button
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              type="button"
              onClick={() => void load()}
            >
              搜索
            </button>
          </div>

          {status === "loading" ? (
            <p className="text-xs text-slate-500">正在加载课程知识图谱…</p>
          ) : null}
          {binding?.needsReview ? (
            <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              课程知识图谱已更新，部分已绑定的知识点发生变动，建议重新确认并保存。
            </p>
          ) : null}
          {binding?.bindings.some(
            (item) => item.status === "RESOLVED_TO_CURRENT_VERSION",
          ) ? (
            <p className="rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-800">
              已自动为您匹配到最新正式版知识图谱节点，点击「保存绑定」即可同步。
            </p>
          ) : null}
          {graphVersionId && nodes.length === 0 && status !== "loading" ? (
            <p className="text-xs text-slate-500">
              没有匹配的知识点，请换个关键词试试。
            </p>
          ) : null}

          <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
            {sortedNodes.map((node) => {
              const chosen = selected.find(
                (item) => item.conceptId === node.conceptId,
              );
              return (
                <div
                  className={`rounded-lg border p-3 text-xs transition ${
                    chosen
                      ? "border-sky-300 bg-sky-50/40"
                      : "border-slate-200 bg-white"
                  }`}
                  key={node.id}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-medium text-slate-900">
                      {node.name}{" "}
                      <span className="font-normal text-slate-500">
                        ({node.code})
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                      {node.parent ? (
                        <span>章节：{node.parent.name}</span>
                      ) : null}
                      {node.isKeyTopic ? (
                        <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-800">
                          重点
                        </span>
                      ) : null}
                      {node.isDifficultTopic ? (
                        <span className="rounded bg-rose-50 px-1.5 py-0.5 text-rose-700">
                          难点
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <div className="mt-2 flex gap-4 text-xs text-slate-700">
                    <label className="inline-flex cursor-pointer items-center gap-1.5">
                      <input
                        type="radio"
                        name="primary-graph-node"
                        className="accent-sky-700"
                        checked={
                          chosen?.type === QuestionGraphBindingType.PRIMARY
                        }
                        onChange={() =>
                          select(node, QuestionGraphBindingType.PRIMARY, true)
                        }
                      />
                      主知识点
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-1.5">
                      <input
                        type="checkbox"
                        className="accent-sky-700"
                        checked={
                          chosen?.type === QuestionGraphBindingType.SECONDARY
                        }
                        onChange={(event) =>
                          select(
                            node,
                            QuestionGraphBindingType.SECONDARY,
                            event.target.checked,
                          )
                        }
                      />
                      次要知识点
                    </label>
                  </div>
                </div>
              );
            })}
          </div>

          {message ? (
            <p
              role="status"
              className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800"
            >
              {message}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
            <div className="flex gap-2">
              <button
                className="rounded-md bg-sky-700 px-4 py-2 text-xs font-medium text-white hover:bg-sky-800 disabled:opacity-50"
                disabled={!graphVersionId || status === "saving"}
                type="button"
                onClick={() => void save()}
              >
                {status === "saving" ? "保存中…" : "保存绑定"}
              </button>
              <button
                className="rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                disabled={
                  (!binding?.bindings.length && !selected.length) ||
                  status === "saving"
                }
                type="button"
                onClick={() => setClearConfirmOpen(true)}
              >
                清空绑定
              </button>
            </div>
            {onClose ? (
              <button
                className="rounded-md border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
                type="button"
                onClick={onClose}
              >
                完成并关闭
              </button>
            ) : null}
          </div>

          <ConfirmDialog
            open={clearConfirmOpen}
            title="确认清空课程知识图谱绑定"
            confirmLabel="确认清空"
            tone="danger"
            busy={status === "saving"}
            onCancel={() => {
              if (status !== "saving") setClearConfirmOpen(false);
            }}
            onConfirm={() => void executeClear()}
          >
            <p>
              确定要清空本题在当前课程下的全部知识图谱绑定吗？清空后不会删除课程知识图谱节点，您随时可以重新绑定。
            </p>
          </ConfirmDialog>
        </>
      )}
    </section>
  );
}
