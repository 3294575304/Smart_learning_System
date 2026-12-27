"use client";
import { moveTabFocus } from "@/components/ui/tab-list-keys";

import { FieldRequirement } from "@/components/ui/field-requirement";
import { TaskProgressStrip } from "@/components/ui/task-progress-strip";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  GitBranch,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Save,
  Search,
  Send,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import dynamic from "next/dynamic";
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
import {
  filterKnowledgeGraph,
  graphChapterMembership,
} from "@/components/courses/knowledge-graph-filter";

const KnowledgeGraphCanvas = dynamic(
  () =>
    import("@/components/courses/knowledge-graph-canvas").then(
      (mod) => mod.KnowledgeGraphCanvas,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-[520px] items-center justify-center rounded-xl border border-slate-200 bg-slate-50/70 text-sm text-slate-500">
        正在加载 3D 知识图谱画布…
      </div>
    ),
  },
);
import { requestApi } from "@/components/courses/request-api";
import {
  presentKnowledgeGraphGeneration,
  type KnowledgeGraphGenerationStatus,
} from "@/components/courses/knowledge-graph-generation-state";
import { formatChapterTitle } from "@/lib/chapter-label";
import { withTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import type { KnowledgeGraphStructure } from "@/services/knowledge-graph/schemas";
import type { CourseObjectiveMap } from "@/services/learner-profiles/concept-objectives";
import type { ActionResult } from "@/types/action-result";

interface State {
  sourceSyllabusStructureId: string | null;
  latestReviewRevisionNumber: number;
  ignoredPrerequisites?: number;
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
  const [edgeType, setEdgeType] = useState<"ALL" | keyof typeof edgeTypeLabel>(
    "ALL",
  );
  const [showAllUncovered, setShowAllUncovered] = useState(false);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [drawerTab, setDrawerTab] = useState<"props" | "questions">("props");
  const [directoryCollapsed, setDirectoryCollapsed] = useState(false);
  const [belowTab, setBelowTab] = useState<"edges" | "history">("edges");
  const [belowPanelOpen, setBelowPanelOpen] = useState(false);
  const [edgeFilterType, setEdgeFilterType] = useState<
    "ALL" | keyof typeof edgeTypeLabel
  >("ALL");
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
  const [regenerateOpen, setRegenerateOpen] = useState(false);
  const [publishDialogOpen, setPublishDialogOpen] = useState(false);
  const [pendingRemoveEdgeKey, setPendingRemoveEdgeKey] = useState<
    string | null
  >(null);
  const [coverage, setCoverage] = useState<GraphQuestionCoverage | null>(null);
  const [coverageError, setCoverageError] = useState<string | null>(null);
  const [coverageLoading, setCoverageLoading] = useState(true);
  const [coverageRefresh, setCoverageRefresh] = useState(0);
  const [objectiveMap, setObjectiveMap] = useState<CourseObjectiveMap | null>(
    null,
  );
  const [objectiveBusyKey, setObjectiveBusyKey] = useState<string | null>(null);
  const [objectiveNotice, setObjectiveNotice] = useState<string | null>(null);
  useEffect(() => {
    setObjectiveNotice(null);
  }, [selectedKey]);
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
    void requestApi<CourseObjectiveMap>(
      `/api/teacher/courses/${courseId}/objective-map`,
      { signal: controller.signal },
    ).then((result) => {
      if (controller.signal.aborted) return;
      if (result.success) setObjectiveMap(result.data);
    });
    return () => controller.abort();
  }, [courseId, state?.published.current?.id, coverageRefresh]);
  async function handleNodeObjectiveAction(
    conceptId: string,
    objectiveCode: string,
    action: "confirm" | "remove",
  ) {
    const key = `${conceptId}:${objectiveCode}`;
    setObjectiveBusyKey(key);
    setObjectiveNotice(null);
    const result = await requestApi<CourseObjectiveMap>(
      `/api/teacher/courses/${courseId}/objective-map`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          operation: "set",
          conceptId,
          objectiveCode,
          action,
        }),
      },
    );
    setObjectiveBusyKey(null);
    if (!result.success) {
      setObjectiveNotice(result.error);
      return;
    }
    setObjectiveMap(result.data);
    setObjectiveNotice(
      action === "confirm"
        ? `已确认归属 ${objectiveCode}（同步生效至内容覆盖检查与学生端）`
        : `已移除 ${objectiveCode} 映射`,
    );
  }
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
        nodeType: "ALL",
        edgeType,
        chapterKey,
      }),
    [graph, query, chapterKey, edgeType],
  );
  const selectedNode = useMemo(
    () => graph?.nodes.find((node) => node.key === selectedKey) ?? null,
    [graph, selectedKey],
  );
  const selectedNodeIndex = useMemo(
    () =>
      selectedKey ? nodes.findIndex((node) => node.key === selectedKey) : -1,
    [nodes, selectedKey],
  );
  useEffect(() => {
    if (!selectedKey || publishDialogOpen || pendingRemoveEdgeKey !== null) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSelectedKey(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedKey, publishDialogOpen, pendingRemoveEdgeKey]);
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
  const objectiveConceptByKey = useMemo(
    () =>
      new Map(
        objectiveMap?.concepts.map((item) => [item.conceptKey, item]) ?? [],
      ),
    [objectiveMap],
  );
  const chapterMembership = useMemo(
    () => (graph ? graphChapterMembership(graph) : new Map<string, string>()),
    [graph],
  );
  const selectedObjectiveConcept = selectedNode
    ? (objectiveConceptByKey.get(selectedNode.conceptKey) ?? null)
    : null;
  const selectedChapterObjectives = useMemo(() => {
    if (!selectedNode || selectedNode.type !== "CHAPTER" || !graph) return [];
    const codes = new Set<string>();
    for (const node of graph.nodes) {
      if (
        node.type === "KNOWLEDGE_POINT" &&
        chapterMembership.get(node.key) === selectedNode.key
      ) {
        const mapped = objectiveConceptByKey.get(node.conceptKey);
        for (const link of mapped?.links ?? []) {
          codes.add(link.objectiveCode);
        }
      }
    }
    return [...codes].sort((a, b) =>
      a.localeCompare(b, "zh-CN", { numeric: true }),
    );
  }, [selectedNode, graph, chapterMembership, objectiveConceptByKey]);
  const uncoveredPoints =
    coverage?.points.filter((point) => point.questionCount === 0) ?? [];
  const pendingDiff = useMemo(
    () =>
      graph && state?.published.current
        ? changeCount(state.published.current.structure, graph)
        : null,
    [graph, state?.published],
  );
  const pendingDiffTotal = pendingDiff
    ? pendingDiff.nodes.added +
      pendingDiff.nodes.removed +
      pendingDiff.nodes.modified +
      pendingDiff.edges.added +
      pendingDiff.edges.removed +
      pendingDiff.edges.modified
    : 0;
  const filteredWorkbenchEdges = useMemo(
    () =>
      (graph?.edges ?? []).filter(
        (edge) => edgeFilterType === "ALL" || edge.type === edgeFilterType,
      ),
    [edgeFilterType, graph?.edges],
  );
  async function generate() {
    setBusy(true);
    setError(null);
    setNotice(null);
    setWarning(null);
    const query =
      hasReadyGraphDraft && state?.draft
        ? "?regenerate=" + encodeURIComponent(state.draft.id)
        : "";
    const result = await requestApi<{ draft: State["draft"] }>(
      `/api/teacher/courses/${courseId}/knowledge-graph${query}`,
      { method: "POST" },
    );
    setBusy(false);
    if (!result.success) {
      setNotice(null);
      return setError(apiFailureMessage(result));
    }
    setGraph(null);
    setDirty(false);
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
    (key: string, initialTab?: "props" | "questions") => {
      if (!nodes.some((node) => node.key === key)) {
        setQuery("");
        setChapterKey("ALL");
      }
      const target = graph?.nodes.find((node) => node.key === key);
      if (target && target.type !== "KNOWLEDGE_POINT") {
        setDrawerTab("props");
      } else if (initialTab) {
        setDrawerTab(initialTab);
      }
      setSelectedKey(key);
    },
    [graph?.nodes, nodes],
  );
  const stepSelectedNode = useCallback(
    (delta: -1 | 1) => {
      if (nodes.length === 0) return;
      const baseIndex = selectedNodeIndex >= 0 ? selectedNodeIndex : 0;
      const nextIndex = (baseIndex + delta + nodes.length) % nodes.length;
      const nextNode = nodes[nextIndex];
      if (!nextNode) return;
      if (nextNode.type !== "KNOWLEDGE_POINT") {
        setDrawerTab("props");
      }
      setSelectedKey(nextNode.key);
    },
    [nodes, selectedNodeIndex],
  );
  function toggleBelowTab(tab: "edges" | "history") {
    if (belowPanelOpen && belowTab === tab) {
      setBelowPanelOpen(false);
    } else {
      setBelowTab(tab);
      setBelowPanelOpen(true);
    }
  }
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
            当前正式图谱中没有此知识点，请返回内容覆盖检查。
          </p>
        )}
      </section>
    );
  }
  const generating =
    ["PENDING", "PROCESSING", "RUNNING"].includes(state?.draft?.status ?? "") ||
    state?.draft?.aiEnhancementStatus === "PROCESSING";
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
    <section className="space-y-5 pb-24" aria-live="polite">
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
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0369a1] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#075985]"
              href={`/teacher/courses/${courseId}/syllabus`}
            >
              前往发布教学大纲
              <ArrowRight className="size-4" />
            </Link>
          ) : (
            <button
              className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-sky-700 px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-sky-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 disabled:cursor-not-allowed disabled:opacity-60"
              disabled={busy || generating || !state?.sourceSyllabusStructureId}
              onClick={() =>
                hasReadyGraphDraft ? setRegenerateOpen(true) : void generate()
              }
              type="button"
            >
              <Sparkles className="size-4" />
              {generating
                ? "图谱生成中…"
                : busy
                  ? "处理中…"
                  : hasReadyGraphDraft ||
                      state?.published.current ||
                      state?.draft?.status === "FAILED"
                    ? "重新生成知识图谱"
                    : "生成知识图谱"}
            </button>
          )}
        </div>

        {state?.draft?.status === "SUCCEEDED" &&
          !!state.ignoredPrerequisites && (
            <p
              role="status"
              className="mt-3 rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-900"
            >
              已跳过 {state.ignoredPrerequisites}{" "}
              条指向自身或重复的先修关系。请在发布前核对知识点之间的关系。
            </p>
          )}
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
          <TaskProgressStrip
            className="sl-fade-slide mt-4"
            hint="正在基于正式教学大纲构建章节与知识点结构，完成后自动展示可审核图谱…"
            label="知识图谱生成中…"
            progress={Math.max(
              0,
              Math.min(100, Math.round(state.draft.progress ?? 0)),
            )}
            tone="brand"
          />
        ) : state?.draft?.aiEnhancementStatus === "PROCESSING" ? (
          <TaskProgressStrip
            className="sl-fade-slide mt-4"
            hint="正在补充知识点教学重点、能力关联与前置依赖建议，完成后自动刷新视图…"
            label="AI 正在增强知识图谱关系与说明…"
            tone="ai"
          />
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
        <div className="bg-card rounded-xl border border-slate-200/90 px-4 py-3 shadow-[var(--shadow-card)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-baseline gap-2.5">
              <h3 className="text-sm font-semibold text-slate-900">
                正式图谱题库覆盖
              </h3>
              <span className="text-xs font-medium text-slate-600 tabular-nums">
                v{coverage.versionNumber} ·{" "}
                <strong className="text-slate-900">
                  {coverage.points.length - uncoveredPoints.length} /{" "}
                  {coverage.points.length}
                </strong>{" "}
                个知识点已有题目
                {coverage.points.length
                  ? `（${Math.round(((coverage.points.length - uncoveredPoints.length) / coverage.points.length) * 100)}%）`
                  : ""}
              </span>
            </div>
            <span className="text-[11px] text-slate-500">
              统计您可管理的题目；草稿与已停用题仍可维护关联，作业与推荐沿用原有规则。
            </span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full bg-emerald-500 transition-[width] duration-300"
              style={{
                width: `${coverage.points.length ? ((coverage.points.length - uncoveredPoints.length) / coverage.points.length) * 100 : 0}%`,
              }}
            />
          </div>
          {uncoveredPoints.length ? (
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2.5">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-800">
                <span
                  aria-hidden="true"
                  className="size-1.5 rounded-full bg-amber-500"
                />
                待补题（{uncoveredPoints.length}）：
              </span>
              {(showAllUncovered
                ? uncoveredPoints
                : uncoveredPoints.slice(0, 6)
              ).map((point) => {
                const node = graph?.nodes.find(
                  (item) => item.conceptKey === point.conceptKey,
                );
                return (
                  <button
                    key={point.conceptId}
                    type="button"
                    disabled={!node}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50/80 px-2.5 py-0.5 text-xs font-medium text-amber-900 transition-colors hover:border-[#bae6fd] hover:bg-[#f0f9ff] hover:text-[#0369a1] disabled:border-slate-200 disabled:bg-slate-50 disabled:text-slate-400"
                    title={
                      node
                        ? "定位知识点并关联题目"
                        : "当前审核稿未包含该正式知识点"
                    }
                    onClick={() => {
                      if (node) handleSelectNode(node.key, "questions");
                    }}
                  >
                    <span>{point.name}</span>
                    {node ? (
                      <ArrowRight aria-hidden="true" className="size-3" />
                    ) : null}
                  </button>
                );
              })}
              {uncoveredPoints.length > 6 ? (
                <button
                  type="button"
                  onClick={() => setShowAllUncovered((prev) => !prev)}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-xs font-medium text-slate-600 transition-colors hover:border-[#bae6fd] hover:text-[#0369a1]"
                >
                  {showAllUncovered
                    ? "收起"
                    : `+ 查看其余 ${uncoveredPoints.length - 6} 个`}
                </button>
              ) : null}
            </div>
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
              <p className="text-muted-foreground text-xs tabular-nums">
                当前显示 {nodes.length} 个节点 · {edges.length} 条关系（共{" "}
                {graph.nodes.length} 个节点 · {graph.edges.length} 条关系）
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="筛选关系类型"
                className="inline-flex flex-wrap items-center gap-0.5 rounded-[5px] border border-slate-200 bg-slate-100/90 p-0.5"
              >
                {(
                  [
                    ["ALL", "全部关系"],
                    ...(Object.entries(edgeTypeLabel) as Array<
                      [keyof typeof edgeTypeLabel, string]
                    >),
                  ] as const
                ).map(([value, label]) => {
                  const active = edgeType === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setEdgeType(value)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                        active
                          ? "bg-white text-[#0369a1] shadow-xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
              <select
                aria-label="按章节筛选"
                className="border-input max-w-60 rounded-xl border bg-white px-3 py-1.5 text-xs sm:text-sm"
                value={chapterKey}
                onChange={(event) => {
                  setChapterKey(event.target.value);
                  setSelectedKey(null);
                }}
              >
                <option value="ALL">全部章节</option>
                {chapters.map((chapter, index) => (
                  <option key={chapter.key} value={chapter.key}>
                    {formatChapterTitle(chapter.name, index)}
                  </option>
                ))}
              </select>
              <label className="border-input flex items-center gap-1.5 rounded-xl border bg-white px-2.5 py-1.5 text-xs sm:text-sm">
                <Search className="size-3.5 text-slate-400" />
                <input
                  className="w-36 outline-none sm:w-44"
                  placeholder="搜索编码或名称"
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setSelectedKey(null);
                  }}
                />
                {query ? (
                  <button
                    type="button"
                    aria-label="清除搜索"
                    onClick={() => {
                      setQuery("");
                      setSelectedKey(null);
                    }}
                    className="rounded p-0.5 text-slate-400 hover:text-slate-700"
                  >
                    <X className="size-3.5" />
                  </button>
                ) : null}
              </label>
            </div>
          </div>
          <div
            className={`mt-4 grid min-w-0 items-stretch gap-3.5 transition-[grid-template-columns] duration-200 ${
              selectedNode
                ? directoryCollapsed
                  ? "lg:grid-cols-[3rem_minmax(0,1fr)_22rem] xl:grid-cols-[3rem_minmax(0,1fr)_25rem] 2xl:grid-cols-[3rem_minmax(0,1fr)_27rem]"
                  : "lg:grid-cols-[13rem_minmax(0,1fr)_21rem] xl:grid-cols-[13.5rem_minmax(0,1fr)_24rem] 2xl:grid-cols-[14.5rem_minmax(0,1fr)_26rem]"
                : directoryCollapsed
                  ? "lg:grid-cols-[3rem_minmax(0,1fr)]"
                  : "lg:grid-cols-[15rem_minmax(0,1fr)]"
            }`}
          >
            <aside
              className="flex min-w-0 flex-col overflow-hidden rounded-[10px] border border-slate-200 bg-white"
              aria-label="章节与知识点目录"
            >
              {directoryCollapsed ? (
                <button
                  aria-expanded={false}
                  aria-label="展开节点目录"
                  className="flex h-full min-h-12 w-full flex-row items-center justify-center gap-2 bg-slate-50/70 px-2 py-3 text-xs font-medium text-slate-600 transition-colors hover:bg-sky-50 hover:text-sky-800 lg:flex-col lg:justify-start lg:py-4"
                  onClick={() => setDirectoryCollapsed(false)}
                  title="展开节点目录"
                  type="button"
                >
                  <PanelLeftOpen className="size-4 shrink-0" />
                  <span className="lg:tracking-widest lg:[writing-mode:vertical-rl]">
                    展开目录
                  </span>
                </button>
              ) : (
                <>
                  <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/90 px-3 py-2">
                    <span className="text-xs font-semibold text-slate-700">
                      目录导航
                    </span>
                    <button
                      aria-expanded={true}
                      aria-label="收起节点目录"
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 transition-colors hover:border-sky-300 hover:text-sky-700"
                      onClick={() => setDirectoryCollapsed(true)}
                      title="收起目录，扩大图谱视野"
                      type="button"
                    >
                      <PanelLeftClose className="size-3.5" />
                      收起
                    </button>
                  </div>
                  <div className="min-h-0 flex-1">
                    <KnowledgeGraphDirectory
                      graph={graph}
                      nodes={nodes}
                      selectedKey={selectedKey}
                      counts={questionCountByPoint}
                      onSelect={(key) => handleSelectNode(key)}
                    />
                  </div>
                </>
              )}
            </aside>
            <div className="min-w-0 space-y-3">
              <KnowledgeGraphCanvas
                structure={graph}
                edges={edges}
                nodes={nodes}
                onSelect={(key) => handleSelectNode(key)}
                onClearSelection={() => setSelectedKey(null)}
                questionCountByPoint={questionCountByPoint}
                selectedKey={selectedKey}
              />
            </div>

            {/* 图谱右侧真分栏详情面板：参与网格布局挤压画布，ResizeObserver 自动居中 3D 球且零遮挡 */}
            {selectedNode ? (
              <aside
                aria-label="节点详情与绑题"
                className="flex min-w-0 flex-col overflow-hidden rounded-[10px] border border-slate-200/90 bg-white shadow-[var(--shadow-card)] lg:max-h-[780px]"
              >
                <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-200 bg-slate-50/90 px-4 py-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge tone="info">{selectedNode.code}</StatusBadge>
                      <StatusBadge tone="neutral">
                        {nodeTypeLabel[selectedNode.type]}
                      </StatusBadge>
                    </div>
                    <h4
                      className="truncate text-sm font-semibold text-slate-900"
                      title={selectedNode.name}
                    >
                      {selectedNode.name}
                    </h4>
                  </div>
                  <button
                    aria-label="关闭节点详情"
                    className="inline-flex size-7 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
                    onClick={() => setSelectedKey(null)}
                    title="关闭抽屉（Esc）"
                    type="button"
                  >
                    <X className="size-4" />
                  </button>
                </div>

                <div
                  aria-label="节点抽屉子标签切换"
                  className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4"
                  role="tablist" onKeyDown={moveTabFocus}
                >
                  <div className="flex items-center gap-5">
                    <button
                      aria-selected={drawerTab === "props"}
                      tabIndex={drawerTab === "props" ? 0 : -1}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-2.5 text-xs transition-colors ${
                        drawerTab === "props"
                          ? "bg-brand-soft text-brand-strong font-semibold"
                          : "font-medium text-slate-500 hover:text-slate-900"
                      }`}
                      onClick={() => setDrawerTab("props")}
                      role="tab"
                      type="button"
                    >
                      节点属性与溯源
                    </button>
                    {selectedNode.type === "KNOWLEDGE_POINT" ? (
                      <button
                        aria-selected={drawerTab === "questions"}
                        tabIndex={drawerTab === "questions" ? 0 : -1}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-2.5 text-xs transition-colors ${
                          drawerTab === "questions"
                            ? "bg-brand-soft text-brand-strong font-semibold"
                            : "font-medium text-slate-500 hover:text-slate-900"
                        }`}
                        onClick={() => setDrawerTab("questions")}
                        role="tab"
                        type="button"
                      >
                        <span>关联题目</span>
                        <span
                          className={`inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] tabular-nums ${
                            drawerTab === "questions"
                              ? "bg-sky-100 text-sky-800"
                              : "bg-slate-100 text-slate-600"
                          }`}
                        >
                          {selectedPoint?.questionCount ?? 0}
                        </span>
                      </button>
                    ) : null}
                  </div>
                  {selectedNode.type !== "KNOWLEDGE_POINT" ? (
                    <span className="text-[11px] text-slate-400">
                      仅知识点支持关联题目
                    </span>
                  ) : null}
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto p-4">
                  {drawerTab === "props" ||
                  selectedNode.type !== "KNOWLEDGE_POINT" ? (
                    <div className="space-y-3.5 text-sm">
                      <label className="block space-y-1">
                        <span className="text-xs font-medium text-slate-600">
                          名称
                          <FieldRequirement />
                        </span>
                        <input
                          className="w-full rounded-[8px] border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:ring-2 focus:ring-sky-500/15 focus:outline-none"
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
                        <span className="text-xs font-medium text-slate-600">
                          说明
                          <FieldRequirement optional />
                        </span>
                        <AutoResizeTextarea
                          className="min-h-24 w-full rounded-[8px] border border-slate-200 bg-white px-3 py-2 text-sm leading-6 text-slate-900 focus:border-sky-500 focus:ring-2 focus:ring-sky-500/15 focus:outline-none"
                          minRows={3}
                          placeholder="补充该节点的教学内容边界、核心要点或先修说明"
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
                        <div className="space-y-1.5">
                          <span className="block text-xs font-medium text-slate-600">
                            教学标记
                          </span>
                          <div className="flex flex-wrap gap-2.5">
                            <label
                              className={`inline-flex cursor-pointer items-center gap-2 rounded-[8px] border px-3 py-1.5 text-xs font-medium transition-colors ${
                                selectedNode.isKeyTopic
                                  ? "border-sky-300 bg-sky-50 text-sky-800"
                                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                              }`}
                            >
                              <input
                                checked={selectedNode.isKeyTopic}
                                className="size-3.5 accent-sky-700"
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
                            <label
                              className={`inline-flex cursor-pointer items-center gap-2 rounded-[8px] border px-3 py-1.5 text-xs font-medium transition-colors ${
                                selectedNode.isDifficultTopic
                                  ? "border-amber-300 bg-amber-50 text-amber-800"
                                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                              }`}
                            >
                              <input
                                checked={selectedNode.isDifficultTopic}
                                className="size-3.5 accent-amber-600"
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
                        </div>
                      ) : null}

                      <div className="grid gap-2 pt-1 sm:grid-cols-2">
                        <div className="rounded-[8px] border border-slate-200/80 bg-slate-50/70 px-3 py-2">
                          <p className="text-[11px] text-slate-400">来源</p>
                          <p className="mt-0.5 text-xs font-medium text-slate-800">
                            {sourceLabel[selectedNode.sourceType]}
                          </p>
                        </div>
                        <div className="rounded-[8px] border border-slate-200/80 bg-slate-50/70 px-3 py-2">
                          <p className="text-[11px] text-slate-400">大纲原文</p>
                          <p className="mt-0.5 text-xs font-medium text-slate-800">
                            {selectedNode.sourceRefs
                              .map((ref) => "第 " + ref.page + " 页")
                              .join("、") || "无大纲证据"}
                          </p>
                        </div>
                      </div>

                      <div className="rounded-[8px] border border-sky-200/80 bg-sky-50/40 p-3">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-sky-900">
                            目标映射（OBJ）
                          </p>
                          <Link
                            className="text-[11px] font-medium text-sky-700 hover:underline"
                            href={withTeacherReturnOrigin(
                              `/teacher/courses/${courseId}/objective-map`,
                              {
                                type: "course-subpage",
                                courseId,
                                subpage: "knowledge-graph",
                              },
                            )}
                          >
                            目标映射矩阵 →
                          </Link>
                        </div>
                        {selectedNode.type === "COURSE" ? (
                          <p className="mt-1.5 text-xs text-slate-700">
                            {(objectiveMap?.objectives.length
                              ? objectiveMap.objectives.map((o) => o.code)
                              : selectedNode.objectiveMappings
                            ).join("、") || "暂无正式大纲目标"}
                          </p>
                        ) : selectedNode.type === "CHAPTER" ? (
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {selectedChapterObjectives.length ? (
                              selectedChapterObjectives.map((code) => (
                                <span
                                  key={code}
                                  className="rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[11px] font-medium text-violet-800"
                                >
                                  {code}
                                </span>
                              ))
                            ) : (
                              <span className="text-xs text-slate-500">
                                本章下属知识点暂未映射到课程目标
                              </span>
                            )}
                          </div>
                        ) : !selectedPoint ? (
                          <p className="mt-1.5 text-xs text-slate-500">
                            该知识点尚未发布到正式图谱，发布后即可自动推断或手动指定课程目标。
                          </p>
                        ) : !objectiveMap?.objectives.length ? (
                          <p className="mt-1.5 text-xs text-slate-500">
                            当前课程尚未发布含课程目标（OBJ）的正式大纲。
                          </p>
                        ) : (
                          <div className="mt-2 space-y-2">
                            {selectedObjectiveConcept?.links.length ? (
                              <div className="space-y-1.5">
                                {selectedObjectiveConcept.links.map((link) => {
                                  const busyKey = `${selectedPoint.conceptId}:${link.objectiveCode}`;
                                  const isManual =
                                    link.source === "MANUAL" &&
                                    !link.needsReview;
                                  return (
                                    <div
                                      key={link.id}
                                      className="flex items-center justify-between gap-2 rounded-md border border-slate-200/80 bg-white px-2.5 py-1.5"
                                    >
                                      <div className="min-w-0">
                                        <span
                                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                                            isManual
                                              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                                              : "border-amber-200 bg-amber-50 text-amber-800"
                                          }`}
                                        >
                                          {link.objectiveCode} ·{" "}
                                          {link.needsReview
                                            ? "旧版待复核"
                                            : isManual
                                              ? "已确认"
                                              : "自动推断"}
                                        </span>
                                        {link.support > 0 ? (
                                          <span className="ml-2 text-[11px] text-slate-500">
                                            题库支持率{" "}
                                            {Math.round(link.support * 100)}%
                                          </span>
                                        ) : null}
                                      </div>
                                      <button
                                        type="button"
                                        disabled={objectiveBusyKey === busyKey}
                                        onClick={() =>
                                          void handleNodeObjectiveAction(
                                            selectedPoint.conceptId,
                                            link.objectiveCode,
                                            isManual ? "remove" : "confirm",
                                          )
                                        }
                                        className="shrink-0 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                                      >
                                        {isManual ? "移除" : "确认"}
                                      </button>
                                    </div>
                                  );
                                })}
                              </div>
                            ) : (
                              <p className="text-xs text-rose-700">
                                暂无目标映射（可在下方直接点击 OBJ 手动指定）
                              </p>
                            )}
                            <div className="border-t border-dashed border-sky-200 pt-2">
                              <p className="mb-1.5 text-[11px] text-slate-500">
                                快捷指定 / 取消（教师确认后同步学生端）：
                              </p>
                              <div className="flex flex-wrap gap-1.5">
                                {objectiveMap.objectives.map((objective) => {
                                  const existing =
                                    selectedObjectiveConcept?.links.find(
                                      (item) =>
                                        item.objectiveCode === objective.code,
                                    );
                                  const isManual =
                                    existing?.source === "MANUAL" &&
                                    !existing.needsReview;
                                  const busyKey = `${selectedPoint.conceptId}:${objective.code}`;
                                  return (
                                    <button
                                      key={objective.code}
                                      type="button"
                                      disabled={objectiveBusyKey === busyKey}
                                      title={objective.title}
                                      onClick={() =>
                                        void handleNodeObjectiveAction(
                                          selectedPoint.conceptId,
                                          objective.code,
                                          isManual ? "remove" : "confirm",
                                        )
                                      }
                                      className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                                        isManual
                                          ? "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                                          : existing
                                            ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                                            : "border-slate-200 bg-white text-slate-600 hover:border-sky-300 hover:text-sky-800"
                                      }`}
                                    >
                                      {isManual
                                        ? `✓ ${objective.code}`
                                        : existing
                                          ? `待确认 ${objective.code}`
                                          : `+ ${objective.code}`}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                            {objectiveNotice ? (
                              <p
                                role="status"
                                className="text-[11px] text-emerald-700"
                              >
                                {objectiveNotice}
                              </p>
                            ) : null}
                          </div>
                        )}
                      </div>

                      {selectedNode.type === "KNOWLEDGE_POINT" ? (
                        <div className="flex items-center justify-between gap-3 rounded-[8px] border border-sky-200/80 bg-sky-50/50 px-3.5 py-2.5">
                          <div className="min-w-0 text-xs text-slate-700">
                            {selectedPoint ? (
                              <span>
                                正式图谱已关联{" "}
                                <strong className="font-semibold text-sky-800 tabular-nums">
                                  {selectedPoint.questionCount}
                                </strong>{" "}
                                道题目
                              </span>
                            ) : (
                              <span>该知识点尚未发布到正式图谱</span>
                            )}
                          </div>
                          <button
                            className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-sky-200 bg-white px-2.5 py-1 text-xs font-medium text-sky-800 transition-colors hover:bg-sky-50"
                            onClick={() => setDrawerTab("questions")}
                            type="button"
                          >
                            维护关联题目
                            <ArrowRight className="size-3.5" />
                          </button>
                        </div>
                      ) : null}
                    </div>
                  ) : coverageLoading && !coverage ? (
                    <p className="py-8 text-center text-sm text-slate-500">
                      正在核对正式知识点…
                    </p>
                  ) : coverageError ? (
                    <p
                      role="alert"
                      className="rounded-[8px] border border-red-200 bg-red-50 p-3 text-sm text-red-700"
                    >
                      {coverageError}{" "}
                      <button
                        type="button"
                        className="font-medium underline"
                        onClick={refreshCoverage}
                      >
                        重新读取
                      </button>
                    </p>
                  ) : selectedPoint && coverage?.graphVersionId ? (
                    <KnowledgePointQuestionPanel
                      key={`${coverage.graphVersionId}:${selectedPoint.conceptId}`}
                      courseId={courseId}
                      embedded
                      graphVersionId={coverage.graphVersionId}
                      onChanged={refreshCoverage}
                      point={selectedPoint}
                      versionHint={`题目关联使用正式图谱 v${coverage.versionNumber} 的“${selectedPoint.name}”。审核稿中的名称或结构修改须发布后才生效。`}
                    />
                  ) : (
                    <div className="rounded-[8px] border border-dashed border-slate-200 bg-slate-50/60 px-4 py-8 text-center">
                      <p className="text-sm font-medium text-slate-800">
                        该知识点尚未进入当前正式图谱
                      </p>
                      <p className="mt-1 text-xs leading-5 text-slate-500">
                        请先保存审核稿并发布知识图谱，再为该知识点关联题目。
                      </p>
                    </div>
                  )}
                </div>

                <div className="flex shrink-0 items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/90 px-4 py-2 text-xs">
                  <span className="hidden text-[11px] text-slate-400 sm:inline">
                    按 Esc 关闭
                  </span>
                  <div className="ml-auto flex items-center gap-1.5">
                    <button
                      aria-label="上一个节点"
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-40"
                      disabled={nodes.length <= 1}
                      onClick={() => stepSelectedNode(-1)}
                      type="button"
                    >
                      <ChevronLeft className="size-3.5" />
                      上一个
                    </button>
                    <span className="min-w-12 text-center text-[11px] text-slate-500 tabular-nums">
                      {selectedNodeIndex >= 0
                        ? `${selectedNodeIndex + 1} / ${nodes.length}`
                        : `— / ${nodes.length}`}
                    </span>
                    <button
                      aria-label="下一个节点"
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-40"
                      disabled={nodes.length <= 1}
                      onClick={() => stepSelectedNode(1)}
                      type="button"
                    >
                      下一个
                      <ChevronRight className="size-3.5" />
                    </button>
                  </div>
                </div>
              </aside>
            ) : null}
          </div>

          {/* 图谱下方轻量两 Tab 可折叠管理条（关系审核与编辑 / 版本差异与历史） */}
          <div className="mt-4 overflow-hidden rounded-[10px] border border-slate-200/90 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50/80 px-4 py-2.5 sm:px-5">
              <div
                aria-label="图谱下方辅助管理面板"
                className="flex flex-wrap items-center gap-2"
                role="tablist" onKeyDown={moveTabFocus}
              >
                <button
                  aria-selected={belowPanelOpen && belowTab === "edges"}
                  tabIndex={belowTab === "edges" ? 0 : -1}
                  className={`inline-flex items-center gap-1.5 rounded-[7px] border px-3 py-1.5 text-xs font-medium transition-colors ${
                    belowPanelOpen && belowTab === "edges"
                      ? "border-sky-300 bg-sky-50 font-semibold text-sky-800"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                  }`}
                  onClick={() => toggleBelowTab("edges")}
                  role="tab"
                  type="button"
                >
                  <span>关系审核与编辑</span>
                  <span
                    className={`inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] tabular-nums ${
                      belowPanelOpen && belowTab === "edges"
                        ? "bg-sky-100 text-sky-800"
                        : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {graph.edges.length}
                  </span>
                </button>
                <button
                  aria-selected={belowPanelOpen && belowTab === "history"}
                  tabIndex={belowTab === "history" ? 0 : -1}
                  className={`inline-flex items-center gap-1.5 rounded-[7px] border px-3 py-1.5 text-xs font-medium transition-colors ${
                    belowPanelOpen && belowTab === "history"
                      ? "border-sky-300 bg-sky-50 font-semibold text-sky-800"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                  }`}
                  onClick={() => toggleBelowTab("history")}
                  role="tab"
                  type="button"
                >
                  <span>版本差异与历史</span>
                  {pendingDiffTotal > 0 ? (
                    <span className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                      有变更
                    </span>
                  ) : state?.published.history.length ? (
                    <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600 tabular-nums">
                      {state.published.history.length}
                    </span>
                  ) : null}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                {selectedNode ? (
                  <span>
                    已选中：
                    <strong className="font-medium text-slate-800">
                      {selectedNode.name}
                    </strong>
                  </span>
                ) : (
                  <span>
                    点击上方目录或图谱节点，在右侧抽屉查看属性与关联题目
                  </span>
                )}
                <button
                  aria-expanded={belowPanelOpen}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
                  onClick={() => setBelowPanelOpen((open) => !open)}
                  type="button"
                >
                  {belowPanelOpen ? (
                    <>
                      收起
                      <ChevronUp className="size-3.5" />
                    </>
                  ) : (
                    <>
                      展开管理
                      <ChevronDown className="size-3.5" />
                    </>
                  )}
                </button>
              </div>
            </div>

            {belowPanelOpen ? (
              <div className="border-t border-slate-200 p-4 sm:p-5">
                {belowTab === "edges" ? (
                  <div className="space-y-4">
                    <div className="grid gap-2.5 rounded-[8px] border border-slate-200/80 bg-slate-50/70 p-3 md:grid-cols-[120px_1fr_1fr_auto]">
                      <select
                        aria-label="新增关系类型"
                        className="min-h-9 rounded-[8px] border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                        value={newEdge.type}
                        onChange={(event) =>
                          setNewEdge((value) => ({
                            ...value,
                            type: event.target.value as
                              "PREREQUISITE" | "RELATED",
                          }))
                        }
                      >
                        <option value="PREREQUISITE">先修</option>
                        <option value="RELATED">相关</option>
                      </select>
                      <select
                        aria-label="新增关系起点"
                        className="min-h-9 rounded-[8px] border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-900"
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
                        className="min-h-9 rounded-[8px] border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-900"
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
                        className="inline-flex min-h-9 items-center justify-center gap-1 rounded-lg bg-[#0369a1] px-3.5 py-1.5 text-sm font-medium text-white transition-colors hover:bg-[#075985]"
                        onClick={addRelationship}
                        type="button"
                      >
                        <Plus className="size-4" />
                        添加关系
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div
                        aria-label="按关系类型筛选"
                        className="flex flex-wrap items-center gap-1.5"
                        role="group"
                      >
                        {(
                          [
                            ["ALL", "全部"],
                            ["CONTAINS", "包含"],
                            ["PREREQUISITE", "先修"],
                            ["RELATED", "相关"],
                          ] as const
                        ).map(([value, label]) => (
                          <button
                            key={value}
                            aria-pressed={edgeFilterType === value}
                            className={`rounded-xl border px-2.5 py-1 text-xs font-medium transition-colors ${
                              edgeFilterType === value
                                ? "border-sky-300 bg-sky-50 text-sky-800"
                                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                            }`}
                            onClick={() => setEdgeFilterType(value)}
                            type="button"
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                      <span className="text-xs text-slate-500 tabular-nums">
                        共 {filteredWorkbenchEdges.length} 条关系 ·
                        包含关系用于维持层级不可移除
                      </span>
                    </div>

                    <div className="overflow-hidden rounded-[8px] border border-slate-200/90">
                      <div className="hidden grid-cols-[90px_1fr_1fr_1.1fr_48px] gap-2.5 border-b border-slate-200/80 bg-slate-50/80 px-3.5 py-2.5 text-xs font-semibold text-slate-600 md:grid">
                        <span>关系类型</span>
                        <span>起点知识点</span>
                        <span>终点知识点</span>
                        <span>关系说明</span>
                        <span className="text-center">操作</span>
                      </div>
                      <div className="max-h-80 divide-y divide-slate-100 overflow-auto bg-white">
                        {filteredWorkbenchEdges.length > 0 ? (
                          filteredWorkbenchEdges.map((edge) => (
                            <div
                              className="grid items-center gap-2.5 px-3.5 py-2.5 text-sm md:grid-cols-[90px_1fr_1fr_1.1fr_48px]"
                              key={edge.key}
                            >
                              <StatusBadge
                                tone={
                                  edge.type === "PREREQUISITE"
                                    ? "info"
                                    : edge.type === "RELATED"
                                      ? "warning"
                                      : "neutral"
                                }
                              >
                                {edgeTypeLabel[edge.type]}
                              </StatusBadge>
                              <span className="truncate text-slate-800">
                                {graph.nodes.find(
                                  (node) => node.key === edge.from,
                                )?.name ?? edge.from}
                              </span>
                              <span className="truncate text-slate-800">
                                {graph.nodes.find(
                                  (node) => node.key === edge.to,
                                )?.name ?? edge.to}
                              </span>
                              <input
                                aria-label="关系说明"
                                className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-sky-500 focus:outline-none"
                                placeholder="补充关系说明"
                                value={edge.description ?? ""}
                                onChange={(event) =>
                                  updateEdgeDescription(
                                    edge.key,
                                    event.target.value,
                                  )
                                }
                              />
                              <div className="flex justify-center">
                                <button
                                  aria-label="移除关系"
                                  className="rounded-xl border border-slate-200 p-1.5 text-red-600 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-30"
                                  disabled={edge.type === "CONTAINS"}
                                  onClick={() => removeEdge(edge.key)}
                                  title={
                                    edge.type === "CONTAINS"
                                      ? "包含关系用于维持图谱层级，不能直接移除"
                                      : "移除关系"
                                  }
                                  type="button"
                                >
                                  <Trash2 className="size-4" />
                                </button>
                              </div>
                            </div>
                          ))
                        ) : (
                          <p className="px-4 py-6 text-center text-xs text-slate-500">
                            当前筛选类型下暂无知识点关系。
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="grid gap-4 lg:grid-cols-2">
                    <div className="rounded-[10px] border border-slate-200/90 bg-slate-50/50 p-4">
                      <h4 className="text-sm font-semibold text-slate-900">
                        发布前版本差异预览
                      </h4>
                      {pendingDiff && state?.published.current ? (
                        <>
                          <p className="mt-1 text-xs text-slate-500">
                            对比当前正式版本 v
                            {state.published.current.versionNumber}
                            ，统计待发布的节点与关系变更。
                          </p>
                          <div className="mt-3 space-y-3">
                            <div>
                              <p className="text-xs font-medium text-slate-600">
                                节点变更
                              </p>
                              <div className="mt-1.5 grid grid-cols-3 gap-2">
                                <div className="rounded-[8px] border border-slate-200 bg-white px-3 py-2 text-center">
                                  <span className="block text-[11px] text-slate-500">
                                    新增
                                  </span>
                                  <strong className="mt-0.5 block text-base text-emerald-700 tabular-nums">
                                    +{pendingDiff.nodes.added}
                                  </strong>
                                </div>
                                <div className="rounded-[8px] border border-slate-200 bg-white px-3 py-2 text-center">
                                  <span className="block text-[11px] text-slate-500">
                                    修改
                                  </span>
                                  <strong className="mt-0.5 block text-base text-sky-700 tabular-nums">
                                    {pendingDiff.nodes.modified}
                                  </strong>
                                </div>
                                <div className="rounded-[8px] border border-slate-200 bg-white px-3 py-2 text-center">
                                  <span className="block text-[11px] text-slate-500">
                                    移除
                                  </span>
                                  <strong className="mt-0.5 block text-base text-slate-700 tabular-nums">
                                    {pendingDiff.nodes.removed}
                                  </strong>
                                </div>
                              </div>
                            </div>
                            <div>
                              <p className="text-xs font-medium text-slate-600">
                                关系变更
                              </p>
                              <div className="mt-1.5 grid grid-cols-3 gap-2">
                                <div className="rounded-[8px] border border-slate-200 bg-white px-3 py-2 text-center">
                                  <span className="block text-[11px] text-slate-500">
                                    新增
                                  </span>
                                  <strong className="mt-0.5 block text-base text-emerald-700 tabular-nums">
                                    +{pendingDiff.edges.added}
                                  </strong>
                                </div>
                                <div className="rounded-[8px] border border-slate-200 bg-white px-3 py-2 text-center">
                                  <span className="block text-[11px] text-slate-500">
                                    修改
                                  </span>
                                  <strong className="mt-0.5 block text-base text-sky-700 tabular-nums">
                                    {pendingDiff.edges.modified}
                                  </strong>
                                </div>
                                <div className="rounded-[8px] border border-slate-200 bg-white px-3 py-2 text-center">
                                  <span className="block text-[11px] text-slate-500">
                                    移除
                                  </span>
                                  <strong className="mt-0.5 block text-base text-slate-700 tabular-nums">
                                    {pendingDiff.edges.removed}
                                  </strong>
                                </div>
                              </div>
                            </div>
                          </div>
                        </>
                      ) : (
                        <p className="mt-2 text-xs leading-5 text-slate-500">
                          尚未发布正式知识图谱，首次发布后将在此展示后续修订与线上版本的差异明细。
                        </p>
                      )}
                    </div>

                    <div className="rounded-[10px] border border-slate-200/90 bg-white p-4">
                      <h4 className="text-sm font-semibold text-slate-900">
                        正式版本历史（{state?.published.history.length ?? 0}）
                      </h4>
                      <p className="mt-1 text-xs text-slate-500">
                        已发布的正式图谱版本不可变，历史作业与学情画像始终绑定对应版本。
                      </p>
                      {state?.published.history.length ? (
                        <ul className="mt-3 space-y-2 text-sm">
                          {state.published.history.map((item) => (
                            <li
                              className="flex items-center justify-between gap-2 rounded-[8px] border border-slate-200/80 bg-slate-50/50 px-3 py-2"
                              key={item.id}
                            >
                              <span className="font-medium text-slate-800">
                                正式 v{item.versionNumber}
                              </span>
                              <StatusBadge
                                tone={
                                  item.isSourceCurrent ? "success" : "warning"
                                }
                              >
                                {item.isSourceCurrent ? "当前大纲" : "历史大纲"}
                              </StatusBadge>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="mt-3 rounded-[8px] border border-dashed border-slate-200 px-3 py-5 text-center text-xs text-slate-500">
                          暂无已发布的正式知识图谱版本。
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ) : null}
          </div>

          <div className="sticky bottom-3 z-20 mt-5 flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-slate-200/90 bg-white/95 px-4 py-3 shadow-[0_10px_28px_-14px_rgba(15,23,42,0.22)] backdrop-blur">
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
              {pendingDiff && pendingDiffTotal > 0 ? (
                <button
                  className="inline-flex items-center rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[11px] font-medium text-sky-800 transition-colors hover:bg-sky-100"
                  onClick={() => {
                    setBelowTab("history");
                    setBelowPanelOpen(true);
                  }}
                  type="button"
                >
                  待发布变更：+{pendingDiff.nodes.added} 节点 ·{" "}
                  {pendingDiff.nodes.modified} 修改 · +{pendingDiff.edges.added}{" "}
                  关系
                </button>
              ) : null}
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
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0369a1] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#075985] disabled:opacity-50"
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
                ? "点击上方生成按钮，系统将根据正式大纲构建章节和知识点图谱。"
                : "请先完成第 1 步「教学大纲」的解析与发布，再回到此处生成知识图谱。"
            }
            icon={GitBranch}
            title="尚无知识图谱草稿"
          />
        </div>
      ) : null}
      {!graph && state?.published.history.length ? (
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
            <span className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700">
              {graph.nodes.length} 个节点
            </span>
            <span className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700">
              {graph.edges.length} 条关系
            </span>
          </div>
        ) : null}
      </ConfirmDialog>

      <ConfirmDialog
        busy={busy}
        cancelLabel="取消"
        confirmLabel="重新生成"
        onCancel={() => setRegenerateOpen(false)}
        onConfirm={() => {
          setRegenerateOpen(false);
          void generate();
        }}
        open={regenerateOpen}
        title="重新生成知识图谱？"
        tone="warning"
      >
        <p>
          将根据当前正式大纲重新生成草稿。当前草稿的人工调整不会带入新草稿，已发布的图谱保持不变。
        </p>
        {dirty && <p>尚未保存的修改将丢失。</p>}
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
