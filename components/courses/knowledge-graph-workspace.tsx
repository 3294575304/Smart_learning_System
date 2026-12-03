"use client";

import { FieldRequirement } from "@/components/ui/field-requirement";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  GitBranch,
  Plus,
  RefreshCw,
  Save,
  Search,
  Send,
  Sparkles,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CourseSetupCompletionToast } from "@/components/courses/course-setup-guide-controls";
import { KnowledgeGraphDirectory } from "@/components/courses/knowledge-graph-directory";
import { KnowledgePointQuestionPanel } from "@/components/courses/knowledge-point-question-panel";
import { SharedCourseAssetBanner } from "@/components/courses/shared-course-asset-banner";
import { EmptyState } from "@/components/dashboard/empty-state";
import { AutoResizeTextarea } from "@/components/ui/auto-resize-textarea";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { StatusBadge } from "@/components/ui/status-badge";
import type { SharedKnowledgeGraphSummary } from "@/services/courses/shared-baseline-types";
import type { GraphQuestionCoverage } from "@/services/question-graph-bindings/types";
import { KnowledgeGraphCanvas } from "@/components/courses/knowledge-graph-canvas";
import { filterKnowledgeGraph } from "@/components/courses/knowledge-graph-filter";
import { requestApi } from "@/components/courses/request-api";
import {
  presentKnowledgeGraphGeneration,
  type KnowledgeGraphGenerationStatus,
} from "@/components/courses/knowledge-graph-generation-state";
import type { KnowledgeGraphStructure } from "@/services/knowledge-graph/schemas";
import type { ActionResult } from "@/types/action-result";

interface State {
  sourceSyllabusStructureId: string | null;
  latestReviewRevisionNumber: number;
  draft: null | {
    id: string;
    status: KnowledgeGraphGenerationStatus | string;
    progress: number;
    errorCode: string | null;
    errorMessage: string | null;
    aiEnhancementStatus: string;
    aiWarningCode: string | null;
    aiWarningMessage: string | null;
    provider: string | null;
    model: string | null;
    structure: KnowledgeGraphStructure | null;
  };
  review: null | {
    id: string;
    revisionNumber: number;
    structure: KnowledgeGraphStructure;
  };
  published: {
    current: null | {
      id: string;
      versionNumber: number;
      isSourceCurrent: boolean;
      structure: KnowledgeGraphStructure;
    };
    history: Array<{
      id: string;
      versionNumber: number;
      isSourceCurrent: boolean;
    }>;
  };
}
const sourceLabel = {
  SYLLABUS: "教学大纲",
  AI_INFERRED: "AI 推断",
  TEACHER: "教师新增",
} as const;
const nodeTypeLabel = {
  COURSE: "课程",
  CHAPTER: "章节",
  KNOWLEDGE_POINT: "知识点",
} as const;
const edgeTypeLabel = {
  CONTAINS: "包含",
  PREREQUISITE: "先修",
  RELATED: "相关",
} as const;

function changeCount(
  before: KnowledgeGraphStructure,
  after: KnowledgeGraphStructure,
) {
  const compare = <T,>(
    left: T[],
    right: T[],
    identity: (value: T) => string,
  ) => {
    const previous = new Map(left.map((value) => [identity(value), value]));
    const next = new Map(right.map((value) => [identity(value), value]));
    return {
      added: [...next.keys()].filter((key) => !previous.has(key)).length,
      removed: [...previous.keys()].filter((key) => !next.has(key)).length,
      modified: [...next].filter(
        ([key, value]) =>
          previous.has(key) &&
          JSON.stringify(previous.get(key)) !== JSON.stringify(value),
      ).length,
    };
  };
  return {
    nodes: compare(before.nodes, after.nodes, (node) => node.conceptKey),
    edges: compare(
      before.edges,
      after.edges,
      (edge) => edge.type + ":" + edge.from + ":" + edge.to,
    ),
  };
}

function apiFailureMessage(
  result: Extract<ActionResult<unknown>, { success: false }>,
) {
  const code =
    result.code ?? (result.status ? `HTTP_${result.status}` : "NETWORK_ERROR");
  const recovery = result.status === 409 ? " 请刷新当前图谱状态后重试。" : "";
  return `${code}：${result.error}${recovery}`;
}

export function KnowledgeGraphWorkspace({
  courseId,
  conceptId,
  sharedGraph = null,
}: {
  courseId: string;
  conceptId?: string;
  sharedGraph?: SharedKnowledgeGraphSummary | null;
}) {
  const router = useRouter();
  const [state, setState] = useState<State | null>(null);
  const [graph, setGraph] = useState<KnowledgeGraphStructure | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const dirtyRef = useRef(false);
  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);
  const [query, setQuery] = useState("");
  const [chapterKey, setChapterKey] = useState("ALL");
  const [nodeType, setNodeType] = useState<"ALL" | keyof typeof nodeTypeLabel>(
    "ALL",
  );
  const [edgeType, setEdgeType] = useState<"ALL" | keyof typeof edgeTypeLabel>(
    "ALL",
  );
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [newEdge, setNewEdge] = useState<{
    type: "PREREQUISITE" | "RELATED";
    from: string;
    to: string;
  }>({ type: "RELATED", from: "", to: "" });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [publishedToastVersion, setPublishedToastVersion] = useState<
    number | null
  >(null);
  const [publishDialogOpen, setPublishDialogOpen] = useState(false);
  const [pendingRemoveEdgeKey, setPendingRemoveEdgeKey] = useState<
    string | null
  >(null);
  const [coverage, setCoverage] = useState<GraphQuestionCoverage | null>(null);
  const [coverageError, setCoverageError] = useState<string | null>(null);
  const [coverageLoading, setCoverageLoading] = useState(true);
  const [coverageRefresh, setCoverageRefresh] = useState(0);
  const refreshCoverage = useCallback(
    () => setCoverageRefresh((value) => value + 1),
    [],
  );
  useEffect(() => {
    const controller = new AbortController();
    setCoverageLoading(true);
    setCoverageError(null);
    void requestApi<GraphQuestionCoverage>(
      `/api/teacher/courses/${courseId}/knowledge-graph/question-coverage`,
      { signal: controller.signal },
    ).then((result) => {
      if (controller.signal.aborted) return;
      setCoverageLoading(false);
      if (result.success) setCoverage(result.data);
      else {
        setCoverage(null);
        setCoverageError(result.error);
      }
    });
    return () => controller.abort();
  }, [courseId, state?.published.current?.id, coverageRefresh]);
  const load = useCallback(
    async (preserveNotice = false, options?: { silent?: boolean }) => {
      const silent = Boolean(options?.silent);
      if (!silent) setLoading(true);
      const result = await requestApi<State>(
        `/api/teacher/courses/${courseId}/knowledge-graph`,
      );
      if (!silent) setLoading(false);
      if (!result.success) return setError(apiFailureMessage(result));
      setState(result.data);
      const nextGraph = structuredClone(
        result.data.review?.structure ?? result.data.draft?.structure ?? null,
      );
      if (!(silent && dirtyRef.current)) {
        setGraph(nextGraph);
        setSelectedKey((previous) =>
          silent &&
          previous &&
          nextGraph?.nodes.some((node) => node.key === previous)
            ? previous
            : null,
        );
        setDirty(false);
      }
      const presentation = presentKnowledgeGraphGeneration(result.data.draft);
      if (presentation.kind === "failed") {
        setNotice(null);
        setWarning(null);
        setError(presentation.message);
      } else if (presentation.kind === "warning") {
        setError(null);
        if (!preserveNotice) setNotice(null);
        setWarning(presentation.message);
      } else if (presentation.kind === "succeeded") {
        setError(null);
        setWarning(null);
        if (!preserveNotice) setNotice(presentation.message);
      } else {
        setError(null);
        if (presentation.kind === "generating") setNotice(null);
      }
    },
    [courseId],
  );
  useEffect(() => {
    if (!conceptId) void load();
  }, [conceptId, load]);
  useEffect(() => {
    if (
      state?.draft?.status !== "PENDING" &&
      state?.draft?.status !== "PROCESSING" &&
      state?.draft?.status !== "RUNNING" &&
      state?.draft?.aiEnhancementStatus !== "PROCESSING"
    )
      return;
    const timer = window.setInterval(
      () => void load(false, { silent: true }),
      2000,
    );
    return () => window.clearInterval(timer);
  }, [state?.draft?.status, state?.draft?.aiEnhancementStatus, load]);
  useEffect(() => {
    const guard = (event: BeforeUnloadEvent) => {
      if (dirty) event.preventDefault();
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [dirty]);
  const { nodes, edges } = useMemo(
    () =>
      filterKnowledgeGraph(graph, {
        query,
        nodeType,
        edgeType,
        chapterKey,
      }),
    [graph, query, chapterKey, nodeType, edgeType],
  );
  const selectedNode = useMemo(
    () => graph?.nodes.find((node) => node.key === selectedKey) ?? null,
    [graph, selectedKey],
  );
  const pointByConceptKey = useMemo(
    () =>
      new Map(coverage?.points.map((point) => [point.conceptKey, point]) ?? []),
    [coverage],
  );
  const questionCountByPoint = useMemo(
    () =>
      new Map(
        (graph?.nodes ?? []).flatMap((node) => {
          const point = pointByConceptKey.get(node.conceptKey);
          return point ? [[node.key, point.questionCount] as const] : [];
        }),
      ),
    [graph?.nodes, pointByConceptKey],
  );
  const chapters = useMemo(
    () =>
      (graph?.nodes ?? [])
        .filter((node) => node.type === "CHAPTER")
        .sort(
          (a, b) =>
            a.sortOrder - b.sortOrder ||
            a.code.localeCompare(b.code, "zh-CN", { numeric: true }),
        ),
    [graph?.nodes],
  );
  const selectedPoint = selectedNode
    ? pointByConceptKey.get(selectedNode.conceptKey)
    : undefined;
  const uncoveredPoints =
    coverage?.points.filter((point) => point.questionCount === 0) ?? [];
  const pendingDiff = useMemo(
    () =>
      graph && state?.published.current
        ? changeCount(state.published.current.structure, graph)
        : null,
    [graph, state?.published],
  );
  async function generate() {
    setBusy(true);
    setError(null);
    setNotice(null);
    setWarning(null);
    setGraph(null);
    setDirty(false);
    setState((current) =>
      current
        ? {
            ...current,
            draft: null,
            review: null,
            latestReviewRevisionNumber: 0,
          }
        : current,
    );
    const result = await requestApi<{ draft: State["draft"] }>(
      `/api/teacher/courses/${courseId}/knowledge-graph`,
      { method: "POST" },
    );
    setBusy(false);
    if (!result.success) {
      setNotice(null);
      return setError(apiFailureMessage(result));
    }
    setState((current) =>
      current
        ? {
            ...current,
            draft: result.data.draft
              ? {
                  ...result.data.draft,
                  status: "PENDING",
                  progress: 0,
                  errorCode: null,
                  errorMessage: null,
                  aiEnhancementStatus: "NOT_ATTEMPTED",
                  aiWarningCode: null,
                  aiWarningMessage: null,
                  structure: null,
                }
              : null,
            review: null,
          }
        : current,
    );
    setNotice("知识图谱生成任务已提交，请稍候。");
  }
  async function save(
    reloadAfter = true,
  ): Promise<{ id: string; revisionNumber: number } | null> {
    if (!graph || !state?.draft) return null;
    setBusy(true);
    setError(null);
    const result = await requestApi<{ id: string; revisionNumber: number }>(
      `/api/teacher/courses/${courseId}/knowledge-graph/drafts/${state.draft.id}/review`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          expectedRevisionNumber: state.latestReviewRevisionNumber,
          structure: graph,
        }),
      },
    );
    setBusy(false);
    if (!result.success) {
      setError(
        result.status === 409
          ? `${apiFailureMessage(result)} 本地修改仍保留。`
          : apiFailureMessage(result),
      );
      return null;
    }
    if (reloadAfter) {
      setNotice("知识图谱审核草稿已保存。");
      await load(true);
    }
    return result.data;
  }
  async function publish() {
    if (!state?.draft || !state.sourceSyllabusStructureId || !graph) return;
    setBusy(true);
    setError(null);
    let publishPayload: {
      reviewRevisionId: string;
      expectedRevisionNumber: number;
      publishedSyllabusStructureId: string;
    };
    if (dirty || !state.review) {
      const saved = await save(false);
      if (!saved) {
        setBusy(false);
        setPublishDialogOpen(false);
        return;
      }
      publishPayload = {
        reviewRevisionId: saved.id,
        expectedRevisionNumber: saved.revisionNumber,
        publishedSyllabusStructureId: state.sourceSyllabusStructureId,
      };
    } else {
      publishPayload = {
        reviewRevisionId: state.review.id,
        expectedRevisionNumber: state.review.revisionNumber,
        publishedSyllabusStructureId: state.sourceSyllabusStructureId,
      };
    }
    const result = await requestApi<{ versionNumber: number }>(
      `/api/teacher/courses/${courseId}/knowledge-graph/drafts/${state.draft.id}/publish`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(publishPayload),
      },
    );
    setBusy(false);
    setPublishDialogOpen(false);
    if (!result.success) {
      setError(apiFailureMessage(result));
      await load(true);
      return;
    }
    setNotice(`知识图谱第 ${result.data.versionNumber} 版已发布。`);
    setPublishedToastVersion(result.data.versionNumber);
    await load(true);
    router.refresh();
  }
  async function retryAiEnhancement() {
    if (!state?.draft || state.draft.aiEnhancementStatus !== "FAILED") return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const result = await requestApi<{ draft: State["draft"] }>(
      `/api/teacher/courses/${courseId}/knowledge-graph/drafts/${state.draft.id}/ai-enhancement`,
      { method: "POST" },
    );
    setBusy(false);
    if (!result.success) return setError(apiFailureMessage(result));
    setState((current) =>
      current?.draft
        ? {
            ...current,
            draft: {
              ...current.draft,
              aiEnhancementStatus: "PROCESSING",
              aiWarningCode: null,
              aiWarningMessage: null,
            },
          }
        : current,
    );
    setWarning("基础草稿已保留，正在重试 AI RELATED 关系推断。");
  }
  function updateSelectedNode(
    mutator: (
      node: KnowledgeGraphStructure["nodes"][number],
    ) => KnowledgeGraphStructure["nodes"][number],
  ) {
    if (!selectedKey) return;
    setGraph((value) =>
      value
        ? {
            ...value,
            nodes: value.nodes.map((node) =>
              node.key === selectedKey ? mutator(node) : node,
            ),
          }
        : value,
    );
    setDirty(true);
    setNotice(null);
  }
  function updateEdgeDescription(key: string, description: string) {
    setGraph((value) =>
      value
        ? {
            ...value,
            edges: value.edges.map((edge) =>
              edge.key === key
                ? {
                    ...edge,
                    description: description || null,
                    sourceType: "TEACHER",
                    sourceRefs: [],
                    confidence: null,
                  }
                : edge,
            ),
          }
        : value,
    );
    setDirty(true);
    setNotice(null);
  }
  function addRelationship() {
    if (!graph || !newEdge.from || !newEdge.to) {
      setError("请选择关系的起点和终点。");
      return;
    }
    if (newEdge.from === newEdge.to) {
      setError("关系不能连接同一个知识点。");
      return;
    }
    const pair =
      newEdge.type === "RELATED"
        ? [newEdge.from, newEdge.to].sort().join("|")
        : newEdge.from + "|" + newEdge.to;
    const duplicate = graph.edges.some((edge) => {
      const existingPair =
        edge.type === "RELATED"
          ? [edge.from, edge.to].sort().join("|")
          : edge.from + "|" + edge.to;
      return edge.type === newEdge.type && existingPair === pair;
    });
    if (duplicate) {
      setError("相同关系已经存在。");
      return;
    }
    setGraph({
      ...graph,
      edges: [
        ...graph.edges,
        {
          key: "teacher:" + crypto.randomUUID(),
          type: newEdge.type,
          from: newEdge.from,
          to: newEdge.to,
          description: null,
          sourceType: "TEACHER",
          sourceRefs: [],
          confidence: null,
        },
      ],
    });
    setDirty(true);
    setError(null);
    setNotice(null);
  }
  function removeEdge(key: string) {
    setPendingRemoveEdgeKey(key);
  }
  function confirmRemoveEdge() {
    if (!pendingRemoveEdgeKey) return;
    const key = pendingRemoveEdgeKey;
    setGraph((value) =>
      value
        ? { ...value, edges: value.edges.filter((edge) => edge.key !== key) }
        : value,
    );
    setDirty(true);
    setNotice(null);
    setPendingRemoveEdgeKey(null);
  }
  const handleSelectNode = useCallback(
    (key: string) => {
      if (!nodes.some((node) => node.key === key)) {
        setQuery("");
        setChapterKey("ALL");
      }
      setSelectedKey(key);
    },
    [nodes],
  );
  if (conceptId) {
    const point = coverage?.points.find((item) => item.conceptId === conceptId);
    return (
      <section
        className="rounded-xl border bg-white p-5"
        aria-busy={coverageLoading}
      >
        {coverageLoading ? (
          <p role="status" className="text-sm text-gray-500">
            正在读取知识点…
          </p>
        ) : coverageError ? (
          <p role="alert" className="text-sm text-red-700">
            {coverageError}{" "}
            <button
              type="button"
              className="underline"
              onClick={refreshCoverage}
            >
              重新读取
            </button>
          </p>
        ) : point && coverage?.graphVersionId ? (
          <>
            <h2 className="font-semibold [overflow-wrap:anywhere]">
              {point.name}
            </h2>
            <p className="mt-1 text-sm text-gray-500">
              {point.code} · 正式图谱 v{coverage.versionNumber}
            </p>
            <KnowledgePointQuestionPanel
              key={`${coverage.graphVersionId}:${point.conceptId}`}
              courseId={courseId}
              graphVersionId={coverage.graphVersionId}
              point={point}
              onChanged={refreshCoverage}
            />
          </>
        ) : (
          <p className="text-sm text-gray-500">
            当前正式图谱中没有此知识点，请返回内容覆盖自检。
          </p>
        )}
      </section>
    );
  }
  const hasReadyGraphDraft = state?.draft?.status === "SUCCEEDED";
  const isSharedGraphReady = Boolean(
    sharedGraph?.localLink?.isFromShared && hasReadyGraphDraft,
  );
  const hasNewerSharedGraph = Boolean(
    sharedGraph &&
    state?.sourceSyllabusStructureId &&
    !sharedGraph.localLink?.matchesLatestShared,
  );

  return (
    <section className="space-y-5 pb-20" aria-live="polite">
      <div className="bg-card rounded-[10px] border border-slate-200/90 p-5 shadow-[var(--shadow-card)]">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-slate-900">
                正式大纲驱动的课程知识图谱
              </h2>
              {state?.published.current ? (
                state.published.current.isSourceCurrent ? (
                  <StatusBadge tone="success">
                    已发布 v{state.published.current.versionNumber}
                  </StatusBadge>
                ) : (
                  <StatusBadge tone="warning">来源大纲已更新</StatusBadge>
                )
              ) : isSharedGraphReady ? (
                <StatusBadge tone="success">草稿已就绪</StatusBadge>
              ) : (
                <StatusBadge tone="neutral">未发布</StatusBadge>
              )}
              {isSharedGraphReady ? (
                <span className="inline-flex items-center rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 text-xs font-medium text-sky-800">
                  {state?.published.current
                    ? "同校共享已载入"
                    : "同校共享预载 · 待审核发布"}
                </span>
              ) : !state?.sourceSyllabusStructureId &&
                !loading &&
                sharedGraph ? (
                <span className="inline-flex items-center rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 text-xs font-medium text-sky-800">
                  同校已有共享图谱 v{sharedGraph.versionNumber}（
                  {sharedGraph.knowledgePointCount} 知识点）
                </span>
              ) : null}
            </div>
            <p className="text-muted-foreground text-xs">
              {isSharedGraphReady && !state?.published.current && sharedGraph
                ? `已自动载入同校共享知识图谱（${sharedGraph.teacherName} · ${sharedGraph.sourceTerm} · v${sharedGraph.versionNumber}）为本课待审核草稿，无需重新等待 AI 生成。`
                : "按章节浏览中文知识点，查看教学重点、来源与关联题目；点击节点可在右侧面板直接审核属性。"}
            </p>
          </div>
          {!state?.sourceSyllabusStructureId && !loading ? (
            <Link
              className="inline-flex items-center gap-1.5 rounded-[8px] bg-sky-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-sky-800"
              href={`/teacher/courses/${courseId}/syllabus`}
            >
              前往发布教学大纲
              <ArrowRight className="size-4" />
            </Link>
          ) : (
            <button
              className={
                hasReadyGraphDraft
                  ? "tt-btn-line inline-flex items-center gap-1.5 disabled:opacity-50"
                  : "inline-flex items-center gap-1.5 rounded-[8px] bg-sky-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-sky-800 disabled:opacity-50"
              }
              disabled={
                busy || !state?.sourceSyllabusStructureId || hasReadyGraphDraft
              }
              onClick={() => void generate()}
              type="button"
            >
              <Sparkles className="size-4" />
              {busy
                ? "处理中..."
                : hasReadyGraphDraft
                  ? "当前大纲草稿已就绪"
                  : "生成基础草稿"}
            </button>
          )}
        </div>

        {isSharedGraphReady && sharedGraph && !state?.published.current ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5 rounded-[9px] border border-sky-200/90 bg-gradient-to-br from-sky-50/55 via-white to-white px-4 py-3 text-xs">
            <span className="font-semibold text-slate-900 tabular-nums">
              {sharedGraph.chapterCount} 个章节 ·{" "}
              {sharedGraph.knowledgePointCount} 个知识点 ·{" "}
              {sharedGraph.edgeCount} 条关系
            </span>
            {sharedGraph.confirmedBindingCount > 0 ? (
              <span className="inline-flex items-center rounded-md bg-indigo-50 px-2.5 py-0.5 font-medium text-indigo-800 tabular-nums">
                发布后自动复用 {sharedGraph.confirmedBindingCount}{" "}
                条同校题库绑题
              </span>
            ) : null}
          </div>
        ) : null}

        {hasNewerSharedGraph && sharedGraph ? (
          <SharedCourseAssetBanner
            asset={sharedGraph}
            assetType="graph"
            courseId={courseId}
            hasExistingLocalContent={Boolean(state?.draft?.structure)}
            onImported={async () => {
              await load(false);
              refreshCoverage();
            }}
            variant="inline"
          />
        ) : null}

        {!state?.sourceSyllabusStructureId && !loading ? (
          <p className="mt-4 flex items-center gap-2 rounded-[8px] border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-sm text-amber-900">
            <AlertCircle className="size-4 shrink-0 text-amber-700" />
            {sharedGraph
              ? `完成并发布第 01 步「教学大纲」后，系统将自动为您预载同校共享知识图谱草稿（${sharedGraph.knowledgePointCount} 个知识点）${sharedGraph.confirmedBindingCount > 0 ? `，发布后自动复用 ${sharedGraph.confirmedBindingCount} 条同校题库绑题` : ""}。`
              : "请先审核并发布正式教学大纲结构，随后即可基于正式大纲生成知识图谱。"}
          </p>
        ) : null}
        {state?.published.current &&
        !state.published.current.isSourceCurrent ? (
          <p className="mt-4 flex items-center gap-2 rounded-[8px] border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-sm text-amber-900">
            <AlertCircle className="size-4 shrink-0 text-amber-700" />
            当前正式图谱来自旧正式大纲，请重新生成、审核并发布。
          </p>
        ) : null}
        {state?.draft?.status === "PENDING" ||
        state?.draft?.status === "PROCESSING" ||
        state?.draft?.status === "RUNNING" ? (
          <p className="mt-4 flex items-center gap-2 rounded-[8px] border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-sm text-sky-800">
            <RefreshCw className="size-4 shrink-0 animate-spin" />
            知识图谱生成中，进度 {state.draft.progress}%
          </p>
        ) : null}
      </div>
      {loading ? (
        <p className="bg-card rounded-[10px] border border-dashed border-slate-200 p-5 text-sm text-slate-500">
          <RefreshCw className="mr-2 inline size-4 animate-spin text-sky-600" />
          正在读取图谱状态…
        </p>
      ) : null}
      {coverageLoading ? (
        <p className="text-xs text-slate-500">
          正在读取正式图谱的题库覆盖情况…
        </p>
      ) : null}
      {coverageError ? (
        <p
          role="alert"
          className="rounded-[8px] border border-red-200 bg-red-50 p-3 text-sm text-red-700"
        >
          {coverageError}{" "}
          <button type="button" className="underline" onClick={refreshCoverage}>
            重试题库统计
          </button>
        </p>
      ) : null}
      {coverage?.graphVersionId ? (
        <div className="bg-card rounded-[10px] border border-slate-200/90 p-4 shadow-[var(--shadow-card)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">
              正式图谱题库覆盖
            </h3>
            <span className="text-xs font-medium text-slate-600">
              v{coverage.versionNumber} ·{" "}
              {coverage.points.length - uncoveredPoints.length} /{" "}
              {coverage.points.length} 个知识点已有题目
            </span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-sky-100/70">
            <div
              className="h-full bg-emerald-500 transition-[width] duration-300"
              style={{
                width: `${coverage.points.length ? ((coverage.points.length - uncoveredPoints.length) / coverage.points.length) * 100 : 0}%`,
              }}
            />
          </div>
          <p className="mt-2 text-xs text-slate-500">
            统计您可管理的题目。草稿、已停用题目仍可维护关联，是否用于作业和推荐由原有规则控制。
          </p>
          {uncoveredPoints.length ? (
            <details className="mt-3">
              <summary className="cursor-pointer text-xs font-medium text-amber-800">
                待补充题目的知识点（{uncoveredPoints.length}）
              </summary>
              <div className="mt-2 flex max-h-40 flex-wrap gap-2 overflow-auto">
                {uncoveredPoints.map((point) => {
                  const node = graph?.nodes.find(
                    (item) => item.conceptKey === point.conceptKey,
                  );
                  return (
                    <button
                      key={point.conceptId}
                      type="button"
                      disabled={!node}
                      className="rounded-[6px] border border-slate-200 bg-white px-2.5 py-1 text-xs text-sky-800 transition-colors hover:border-sky-300 hover:bg-sky-50 disabled:text-slate-400"
                      title={
                        node
                          ? "定位知识点并关联题目"
                          : "当前审核稿未包含该正式知识点"
                      }
                      onClick={() => {
                        if (node) handleSelectNode(node.key);
                      }}
                    >
                      {point.name}
                    </button>
                  );
                })}
              </div>
            </details>
          ) : null}
        </div>
      ) : null}
      {graph ? (
        <div className="bg-card rounded-[10px] border border-slate-200/90 p-5 shadow-[var(--shadow-card)]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                图谱审核工作台
              </h3>
              <p className="text-muted-foreground text-xs">
                当前显示 {nodes.length} 个节点 · {edges.length} 条关系（共{" "}
                {graph.nodes.length} 个节点 · {graph.edges.length} 条关系）
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <select
                aria-label="按章节筛选"
                className="border-input max-w-64 rounded-[8px] border bg-white px-3 py-2 text-sm"
                value={chapterKey}
                onChange={(event) => {
                  setChapterKey(event.target.value);
                  setSelectedKey(null);
                }}
              >
                <option value="ALL">全部章节</option>
                {chapters.map((chapter) => (
                  <option key={chapter.key} value={chapter.key}>
                    {chapter.name}
                  </option>
                ))}
              </select>
              <label className="border-input flex items-center gap-2 rounded-[8px] border bg-white px-3 py-2 text-sm">
                <Search className="size-4 text-slate-400" />
                <input
                  className="outline-none"
                  placeholder="搜索编码或名称"
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setSelectedKey(null);
                  }}
                />
              </label>
            </div>
          </div>
          <details className="mt-3 rounded-[8px] border border-slate-200/80 bg-slate-50/50 p-3 text-sm">
            <summary className="cursor-pointer text-xs font-medium text-slate-600">
              更多筛选 · 节点与关系
            </summary>
            <div className="mt-3 flex flex-wrap gap-3">
              <select
                aria-label="筛选节点类型"
                value={nodeType}
                onChange={(event) => {
                  setNodeType(
                    event.target.value as "ALL" | keyof typeof nodeTypeLabel,
                  );
                  setSelectedKey(null);
                }}
                className="border-input rounded-[8px] border bg-white px-3 py-1.5 text-sm"
              >
                <option value="ALL">全部节点类型</option>
                {Object.entries(nodeTypeLabel).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              <select
                aria-label="筛选关系类型"
                value={edgeType}
                onChange={(event) =>
                  setEdgeType(
                    event.target.value as "ALL" | keyof typeof edgeTypeLabel,
                  )
                }
                className="border-input rounded-[8px] border bg-white px-3 py-1.5 text-sm"
              >
                <option value="ALL">全部关系类型</option>
                {Object.entries(edgeTypeLabel).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </details>
          <div className="mt-4 grid min-w-0 gap-4 lg:grid-cols-[15rem_minmax(0,1fr)]">
            <aside
              className="min-w-0 rounded-[10px] border border-slate-200 bg-white"
              aria-label="章节与知识点目录"
            >
              <KnowledgeGraphDirectory
                graph={graph}
                nodes={nodes}
                selectedKey={selectedKey}
                counts={questionCountByPoint}
                onSelect={handleSelectNode}
              />
            </aside>
            <div className="min-w-0 space-y-3">
              <KnowledgeGraphCanvas
                structure={graph}
                edges={edges}
                nodes={nodes}
                onSelect={handleSelectNode}
                onClearSelection={() => setSelectedKey(null)}
                questionCountByPoint={questionCountByPoint}
                selectedKey={selectedKey}
              />
            </div>
            <aside className="min-w-0 rounded-[10px] border border-slate-200/90 bg-slate-50/40 p-4 lg:col-span-2">
              <div className="flex items-center justify-between gap-2 border-b border-slate-200/70 pb-2.5">
                <h4 className="text-sm font-semibold text-slate-900">
                  节点详情与审核
                </h4>
                {selectedNode ? (
                  <button
                    className="text-xs text-slate-500 hover:text-slate-800"
                    onClick={() => setSelectedKey(null)}
                    type="button"
                  >
                    取消选中
                  </button>
                ) : null}
              </div>
              {selectedNode ? (
                <div className="mt-3 space-y-3 text-sm">
                  <div className="grid grid-cols-2 gap-2">
                    <label className="space-y-1">
                      <span className="text-xs text-gray-500">
                        节点编码
                        <FieldRequirement />
                      </span>
                      <input
                        className="w-full rounded border bg-sky-50/60 px-2 py-1.5"
                        readOnly
                        value={selectedNode.code}
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-xs text-gray-500">
                        节点类型
                        <FieldRequirement />
                      </span>
                      <input
                        className="w-full rounded border bg-sky-50/60 px-2 py-1.5"
                        readOnly
                        value={nodeTypeLabel[selectedNode.type]}
                      />
                    </label>
                  </div>
                  <label className="block space-y-1">
                    <span className="text-xs text-gray-500">
                      名称
                      <FieldRequirement />
                    </span>
                    <input
                      className="w-full rounded border px-2 py-1.5"
                      value={selectedNode.name}
                      onChange={(event) =>
                        updateSelectedNode((node) => ({
                          ...node,
                          name: event.target.value,
                        }))
                      }
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs text-gray-500">
                      说明
                      <FieldRequirement optional />
                    </span>
                    <AutoResizeTextarea
                      className="min-h-28 w-full rounded-[8px] border border-slate-200 bg-white px-2.5 py-2 text-sm leading-6"
                      minRows={3}
                      value={selectedNode.description ?? ""}
                      onChange={(event) =>
                        updateSelectedNode((node) => ({
                          ...node,
                          description: event.target.value || null,
                        }))
                      }
                    />
                  </label>
                  {selectedNode.type === "KNOWLEDGE_POINT" ? (
                    <>
                      <label className="block space-y-1">
                        <span className="text-xs text-gray-500">
                          重要程度
                          <FieldRequirement />
                        </span>
                        <select
                          className="w-full rounded border px-2 py-1.5"
                          value={selectedNode.importance ?? "NORMAL"}
                          onChange={(event) =>
                            updateSelectedNode((node) => ({
                              ...node,
                              importance: event.target.value as
                                "CORE" | "NORMAL" | "EXTENDED",
                            }))
                          }
                        >
                          <option value="CORE">核心</option>
                          <option value="NORMAL">普通</option>
                          <option value="EXTENDED">拓展</option>
                        </select>
                      </label>
                      <div className="flex flex-wrap gap-4">
                        <label className="flex items-center gap-2">
                          <input
                            checked={selectedNode.isKeyTopic}
                            onChange={(event) =>
                              updateSelectedNode((node) => ({
                                ...node,
                                isKeyTopic: event.target.checked,
                              }))
                            }
                            type="checkbox"
                          />
                          重点
                        </label>
                        <label className="flex items-center gap-2">
                          <input
                            checked={selectedNode.isDifficultTopic}
                            onChange={(event) =>
                              updateSelectedNode((node) => ({
                                ...node,
                                isDifficultTopic: event.target.checked,
                              }))
                            }
                            type="checkbox"
                          />
                          难点
                        </label>
                      </div>
                    </>
                  ) : null}
                  <div className="rounded bg-sky-50/60 p-3 text-xs text-gray-600">
                    <p>来源：{sourceLabel[selectedNode.sourceType]}</p>
                    <p className="mt-1">
                      原文：
                      {selectedNode.sourceRefs
                        .map((ref) => "第 " + ref.page + " 页")
                        .join("、") || "无大纲证据"}
                    </p>
                    <p className="mt-1">
                      目标映射：
                      {selectedNode.objectiveMappings.join("、") || "无"}
                    </p>
                  </div>
                  {selectedNode.type === "KNOWLEDGE_POINT" ? (
                    coverageLoading && !coverage ? (
                      <p className="mt-4 text-sm text-gray-500">
                        正在核对正式知识点…
                      </p>
                    ) : coverageError ? (
                      <p role="alert" className="mt-4 text-sm text-red-700">
                        {coverageError}{" "}
                        <button
                          type="button"
                          className="underline"
                          onClick={refreshCoverage}
                        >
                          重新读取
                        </button>
                      </p>
                    ) : selectedPoint && coverage?.graphVersionId ? (
                      <>
                        <p className="mt-4 rounded bg-sky-50 p-2 text-xs leading-5 text-sky-800">
                          题目关联使用正式图谱 v{coverage.versionNumber} 的“
                          {selectedPoint.name}
                          ”。审核稿中的名称或结构修改须发布后才生效。
                        </p>
                        <KnowledgePointQuestionPanel
                          key={`${coverage.graphVersionId}:${selectedPoint.conceptId}`}
                          courseId={courseId}
                          graphVersionId={coverage.graphVersionId}
                          point={selectedPoint}
                          onChanged={refreshCoverage}
                        />
                      </>
                    ) : (
                      <p className="mt-4 rounded border border-dashed p-3 text-sm text-gray-500">
                        该知识点尚未进入当前正式图谱，请先保存审核稿并发布，再关联题目。
                      </p>
                    )
                  ) : null}
                </div>
              ) : (
                <p className="mt-3 text-sm text-gray-500">
                  点击图中的节点查看来源并修改审核属性。
                </p>
              )}
            </aside>
          </div>
          <details className="mt-4 rounded-lg border p-4">
            <summary className="cursor-pointer font-medium">
              关系审核与编辑（{graph.edges.length}）
            </summary>
            <div className="mt-4 grid gap-2 md:grid-cols-[130px_1fr_1fr_auto]">
              <select
                aria-label="新增关系类型"
                className="rounded border px-2 py-2 text-sm"
                value={newEdge.type}
                onChange={(event) =>
                  setNewEdge((value) => ({
                    ...value,
                    type: event.target.value as "PREREQUISITE" | "RELATED",
                  }))
                }
              >
                <option value="PREREQUISITE">先修</option>
                <option value="RELATED">相关</option>
              </select>
              <select
                aria-label="新增关系起点"
                className="rounded border px-2 py-2 text-sm"
                value={newEdge.from}
                onChange={(event) =>
                  setNewEdge((value) => ({
                    ...value,
                    from: event.target.value,
                  }))
                }
              >
                <option value="">选择起点知识点</option>
                {graph.nodes
                  .filter((node) => node.type === "KNOWLEDGE_POINT")
                  .map((node) => (
                    <option key={node.key} value={node.key}>
                      {node.code} · {node.name}
                    </option>
                  ))}
              </select>
              <select
                aria-label="新增关系终点"
                className="rounded border px-2 py-2 text-sm"
                value={newEdge.to}
                onChange={(event) =>
                  setNewEdge((value) => ({
                    ...value,
                    to: event.target.value,
                  }))
                }
              >
                <option value="">选择终点知识点</option>
                {graph.nodes
                  .filter((node) => node.type === "KNOWLEDGE_POINT")
                  .map((node) => (
                    <option key={node.key} value={node.key}>
                      {node.code} · {node.name}
                    </option>
                  ))}
              </select>
              <button
                className="flex items-center justify-center gap-1 rounded border px-3 py-2 text-sm"
                onClick={addRelationship}
                type="button"
              >
                <Plus className="h-4 w-4" />
                添加关系
              </button>
            </div>
            <div className="mt-4 overflow-hidden rounded-[8px] border border-slate-200/90">
              <div className="hidden grid-cols-[90px_1fr_1fr_1fr_44px] gap-2 border-b border-slate-200/80 bg-slate-50/80 px-3 py-2 text-xs font-semibold text-slate-600 md:grid">
                <span>关系类型</span>
                <span>起点知识点</span>
                <span>终点知识点</span>
                <span>关系说明</span>
                <span className="text-center">操作</span>
              </div>
              <div className="max-h-80 divide-y divide-slate-100 overflow-auto bg-white">
                {graph.edges.map((edge) => (
                  <div
                    className="grid items-center gap-2 p-3 text-sm md:grid-cols-[90px_1fr_1fr_1fr_44px]"
                    key={edge.key}
                  >
                    <span className="inline-flex w-fit rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                      {edgeTypeLabel[edge.type]}
                    </span>
                    <span className="truncate text-slate-800">
                      {graph.nodes.find((node) => node.key === edge.from)
                        ?.name ?? edge.from}
                    </span>
                    <span className="truncate text-slate-800">
                      {graph.nodes.find((node) => node.key === edge.to)?.name ??
                        edge.to}
                    </span>
                    <input
                      aria-label="关系说明"
                      className="rounded-[6px] border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                      placeholder="补充关系说明"
                      value={edge.description ?? ""}
                      onChange={(event) =>
                        updateEdgeDescription(edge.key, event.target.value)
                      }
                    />
                    <div className="flex justify-center">
                      <button
                        aria-label="移除关系"
                        className="rounded-[6px] border border-slate-200 p-1.5 text-red-600 transition-colors hover:bg-red-50 disabled:opacity-30"
                        disabled={edge.type === "CONTAINS"}
                        onClick={() => removeEdge(edge.key)}
                        title={
                          edge.type === "CONTAINS"
                            ? "包含关系用于维持图谱层级，不能直接移除"
                            : "移除关系"
                        }
                        type="button"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </details>
          {pendingDiff ? (
            <div className="mt-4 rounded-lg bg-blue-50 p-4 text-sm text-blue-800">
              <p className="font-medium">发布前版本差异预览</p>
              <p className="mt-1">
                节点：新增 {pendingDiff.nodes.added}、移除{" "}
                {pendingDiff.nodes.removed}、修改 {pendingDiff.nodes.modified}；
                关系：新增 {pendingDiff.edges.added}、移除{" "}
                {pendingDiff.edges.removed}、修改 {pendingDiff.edges.modified}。
              </p>
            </div>
          ) : null}
          <div className="sticky bottom-3 z-20 mt-5 flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-slate-200/90 bg-white/95 py-3 pr-16 pl-4 shadow-[0_10px_28px_-14px_rgba(15,23,42,0.22)] backdrop-blur">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {dirty ? (
                <span className="font-medium text-amber-800">
                  有未保存修改 · 可直接点击发布，系统将提示自动保存
                </span>
              ) : !state?.review ? (
                <span className="font-medium text-slate-600">
                  核对节点与关系后，可直接点击发布（系统将自动保存审核草稿）
                </span>
              ) : (
                <span className="font-medium text-sky-800">
                  审核草稿 v{state.review.revisionNumber}{" "}
                  已就绪，随时可发布为正式知识图谱
                </span>
              )}
              {state?.draft?.aiEnhancementStatus === "PROCESSING" ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-amber-700">
                  <RefreshCw className="size-3.5 animate-spin" />
                  正在重试 AI 增强
                </span>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              {state?.draft?.aiEnhancementStatus === "FAILED" ? (
                <button
                  className="inline-flex items-center gap-1.5 rounded-[8px] border border-amber-300 bg-amber-50/70 px-3.5 py-2 text-sm font-medium text-amber-800 transition-colors hover:bg-amber-100/70 disabled:opacity-50"
                  disabled={busy}
                  onClick={() => void retryAiEnhancement()}
                  type="button"
                >
                  <RefreshCw className="size-4" />
                  重试 AI 增强
                </button>
              ) : null}
              <button
                className="inline-flex items-center gap-1.5 rounded-[8px] border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
                disabled={busy || (!dirty && Boolean(state?.review))}
                onClick={() => void save()}
                type="button"
              >
                <Save className="size-4" />
                保存审核稿
              </button>
              <button
                className="inline-flex items-center gap-1.5 rounded-[8px] bg-sky-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-sky-800 disabled:opacity-50"
                disabled={busy}
                onClick={() => setPublishDialogOpen(true)}
                type="button"
              >
                <Send className="size-4" />
                发布知识图谱
              </button>
            </div>
          </div>
        </div>
      ) : !loading &&
        state?.draft?.status !== "PENDING" &&
        state?.draft?.status !== "PROCESSING" &&
        state?.draft?.status !== "RUNNING" ? (
        <div className="bg-card rounded-[10px] border border-slate-200/90 p-6 shadow-[var(--shadow-card)]">
          <EmptyState
            compact
            description={
              state?.sourceSyllabusStructureId
                ? "点击上方「生成基础草稿」，系统将从已发布的正式教学大纲中自动构建章节与知识点图谱。"
                : "请先完成第 1 步「教学大纲」的解析与发布，再回到此处生成知识图谱。"
            }
            icon={GitBranch}
            title="尚无知识图谱草稿"
          />
        </div>
      ) : null}
      {state?.published.history.length ? (
        <details className="bg-card rounded-[10px] border border-slate-200/90 p-5 shadow-[var(--shadow-card)]">
          <summary className="cursor-pointer text-sm font-semibold text-slate-900">
            正式版本历史（{state.published.history.length}）
          </summary>
          <ul className="mt-3 space-y-1.5 text-sm">
            {state.published.history.map((item) => (
              <li className="flex items-center gap-2" key={item.id}>
                <span className="font-medium text-slate-800">
                  正式 v{item.versionNumber}
                </span>
                <StatusBadge
                  tone={item.isSourceCurrent ? "success" : "warning"}
                >
                  {item.isSourceCurrent ? "当前大纲" : "历史大纲"}
                </StatusBadge>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {notice && !error ? (
        <p className="flex items-center gap-2 rounded-[8px] border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800">
          <CheckCircle2 className="size-4 shrink-0 text-emerald-600" />
          {notice}
        </p>
      ) : null}
      {warning && !error ? (
        <p className="flex items-center gap-2 rounded-[8px] border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-800">
          <AlertCircle className="size-4 shrink-0" />
          {warning}
        </p>
      ) : null}
      {error ? (
        <p className="flex items-center gap-2 rounded-[8px] border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
          <AlertCircle className="size-4 shrink-0" />
          {error}
        </p>
      ) : null}
      <ConfirmDialog
        busy={busy}
        busyLabel={
          dirty || !state?.review ? "正在保存并发布…" : "正在发布知识图谱…"
        }
        cancelLabel="返回继续核对"
        confirmLabel={
          dirty || !state?.review ? "确认已审核，保存并发布" : "确认发布"
        }
        onCancel={() => setPublishDialogOpen(false)}
        onConfirm={() => void publish()}
        open={publishDialogOpen}
        title={
          dirty || !state?.review
            ? "确认已完成审核并发布知识图谱？"
            : "确认发布知识图谱？"
        }
        tone={dirty || !state?.review ? "warning" : "info"}
      >
        <p>
          {dirty || !state?.review
            ? "检测到尚未保存的审核内容。确认无误后，系统将自动保存并发布为正式知识图谱。"
            : "当前审核草稿已保存，发布后将供题目关联、学情画像与学生练习使用。"}
        </p>
        {graph ? (
          <div className="flex flex-wrap gap-2 pt-1">
            <span className="rounded-[6px] border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700">
              {graph.nodes.length} 个节点
            </span>
            <span className="rounded-[6px] border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700">
              {graph.edges.length} 条关系
            </span>
          </div>
        ) : null}
      </ConfirmDialog>

      <ConfirmDialog
        busy={false}
        cancelLabel="取消"
        confirmLabel="确认移除"
        onCancel={() => setPendingRemoveEdgeKey(null)}
        onConfirm={confirmRemoveEdge}
        open={pendingRemoveEdgeKey !== null}
        title="确认移除这条知识点关系？"
        tone="danger"
      >
        <p>移除后将从当前审核草稿中删除该关系，保存或发布后生效。</p>
      </ConfirmDialog>

      <CourseSetupCompletionToast
        description="正式知识图谱已生效，四步课程基础建设已全部齐备。现在可返回课程工作区开展教学，或前往批量关联题目。"
        onClose={() => setPublishedToastVersion(null)}
        open={publishedToastVersion !== null}
        primaryAction={{
          label: "返回课程工作区",
          href: `/teacher/courses/${courseId}`,
        }}
        progressPercent={100}
        secondaryAction={{
          label: "批量关联题目",
          href: `/teacher/courses/${courseId}/question-mapping`,
        }}
        stepLabel="4 / 4"
        title={`知识图谱 v${publishedToastVersion ?? 1} 已发布`}
      />
    </section>
  );
}
