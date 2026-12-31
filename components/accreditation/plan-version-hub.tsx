"use client";
import { planRows, planColumns } from "@/services/accreditation/plan-workbook";

import { useMemo, useRef, useState, type ChangeEvent } from "react";
import { AdminModal } from "@/components/ui/admin-modal";
import { adminConfirm } from "@/components/ui/admin-dialog";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Download,
  Eye,
  FileArchive,
  FileStack,
  FileText,
  Layers,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Unlock,
  Upload,
  UploadCloud,
  UserCheck,
} from "lucide-react";
import { resolveCyclePlan } from "@/services/accreditation/helpers";
import type { Cycle, Plan, State } from "@/services/accreditation/schemas";

type CourseCategory = "CORE" | "PRACTICE" | "PUBLIC";

interface TeacherOption {
  id: string;
  name: string;
}

interface ParsedSyllabusDraft {
  courseName: string;
  fileName: string;
  summary: string;
  goals: { id: string; name: string }[];
  usedAi: boolean;
  teacherId: string;
  category: CourseCategory;
  rawFile?: File;
}

interface PlanPreviewData {
  hasOriginalFile: boolean;
  fileName: string;
  size: number | null;
  updatedAt: string | null;
  version: string;
  threshold: number;
  requirements: string[];
  pointCount: number;
  courseCount: number;
  textPreview: string;
}

interface SyllabusPreviewData {
  courseName: string;
  hasOriginalFile: boolean;
  fileName: string;
  size: number | null;
  updatedAt: string | null;
  fromBundle: boolean;
  summary: string;
  goals: Array<{ id: string; name: string }>;
  linkedPoints: string[];
  markdown: string;
}

interface BundlePreviewData {
  totalCourses: number;
  includedCount: number;
  items: Array<{
    courseName: string;
    fileName: string;
    hasOriginalFile: boolean;
    fromBundle: boolean;
    goalCount: number;
  }>;
  markdown: string;
}

interface BundleSplitItem {
  detectedCourseName: string;
  matchedCourse: string;
  sectionTitle: string;
  summary: string;
  content: string;
  goals: Array<{ id: string; name: string }>;
}

const btn =
  "inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800 disabled:cursor-not-allowed disabled:opacity-40";
const primaryBtn =
  "inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-700 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-40";
const aiBtn =
  "inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-sky-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-40";

const PUBLIC_COURSE_PATTERN =
  /高等数学|大学物理|大学英语|体育|思政|思想道德|中国近现代史|马克思主义|习近平|毛泽东|形势与政策|军事|心理|创新创业|劳动教育|职业规划|线性代数|概率论|复变函数|物理实验/i;
const PRACTICE_COURSE_PATTERN =
  /课程设计|实习|实训|毕业设计|毕业论文|综合实践|实验|竞赛/i;

export function inferCourseCategory(
  name: string,
  saved?: CourseCategory,
): CourseCategory {
  if (saved) return saved;
  if (PUBLIC_COURSE_PATTERN.test(name)) return "PUBLIC";
  if (PRACTICE_COURSE_PATTERN.test(name)) return "PRACTICE";
  return "CORE";
}

const CATEGORY_META: Record<
  CourseCategory,
  { label: string; badgeClass: string; desc: string }
> = {
  CORE: {
    label: "本院核心课",
    badgeClass: "bg-sky-50 text-sky-800 ring-1 ring-sky-200",
    desc: "自动同步至教师端「课程管理」",
  },
  PRACTICE: {
    label: "本院实践环节",
    badgeClass: "bg-indigo-50 text-indigo-800 ring-1 ring-indigo-200",
    desc: "自动同步至教师端「课程管理」",
  },
  PUBLIC: {
    label: "外院公共课",
    badgeClass: "bg-slate-100 text-slate-600 ring-1 ring-slate-200",
    desc: "仅收成绩，不向本院教师下发建课",
  },
};

function formatBytes(size: number | null): string {
  if (!size || size <= 0) return "";
  if (size >= 1024 * 1024) return `${(size / 1024 / 1024).toFixed(2)} MB`;
  return `${Math.max(1, Math.round(size / 1024))} KB`;
}

export function PlanVersionHub({
  workspaceId,
  state,
  cycles,
  currentCycle,
  teachers,
  showDetail,
  busy,
  locked,
  onSelectCycle,
  onApplyParsedPlan,
  onExportPlan,
  onFinalizePlan,
  onGoWizard,
  onSyncCourseSyllabus,
  onGoInstances,
}: {
  workspaceId: string;
  state: State;
  cycles: Cycle[];
  currentCycle?: Cycle;
  teachers: TeacherOption[];
  showDetail: boolean;
  busy: boolean;
  locked: boolean;
  onSelectCycle: (cycleId: string | null) => void;
  onApplyParsedPlan?: (
    targetCycleId: string,
    parsed: {
      source: string;
      planOriginal?: Plan["planOriginal"];
      name?: string;
      version?: string;
      requirements: string[];
      points: Plan["points"];
      courses: Plan["courses"];
    },
  ) => Promise<boolean>;
  onExportPlan: (
    targetCycleId: string,
    kind: "方案" | "大纲",
    download: () => void,
  ) => void;
  onFinalizePlan: (mode: "lock" | "unlock", reason: string) => Promise<boolean>;
  onSyncCourseSyllabus: (payload: {
    cycleId?: string;
    targetCourse: string;
    category?: CourseCategory;
    teacherId?: string;
    syllabusName?: string;
    syllabusSummary?: string;
    goals?: { id: string; name: string }[];
    syncToTeacherCourse?: boolean;
    reason: string;
  }) => Promise<boolean>;
  onGoWizard?: () => void;
  onGoPoints?: () => void;
  onGoInstances?: (cycleId?: string) => void;
}) {
  const [boardStatusFilter, setBoardStatusFilter] = useState<
    "ALL" | "DRAFT" | "PENDING" | "APPROVED" | "LOCKED"
  >("ALL");
  const [boardVersionFilter, setBoardVersionFilter] = useState("ALL");
  const [boardKeyword, setBoardKeyword] = useState("");
  const [courseFilter, setCourseFilter] = useState<
    "ALL" | "NO_SYLLABUS" | "UNBOUND" | CourseCategory
  >("ALL");
  const [keyword, setKeyword] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  // 原地上传培养方案状态
  const [reuploadingPlan, setReuploadingPlan] = useState(false);
  const [reuploadProgress, setReuploadProgress] = useState(0);
  const [reuploadStage, setReuploadStage] = useState("");
  const planFileInputRef = useRef<HTMLInputElement | null>(null);

  // 原地预览培养方案 / 单课大纲 / 大纲汇总
  const [planPreview, setPlanPreview] = useState<PlanPreviewData | null>(null);
  const [syllabusPreview, setSyllabusPreview] =
    useState<SyllabusPreviewData | null>(null);
  const [bundlePreview, setBundlePreview] = useState<BundlePreviewData | null>(
    null,
  );
  const [loadingPreview, setLoadingPreview] = useState(false);

  // 单课大纲解析与绑定弹窗
  const [parsingCourse, setParsingCourse] = useState<string | null>(null);
  const [syllabusModal, setSyllabusModal] =
    useState<ParsedSyllabusDraft | null>(null);
  const [bindModal, setBindModal] = useState<{
    courseName: string;
    teacherId: string;
    category: CourseCategory;
    syncToTeacherCourse: boolean;
  } | null>(null);

  // 反向：上传大纲汇总并自动拆分弹窗
  const [bundleSplitOpen, setBundleSplitOpen] = useState(false);
  const [bundleSplitFile, setBundleSplitFile] = useState<File | null>(null);
  const [bundleSplitting, setBundleSplitting] = useState(false);
  const [bundleCommitting, setBundleCommitting] = useState(false);
  const [bundleSplitItems, setBundleSplitItems] = useState<BundleSplitItem[]>(
    [],
  );
  const [bundleSplitError, setBundleSplitError] = useState("");

  const activeCycle = currentCycle ?? cycles[0];

  function openDetail(id: string) {
    if (busy) return;
    setStatusMessage("");
    setErrorMessage("");
    onSelectCycle(id);
  }

  const activePlan = useMemo(
    () => activeCycle?.snapshot?.plan ?? resolveCyclePlan(state, activeCycle),
    [state, activeCycle],
  );

  const cycleLocked = Boolean(
    locked ||
    (activeCycle &&
      (activeCycle.locked ||
        activeCycle.phase === "已发布" ||
        activeCycle.phase === "院级审核")),
  );

  const activeApproval =
    activeCycle?.planApproval ??
    (activeCycle?.id === currentCycle?.id ? state.approval : undefined);
  const isFinalized =
    Boolean(activePlan.confirmed) && activeApproval?.status === "已通过";
  const approvalStatusLabel = activeCycle?.locked
    ? "已归档冻结"
    : isFinalized
      ? "已定版生效"
      : activeApproval?.status === "待审核"
        ? "院级审核中"
        : activeApproval?.status === "已退回"
          ? "已退回修订"
          : "草稿修订中";

  const badPointsCount = useMemo(
    () =>
      activePlan.points.filter((pt) => {
        const sum = pt.supports.reduce((acc, s) => acc + s.weight, 0);
        return Math.abs(sum - 1) > 1e-6;
      }).length,
    [activePlan.points],
  );

  const enrichedCourses = useMemo(
    () =>
      activePlan.courses.map((course) => {
        const category = inferCourseCategory(course.name, course.category);
        const linkedPoints = activePlan.points
          .filter((p) => p.supports.some((s) => s.course === course.name))
          .map((p) => p.id);
        return { ...course, effectiveCategory: category, linkedPoints };
      }),
    [activePlan.courses, activePlan.points],
  );

  const syllabusStats = useMemo(() => {
    const total = enrichedCourses.length;
    const uploaded = enrichedCourses.filter(
      (c) => Boolean(c.syllabusName) || c.goals.length > 0,
    ).length;
    const internal = enrichedCourses.filter(
      (c) => c.effectiveCategory !== "PUBLIC",
    );
    const bound = internal.filter(
      (c) => Boolean(c.sourceCourseId) || Boolean(c.teacherId),
    ).length;
    return {
      total,
      uploaded,
      missingSyllabus: total - uploaded,
      internalTotal: internal.length,
      bound,
      unbound: internal.length - bound,
    };
  }, [enrichedCourses]);

  const filteredCourses = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return enrichedCourses.filter((c) => {
      if (
        courseFilter === "NO_SYLLABUS" &&
        (Boolean(c.syllabusName) || c.goals.length > 0)
      ) {
        return false;
      }
      if (
        courseFilter === "UNBOUND" &&
        (c.effectiveCategory === "PUBLIC" ||
          Boolean(c.sourceCourseId) ||
          Boolean(c.teacherId))
      ) {
        return false;
      }
      if (
        (courseFilter === "CORE" ||
          courseFilter === "PRACTICE" ||
          courseFilter === "PUBLIC") &&
        c.effectiveCategory !== courseFilter
      ) {
        return false;
      }
      if (kw) {
        return (
          c.name.toLowerCase().includes(kw) ||
          (c.teacher || "").toLowerCase().includes(kw) ||
          c.linkedPoints.some((p) => p.includes(kw))
        );
      }
      return true;
    });
  }, [enrichedCourses, courseFilter, keyword]);

  function docUrl(kind: string, extraCourse?: string): string {
    const params = new URLSearchParams({
      workspaceId,
      cycleId: activeCycle?.id ?? "",
      kind,
    });
    if (extraCourse) params.set("courseName", extraCourse);
    return `/api/accreditation/documents?${params.toString()}`;
  }

  async function saveRawDocument(
    kind: "plan" | "syllabus",
    file: File,
    courseName?: string,
    textPreview?: string,
  ) {
    if (!activeCycle) return;
    const fd = new FormData();
    fd.append("workspaceId", workspaceId);
    fd.append("cycleId", activeCycle.id);
    fd.append("kind", kind);
    if (courseName) fd.append("courseName", courseName);
    if (textPreview) fd.append("textPreview", textPreview);
    fd.append("file", file);
    await fetch("/api/accreditation/documents", { method: "POST", body: fd });
  }

  const [downloadError, setDownloadError] = useState("");
  const [downloading, setDownloading] = useState(false);
  function planDownloadButton(className: string) {
    return (
      <button
        type="button"
        disabled={downloading}
        className={className}
        onClick={downloadPlan}
      >
        <Download className="size-3.5" />
        {downloading ? "下载中…" : "下载原件"}
      </button>
    );
  }
  async function downloadPlan() {
    if (!activeCycle || downloading) return;
    setDownloading(true);
    setDownloadError("");
    setErrorMessage("");
    try {
      const response = await fetch(docUrl("plan-download"), {
        cache: "no-store",
      });
      const encoded = response.headers
        .get("Content-Disposition")
        ?.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
      if (
        !response.ok ||
        !encoded ||
        response.headers.get("Content-Type")?.includes("json")
      ) {
        const error = await response.json().catch(() => null);
        throw Error(error?.error || "原件不可用，请重新上传培养方案。");
      }
      const link = document.createElement("a");
      link.download = decodeURIComponent(encoded);
      const url = URL.createObjectURL(await response.blob());
      link.href = url;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      onExportPlan(activeCycle.id, "方案", () => {});
    } catch (e) {
      const message = e instanceof Error ? e.message : "下载失败，请重试";
      if (planPreview) setDownloadError(message);
      else setErrorMessage(message);
    } finally {
      setDownloading(false);
    }
  }

  async function handleOpenPlanPreview() {
    setDownloadError("");
    if (!activeCycle) return;
    setLoadingPreview(true);
    setErrorMessage("");
    try {
      const res = await fetch(docUrl("plan-preview"), { cache: "no-store" });
      const json = (await res.json()) as {
        success?: boolean;
        error?: string;
        data?: PlanPreviewData;
      };
      if (!res.ok || !json.success || !json.data) {
        throw new Error(json.error || "读取培养方案预览失败");
      }
      setPlanPreview(json.data);
    } catch (e) {
      setErrorMessage(e instanceof Error ? e.message : "读取培养方案预览失败");
    } finally {
      setLoadingPreview(false);
    }
  }

  async function handleOpenSyllabusPreview(courseName: string) {
    if (!activeCycle) return;
    setLoadingPreview(true);
    setErrorMessage("");
    try {
      const res = await fetch(docUrl("syllabus-preview", courseName), {
        cache: "no-store",
      });
      const json = (await res.json()) as {
        success?: boolean;
        error?: string;
        data?: SyllabusPreviewData;
      };
      if (!res.ok || !json.success || !json.data) {
        throw new Error(json.error || "读取教学大纲预览失败");
      }
      setSyllabusPreview(json.data);
    } catch (e) {
      setErrorMessage(e instanceof Error ? e.message : "读取教学大纲预览失败");
    } finally {
      setLoadingPreview(false);
    }
  }

  async function handleOpenBundlePreview() {
    if (!activeCycle) return;
    setLoadingPreview(true);
    setErrorMessage("");
    try {
      const res = await fetch(docUrl("bundle-preview"), { cache: "no-store" });
      const json = (await res.json()) as {
        success?: boolean;
        error?: string;
        data?: BundlePreviewData;
      };
      if (!res.ok || !json.success || !json.data) {
        throw new Error(json.error || "生成教学大纲汇总预览失败");
      }
      setBundlePreview(json.data);
    } catch (e) {
      setErrorMessage(
        e instanceof Error ? e.message : "生成教学大纲汇总预览失败",
      );
    } finally {
      setLoadingPreview(false);
    }
  }

  async function handleReuploadPlanFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !activeCycle || !onApplyParsedPlan) return;

    if (activeApproval?.status === "待审核") {
      const confirmed = await adminConfirm({
        title: "当前培养方案正在院级审核中",
        message:
          "原地重新上传培养方案将自动撤回当前院级待审状态并恢复草稿，确认继续？",
        confirmLabel: "确认撤回并重传",
        tone: "warning",
      });
      if (!confirmed) return;
    }

    setErrorMessage("");
    setStatusMessage("");
    setReuploadingPlan(true);
    setReuploadProgress(8);
    setReuploadStage(`正在上传《${file.name}》…`);

    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.set("workspaceId", workspaceId);
      const res = await fetch("/api/accreditation/ai/parse-plan", {
        method: "POST",
        headers: { Accept: "text/event-stream" },
        body: fd,
      });

      type ParsedPlanPayload = {
        usedAI: boolean;
        source: string;
        planOriginal?: Plan["planOriginal"];
        name?: string;
        version?: string;
        requirements: string[];
        points: Plan["points"];
        courses: Plan["courses"];
      };

      let finalData: ParsedPlanPayload | null = null;
      const contentType = res.headers.get("content-type") ?? "";
      if (contentType.includes("text/event-stream") && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split("\n\n");
          buffer = frames.pop() ?? "";
          for (const frame of frames) {
            const line = frame.split("\n").find((l) => l.startsWith("data:"));
            if (!line) continue;
            const evt = JSON.parse(line.slice(5).trim()) as {
              type: "progress" | "result" | "error";
              percent?: number;
              stage?: string;
              data?: ParsedPlanPayload;
              error?: string;
            };
            if (evt.type === "progress") {
              if (typeof evt.percent === "number")
                setReuploadProgress(evt.percent);
              if (evt.stage) setReuploadStage(evt.stage);
            } else if (evt.type === "error") {
              throw new Error(evt.error || "培养方案解析失败");
            } else if (evt.type === "result" && evt.data) {
              finalData = evt.data;
            }
          }
        }
      } else {
        const json = (await res.json()) as {
          success?: boolean;
          error?: string;
          data?: ParsedPlanPayload;
        };
        if (!res.ok || !json.success || !json.data) {
          throw new Error(json.error || "培养方案解析失败");
        }
        finalData = json.data;
      }

      if (!finalData) throw new Error("未收到培养方案解析结果");

      const ok = await onApplyParsedPlan(activeCycle.id, finalData);
      if (ok) {
        setStatusMessage(
          `已原地识别并更新「${activeCycle.name}」培养方案（${finalData.requirements.length} 项要求 · ${finalData.points.length} 观测点 · ${finalData.courses.length} 门课程），原件已同步保存供随时预览与下载。`,
        );
      }
    } catch (e) {
      setErrorMessage(
        e instanceof Error ? e.message : "培养方案原地上传识别失败",
      );
    } finally {
      setReuploadingPlan(false);
      setReuploadProgress(0);
      setReuploadStage("");
    }
  }

  async function handleUploadSyllabusFile(
    courseName: string,
    currentTeacherId: string,
    currentCategory: CourseCategory,
    event: ChangeEvent<HTMLInputElement>,
  ) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setErrorMessage("");
    setParsingCourse(courseName);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("courseName", courseName);
      const response = await fetch("/api/accreditation/ai/parse-syllabus", {
        method: "POST",
        body: formData,
      });
      const json = (await response.json()) as {
        success: boolean;
        error?: string;
        data?: {
          fileName: string;
          summary: string;
          goals: { id: string; name: string }[];
          usedAi: boolean;
        };
      };
      if (!response.ok || !json.success || !json.data) {
        throw new Error(json.error || "教学大纲解析失败");
      }
      setSyllabusModal({
        courseName,
        fileName: json.data.fileName,
        summary: json.data.summary,
        goals: json.data.goals,
        usedAi: json.data.usedAi,
        teacherId: currentTeacherId,
        category: currentCategory,
        rawFile: file,
      });
    } catch (e) {
      setErrorMessage(
        `《${courseName}》大纲解析失败：${e instanceof Error ? e.message : "请检查文件格式"}`,
      );
    } finally {
      setParsingCourse(null);
    }
  }

  async function handleSplitBundleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !activeCycle) return;

    setBundleSplitFile(file);
    setBundleSplitError("");
    setBundleSplitItems([]);
    setBundleSplitting(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("workspaceId", workspaceId);
      fd.append("cycleId", activeCycle.id);
      const res = await fetch("/api/accreditation/ai/split-syllabus-bundle", {
        method: "POST",
        body: fd,
      });
      const json = (await res.json()) as {
        success?: boolean;
        error?: string;
        data?: { items: BundleSplitItem[] };
      };
      if (!res.ok || !json.success || !json.data) {
        throw new Error(json.error || "大纲汇总拆分失败");
      }
      setBundleSplitItems(json.data.items);
    } catch (e) {
      setBundleSplitError(
        e instanceof Error ? e.message : "大纲汇总解析拆分失败",
      );
    } finally {
      setBundleSplitting(false);
    }
  }

  async function handleCommitBundleSplit() {
    if (!bundleSplitFile || !activeCycle || !bundleSplitItems.length) return;
    setBundleCommitting(true);
    setBundleSplitError("");
    try {
      // 1. 先落盘各门课程的独立大纲文件（供后续单课预览与下载）
      const fd = new FormData();
      fd.append("file", bundleSplitFile);
      fd.append("workspaceId", workspaceId);
      fd.append("cycleId", activeCycle.id);
      fd.append("commit", "1");
      const res = await fetch("/api/accreditation/ai/split-syllabus-bundle", {
        method: "POST",
        body: fd,
      });
      const json = (await res.json()) as { success?: boolean; error?: string };
      if (!res.ok || !json.success) {
        throw new Error(json.error || "保存拆分大纲文件失败");
      }

      // 2. 逐门写入课程大纲元数据与目标
      let syncedCount = 0;
      for (const item of bundleSplitItems) {
        if (!item.matchedCourse) continue;
        const ok = await onSyncCourseSyllabus({
          cycleId: activeCycle.id,
          targetCourse: item.matchedCourse,
          syllabusName: `${item.matchedCourse}-${activePlan.version}-教学大纲.md`,
          syllabusSummary: item.summary,
          goals: item.goals.length ? item.goals : undefined,
          reason: `从《${bundleSplitFile.name}》汇总大纲自动拆分写入`,
        });
        if (ok) syncedCount++;
      }

      setBundleSplitOpen(false);
      setBundleSplitFile(null);
      setBundleSplitItems([]);
      setStatusMessage(
        `已从《${bundleSplitFile.name}》自动拆分并写入 ${syncedCount} 门课程独立大纲，现支持每门课单独预览与分课下载。`,
      );
    } catch (e) {
      setBundleSplitError(e instanceof Error ? e.message : "写入拆分结果失败");
    } finally {
      setBundleCommitting(false);
    }
  }

  // ==================== 第一层：历年培养方案与大纲看板 ====================
  if (!showDetail || !activeCycle) {
    const boardRows = cycles.map((c) => {
      const cPlan = resolveCyclePlan(state, c);
      const sylDone = cPlan.courses.filter(
        (x) => Boolean(x.syllabusName) || x.goals.length > 0,
      ).length;
      const internalList = cPlan.courses.filter(
        (x) => inferCourseCategory(x.name, x.category) !== "PUBLIC",
      );
      const boundDone = internalList.filter(
        (x) => Boolean(x.sourceCourseId) || Boolean(x.teacherId),
      ).length;
      const approval =
        c.planApproval ??
        (c.id === currentCycle?.id ? state.approval : undefined);
      const statusKey: "LOCKED" | "PENDING" | "APPROVED" | "DRAFT" = c.locked
        ? "LOCKED"
        : approval?.status === "待审核"
          ? "PENDING"
          : cPlan.confirmed && approval?.status === "已通过"
            ? "APPROVED"
            : "DRAFT";
      const badge =
        statusKey === "LOCKED"
          ? { label: "已归档冻结", cls: "bg-emerald-50 text-emerald-700" }
          : statusKey === "PENDING"
            ? { label: "院级审核中", cls: "bg-amber-50 text-amber-800" }
            : statusKey === "APPROVED"
              ? { label: "已定版生效", cls: "bg-sky-50 text-sky-800" }
              : { label: "草稿修订中", cls: "bg-slate-100 text-slate-600" };
      return {
        cycle: c,
        plan: cPlan,
        sylDone,
        internalTotal: internalList.length,
        boundDone,
        statusKey,
        badge,
      };
    });

    const distinctVersions = Array.from(
      new Set(boardRows.map((r) => r.plan.version).filter(Boolean)),
    );
    const statusCounts = {
      ALL: boardRows.length,
      DRAFT: boardRows.filter((r) => r.statusKey === "DRAFT").length,
      PENDING: boardRows.filter((r) => r.statusKey === "PENDING").length,
      APPROVED: boardRows.filter((r) => r.statusKey === "APPROVED").length,
      LOCKED: boardRows.filter((r) => r.statusKey === "LOCKED").length,
    };

    const kw = boardKeyword.trim().toLowerCase();
    const filteredBoardRows = boardRows.filter((r) => {
      if (boardStatusFilter !== "ALL" && r.statusKey !== boardStatusFilter) {
        return false;
      }
      if (
        boardVersionFilter !== "ALL" &&
        r.plan.version !== boardVersionFilter
      ) {
        return false;
      }
      if (kw) {
        const hay =
          `${r.cycle.name} ${r.plan.version} ${r.plan.source || ""}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });

    const hasActiveBoardFilter =
      boardStatusFilter !== "ALL" ||
      boardVersionFilter !== "ALL" ||
      Boolean(kw);

    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              历年培养方案与教学大纲看板（共 {cycles.length} 个年度）
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              点击任意年度进入详情，原地预览/下载/重传培养方案与教学大纲，支持大纲双向汇总与自动拆分，并直接按大纲绑定教师课程。
            </p>
          </div>
          {onGoInstances && (
            <button
              type="button"
              className={primaryBtn}
              onClick={() => onGoInstances()}
            >
              <Plus className="size-3.5" />
              新建年度方案
            </button>
          )}
        </div>

        <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
          {/* 看板内置紧凑筛选栏（年度增多时快速定位） */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/60 px-4 py-2.5 text-xs">
            <div className="inline-flex flex-wrap items-center gap-1">
              {(
                [
                  ["ALL", `全部 ${statusCounts.ALL}`],
                  ["DRAFT", `草稿修订 ${statusCounts.DRAFT}`],
                  ["PENDING", `院级审核中 ${statusCounts.PENDING}`],
                  ["APPROVED", `已定版 ${statusCounts.APPROVED}`],
                  ["LOCKED", `已归档 ${statusCounts.LOCKED}`],
                ] as const
              )
                .filter(([key]) => key === "ALL" || statusCounts[key] > 0)
                .map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setBoardStatusFilter(key)}
                    className={
                      "rounded-lg px-2.5 py-1 font-semibold transition " +
                      (boardStatusFilter === key
                        ? "bg-sky-700 text-white"
                        : "bg-white text-slate-600 ring-1 ring-slate-200/80 hover:text-slate-900")
                    }
                  >
                    {label}
                  </button>
                ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {distinctVersions.length > 1 && (
                <select
                  aria-label="按培养方案版本筛选"
                  value={boardVersionFilter}
                  onChange={(e) => setBoardVersionFilter(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-sky-500"
                >
                  <option value="ALL">全部方案版本</option>
                  {distinctVersions.map((ver) => (
                    <option key={ver} value={ver}>
                      {ver}
                    </option>
                  ))}
                </select>
              )}
              <label className="relative flex items-center">
                <Search className="pointer-events-none absolute left-2.5 size-3.5 text-slate-400" />
                <input
                  type="text"
                  value={boardKeyword}
                  onChange={(e) => setBoardKeyword(e.target.value)}
                  placeholder="搜索届次、版本或文档名…"
                  className="w-48 rounded-lg border border-slate-200 bg-white py-1.5 pr-3 pl-8 text-xs outline-none focus:border-sky-500"
                />
              </label>
              {hasActiveBoardFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setBoardStatusFilter("ALL");
                    setBoardVersionFilter("ALL");
                    setBoardKeyword("");
                  }}
                  className="font-semibold text-sky-700 hover:underline"
                >
                  重置
                </button>
              )}
            </div>
          </div>

          <div className="divide-y divide-slate-100">
            {filteredBoardRows.map(
              ({
                cycle: c,
                plan: cPlan,
                sylDone,
                internalTotal,
                boundDone,
                badge,
              }) => (
                <div
                  key={c.id}
                  role="button"
                  tabIndex={0}
                  aria-disabled={busy}
                  onClick={() => openDetail(c.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      openDetail(c.id);
                    }
                  }}
                  className="flex cursor-pointer flex-wrap items-center justify-between gap-4 px-5 py-4 transition hover:bg-sky-50/40"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-extrabold text-slate-900">
                        {c.name} · {cPlan.version}
                      </span>
                      <span
                        className={
                          "rounded-full px-2.5 py-0.5 text-[11px] font-semibold " +
                          badge.cls
                        }
                      >
                        {badge.label}
                      </span>
                      <span className="text-xs text-slate-400">
                        达标阈值 {cPlan.threshold.toFixed(2)}
                      </span>
                    </div>
                    <p className="truncate text-xs text-slate-500">
                      方案文档：
                      {cPlan.source || `${cPlan.name} ${cPlan.version}培养方案`}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-6 text-xs">
                    <div className="text-right">
                      <div className="text-slate-400">方案结构</div>
                      <div className="mt-0.5 font-bold text-slate-800 tabular-nums">
                        {cPlan.requirements.length} 要求 · {cPlan.points.length}{" "}
                        指标
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-slate-400">教学大纲</div>
                      <div
                        className={
                          "mt-0.5 font-bold tabular-nums " +
                          (sylDone === cPlan.courses.length && sylDone > 0
                            ? "text-emerald-700"
                            : "text-amber-700")
                        }
                      >
                        {sylDone} / {cPlan.courses.length} 门
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-slate-400">大纲绑定课程</div>
                      <div
                        className={
                          "mt-0.5 font-bold tabular-nums " +
                          (boundDone === internalTotal && boundDone > 0
                            ? "text-emerald-700"
                            : "text-sky-700")
                        }
                      >
                        {boundDone} / {internalTotal} 门本院课
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-semibold text-sky-700">
                      进入详情
                      <ArrowRight className="size-3.5" />
                    </span>
                  </div>
                </div>
              ),
            )}
            {filteredBoardRows.length === 0 && (
              <div className="py-10 text-center text-xs text-slate-400">
                当前筛选条件下暂无匹配的年度培养方案。
              </div>
            )}
          </div>
        </section>
      </div>
    );
  }

  // ==================== 第二层：某一年详情（原地预览/下载/重传 + 双向大纲汇总拆分 + 课程绑定） ====================
  return (
    <div className="space-y-4">
      {/* 详情页顶栏 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            className={btn}
            onClick={() => onSelectCycle(null)}
          >
            <ArrowLeft className="size-3.5" />
            返回年度看板
          </button>
          <h2 className="text-base font-extrabold text-slate-900">
            {activeCycle.name} · {activePlan.version} 方案与大纲详情
          </h2>
          <span
            className={
              "rounded-full px-2.5 py-0.5 text-xs font-semibold " +
              (activeCycle.locked
                ? "bg-emerald-50 text-emerald-700"
                : activeApproval?.status === "待审核"
                  ? "bg-amber-50 text-amber-800"
                  : isFinalized
                    ? "bg-sky-50 text-sky-800"
                    : "bg-slate-100 text-slate-600")
            }
          >
            {approvalStatusLabel}
          </span>
          {badPointsCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-700">
              <AlertTriangle className="size-3" />
              {badPointsCount} 个指标点权重待修正
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onGoWizard && !activeCycle.locked &&
            activeCycle.phase !== "已发布" &&
            activeCycle.phase !== "院级审核" && (
              <button
                type="button"
                disabled={busy}
                className={btn}
                onClick={async () => {
                  if(!isFinalized&&activeApproval?.status!=="待审核"){onGoWizard?.();return}
                  if(await adminConfirm({title:"撤回旧版方案审批",message:"撤回后可重新上传材料与调整权重，原有成绩保留。",confirmLabel:"撤回修订"})){
                    await onFinalizePlan("unlock","专业管理员撤回旧版培养方案以继续修订");
                  }
                }}
              >
                {isFinalized || activeApproval?.status === "待审核" ? (
                  <>
                    <Unlock className="size-3.5 text-amber-600" />
                    撤回修订
                  </>
                ) : (
                  <>
                    前往评价数据核对
                  </>
                )}
              </button>
            )}
        </div>
      </div>

      {statusMessage && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3.5 py-2.5 text-xs text-emerald-800">
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="size-4 shrink-0 text-emerald-600" />
            {statusMessage}
          </span>
          <button
            type="button"
            className="text-emerald-700 hover:underline"
            onClick={() => setStatusMessage("")}
          >
            关闭
          </button>
        </div>
      )}
      {errorMessage && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
          <span>{errorMessage}</span>
          <button
            type="button"
            className="hover:underline"
            onClick={() => setErrorMessage("")}
          >
            关闭
          </button>
        </div>
      )}

      {/* ① 培养方案文档条：保留预览、下载原件，并支持原地重新上传识别 */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
        <input
          ref={planFileInputRef}
          type="file"
          accept=".pdf,.doc,.docx"
          className="hidden"
          onChange={(e) => void handleReuploadPlanFile(e)}
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <FileText className="size-4 text-sky-700" />
              <h3 className="text-sm font-bold text-slate-900">① 培养方案</h3>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                达标线 {activePlan.threshold.toFixed(2)}
              </span>
            </div>
            <p className="text-xs text-slate-500">
              当前文件：
              <strong className="text-slate-800">
                {activePlan.source ||
                  `${activePlan.name} ${activePlan.version}培养方案`}
              </strong>
              {" · "}
              {activePlan.requirements.length} 条毕业要求 ·{" "}
              {activePlan.points.length} 个观测点 · {activePlan.courses.length}{" "}
              门支撑课程
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loadingPreview}
              className={btn}
              onClick={() => void handleOpenPlanPreview()}
            >
              <Eye className="size-3.5 text-sky-700" />
              预览方案
            </button>
            {planDownloadButton(btn)}
            {onApplyParsedPlan && (
              <button
                type="button"
                disabled={busy || cycleLocked || reuploadingPlan}
                className={aiBtn}
                onClick={() => planFileInputRef.current?.click()}
              >
                {reuploadingPlan ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Sparkles className="size-3.5" />
                )}
                {reuploadingPlan ? "正在原地识别…" : "原地重传并 AI 识别"}
              </button>
            )}
          </div>
        </div>

        {reuploadingPlan && (
          <div className="mt-3 rounded-xl border border-indigo-100 bg-indigo-50/50 px-3 py-2 text-xs">
            <div className="flex items-center justify-between text-indigo-800">
              <span>{reuploadStage || "正在识别培养方案…"}</span>
              <span className="font-bold tabular-nums">
                {Math.round(reuploadProgress)}%
              </span>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-indigo-100">
              <div
                className="h-full rounded-full bg-gradient-to-r from-indigo-600 to-sky-500 transition-[width] duration-200"
                style={{
                  width: `${Math.min(100, Math.max(6, reuploadProgress))}%`,
                }}
              />
            </div>
          </div>
        )}
      </section>

      {/* ② 该年度教学大纲（双向汇总/拆分）与按大纲绑定课程主表 */}
      <section className="space-y-3 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="space-y-0.5">
            <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
              <BookOpen className="size-4 text-sky-700" />② 教学大纲与课程绑定
            </h3>
            <p className="text-xs text-slate-500">
              支持单门上传大纲、整本汇总大纲自动拆分到各门课、汇总预览与分课/打包下载，并直接按大纲绑定本院教师课程。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy || cycleLocked}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100/70 disabled:opacity-40"
              onClick={() => {
                setBundleSplitError("");
                setBundleSplitItems([]);
                setBundleSplitFile(null);
                setBundleSplitOpen(true);
              }}
            >
              <Layers className="size-3.5" />
              上传汇总大纲并自动拆分
            </button>
            <button
              type="button"
              disabled={loadingPreview}
              className={btn}
              onClick={() => void handleOpenBundlePreview()}
            >
              <FileStack className="size-3.5 text-sky-700" />
              大纲汇总预览 / 分课下载 ({syllabusStats.uploaded}/
              {syllabusStats.total})
            </button>
          </div>
        </div>

        {/* 筛选胶囊 + 搜索 */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex flex-wrap gap-1">
            {(
              [
                ["ALL", `全部 ${syllabusStats.total}`],
                ["NO_SYLLABUS", `待传大纲 ${syllabusStats.missingSyllabus}`],
                ["UNBOUND", `待绑课程 ${syllabusStats.unbound}`],
                ["CORE", "本院核心课"],
                ["PRACTICE", "实践环节"],
                ["PUBLIC", "外院公共课"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setCourseFilter(key)}
                className={
                  "rounded-lg px-2.5 py-1 text-xs font-semibold transition " +
                  (courseFilter === key
                    ? "bg-sky-700 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900")
                }
              >
                {label}
              </button>
            ))}
          </div>
          <label className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2.5 size-3.5 text-slate-400" />
            <input
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="搜索课程、教师或指标点…"
              className="w-52 rounded-lg border border-slate-200 bg-white py-1.5 pr-3 pl-8 text-xs outline-none focus:border-sky-500"
            />
          </label>
        </div>

        {/* 课程大纲与绑定主表 */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-y border-slate-200 bg-slate-50 text-slate-500">
              <tr>
                <th className="px-3 py-2 font-semibold">支撑课程与归类</th>
                <th className="px-3 py-2 font-semibold">支撑观测点</th>
                <th className="px-3 py-2 font-semibold">教学大纲与目标</th>
                <th className="px-3 py-2 font-semibold">根据大纲绑定课程</th>
                <th className="px-3 py-2 text-right font-semibold">
                  预览 / 下载 / 原地维护
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredCourses.map((c) => {
                const catMeta = CATEGORY_META[c.effectiveCategory];
                const hasSyllabus =
                  Boolean(c.syllabusName) || c.goals.length > 0;
                const isParsingThis = parsingCourse === c.name;
                return (
                  <tr key={c.name} className="hover:bg-slate-50/70">
                    <td className="px-3 py-2.5">
                      <div className="font-semibold text-slate-900">
                        {c.name}
                      </div>
                      <span
                        className={
                          "mt-1 inline-block rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold " +
                          catMeta.badgeClass
                        }
                      >
                        {catMeta.label}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex max-w-44 flex-wrap gap-1">
                        {c.linkedPoints.length ? (
                          c.linkedPoints.map((pid) => (
                            <span
                              key={pid}
                              className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 tabular-nums"
                            >
                              {pid}
                            </span>
                          ))
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      {hasSyllabus ? (
                        <div>
                          <div className="max-w-48 truncate font-medium text-emerald-700">
                            {c.syllabusName || `${c.name}（已录目标）`}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500">
                            已提取 {c.goals.length} 个课程目标
                          </div>
                        </div>
                      ) : (
                        <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">
                          待上传大纲
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      {c.effectiveCategory === "PUBLIC" ? (
                        <span className="text-slate-400">
                          外院公共课（仅收成绩，免绑建课）
                        </span>
                      ) : c.teacher || c.sourceCourseId ? (
                        <div>
                          <div className="flex items-center gap-1 font-medium text-slate-800">
                            <UserCheck className="size-3.5 text-emerald-600" />
                            <span>{c.teacher || "已同步平台课程"}</span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500">
                            {c.sourceCourseId
                              ? "已绑定教师端课程"
                              : "已指定授课教师"}
                          </div>
                        </div>
                      ) : (
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500">
                          尚未绑定教师课程
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        {hasSyllabus && (
                          <>
                            <button
                              type="button"
                              disabled={loadingPreview}
                              className="rounded-lg border border-slate-200 bg-white px-2 py-1 font-semibold text-slate-700 hover:border-sky-300 hover:text-sky-800"
                              onClick={() =>
                                void handleOpenSyllabusPreview(c.name)
                              }
                            >
                              预览
                            </button>
                            <a
                              href={docUrl("syllabus-download", c.name)}
                              className="rounded-lg border border-slate-200 bg-white px-2 py-1 font-semibold text-slate-700 hover:border-sky-300 hover:text-sky-800"
                            >
                              下载 Word
                            </a>
                          </>
                        )}
                        <label
                          className={
                            "inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-700 transition hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800 " +
                            (busy || cycleLocked || isParsingThis
                              ? "pointer-events-none opacity-40"
                              : "")
                          }
                        >
                          {isParsingThis ? (
                            <Loader2 className="size-3 animate-spin" />
                          ) : (
                            <Upload className="size-3" />
                          )}
                          <span>
                            {isParsingThis
                              ? "解析中…"
                              : hasSyllabus
                                ? "重传"
                                : "上传大纲"}
                          </span>
                          <input
                            type="file"
                            accept=".pdf,.doc,.docx"
                            className="hidden"
                            disabled={busy || cycleLocked || isParsingThis}
                            onChange={(e) =>
                              void handleUploadSyllabusFile(
                                c.name,
                                c.teacherId || "",
                                c.effectiveCategory,
                                e,
                              )
                            }
                          />
                        </label>
                        {c.effectiveCategory !== "PUBLIC" && (
                          <button
                            type="button"
                            disabled={busy || cycleLocked}
                            className="rounded-lg bg-sky-50 px-2.5 py-1 font-semibold text-sky-800 transition hover:bg-sky-100 disabled:opacity-40"
                            onClick={() =>
                              setBindModal({
                                courseName: c.name,
                                teacherId: c.teacherId || "",
                                category: c.effectiveCategory,
                                syncToTeacherCourse: true,
                              })
                            }
                          >
                            {c.teacherId || c.sourceCourseId
                              ? "调整绑定"
                              : "绑定课程"}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filteredCourses.length === 0 && (
                <tr>
                  <td
                    colSpan={5}
                    className="py-8 text-center text-xs text-slate-400"
                  >
                    当前筛选条件下暂无课程记录。
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* 弹窗 1：培养方案在线预览 */}
      {planPreview && (
        <AdminModal
          open
          onClose={() => setPlanPreview(null)}
          size="2xl"
          title={`培养方案预览 · ${activeCycle.name}（${planPreview.version}）`}
          description={`文档：${planPreview.fileName}${planPreview.size ? ` · ${formatBytes(planPreview.size)}` : ""} · 达标阈值 ${planPreview.threshold.toFixed(2)}`}
        >
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
              <span className="text-slate-600">
                共 {planPreview.requirements.length} 条毕业要求 ·{" "}
                {planPreview.pointCount} 个观测点 · {planPreview.courseCount}{" "}
                门支撑课程
                {planPreview.hasOriginalFile
                  ? "（已存档原始文档）"
                  : "（当前为结构化方案，重传后可永久保留原件）"}
              </span>
              {planDownloadButton(primaryBtn)}
            </div>
            {downloadError && (
              <p role="alert" className="text-red-700">
                {downloadError}
              </p>
            )}
            <PlanSummaryTable plan={activePlan} />
          </div>
        </AdminModal>
      )}

      {/* 弹窗 2：单门课程大纲在线预览 */}
      {syllabusPreview && (
        <AdminModal
          open
          onClose={() => setSyllabusPreview(null)}
          size="xl"
          title={`《${syllabusPreview.courseName}》教学大纲预览`}
          description={`文件：${syllabusPreview.fileName}${syllabusPreview.fromBundle ? "（由汇总大纲自动拆分生成）" : ""}`}
        >
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
              <span>
                支撑观测点：
                <strong>
                  {syllabusPreview.linkedPoints.join("、") || "—"}
                </strong>
                {" · "}课程目标：
                <strong>{syllabusPreview.goals.length} 项</strong>
              </span>
              <a
                href={docUrl("syllabus-download", syllabusPreview.courseName)}
                className={primaryBtn}
              >
                <Download className="size-3.5" />
                下载本课 Word
              </a>
            </div>
            <pre className="max-h-96 overflow-auto rounded-xl border border-slate-200 bg-slate-50/70 p-4 font-sans leading-relaxed whitespace-pre-wrap text-slate-700">
              {syllabusPreview.markdown}
            </pre>
          </div>
        </AdminModal>
      )}

      {/* 弹窗 3：教学大纲汇总预览与分课/打包下载 */}
      {bundlePreview && (
        <AdminModal
          open
          onClose={() => setBundlePreview(null)}
          size="xl"
          title={`${activeCycle.name} 教学大纲汇总预览与下载`}
          description={`由本年度已上传的 ${bundlePreview.includedCount} / ${bundlePreview.totalCourses} 门课程大纲自动汇总生成`}
        >
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50/60 px-4 py-3">
              <div>
                <div className="font-bold text-slate-900">
                  《{activePlan.name} {activeCycle.name} 全套教学大纲汇总》
                </div>
                <p className="mt-0.5 text-slate-600">
                  汇总和单课大纲均为 Word（.docx）文档，ZIP 内含汇总及各门课程的独立文档。
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <a
                  href={docUrl("bundle-doc")}
                  className={primaryBtn}
                  onClick={() =>
                    onExportPlan(activeCycle.id, "大纲", () => {
                      /* 审计登记 */
                    })
                  }
                >
                  <Download className="size-3.5" />
                  下载汇总 Word
                </a>
                <a href={docUrl("bundle-zip")} className={btn}>
                  <FileArchive className="size-3.5 text-sky-700" />
                  打包下载 Word（ZIP）
                </a>
              </div>
            </div>

            {bundlePreview.items.length > 0 ? (
              <div className="max-h-52 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
                {bundlePreview.items.map((item, idx) => (
                  <div
                    key={item.courseName}
                    className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2"
                  >
                    <div className="min-w-0">
                      <span className="font-semibold text-slate-800">
                        {idx + 1}. {item.courseName}
                      </span>
                      <span className="ml-2 text-slate-500">
                        {item.fileName} · {item.goalCount} 个目标
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        className="font-semibold text-slate-600 hover:text-sky-700"
                        onClick={() => {
                          setBundlePreview(null);
                          void handleOpenSyllabusPreview(item.courseName);
                        }}
                      >
                        预览
                      </button>
                      <a
                        href={docUrl("syllabus-download", item.courseName)}
                        className="font-semibold text-sky-700 hover:underline"
                      >
                        下载 Word
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="rounded-xl border border-dashed border-slate-200 py-6 text-center text-slate-400">
                本年度暂未上传任何课程教学大纲，可逐门上传或使用「上传汇总大纲并自动拆分」。
              </p>
            )}

            <details className="rounded-xl border border-slate-200 p-3">
              <summary className="cursor-pointer font-semibold text-slate-700">
                展开在线阅读汇总文本预览
              </summary>
              <pre className="mt-2 max-h-64 overflow-auto font-sans leading-relaxed whitespace-pre-wrap text-slate-600">
                {bundlePreview.markdown}
              </pre>
            </details>
          </div>
        </AdminModal>
      )}

      {/* 弹窗 4：反向——上传汇总大纲并自动拆分 */}
      {bundleSplitOpen && (
        <AdminModal
          open
          onClose={() => {
            if (!bundleCommitting) setBundleSplitOpen(false);
          }}
          size="xl"
          busy={bundleSplitting || bundleCommitting}
          title={`上传《${activeCycle.name} 教学大纲汇总》并自动拆分`}
          description="上传整本教学大纲汇编（PDF / Word / Markdown / TXT），系统自动按课程切分、提取课程目标并生成每门课独立大纲文件。"
        >
          <div className="space-y-4 text-xs">
            <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-sky-300 bg-sky-50/40 px-4 py-6 text-center transition hover:border-sky-400 hover:bg-sky-50/70">
              {bundleSplitting ? (
                <Loader2 className="size-6 animate-spin text-sky-700" />
              ) : (
                <UploadCloud className="size-6 text-sky-700" />
              )}
              <div className="font-semibold text-slate-800">
                {bundleSplitting
                  ? "正在提取全文并按课程自动拆分…"
                  : bundleSplitFile
                    ? `已选择：${bundleSplitFile.name}（点击重新选择）`
                    : "点击上传整本《课程教学大纲汇编》（PDF / DOCX / MD / TXT）"}
              </div>
              <div className="text-[11px] text-slate-500">
                自动匹配本年度 {activePlan.courses.length}{" "}
                门支撑课程，拆分后每门课均可独立预览与单独下载
              </div>
              <input
                type="file"
                accept=".pdf,.doc,.docx,.md,.txt"
                className="hidden"
                disabled={bundleSplitting || bundleCommitting}
                onChange={(e) => void handleSplitBundleFile(e)}
              />
            </label>

            {bundleSplitError && (
              <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700">
                {bundleSplitError}
              </p>
            )}

            {bundleSplitItems.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between font-semibold text-slate-700">
                  <span>
                    已切分 {bundleSplitItems.length} 个章节，成功匹配{" "}
                    <strong className="text-emerald-700">
                      {
                        bundleSplitItems.filter((i) => Boolean(i.matchedCourse))
                          .length
                      }
                    </strong>{" "}
                    门本年度课程
                  </span>
                </div>
                <div className="max-h-64 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
                  {bundleSplitItems.map((item, idx) => (
                    <div
                      key={`${item.detectedCourseName}-${idx}`}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-800">
                          {item.sectionTitle}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          提取目标：{item.goals.length} 项 · 正文{" "}
                          {item.content.length} 字
                        </div>
                      </div>
                      <select
                        value={item.matchedCourse}
                        onChange={(e) => {
                          const next = [...bundleSplitItems];
                          next[idx] = {
                            ...next[idx],
                            matchedCourse: e.target.value,
                          };
                          setBundleSplitItems(next);
                        }}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs outline-none focus:border-sky-500"
                      >
                        <option value="">（跳过不写入）</option>
                        {activePlan.courses.map((c) => (
                          <option key={c.name} value={c.name}>
                            归入：《{c.name}》
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={bundleCommitting}
                className={btn}
                onClick={() => setBundleSplitOpen(false)}
              >
                取消
              </button>
              <button
                type="button"
                disabled={
                  bundleCommitting ||
                  bundleSplitting ||
                  !bundleSplitItems.some((i) => Boolean(i.matchedCourse))
                }
                className={primaryBtn}
                onClick={() => void handleCommitBundleSplit()}
              >
                {bundleCommitting
                  ? "正在拆分落盘…"
                  : "确认拆分并生成各课独立大纲"}
              </button>
            </div>
          </div>
        </AdminModal>
      )}

      {/* 弹窗 5：单课大纲解析确认与入库 */}
      {syllabusModal && (
        <AdminModal
          open
          onClose={() => setSyllabusModal(null)}
          size="xl"
          busy={busy}
          title={`核对《${syllabusModal.courseName}》教学大纲解析结果`}
          description={`文件：${syllabusModal.fileName}（${syllabusModal.usedAi ? "AI 智能解析" : "结构提取"}）`}
        >
          <div className="space-y-4 text-xs">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  课程归类
                </label>
                <select
                  value={syllabusModal.category}
                  onChange={(e) =>
                    setSyllabusModal({
                      ...syllabusModal,
                      category: e.target.value as CourseCategory,
                    })
                  }
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 outline-none focus:border-sky-500"
                >
                  <option value="CORE">本院核心课</option>
                  <option value="PRACTICE">本院实践环节</option>
                  <option value="PUBLIC">外院公共课</option>
                </select>
              </div>
              {syllabusModal.category !== "PUBLIC" && (
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    绑定授课教师（选填）
                  </label>
                  <select
                    value={syllabusModal.teacherId}
                    onChange={(e) =>
                      setSyllabusModal({
                        ...syllabusModal,
                        teacherId: e.target.value,
                      })
                    }
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 outline-none focus:border-sky-500"
                  >
                    <option value="">暂不指定教师</option>
                    {teachers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-700">
                  课程目标明细（{syllabusModal.goals.length} 项）
                </span>
                <button
                  type="button"
                  className="font-semibold text-sky-700 hover:underline"
                  onClick={() =>
                    setSyllabusModal({
                      ...syllabusModal,
                      goals: [
                        ...syllabusModal.goals,
                        {
                          id: `OBJ${syllabusModal.goals.length + 1}`,
                          name: "",
                        },
                      ],
                    })
                  }
                >
                  + 新增目标
                </button>
              </div>
              <div className="max-h-56 space-y-2 overflow-y-auto">
                {syllabusModal.goals.map((g, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      value={g.id}
                      onChange={(e) => {
                        const next = [...syllabusModal.goals];
                        next[idx] = { ...next[idx], id: e.target.value };
                        setSyllabusModal({ ...syllabusModal, goals: next });
                      }}
                      className="w-20 rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono"
                    />
                    <input
                      value={g.name}
                      onChange={(e) => {
                        const next = [...syllabusModal.goals];
                        next[idx] = { ...next[idx], name: e.target.value };
                        setSyllabusModal({ ...syllabusModal, goals: next });
                      }}
                      className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5"
                      placeholder="请输入课程目标描述"
                    />
                    <button
                      type="button"
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      onClick={() =>
                        setSyllabusModal({
                          ...syllabusModal,
                          goals: syllabusModal.goals.filter(
                            (_, i) => i !== idx,
                          ),
                        })
                      }
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                className={btn}
                onClick={() => setSyllabusModal(null)}
              >
                取消
              </button>
              <button
                type="button"
                disabled={busy}
                className={primaryBtn}
                onClick={async () => {
                  const cleanGoals = syllabusModal.goals.filter(
                    (g) => g.id.trim() && g.name.trim(),
                  );
                  if (syllabusModal.rawFile) {
                    await saveRawDocument(
                      "syllabus",
                      syllabusModal.rawFile,
                      syllabusModal.courseName,
                      syllabusModal.summary,
                    );
                  }
                  const ok = await onSyncCourseSyllabus({
                    cycleId: activeCycle.id,
                    targetCourse: syllabusModal.courseName,
                    category: syllabusModal.category,
                    teacherId:
                      syllabusModal.category === "PUBLIC"
                        ? ""
                        : syllabusModal.teacherId,
                    syllabusName: syllabusModal.fileName,
                    syllabusSummary: syllabusModal.summary,
                    goals: cleanGoals,
                    syncToTeacherCourse:
                      syllabusModal.category !== "PUBLIC" &&
                      Boolean(syllabusModal.teacherId),
                    reason: `原地上传并解析《${syllabusModal.courseName}》教学大纲`,
                  });
                  if (ok) {
                    setSyllabusModal(null);
                    setStatusMessage(
                      `已保存《${syllabusModal.courseName}》教学大纲与原件（支持随时预览与单课下载）。`,
                    );
                  }
                }}
              >
                确认保存并入库
              </button>
            </div>
          </div>
        </AdminModal>
      )}

      {/* 弹窗 6：根据大纲绑定平台课程 */}
      {bindModal && (
        <AdminModal
          open
          onClose={() => setBindModal(null)}
          size="md"
          busy={busy}
          title={`按本年度大纲绑定《${bindModal.courseName}》`}
          description={`将「${activeCycle.name}」的该门支撑课程绑定至本院授课教师，并同步课程目标至教师端「课程管理」。`}
        >
          <div className="space-y-4 text-xs">
            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                课程归类
              </label>
              <select
                value={bindModal.category}
                onChange={(e) =>
                  setBindModal({
                    ...bindModal,
                    category: e.target.value as CourseCategory,
                  })
                }
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 outline-none focus:border-sky-500"
              >
                <option value="CORE">本院核心课</option>
                <option value="PRACTICE">本院实践环节</option>
                <option value="PUBLIC">外院公共课</option>
              </select>
            </div>
            {bindModal.category !== "PUBLIC" && (
              <>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    授课教师
                  </label>
                  <select
                    value={bindModal.teacherId}
                    onChange={(e) =>
                      setBindModal({
                        ...bindModal,
                        teacherId: e.target.value,
                      })
                    }
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 outline-none focus:border-sky-500"
                  >
                    <option value="">请选择授课教师</option>
                    {teachers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
                <label className="flex items-center gap-2 text-slate-600">
                  <input
                    type="checkbox"
                    checked={bindModal.syncToTeacherCourse}
                    onChange={(e) =>
                      setBindModal({
                        ...bindModal,
                        syncToTeacherCourse: e.target.checked,
                      })
                    }
                  />
                  <span>同步按本年度教学大纲下发/绑定教师端课程</span>
                </label>
              </>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                className={btn}
                onClick={() => setBindModal(null)}
              >
                取消
              </button>
              <button
                type="button"
                disabled={
                  busy ||
                  (bindModal.category !== "PUBLIC" && !bindModal.teacherId)
                }
                className={primaryBtn}
                onClick={async () => {
                  const ok = await onSyncCourseSyllabus({
                    cycleId: activeCycle.id,
                    targetCourse: bindModal.courseName,
                    category: bindModal.category,
                    teacherId:
                      bindModal.category === "PUBLIC"
                        ? ""
                        : bindModal.teacherId,
                    syncToTeacherCourse:
                      bindModal.category !== "PUBLIC" &&
                      bindModal.syncToTeacherCourse,
                    reason: `按 ${activeCycle.name} 教学大纲绑定《${bindModal.courseName}》授课教师与课程`,
                  });
                  if (ok) {
                    setBindModal(null);
                    setStatusMessage(
                      `已完成《${bindModal.courseName}》课程绑定与同步。`,
                    );
                  }
                }}
              >
                确认绑定
              </button>
            </div>
          </div>
        </AdminModal>
      )}
    </div>
  );
}

export function PlanSummaryTable({ plan }: { plan: Plan }) {
  return (
    <table className="w-full min-w-[700px] table-fixed border-separate border-spacing-0 border-t border-l border-slate-300 text-left text-xs leading-5 text-slate-800">
      <colgroup>
        <col className="w-[23%]" />
        <col className="w-[34%]" />
        <col className="w-[33%]" />
        <col className="w-[10%]" />
      </colgroup>
      <thead className="sticky top-0 z-10 bg-slate-100 text-center">
        <tr>
          {planColumns.map((title) => (
            <th
              key={title}
              scope="col"
              className="border-r border-b border-slate-300 px-2 py-2.5 font-semibold"
            >
              {title}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="[&_td]:border-r [&_td]:border-b [&_td]:border-slate-300 [&_td]:px-3 [&_td]:py-2 [&_td]:break-words">
        {planRows(plan).map(({ values, requirementSpan, pointSpan }, i) => (
          <tr key={i} className="hover:bg-sky-50">
            {requirementSpan > 0 && (
              <td
                rowSpan={requirementSpan}
                className="align-middle font-medium"
              >
                {values[0]}
              </td>
            )}
            {pointSpan > 0 && (
              <td rowSpan={pointSpan} className="align-top">
                <span className="font-medium">
                  {String(values[1]).match(/^\d+-\d+/)?.[0]}
                </span>{" "}
                {String(values[1]).replace(/^\d+-\d+\s*/, "")}
              </td>
            )}
            <td>{values[2]}</td>
            <td className="text-center tabular-nums">{values[3]}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
