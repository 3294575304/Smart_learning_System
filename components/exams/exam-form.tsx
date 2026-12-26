"use client";
import { completePlaceholderExampleOnTab } from "@/components/ui/complete-placeholder-example";
import { CreationMemoryNotice } from "@/components/ui/creation-memory-notice";
import {
  examMemoryKey,
  readCreationDraft,
  writeCreationDraft,
  removeCreationDraft,
} from "@/lib/creation-draft";
import {
  BankQuestionCard,
  BankTypeFilter,
  ObjectiveTags,
} from "@/components/questions/shared/bank-question-card";

import { FieldRequirement } from "@/components/ui/field-requirement";
import { TaskProgressStrip } from "@/components/ui/task-progress-strip";
import { markTeacherWorkspaceDirty } from "@/components/dashboard/teacher-workspace-refresh";
import { toast } from "@/components/ui/toast";
import { focusValidationField } from "@/lib/form-validation";
import { useExamCreationQuery } from "./exam-creation-navigation";
import { ExamAttemptFields } from "./exam-attempt-fields";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Trash2,
} from "lucide-react";
import { QuestionType } from "@prisma/client";
import { selectAssignmentQuestions } from "@/services/assignments/editor-helpers";
import { QUESTION_TYPE_LABELS } from "@/services/questions/constants";
import { ExamAIGeneration } from "@/components/exams/exam-ai-generation";
import { ExamPublicationDialog } from "@/components/exams/exam-publication-dialog";
import { ExamRulePresets } from "@/components/exams/exam-rule-presets";
import { SegmentedTabs } from "@/components/ui/segmented-tabs";
import {
  checkExamPublication,
  collectExamPublicationIssues,
  collectExamScheduleIssues,
} from "@/services/exams/publication-check";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { TypedScoreDialog } from "@/components/assignments/typed-score-dialog";
import {
  ExamScoreToolbar,
  type ExamScoreAction,
  type ExamScoreMode,
} from "@/components/exams/exam-score-toolbar";
import { organizeQuestionsByType } from "@/services/questions/question-order";
import type { ExamCreateInput } from "@/services/exams/schemas";
import {
  maxExamConcepts,
  toggleChapterConcepts,
} from "@/services/exams/concept-selection";
import { examTypeLabel, examTypeLabels } from "@/services/exams/exam-types";
import {
  applyExamTypeSubtotals,
  AUTO_EXAM_TOTAL_POINTS,
  DEFAULT_EXAM_TYPE_WEIGHTS,
  distributeExamPoints,
  distributeIntegerByTypePoints,
  distributeIntegerEvenPoints,
  distributeIntegerExamPoints,
  sumExamPointsByType,
  type ExamTypeSubtotals,
} from "@/services/exams/auto-assembly-scoring";

type Q = {
  id: string;
  title: string;
  content?: string;
  options?: Array<{ label: string; content: string }>;
  type: QuestionType;
  objectiveCodes: string[];
  blocked: boolean;
};
type Selected = {
  questionId: string;
  title: string;
  content?: string;
  options?: Array<{ label: string; content: string }>;
  type: QuestionType;
  points: number;
  objectiveCodes?: string[];
  scoringObjectiveCode?: string;
};
const CN_SECTION_NUMS = ["一", "二", "三", "四", "五", "六", "七", "八"];
const emptyCounts = () =>
  Object.fromEntries(
    Object.values(QuestionType).map((type) => [type, 0]),
  ) as Record<QuestionType, number>;
const examField =
  "h-10 w-full min-w-0 rounded-lg border bg-white px-3 font-normal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900";
const examFieldInvalid = "border-red-400 aria-invalid:border-red-500";
const EXAM_DURATION_MS = 2 * 60 * 60 * 1000;

/** 把 KP-1-2 这类编码显示成“1.2”，让下拉里能看出是章下第几节。 */
function formatPointCode(code: string | undefined, name: string) {
  const matched = /^KP-(\d+)-(\d+)$/.exec(code ?? "");
  return matched ? `${Number(matched[1])}.${Number(matched[2])} ${name}` : name;
}

/** datetime-local 只接受"本地时间"字符串，这里去掉时区偏差后的 Z 后缀。 */
function toDateTimeInput(date: Date) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

/**
 * 默认考试窗口：下一个整点开考、时长 2 小时。
 * 落在 21:00 之后或清晨时顺延到次日 09:00，避免默认值出现在深夜。
 */
function defaultExamWindow(now = new Date()) {
  const start = new Date(now.getTime());
  start.setSeconds(0, 0);
  start.setMinutes(0);
  start.setHours(start.getHours() + 1);
  if (start.getHours() > 21 || start.getHours() < 6) {
    start.setDate(start.getDate() + 1);
    start.setHours(9, 0, 0, 0);
  }
  return {
    startsAt: toDateTimeInput(start),
    endsAt: toDateTimeInput(new Date(start.getTime() + EXAM_DURATION_MS)),
  };
}
/** 字段 → 页面锚点，用于把首个错误滚到视野里并聚焦。 */
const FIELD_ANCHORS: Record<string, string> = {
  title: "exam-field-title",
  courseId: "exam-field-course",
  classroomIds: "exam-field-classrooms",
  startsAt: "exam-field-starts",
  endsAt: "exam-field-ends",
  allowedSwitches: "exam-field-switches",
  allowedAttempts: "exam-field-attempts",
  autoSubmitOnExit: "exam-field-exit-policy",
  questions: "exam-field-questions",
};
export function ExamForm(props: Parameters<typeof ExamEditor>[0]) {
  const query = useExamCreationQuery();
  return (
    <ExamEditor key={examMemoryKey(props.teacherId ?? "", query)} {...props} />
  );
}
function ExamEditor({
  teacherId,
  courses,
  classrooms,
  conceptGroups,
  assemblyChapters,
  courseObjectives,
}: {
  teacherId?: string;
  courses: { id: string; name: string; term: string }[];
  classrooms: { id: string; name: string; courseId: string | null }[];
  conceptGroups: {
    id: string;
    chapters: {
      id: string;
      name: string;
      nodes: { conceptId: string; name?: string }[];
    }[];
  }[];
  assemblyChapters: Record<
    string,
    Array<{
      id: string;
      name: string;
      nodes: Array<{ conceptId: string; code: string; name: string }>;
    }>
  >;
  courseObjectives: Array<{
    courseId: string;
    objectives: Array<{ code: string; title: string }>;
  }>;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const activeStep = pathname.endsWith("/review")
    ? 2
    : pathname.endsWith("/questions")
      ? 1
      : 0;
  const creationQuery = useExamCreationQuery();
  const memoryKey = teacherId ? examMemoryKey(teacherId, creationQuery) : null;
  const [memoryStatus, setMemoryStatus] = useState("");
  const lastSnapshot = useRef<string | null>(null);
  const restoredKey = useRef<string | null>(null);
  const stepPaths = [
    "/teacher/exams/new",
    "/teacher/exams/new/questions",
    "/teacher/exams/new/review",
  ].map((path) => path + creationQuery);
  useEffect(() => {
    document
      .getElementById("exam-create-steps")
      ?.scrollIntoView({ block: "start" });
  }, [activeStep]);
  const [focusField, setFocusField] = useState<string | null>(null);
  useEffect(() => {
    if (!focusField) return;
    const frame = requestAnimationFrame(() => {
      const element = document.getElementById(FIELD_ANCHORS[focusField]);
      if (!element) return;
      const control = element.matches("input, select, textarea")
        ? element
        : element.querySelector<HTMLElement>(
            "input:not(:disabled), select:not(:disabled), button:not(:disabled)",
          );
      if (control) focusValidationField(control);
      else element.scrollIntoView({ block: "center" });
      setFocusField(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [activeStep, focusField]);
  const requestIdRef = useRef<string | null>(null);
  const [publication, setPublication] = useState<ExamCreateInput | null>(null);
  const [courseId, setCourseId] = useState(courses[0]?.id ?? "");
  const currentCourseRef = useRef(courseId);
  currentCourseRef.current = courseId;
  const [classroomIds, setClassroomIds] = useState<string[]>([]);
  const [type, setType] = useState("MIDTERM");
  const [title, setTitle] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [allowedSwitches, setAllowedSwitches] = useState(2);
  const [allowedAttempts, setAllowedAttempts] = useState(1);
  const [autoSubmitOnExit, setAutoSubmitOnExit] = useState(true);
  const [autoPublishOnGraded, setAutoPublishOnGraded] = useState(true);
  const [questionType, setQuestionType] = useState("");
  const [conceptId, setConceptId] = useState("");
  const [objectiveCode, setObjectiveCode] = useState("");
  const [count, setCount] = useState(10);
  const [questions, setQuestions] = useState<Q[]>([]);
  const [bankSearch, setBankSearch] = useState("");
  const bankRequest = useRef(0);
  const searchedBank = useMemo(() => {
    const term = bankSearch.trim().toLowerCase();
    return term
      ? questions.filter((q) =>
          [q.title, q.content].join(" ").toLowerCase().includes(term),
        )
      : questions;
  }, [questions, bankSearch]);
  const filteredBank = searchedBank.filter(
    (q) => !questionType || q.type === questionType,
  );
  const [selectedQuestions, setSelected] = useState<Selected[]>([]);
  const [typeSubtotals, setTypeSubtotals] = useState<ExamTypeSubtotals | null>(
    null,
  );
  const selected = useMemo(
    () =>
      typeSubtotals
        ? applyExamTypeSubtotals(selectedQuestions, typeSubtotals)
        : selectedQuestions,
    [selectedQuestions, typeSubtotals],
  );
  const [conceptIds, setConceptIds] = useState<string[]>([]);
  const [selectedObjectiveCodes, setSelectedObjectiveCodes] = useState<
    string[]
  >([]);
  const [conceptKeyword, setConceptKeyword] = useState("");
  const [collapsedChapters, setCollapsedChapters] = useState<
    Record<string, boolean>
  >({});
  const [conceptSelectionMessage, setConceptSelectionMessage] = useState("");
  const [assemblyCoverage, setAssemblyCoverage] = useState<{
    selection: string;
    covered: number;
  } | null>(null);
  const [autoCounts, setAutoCounts] =
    useState<Record<QuestionType, number>>(emptyCounts);
  const [weights, setWeights] = useState(DEFAULT_EXAM_TYPE_WEIGHTS);
  const [autoMode, setAutoMode] = useState(false);
  const [scoresEdited, setScoresEdited] = useState(false);
  const [shortages, setShortages] = useState<
    Array<{ type: QuestionType; requested: number; found: number }>
  >([]);
  const [pendingAiCount, setPendingAiCount] = useState(0);
  const [assembling, setAssembling] = useState(false);
  const [error, setError] = useState("");
  const [pickMode, setPickMode] = useState<"auto" | "bank">("auto");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [pendingCourseId, setPendingCourseId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [bankLoaded, setBankLoaded] = useState(false);
  const [showBlockedQuestions, setShowBlockedQuestions] = useState(false);
  const [timeHint, setTimeHint] = useState("");
  const [manualTarget, setManualTarget] = useState(AUTO_EXAM_TOTAL_POINTS);
  const targetPoints = autoMode ? AUTO_EXAM_TOTAL_POINTS : manualTarget;
  const [scoreMode, setScoreMode] = useState<ExamScoreMode>("weights");
  const [scoreDialog, setScoreDialog] = useState<
    "current" | "weights" | "byType" | null
  >(null);
  const [evenPreview, setEvenPreview] = useState<number[] | null>(null);
  const [scoreMessage, setScoreMessage] = useState<{
    text: string;
    tone: "info" | "warn";
  } | null>(null);
  const [pendingClear, setPendingClear] = useState(false);
  const [pendingOrganize, setPendingOrganize] = useState(false);
  const [orderAdjusted, setOrderAdjusted] = useState(false);
  const publishedRef = useRef(false);
  const chapters = assemblyChapters[courseId] ?? [];
  const allConceptIds = [
    ...new Set(
      chapters.flatMap((chapter) =>
        chapter.nodes.map((node) => node.conceptId),
      ),
    ),
  ];
  const allConceptsSelected =
    allConceptIds.length > 0 &&
    allConceptIds.every((id) => conceptIds.includes(id));
  // 筛选下拉用图谱章节（带 KP-x-y 编码）；图谱缺失时退回课程选项里的章节
  const filterChapters: Array<{
    id: string;
    name: string;
    nodes: Array<{ conceptId: string; code: string; name: string }>;
  }> = chapters.length
    ? chapters
    : (conceptGroups.find((item) => item.id === courseId)?.chapters ?? []).map(
        (chapter) => ({
          id: chapter.id,
          name: chapter.name,
          nodes: chapter.nodes.map((node) => ({
            conceptId: node.conceptId,
            code: "",
            name: node.name ?? node.conceptId,
          })),
        }),
      );
  const graphNodes = chapters.flatMap((chapter) =>
    chapter.nodes.map((node) => ({ ...node, id: node.conceptId })),
  );
  const totalPoints =
    Math.round(selected.reduce((sum, item) => sum + item.points, 0) * 100) /
    100;
  const needsScoring =
    totalPoints !== targetPoints || selected.some((item) => item.points <= 0);
  const durationLabel = (() => {
    if (!startsAt || !endsAt) return "";
    const ms = new Date(endsAt).getTime() - new Date(startsAt).getTime();
    if (!Number.isFinite(ms) || ms <= 0) return "";
    const hours = ms / 3_600_000;
    return hours >= 1
      ? `${Math.round(hours * 10) / 10} 小时`
      : `${Math.round(ms / 60_000)} 分钟`;
  })();

  useEffect(() => {
    if (memoryKey && restoredKey.current === memoryKey) return;
    restoredKey.current = memoryKey;
    let raw: string | null = null;
    try {
      if (memoryKey) raw = readCreationDraft(memoryKey);
    } catch {
      setMemoryStatus("浏览器无法读取编辑记录，请检查存储权限。");
    }

    if (!raw) {
      const params = new URLSearchParams(window.location.search);
      const requestedCourse = params.get("courseId");
      const requestedClass = params.get("classroomId");
      if (
        requestedCourse &&
        courses.some((item) => item.id === requestedCourse)
      ) {
        setCourseId(requestedCourse);
        const classroom = classrooms.find(
          (item) =>
            item.courseId === requestedCourse && item.id === requestedClass,
        );
        setClassroomIds(classroom ? [classroom.id] : []);
      }
      setHydrated(true);
      return;
    }
    try {
      const draft = JSON.parse(raw) as {
        courseId: string;
        conceptIds: string[];
        selectedObjectiveCodes?: string[];
        selected: Selected[];
        counts: Record<QuestionType, number>;
        weights: Record<QuestionType, number>;
        autoMode: boolean;
        scoresEdited: boolean;
        classroomIds: string[];
        type: string;
        title: string;
        startsAt: string;
        endsAt: string;
        allowedSwitches: number;
        allowedAttempts?: number;
        autoSubmitOnExit?: boolean;
        autoPublishOnGraded?: boolean;
        pickMode?: "auto" | "bank";
        targetPoints?: number;
        scoreMode?: ExamScoreMode;
        typeSubtotals?: ExamTypeSubtotals;
        questionType?: string;
        conceptId?: string;
        objectiveCode?: string;
      };
      if (!courses.some((item) => item.id === draft.courseId)) {
        setHydrated(true);
        return;
      }
      if (
        !Array.isArray(draft.selected) ||
        !Array.isArray(draft.classroomIds) ||
        !Array.isArray(draft.conceptIds) ||
        !draft.counts ||
        !draft.weights ||
        typeof draft.title !== "string"
      )
        throw new Error("invalid draft");
      setCourseId(draft.courseId);
      const allowed = new Set(
        (assemblyChapters[draft.courseId] ?? []).flatMap((chapter) =>
          chapter.nodes.map((node) => node.conceptId),
        ),
      );
      setConceptIds(draft.conceptIds.filter((id) => allowed.has(id)));
      setSelectedObjectiveCodes(
        Array.isArray(draft.selectedObjectiveCodes)
          ? draft.selectedObjectiveCodes.filter((code) =>
              courseObjectives
                .find((c) => c.courseId === draft.courseId)
                ?.objectives.some((o) => o.code === code),
            )
          : [],
      );
      setSelected(
        draft.selected.filter(
          (item) =>
            item.questionId && Object.values(QuestionType).includes(item.type),
        ),
      );
      setAutoCounts(draft.counts);
      setWeights(draft.weights);
      setAutoMode(draft.autoMode);
      setScoresEdited(Boolean(draft.scoresEdited));
      setClassroomIds(
        draft.classroomIds.filter((id) =>
          classrooms.some(
            (item) => item.id === id && item.courseId === draft.courseId,
          ),
        ),
      );
      setType(draft.type);
      setTitle(draft.title);
      setStartsAt(draft.startsAt);
      setEndsAt(draft.endsAt);
      setAllowedSwitches(draft.allowedSwitches);
      setAllowedAttempts(draft.allowedAttempts ?? 1);
      setAutoSubmitOnExit(draft.autoSubmitOnExit ?? true);
      setAutoPublishOnGraded(draft.autoPublishOnGraded ?? true);
      if (draft.pickMode === "auto" || draft.pickMode === "bank")
        setPickMode(draft.pickMode);
      if (typeof draft.targetPoints === "number" && draft.targetPoints > 0)
        setManualTarget(draft.targetPoints);
      if (draft.typeSubtotals && draft.scoreMode === "typed") {
        setTypeSubtotals(
          Object.fromEntries(
            Object.entries(draft.typeSubtotals).filter(
              ([type, points]) =>
                Object.values(QuestionType).some(
                  (questionType) => questionType === type,
                ) &&
                Number.isFinite(points) &&
                points > 0 &&
                points <= 10_000 &&
                Math.abs(Math.round(points * 100) / 100 - points) < 1e-8,
            ),
          ),
        );
        setScoreMode("typed");
      }
      if (
        draft.scoreMode === "weights" ||
        draft.scoreMode === "byType" ||
        draft.scoreMode === "even" ||
        draft.scoreMode === "custom"
      )
        setScoreMode(draft.scoreMode);
      setQuestionType(draft.questionType ?? "");
      setConceptId(draft.conceptId ?? "");
      setObjectiveCode(draft.objectiveCode ?? "");
      setMemoryStatus(
        Date.parse(draft.endsAt) <= Date.now()
          ? "已恢复上次编辑，请更新考试时间"
          : "已恢复上次编辑",
      );
    } catch {
      setMemoryStatus("浏览器中的考试记录无法恢复，请重新填写。");
    }
    setHydrated(true);
  }, [courses, classrooms, assemblyChapters, courseObjectives, memoryKey]);
  // 没有草稿时自动给出一段默认考试窗口：下一个整点开考、时长 2 小时
  useEffect(() => {
    if (!hydrated) return;
    if (startsAt || endsAt) return;
    const { startsAt: start, endsAt: end } = defaultExamWindow();
    setStartsAt(start);
    setEndsAt(end);
  }, [hydrated, startsAt, endsAt]);

  // 进入页面或切换课程后自动拉一次题库：
  // 之前列表一直是空的，教师会以为题库里没有题（实际是查询条件缺开考时间）。
  useEffect(() => {
    if (!hydrated || !courseId || !startsAt) return;
    const requests = bankRequest;
    void load();
    return () => {
      requests.current++;
      setBusy(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, courseId, startsAt]);

  useEffect(() => {
    if (!hydrated || publishedRef.current || !memoryKey) return;
    const snapshot = JSON.stringify({
      courseId,
      conceptIds,
      selectedObjectiveCodes,
      selected,
      counts: autoCounts,
      weights,
      autoMode,
      scoresEdited,
      classroomIds,
      type,
      title,
      pickMode,
      targetPoints: manualTarget,
      scoreMode,
      typeSubtotals,
      questionType,
      conceptId,
      objectiveCode,
      startsAt,
      endsAt,
      allowedSwitches,
      allowedAttempts,
      autoSubmitOnExit,
      autoPublishOnGraded,
    });
    // Do not leave an empty exam with stale default dates just by opening the page.
    if (lastSnapshot.current === null) {
      if (startsAt || endsAt) lastSnapshot.current = snapshot;
      return;
    }
    if (lastSnapshot.current === snapshot) return;
    lastSnapshot.current = snapshot;
    try {
      writeCreationDraft(memoryKey, snapshot);
      setMemoryStatus("已自动记忆本次编辑");
    } catch {
      setMemoryStatus("浏览器未能保存考试编辑记录，请检查存储空间和权限。");
    }
  }, [
    memoryKey,
    hydrated,
    courseId,
    conceptIds,
    selectedObjectiveCodes,
    selected,
    autoCounts,
    weights,
    autoMode,
    scoresEdited,
    classroomIds,
    type,
    title,
    pickMode,
    manualTarget,
    scoreMode,
    typeSubtotals,
    questionType,
    conceptId,
    objectiveCode,
    startsAt,
    endsAt,
    allowedSwitches,
    allowedAttempts,
    autoSubmitOnExit,
    autoPublishOnGraded,
  ]);

  function rescore(items: Selected[]) {
    const pts = distributeIntegerExamPoints(
      items,
      weights,
      AUTO_EXAM_TOTAL_POINTS,
    );
    return items.map((item, index) => ({ ...item, points: pts[index] }));
  }
  function formatPoints(value: number) {
    return Number(value.toFixed(2));
  }
  function organizeOrder() {
    setSelected((old) => organizeQuestionsByType(old));
    setOrderAdjusted(false);
    setScoreMessage({
      text: `已按题型重排 ${selected.length} 题，同题型内顺序不变`,
      tone: "info",
    });
  }
  function requestOrganize() {
    if (!selected.length) return;
    if (orderAdjusted) {
      setPendingOrganize(true);
      return;
    }
    organizeOrder();
  }
  function requestScoreMode(next: ExamScoreAction) {
    if (!selected.length) return;
    if (next === "typed") {
      setScoreDialog("current");
      return;
    }
    try {
      const goal = Math.round(targetPoints);
      const pts =
        next === "weights"
          ? distributeIntegerExamPoints(selected, weights, goal)
          : next === "byType"
            ? distributeIntegerByTypePoints(selected, goal)
            : distributeIntegerEvenPoints(selected.length, goal);
      applyScores(pts, goal, next);
    } catch (reason) {
      setScoreMessage({
        text: reason instanceof Error ? reason.message : "配分失败",
        tone: "warn",
      });
    }
  }

  function closeScoreDialog() {
    setScoreDialog(null);
    requestAnimationFrame(() =>
      document.getElementById("exam-type-score-trigger")?.focus(),
    );
  }

  function applyScores(points: number[], goal: number, mode: ExamScoreAction) {
    const scored = selected.map((row, index) => ({
      ...row,
      points: points[index],
    }));
    setSelected(scored);
    setTypeSubtotals(mode === "typed" ? sumExamPointsByType(scored) : null);
    if (!autoMode) setManualTarget(goal);
    setScoreMode(mode);
    setScoresEdited(true);
    setError("");
    clearFieldError("questions");
    setScoreMessage({
      text: `已按整数配分，合计 ${formatPoints(goal)} 分`,
      tone: "info",
    });
  }
  function addConfirmed(item: {
    id: string;
    title: string;
    type: QuestionType;
    objectiveCodes?: string[];
  }) {
    if (
      selected.length >= 200 &&
      !selected.some((row) => row.questionId === item.id)
    ) {
      setError("单场考试最多 200 道题，请先移除部分题目");
      return;
    }
    setScoreMessage(null);
    setAutoMode(true);
    setSelected((old) =>
      old.some((row) => row.questionId === item.id)
        ? old
        : old.length >= 200
          ? old
          : scoresEdited
            ? [
                ...old,
                {
                  questionId: item.id,
                  title: item.title,
                  type: item.type,
                  points: 0,
                  objectiveCodes: item.objectiveCodes,
                },
              ]
            : rescore([
                ...old,
                {
                  questionId: item.id,
                  title: item.title,
                  type: item.type,
                  points: 0,
                  objectiveCodes: item.objectiveCodes,
                },
              ]),
    );
  }
  async function assembleFromBank() {
    if (!startsAt || (!conceptIds.length && !selectedObjectiveCodes.length)) {
      setError("请先设置开考时间，并至少勾选 1 个课程目标或知识点");
      return;
    }
    setAssembling(true);
    setError("");
    const requestedCourseId = courseId;
    try {
      const response = await fetch("/api/teacher/exams/auto-assemble", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courseId,
          startsAt: new Date(startsAt).toISOString(),
          conceptIds,
          objectiveCodes: selectedObjectiveCodes,
          counts: autoCounts,
          excludeQuestionIds: selected.map((item) => item.questionId),
        }),
      });
      const body = await response.json();
      if (!response.ok || !body.success)
        throw new Error(body.error ?? "组卷失败");
      if (currentCourseRef.current !== requestedCourseId) return;
      const data = body.data as {
        questions: Array<{
          id: string;
          title: string;
          type: QuestionType;
          objectiveCodes: string[];
        }>;
        shortages: typeof shortages;
        coverage: Record<string, number>;
      };
      setShortages(data.shortages);
      setAssemblyCoverage({
        selection: `${conceptIds.join(",")}|${selectedObjectiveCodes.join(",")}`,
        covered: Object.values(data.coverage).filter((count) => count > 0)
          .length,
      });
      setAutoMode(true);
      setScoreMessage(null);
      setSelected((old) => {
        const next = [
          ...old,
          ...data.questions.map((item) => ({
            questionId: item.id,
            title: item.title,
            type: item.type,
            points: 0,
            objectiveCodes: item.objectiveCodes,
          })),
        ];
        return scoresEdited ? next : rescore(next);
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "组卷失败");
    } finally {
      setAssembling(false);
    }
  }
  async function load(overrides?: {
    conceptId?: string;
    objectiveCode?: string;
  }) {
    if (!startsAt) {
      setFieldErrors((old) => ({ ...old, startsAt: "请先设置开考时间" }));
      focusFirstError("startsAt");
      return;
    }
    const request = ++bankRequest.current;
    setQuestions([]);
    setBankLoaded(false);
    setBusy(true);
    setError("");
    try {
      const params = new URLSearchParams({
        courseId,
        startsAt: new Date(startsAt).toISOString(),
      });
      const concept = overrides?.conceptId ?? conceptId;
      const objective = overrides?.objectiveCode ?? objectiveCode;
      if (concept) {
        if (concept.startsWith("chapter:")) {
          const targetChapterId = concept.slice("chapter:".length);
          const matchedChapter = filterChapters.find(
            (item) => item.id === targetChapterId,
          );
          const chapterConceptIds = [
            ...new Set(
              (matchedChapter?.nodes ?? []).map((node) => node.conceptId),
            ),
          ];
          if (chapterConceptIds.length > 0) {
            params.set("conceptIds", chapterConceptIds.join(","));
          }
        } else {
          params.set("conceptId", concept);
        }
      }
      if (objective) params.set("objectiveCode", objective);
      const response = await fetch(`/api/teacher/exams/questions?${params}`);
      const body = await response.json();
      if (!response.ok || !body.success)
        throw new Error(body.error ?? "题库加载失败");
      if (request !== bankRequest.current) return;
      setQuestions(body.data);
      setBankLoaded(true);
    } catch (reason) {
      if (request === bankRequest.current)
        setError(reason instanceof Error ? reason.message : "题库加载失败");
    } finally {
      if (request === bankRequest.current) setBusy(false);
    }
  }
  function add(item: Q) {
    setScoreMessage(null);
    setSelected((old) => [
      ...old,
      {
        questionId: item.id,
        title: item.title,
        content: item.content,
        options: item.options,
        type: item.type,
        points: 10,
        objectiveCodes: item.objectiveCodes,
      },
    ]);
  }
  /** 列表里直接“移出”，不用滚到下方题序区删除。 */
  function remove(questionId: string) {
    const item = selected.find((row) => row.questionId === questionId);
    if (
      item &&
      !selected.some(
        (row) => row.questionId !== questionId && row.type === item.type,
      )
    ) {
      setTypeSubtotals((old) => {
        if (!old) return old;
        const next = { ...old };
        delete next[item.type];
        return next;
      });
    }
    setScoreMessage(null);
    setSelected((old) => old.filter((row) => row.questionId !== questionId));
  }
  function randomPick() {
    let pool: Q[];
    try {
      pool = selectAssignmentQuestions(
        filteredBank.filter((item) => !item.blocked),
        selected.map((item) => item.questionId),
        count,
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "选题失败");
      return;
    }
    setScoreMessage(null);
    setSelected((old) => [
      ...old,
      ...pool.map((item) => ({
        questionId: item.id,
        title: item.title,
        type: item.type,
        points: 10,
        objectiveCodes: item.objectiveCodes,
      })),
    ]);
  }
  function move(index: number, offset: number) {
    setOrderAdjusted(true);
    setSelected((old) => {
      const next = [...old];
      const target = index + offset;
      if (target < 0 || target >= next.length) return old;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }
  function fieldError(name: string) {
    const message = fieldErrors[name];
    if (!message) return null;
    return (
      <span
        id={`exam-error-${name}`}
        role="alert"
        className="field-validation-message"
      >
        {message}
      </span>
    );
  }
  function clearFieldError(name: string) {
    setFieldErrors((old) => {
      if (!(name in old)) return old;
      const next = { ...old };
      delete next[name];
      return next;
    });
  }
  function focusFirstError(field: string) {
    const destination = field === "questions" ? 1 : 0;
    if (activeStep !== destination) router.push(stepPaths[destination]);
    setFocusField(field);
  }
  function goToStep(next: number) {
    if (!hydrated || busy || assembling) return;
    if (next > activeStep) {
      const issues = collectExamScheduleIssues(
        {
          courseId,
          classroomIds,
          type,
          title,
          startsAt,
          endsAt,
          allowedSwitches,
          allowedAttempts,
          autoSubmitOnExit,
          autoPublishOnGraded,
        },
        availableClassrooms.map(({ id }) => id),
      );
      const errors = Object.fromEntries(
        issues.map((issue) => [issue.field, issue.message]),
      );
      if (Object.keys(errors).length) {
        setFieldErrors(errors);
        setError(Object.values(errors)[0]);
        focusFirstError(Object.keys(errors)[0]);
        return;
      }
      if (next === 2) {
        void previewPublication(true);
        return;
      }
    }
    setError("");
    setFieldErrors({});
    router.push(stepPaths[next]);
  }
  /** 切换课程会重置 9 组状态，所以先确认再执行（见 requestCourseChange）。 */
  function applyCourse(nextCourseId: string) {
    setCourseId(nextCourseId);
    setClassroomIds([]);
    setQuestions([]);
    setBankLoaded(false);
    setSelected([]);
    setBankSearch("");
    setObjectiveCode("");
    setSelectedObjectiveCodes([]);
    setConceptId("");
    setConceptIds([]);
    setConceptSelectionMessage("");
    setAutoCounts(emptyCounts());
    setShortages([]);
    setPendingAiCount(0);
    setAutoMode(false);
    setScoresEdited(false);
    setTypeSubtotals(null);
    setScoreMode("weights");
    setScoreMessage(null);
    clearFieldError("classroomIds");
    clearFieldError("questions");
  }
  function requestCourseChange(nextCourseId: string) {
    if (nextCourseId === courseId) return;
    const hasWork =
      selected.length > 0 || conceptIds.length > 0 || classroomIds.length > 0;
    if (hasWork) {
      setPendingCourseId(nextCourseId);
      return;
    }
    applyCourse(nextCourseId);
  }
  async function previewPublication(navigateToReview = false) {
    if (pendingAiCount > 0) {
      setError(
        `本次组卷还有 ${pendingAiCount} 道 AI 候选题或生成任务待审核，请先完成审核。`,
      );
      focusFirstError("questions");
      return;
    }
    let rows = selected;
    if (rows.some((item) => !item.objectiveCodes) && courseId && startsAt) {
      try {
        const params = new URLSearchParams({
          courseId,
          startsAt: new Date(startsAt).toISOString(),
        });
        const response = await fetch(`/api/teacher/exams/questions?${params}`);
        const body = await response.json();
        if (!response.ok || !body.success)
          throw new Error(body.error ?? "无法核对题库目标");
        if (currentCourseRef.current !== courseId) return;
        const byId = new Map<string, string[]>(
          (body.data as Q[]).map((item) => [item.id, item.objectiveCodes]),
        );
        rows = selected.map((item) => ({
          ...item,
          objectiveCodes: byId.get(item.questionId) ?? [],
        }));
        setSelected(rows);
      } catch (error) {
        setError(error instanceof Error ? error.message : "无法核对题库目标");
        return;
      }
    }
    const firstMissingObjective = rows.find(
      (item) =>
        (item.objectiveCodes?.length ?? 0) > 1 &&
        !item.objectiveCodes?.includes(item.scoringObjectiveCode ?? ""),
    );
    if (firstMissingObjective) {
      const message = "请在已选题目中为多目标题选择本场考试的计分目标。";
      setError(message);
      setFieldErrors({ questions: message });
      focusFirstError("questions");
      return;
    }
    if ((autoMode || typeSubtotals) && needsScoring) {
      const message = `试卷总分须为 ${targetPoints} 分，且每题分值大于零。请重新配分。`;
      setError(message);
      setFieldErrors({ questions: message });
      focusFirstError("questions");
      return;
    }
    const payload = {
      requestId: (requestIdRef.current ??= crypto.randomUUID()),
      courseId,
      classroomIds,
      type,
      title,
      startsAt,
      endsAt,
      allowedSwitches,
      allowedAttempts,
      autoSubmitOnExit,
      autoPublishOnGraded,
      questions: rows.map(({ questionId, points, scoringObjectiveCode }) => ({
        questionId,
        points,
        objectiveCode: scoringObjectiveCode,
      })),
    };
    const issues = collectExamPublicationIssues(
      payload,
      availableClassrooms.map(({ id }) => id),
    );
    if (issues.length) {
      setFieldErrors(
        Object.fromEntries(issues.map((item) => [item.field, item.message])),
      );
      setError(issues[0]!.message);
      focusFirstError(issues[0]!.field);
      return;
    }
    const result = checkExamPublication(
      payload,
      availableClassrooms.map(({ id }) => id),
    );
    if (result.error !== undefined) {
      setError(result.error);
      return;
    }
    setFieldErrors({});
    setError("");
    if (navigateToReview) {
      router.push(stepPaths[2]);
      return;
    }
    setPublication(result.data);
  }

  async function publish() {
    if (!publication || busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/teacher/exams", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(publication),
      });
      const body = await response.json();
      if (!response.ok || !body.success)
        throw new Error(body.error ?? "发布失败");
      publishedRef.current = true;
      try {
        if (memoryKey) {
          removeCreationDraft(memoryKey);
          removeCreationDraft(memoryKey + ":ai:" + courseId);
        }
      } catch {
        setMemoryStatus("考试已发布，但浏览器未能清除编辑记录。");
      }
      toast("success", "考试已发布。");
      markTeacherWorkspaceDirty();
      // 带标题回列表，由列表页给出一次性的成功提示（否则发布完直接跳走，没有任何确认感）
      router.replace(
        `/teacher/exams?created=${encodeURIComponent(publication.title)}`,
      );
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "发布失败");
    } finally {
      setBusy(false);
    }
  }
  const availableClassrooms = classrooms.filter(
    (item) => item.courseId === courseId,
  );
  const currentCourseObjectives =
    courseObjectives.find((item) => item.courseId === courseId)?.objectives ??
    [];
  const bankAiCounts: Record<QuestionType, number> = {
    ...emptyCounts(),
    [(questionType || QuestionType.SINGLE_CHOICE) as QuestionType]: Math.max(
      1,
      Math.min(20, Math.trunc(count) || 5),
    ),
  };
  const sharedAiConceptIds =
    pickMode === "auto"
      ? conceptIds.length
        ? conceptIds
        : allConceptIds.slice(0, maxExamConcepts)
      : conceptId
        ? [conceptId]
        : allConceptIds.slice(0, maxExamConcepts);
  const courseLabel =
    courses.find((item) => item.id === courseId)?.name ?? "未选择课程";
  const timeLabel =
    startsAt && endsAt
      ? `${startsAt.replace("T", " ")} → ${endsAt.replace("T", " ")}`
      : "未设置";
  const capacity = classroomIds.length * selected.length;
  const capacityFull = capacity > 400;
  const step1Done = Boolean(
    title.trim() && courseId && startsAt && endsAt && classroomIds.length,
  );
  const step2Done = selected.length > 0;
  const issueCount = Object.keys(fieldErrors).length;
  return (
    <>
      <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_19rem]">
        <div className="min-w-0 space-y-5">
          {memoryKey && memoryStatus && (
            <CreationMemoryNotice
              memoryStatus={memoryStatus}
              onRestart={() => {
                if (busy) return;
                try {
                  removeCreationDraft(memoryKey);
                  removeCreationDraft(memoryKey + ":ai:" + courseId);
                  publishedRef.current = true;
                  window.location.replace(stepPaths[0]);
                } catch {
                  setMemoryStatus("浏览器无法清除编辑记录，请检查存储权限。");
                }
              }}
            />
          )}
          <ol
            id="exam-create-steps"
            aria-label="创建考试步骤"
            className="border-border bg-card divide-border grid divide-y rounded-xl border sm:grid-cols-3 sm:divide-x sm:divide-y-0"
          >
            {[
              {
                id: "exam-schedule",
                label: "考试安排",
                hint: "名称、时间与班级",
                done: step1Done,
              },
              {
                id: "exam-questions",
                label: "试卷选题",
                hint: `已选 ${selected.length} 题`,
                done: step2Done,
              },
              {
                id: "exam-publish",
                label: "核对并发布",
                hint: "核对安排、试题与规则",
                done: false,
              },
            ].map((step, index) => (
              <li key={step.id} className="min-w-0">
                <button
                  type="button"
                  disabled={!hydrated || busy || assembling}
                  onClick={() => goToStep(index)}
                  aria-current={activeStep === index ? "step" : undefined}
                  className={`hover:bg-muted/60 flex min-h-14 w-full items-center gap-3 px-3 py-2.5 text-left transition-colors ${
                    activeStep === index
                      ? "bg-sky-50 ring-2 ring-sky-600 ring-inset"
                      : step.done
                        ? "bg-emerald-50/60 hover:bg-emerald-50"
                        : ""
                  }`}
                >
                  <span
                    className={`grid size-7 shrink-0 place-items-center rounded-full text-xs font-semibold ${
                      step.done
                        ? "bg-emerald-600 text-white"
                        : "bg-sky-100 text-sky-800"
                    }`}
                  >
                    {step.done ? (
                      <Check aria-hidden="true" className="size-4" />
                    ) : (
                      index + 1
                    )}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">
                      {step.label}
                    </span>
                    <span className="text-muted-foreground block truncate text-xs">
                      {step.hint}
                    </span>
                  </span>
                  {index < 2 ? (
                    <ChevronRight
                      aria-hidden="true"
                      className="text-muted-foreground/60 ms-auto size-4 shrink-0"
                    />
                  ) : null}
                </button>
              </li>
            ))}
          </ol>
          {activeStep === 0 && (
            <section
              key="exam-step-0"
              id="exam-schedule"
              className="border-border bg-card sl-fade-slide grid scroll-mt-24 gap-4 rounded-xl border p-5 sm:grid-cols-2 xl:grid-cols-3"
            >
              <div className="flex items-start gap-3 sm:col-span-2 xl:col-span-3">
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-sky-50 text-[11px] font-semibold text-sky-700 ring-1 ring-sky-200">
                  1
                </span>
                <div className="min-w-0">
                  <h2 className="font-semibold text-slate-950">考试安排</h2>
                  <p className="mt-0.5 text-xs text-slate-600">
                    名称、课程与时间窗口；参加班级决定谁能看到这场考试。
                  </p>
                </div>
              </div>
              <label className="grid min-w-0 content-start gap-1.5 text-sm font-medium">
                <span>
                  考试名称
                  <FieldRequirement />
                </span>
                <input
                  id="exam-field-title"
placeholder="例如：第一章 单元测试（Tab 补全）"
onKeyDown={event=>completePlaceholderExampleOnTab(event,example=>{setTitle(example);clearFieldError("title")})}
                  className={`${examField} ${fieldErrors.title ? examFieldInvalid : ""}`}
                  value={title}
                  aria-invalid={fieldErrors.title ? true : undefined}
                  aria-describedby={
                    fieldErrors.title ? "exam-error-title" : undefined
                  }
                  onChange={(e) => {
                    setTitle(e.target.value);
                    clearFieldError("title");
                  }}
                />
                {fieldError("title")}
              </label>
              <label className="grid min-w-0 content-start gap-1.5 text-sm font-medium">
                <span>
                  考试类型
                  <FieldRequirement />
                </span>
                <select
                  className={examField}
                  value={type}
                  onChange={(e) => setType(e.target.value)}
                >
                  {Object.entries(examTypeLabels).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid min-w-0 content-start gap-1.5 text-sm font-medium">
                <span>
                  课程
                  <FieldRequirement />
                </span>
                <select
                  id="exam-field-course"
                  className={`${examField} ${fieldErrors.courseId ? examFieldInvalid : ""}`}
                  value={courseId}
                  aria-invalid={fieldErrors.courseId ? true : undefined}
                  aria-describedby={
                    fieldErrors.courseId ? "exam-error-courseId" : undefined
                  }
                  disabled={assembling || busy || courses.length === 0}
                  onChange={(e) => requestCourseChange(e.target.value)}
                >
                  {courses.length === 0 && (
                    <option value="">暂无可选课程</option>
                  )}
                  {courses.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name} · {item.term}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid min-w-0 content-start gap-1.5 text-sm font-medium">
                <span>
                  开考时间
                  <FieldRequirement />
                </span>
                <input
                  id="exam-field-starts"
                  className={`${examField} ${fieldErrors.startsAt ? examFieldInvalid : ""}`}
                  type="datetime-local"
                  value={startsAt}
                  aria-invalid={fieldErrors.startsAt ? true : undefined}
                  aria-describedby={
                    fieldErrors.startsAt ? "exam-error-startsAt" : undefined
                  }
                  onChange={(e) => {
                    const next = e.target.value;
                    setStartsAt(next);
                    clearFieldError("startsAt");
                    // 开考时间后移导致窗口失效时，按 2 小时自动补齐截止时间
                    if (next && endsAt && new Date(endsAt) <= new Date(next)) {
                      setEndsAt(
                        toDateTimeInput(
                          new Date(new Date(next).getTime() + EXAM_DURATION_MS),
                        ),
                      );
                      clearFieldError("endsAt");
                      setTimeHint("已按 2 小时自动补齐截止时间");
                    } else {
                      setTimeHint("");
                    }
                  }}
                />
                {fieldError("startsAt")}
              </label>
              <label className="grid min-w-0 content-start gap-1.5 text-sm font-medium">
                <span>
                  截止时间
                  <FieldRequirement />
                </span>
                <input
                  id="exam-field-ends"
                  className={`${examField} ${fieldErrors.endsAt ? examFieldInvalid : ""}`}
                  type="datetime-local"
                  value={endsAt}
                  aria-invalid={fieldErrors.endsAt ? true : undefined}
                  aria-describedby={
                    fieldErrors.endsAt ? "exam-error-endsAt" : undefined
                  }
                  min={startsAt || undefined}
                  onChange={(e) => {
                    const next = e.target.value;
                    setEndsAt(next);
                    setTimeHint("");
                    if (
                      next &&
                      startsAt &&
                      new Date(next) <= new Date(startsAt)
                    ) {
                      setFieldErrors((old) => ({
                        ...old,
                        endsAt: "截止时间必须晚于开考时间",
                      }));
                    } else {
                      clearFieldError("endsAt");
                    }
                  }}
                />
                {fieldError("endsAt")}
                {timeHint ? (
                  <span
                    role="status"
                    className="text-xs font-normal text-emerald-700"
                  >
                    {timeHint}
                  </span>
                ) : durationLabel ? (
                  <span className="text-muted-foreground text-xs font-normal">
                    考试时长 {durationLabel}
                  </span>
                ) : null}
              </label>
              <div className="min-w-0 space-y-2">
                <label className="grid min-w-0 content-start gap-1.5 text-sm font-medium">
                  <span>
                    允许切屏次数
                    <FieldRequirement />
                  </span>
                  <input
                    id="exam-field-switches"
                    className={`${examField} ${fieldErrors.allowedSwitches ? examFieldInvalid : ""}`}
                    type="number"
                    min="0"
                    max="20"
                    value={allowedSwitches}
                    aria-invalid={
                      fieldErrors.allowedSwitches ? true : undefined
                    }
                    onChange={(e) => {
                      setAllowedSwitches(Number(e.target.value));
                      clearFieldError("allowedSwitches");
                    }}
                  />
                </label>
                <ExamRulePresets
                  switches={allowedSwitches}
                  onChange={setAllowedSwitches}
                />
              </div>
              <ExamAttemptFields
                allowedAttempts={allowedAttempts}
                autoSubmitOnExit={autoSubmitOnExit}
                setAllowedAttempts={(value) => {
                  setAllowedAttempts(value);
                  clearFieldError("allowedAttempts");
                }}
                setAutoSubmitOnExit={setAutoSubmitOnExit}
                fieldClass={`${examField} ${fieldErrors.allowedAttempts ? examFieldInvalid : ""}`}
                attemptsError={fieldErrors.allowedAttempts}
              />
              <div className="rounded-lg border border-slate-200/90 bg-slate-50/70 px-3.5 py-2.5 sm:col-span-2 xl:col-span-3">
                <label className="flex cursor-pointer items-start gap-2.5 text-sm">
                  <input
                    id="exam-field-auto-publish"
                    type="checkbox"
                    className="mt-0.5 size-4 shrink-0 accent-sky-700"
                    checked={autoPublishOnGraded}
                    onChange={(e) => setAutoPublishOnGraded(e.target.checked)}
                  />
                  <span className="min-w-0">
                    <span className="block font-medium text-slate-900">
                      批改完成自动发布
                    </span>
                    <span className="block text-xs text-slate-500">
                      仅客观题/自动判题生效，简答题仍须人工审阅
                    </span>
                  </span>
                </label>
              </div>
              <div className="border-border border-t sm:col-span-2 xl:col-span-3" />
              <fieldset
                id="exam-field-classrooms"
                aria-describedby={
                  fieldErrors.classroomIds
                    ? "exam-error-classroomIds"
                    : undefined
                }
                className={`min-w-0 scroll-mt-24 sm:col-span-2 xl:col-span-3 ${
                  fieldErrors.classroomIds
                    ? "rounded-lg border border-red-300 p-2"
                    : ""
                }`}
              >
                <legend className="text-sm font-medium">
                  参加班级（已选
                  <FieldRequirement /> {classroomIds.length} 个，上限 20）
                </legend>
                <div className="mt-2 flex flex-wrap gap-2">
                  {availableClassrooms.map((item) => (
                    <label
                      key={item.id}
                      className="inline-flex min-h-10 min-w-0 items-center gap-2 rounded-lg border bg-sky-50/40 px-3 text-sm [overflow-wrap:anywhere]"
                    >
                      <input
                        className="size-4 shrink-0 accent-sky-700"
                        type="checkbox"
                        checked={classroomIds.includes(item.id)}
                        onChange={(e) =>
                          setClassroomIds((old) =>
                            e.target.checked
                              ? [...old, item.id]
                              : old.filter((id) => id !== item.id),
                          )
                        }
                      />
                      {item.name}
                    </label>
                  ))}
                  {availableClassrooms.length === 0 && (
                    <p className="text-sm text-slate-600">
                      所选课程暂无可参加考试的班级。
                    </p>
                  )}
                </div>
                {fieldErrors.classroomIds ? (
                  <p
                    id="exam-error-classroomIds"
                    role="alert"
                    className="mt-2 text-xs font-normal text-red-700"
                  >
                    {fieldErrors.classroomIds}
                  </p>
                ) : null}
              </fieldset>
            </section>
          )}
          {activeStep === 1 && (
            <div key="exam-step-1" className="sl-fade-slide space-y-4">
              <section
                id="exam-questions"
                className="border-border bg-card scroll-mt-24 space-y-4 rounded-xl border p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="grid size-6 shrink-0 place-items-center rounded-full bg-sky-50 text-[11px] font-semibold text-sky-700 ring-1 ring-sky-200">
                      2
                    </span>
                    <h2 className="font-semibold text-slate-900">试卷选题</h2>
                  </div>
                  <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 tabular-nums">
                    已选 {selected.length} 题
                  </span>
                </div>
                <SegmentedTabs
                  ariaLabel="选题方式"
                  items={[
                    { value: "auto", label: "按知识点 / 目标自动组卷" },
                    { value: "bank", label: "从题库逐题挑选" },
                  ]}
                  onChange={setPickMode}
                  size="md"
                  value={pickMode}
                />
                {pickMode === "auto" ? (
                  <div className="border-border bg-muted/30 space-y-4 rounded-xl border p-4">
                    {currentCourseObjectives.length > 0 ? (
                      <div className="space-y-2 border-b border-slate-200/80 pb-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-sm font-medium text-slate-900">
                            课程目标（OBJ）
                            <span className="ms-1.5 text-xs font-normal text-slate-500">
                              {selectedObjectiveCodes.length
                                ? `已选 ${selectedObjectiveCodes.length} 项`
                                : "选填 · 可单独按 OBJ 或叠加知识点组卷"}
                            </span>
                          </span>
                          {selectedObjectiveCodes.length > 0 ? (
                            <button
                              type="button"
                              onClick={() => setSelectedObjectiveCodes([])}
                              className="h-7 rounded-md border border-slate-200 bg-white px-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
                            >
                              清空 OBJ
                            </button>
                          ) : null}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {currentCourseObjectives.map((objective) => {
                            const active = selectedObjectiveCodes.includes(
                              objective.code,
                            );
                            return (
                              <button
                                key={objective.code}
                                type="button"
                                aria-pressed={active}
                                title={`${objective.code}：${objective.title}`}
                                onClick={() =>
                                  setSelectedObjectiveCodes((prev) =>
                                    prev.includes(objective.code)
                                      ? prev.filter(
                                          (code) => code !== objective.code,
                                        )
                                      : [...prev, objective.code],
                                  )
                                }
                                className={`inline-flex max-w-full items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs transition-colors ${
                                  active
                                    ? "border-sky-600 bg-sky-50 font-semibold text-sky-800"
                                    : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                                }`}
                              >
                                <span className="shrink-0 rounded bg-sky-100/80 px-1.5 py-0.5 text-[11px] font-bold text-sky-800">
                                  {objective.code}
                                </span>
                                <span className="max-w-44 truncate">
                                  {objective.title}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ) : null}
                    <fieldset>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <legend className="text-sm font-medium text-slate-900">
                          知识点
                          <span className="ms-1.5 text-xs font-normal text-slate-500 tabular-nums">
                            已选 {conceptIds.length} / {allConceptIds.length}
                          </span>
                        </legend>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <input
                            type="search"
                            aria-label="搜索章节或知识点"
                            placeholder="搜索章节或知识点…"
                            value={conceptKeyword}
                            onChange={(e) => setConceptKeyword(e.target.value)}
                            className="h-8 w-44 rounded-lg border border-slate-200 bg-white px-2.5 text-xs focus-visible:outline-2 focus-visible:outline-sky-700"
                          />
                          <button
                            type="button"
                            disabled={allConceptIds.length === 0}
                            onClick={() => {
                              const result = toggleChapterConcepts(
                                conceptIds,
                                allConceptIds,
                                maxExamConcepts,
                              );
                              if (result.exceeded) {
                                setConceptSelectionMessage(
                                  `当前课程共有 ${allConceptIds.length} 个知识点，最多选择 ${maxExamConcepts} 个，请按章节或逐个选择。`,
                                );
                                return;
                              }
                              setConceptIds(result.ids);
                              setConceptSelectionMessage("");
                            }}
                            className="h-8 shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {allConceptsSelected ? "取消全选" : "全选"}
                          </button>
                          {conceptIds.length > 0 ? (
                            <button
                              type="button"
                              onClick={() => {
                                setConceptIds([]);
                                setConceptSelectionMessage("");
                              }}
                              className="h-8 shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                            >
                              清空
                            </button>
                          ) : null}
                        </div>
                      </div>
                      {chapters.length ? (
                        <div className="mt-2 max-h-52 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 bg-white">
                          {chapters.map((chapter) => {
                            const kw = conceptKeyword.trim().toLowerCase();
                            const chapterMatches =
                              !kw || chapter.name.toLowerCase().includes(kw);
                            const visibleNodes = chapterMatches
                              ? chapter.nodes
                              : chapter.nodes.filter((node) =>
                                  `${node.code} ${node.name}`
                                    .toLowerCase()
                                    .includes(kw),
                                );
                            if (kw && visibleNodes.length === 0) return null;
                            const chapterIds = [
                              ...new Set(
                                chapter.nodes.map((node) => node.conceptId),
                              ),
                            ];
                            const selectedCount = chapterIds.filter((id) =>
                              conceptIds.includes(id),
                            ).length;
                            const isOpen = kw
                              ? true
                              : !collapsedChapters[chapter.id];
                            return (
                              <div key={chapter.id}>
                                <div className="flex items-center justify-between gap-2 bg-slate-50/70 px-3 py-2">
                                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-800">
                                    <input
                                      type="checkbox"
                                      className="size-3.5 accent-sky-700"
                                      aria-label={`选择整章：${chapter.name}`}
                                      checked={
                                        chapterIds.length > 0 &&
                                        selectedCount === chapterIds.length
                                      }
                                      disabled={chapterIds.length === 0}
                                      ref={(element) => {
                                        if (element)
                                          element.indeterminate =
                                            selectedCount > 0 &&
                                            selectedCount < chapterIds.length;
                                      }}
                                      onChange={() => {
                                        const result = toggleChapterConcepts(
                                          conceptIds,
                                          chapterIds,
                                          maxExamConcepts,
                                        );
                                        if (result.exceeded) {
                                          setConceptSelectionMessage(
                                            `最多选择 ${maxExamConcepts} 个知识点，请减少其他选择。`,
                                          );
                                          return;
                                        }
                                        setConceptIds(result.ids);
                                        setConceptSelectionMessage("");
                                      }}
                                    />
                                    <span>{chapter.name}</span>
                                    <span className="font-normal text-slate-500 tabular-nums">
                                      ({selectedCount}/{chapterIds.length})
                                    </span>
                                  </label>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setCollapsedChapters((prev) => ({
                                        ...prev,
                                        [chapter.id]: isOpen,
                                      }))
                                    }
                                    className="rounded px-2 py-0.5 text-xs text-slate-500 hover:bg-slate-200/70 hover:text-slate-800"
                                  >
                                    {isOpen ? "收起 ▴" : "展开 ▾"}
                                  </button>
                                </div>
                                {isOpen ? (
                                  <div className="grid gap-1.5 px-3 py-2 sm:grid-cols-2">
                                    {visibleNodes.map((node) => (
                                      <label
                                        key={node.conceptId}
                                        className="flex min-h-7 cursor-pointer items-center gap-2 text-xs text-slate-700"
                                      >
                                        <input
                                          type="checkbox"
                                          className="size-3.5 accent-sky-700"
                                          checked={conceptIds.includes(
                                            node.conceptId,
                                          )}
                                          disabled={
                                            conceptIds.length >=
                                              maxExamConcepts &&
                                            !conceptIds.includes(node.conceptId)
                                          }
                                          onChange={(event) => {
                                            setConceptIds((old) =>
                                              event.target.checked
                                                ? [
                                                    ...new Set([
                                                      ...old,
                                                      node.conceptId,
                                                    ]),
                                                  ]
                                                : old.filter(
                                                    (id) =>
                                                      id !== node.conceptId,
                                                  ),
                                            );
                                            setConceptSelectionMessage("");
                                          }}
                                        />
                                        <span className="truncate">
                                          {node.code} · {node.name}
                                        </span>
                                      </label>
                                    ))}
                                  </div>
                                ) : null}
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="mt-2 text-xs text-slate-500">
                          当前课程暂无正式知识图谱知识点。
                        </p>
                      )}
                      {conceptSelectionMessage ? (
                        <p role="alert" className="mt-2 text-xs text-amber-700">
                          {conceptSelectionMessage}
                        </p>
                      ) : null}
                    </fieldset>
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-medium text-slate-900">
                          各题型题数
                          <span className="ms-1.5 text-xs font-normal text-slate-500 tabular-nums">
                            合计{" "}
                            {Object.values(autoCounts).reduce(
                              (sum, n) => sum + n,
                              0,
                            )}{" "}
                            题
                          </span>
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setAutoCounts({
                                ...emptyCounts(),
                                SINGLE_CHOICE: 6,
                                MULTIPLE_CHOICE: 2,
                                TRUE_FALSE: 2,
                              })
                            }
                            className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-600 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800"
                          >
                            10 题小测
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setAutoCounts({
                                ...emptyCounts(),
                                SINGLE_CHOICE: 10,
                                MULTIPLE_CHOICE: 4,
                                TRUE_FALSE: 4,
                                SHORT_ANSWER: 2,
                              })
                            }
                            className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-600 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800"
                          >
                            20 题标准卷
                          </button>
                          <button
                            type="button"
                            onClick={() => setAutoCounts(emptyCounts())}
                            className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-500 hover:bg-slate-50 hover:text-slate-800"
                          >
                            归零
                          </button>
                        </div>
                      </div>
                      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                        {Object.values(QuestionType).map((questionType) => (
                          <label
                            key={questionType}
                            className={`flex flex-col gap-1 rounded-lg border p-2 text-xs transition-colors ${
                              autoCounts[questionType] > 0
                                ? "border-sky-300 bg-sky-50/50"
                                : "border-slate-200 bg-white"
                            }`}
                          >
                            <span className="truncate font-medium text-slate-700">
                              {QUESTION_TYPE_LABELS[questionType]}
                            </span>
                            <input
                              aria-label={`${QUESTION_TYPE_LABELS[questionType]}题数`}
                              className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-sm font-semibold text-slate-900 tabular-nums focus-visible:outline-2 focus-visible:outline-sky-700"
                              type="number"
                              min="0"
                              max="200"
                              value={autoCounts[questionType]}
                              onChange={(event) =>
                                setAutoCounts((old) => ({
                                  ...old,
                                  [questionType]: Math.max(
                                    0,
                                    Math.min(
                                      200,
                                      Math.trunc(
                                        Number(event.target.value) || 0,
                                      ),
                                    ),
                                  ),
                                }))
                              }
                            />
                          </label>
                        ))}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        className="tt-btn h-9 px-4 text-sm disabled:opacity-50"
                        disabled={assembling}
                        onClick={() => void assembleFromBank()}
                      >
                        {assembling ? "正在组卷…" : "从题库自动组卷"}
                      </button>
                      {assembling ? (
                        <TaskProgressStrip
                          className="sl-fade-slide w-full"
                          hint="正在按章节/知识点、课程目标权重与近三年禁重规则智能组卷…"
                          label="正在从题库自动组卷…"
                          tone="ai"
                        />
                      ) : null}
                      {assemblyCoverage?.selection ===
                        `${conceptIds.join(",")}|${selectedObjectiveCodes.join(",")}` && (
                        <span role="status" className="text-xs text-slate-600">
                          覆盖 {assemblyCoverage.covered} /{" "}
                          {conceptIds.length || selectedObjectiveCodes.length}{" "}
                          个{conceptIds.length ? "知识点" : "课程目标"}
                        </span>
                      )}
                    </div>
                    {shortages.length ? (
                      <p role="status" className="text-xs text-amber-800">
                        题库缺口：
                        {shortages
                          .map(
                            (item) =>
                              `${QUESTION_TYPE_LABELS[item.type]}缺 ${item.requested - item.found} 道`,
                          )
                          .join(" · ")}
                      </p>
                    ) : null}
                  </div>
                ) : (
                  <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
                    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
                      <input
                        type="search"
                        aria-label="搜索题目标题或题干"
                        placeholder="搜索题目标题或题干…"
                        value={bankSearch}
                        onChange={(e) => setBankSearch(e.target.value)}
                        className="h-10 min-w-0 rounded-lg border px-3 text-sm"
                      />
                      <select
                        className="h-10 min-w-0 rounded-lg border px-2"
                        value={conceptId}
                        aria-label="章节与知识点筛选"
                        onChange={(event) => {
                          setConceptId(event.target.value);
                          void load({ conceptId: event.target.value });
                        }}
                      >
                        <option value="">全部章节 / 知识点</option>
                        {filterChapters.map((chapter) => (
                          <optgroup key={chapter.id} label={chapter.name}>
                            {chapter.nodes.length > 0 ? (
                              <option value={`chapter:${chapter.id}`}>
                                整章：{chapter.name}（含 {chapter.nodes.length}{" "}
                                个知识点）
                              </option>
                            ) : null}
                            {chapter.nodes.map((node) => (
                              <option
                                key={node.conceptId}
                                value={node.conceptId}
                              >
                                {formatPointCode(node.code, node.name)}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                      <select
                        className="h-10 min-w-0 rounded-lg border px-2"
                        value={objectiveCode}
                        onChange={(event) => {
                          setObjectiveCode(event.target.value);
                          void load({ objectiveCode: event.target.value });
                        }}
                        aria-label="课程目标筛选"
                      >
                        <option value="">全部课程目标 (OBJ)</option>
                        {courseObjectives
                          .find((item) => item.courseId === courseId)
                          ?.objectives.map((objective) => (
                            <option key={objective.code} value={objective.code}>
                              {objective.code} · {objective.title}
                            </option>
                          ))}
                      </select>
                      <button
                        type="button"
                        className="h-10 rounded-lg border bg-white px-3 text-xs font-medium text-slate-600 hover:bg-slate-50"
                        onClick={() => {
                          setBankSearch("");
                          setQuestionType("");
                          setConceptId("");
                          setObjectiveCode("");
                          setShowBlockedQuestions(false);
                          void load({ conceptId: "", objectiveCode: "" });
                        }}
                      >
                        重置
                      </button>
                    </div>
                    <BankTypeFilter
                      items={searchedBank}
                      value={questionType}
                      onChange={setQuestionType}
                    />
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span
                        role="status"
                        className="text-xs text-slate-600 tabular-nums"
                      >
                        {busy
                          ? "正在查询…"
                          : bankLoaded
                            ? `可选 ${filteredBank.filter((item) => !item.blocked).length} 道`
                            : ""}
                      </span>
                      {filteredBank.some((item) => item.blocked) ? (
                        <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-600">
                          <input
                            type="checkbox"
                            className="size-3.5 accent-sky-700"
                            checked={showBlockedQuestions}
                            onChange={(e) =>
                              setShowBlockedQuestions(e.target.checked)
                            }
                          />
                          显示三年禁重（
                          {filteredBank.filter((item) => item.blocked).length}）
                        </label>
                      ) : null}
                      <input
                        aria-label="一键选题数量"
                        className="h-10 w-20 rounded-lg border px-2"
                        type="number"
                        min="1"
                        max="200"
                        value={count}
                        onChange={(e) => setCount(Number(e.target.value))}
                      />
                      <button
                        type="button"
                        className="tt-btn h-10 px-3 text-sm"
                        disabled={busy || !filteredBank.some((q) => !q.blocked)}
                        onClick={randomPick}
                      >
                        一键选题
                      </button>
                    </div>
                    {(() => {
                      const eligibleQuestions = filteredBank.filter(
                        (item) => !item.blocked,
                      );
                      const blockedQuestions = filteredBank.filter(
                        (item) => item.blocked,
                      );
                      const visibleQuestions = showBlockedQuestions
                        ? [...eligibleQuestions, ...blockedQuestions]
                        : eligibleQuestions;
                      if (visibleQuestions.length === 0) {
                        return (
                          <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-600">
                            {busy
                              ? "正在加载题库…"
                              : bankLoaded
                                ? blockedQuestions.length > 0
                                  ? `当前筛选下暂无可选题（${blockedQuestions.length} 道近三年已用）。`
                                  : "没有符合条件的题目，可调整上方筛选条件。"
                                : "尚未加载题库，选择上方筛选条件即可查询。"}
                          </p>
                        );
                      }
                      return (
                        <ul className="max-h-[32rem] space-y-2.5 overflow-y-auto pr-1">
                          {visibleQuestions.map((item) => {
                            const added = selected.some(
                              (row) => row.questionId === item.id,
                            );
                            return (
                              <li key={item.id}>
                                <BankQuestionCard
                                  item={item}
                                  href={`/teacher/questions/${item.id}?from=exam-create`}
                                  codes={item.objectiveCodes}
                                  objectives={currentCourseObjectives}
                                  added={added}
                                  blocked={item.blocked && !added}
                                  onFilter={(code) => {
                                    const next =
                                      code === objectiveCode ? "" : code;
                                    setObjectiveCode(next);
                                    void load({ objectiveCode: next });
                                  }}
                                  onToggle={() =>
                                    added ? remove(item.id) : add(item)
                                  }
                                />
                              </li>
                            );
                          })}
                        </ul>
                      );
                    })()}
                  </div>
                )}
                <ExamAIGeneration
                  memoryKey={memoryKey}
                  key={JSON.stringify([memoryKey, courseId])}
                  courseId={courseId}
                  conceptIds={sharedAiConceptIds}
                  counts={pickMode === "auto" ? autoCounts : bankAiCounts}
                  shortages={pickMode === "auto" ? shortages : []}
                  graphNodes={graphNodes}
                  onPendingChange={setPendingAiCount}
                  onConfirmed={(item) => {
                    if (currentCourseRef.current === courseId)
                      addConfirmed(item);
                  }}
                />
              </section>
              <section
                id="exam-field-questions"
                className={`bg-card scroll-mt-24 rounded-xl border p-5 ${
                  fieldErrors.questions ? "border-red-300" : "border-border"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="grid size-6 shrink-0 place-items-center rounded-full bg-sky-50 text-[11px] font-semibold text-sky-700 ring-1 ring-sky-200">
                      2
                    </span>
                    <h2 className="font-semibold text-slate-900">
                      题目顺序与分值
                    </h2>
                    {pendingAiCount > 0 ? (
                      <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">
                        {pendingAiCount} 道 AI 题待审核
                      </span>
                    ) : null}
                  </div>
                  <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 tabular-nums">
                    {selected.length} 题 · {totalPoints} 分
                  </span>
                </div>
                {capacityFull ? (
                  <p className="mt-2 text-xs font-medium text-red-700">
                    {classroomIds.length} 班 × {selected.length} 题 = {capacity}
                    ，已超上限 400，请减少班级或题目
                  </p>
                ) : null}
                <ExamScoreToolbar
                  questionCount={selected.length}
                  busy={assembling}
                  totalPoints={totalPoints}
                  targetPoints={targetPoints}
                  fixedTarget={autoMode}
                  mode={scoreMode}
                  message={scoreMessage}
                  onTargetChange={(value) => {
                    setManualTarget(Number.isFinite(value) ? value : 0);
                    setScoreMessage(null);
                  }}
                  onOrganize={requestOrganize}
                  onDistribute={requestScoreMode}
                  onClear={() => setPendingClear(true)}
                />
                {fieldError("questions")}
                {!fieldErrors.questions &&
                  selected.some(
                    (item) =>
                      (item.objectiveCodes?.length ?? 0) > 1 &&
                      !item.scoringObjectiveCode,
                  ) && (
                    <p className="mt-2 text-sm text-slate-600">
                      有些题目关联多个课程目标，请为每道此类题选择本场考试的计分目标。
                    </p>
                  )}
                {(autoMode || typeSubtotals) &&
                selected.length > 0 &&
                needsScoring ? (
                  <p role="status" className="mt-2 text-sm text-amber-700">
                    {totalPoints < targetPoints &&
                      `待分配 ${formatPoints(targetPoints - totalPoints)} 分。`}
                    {totalPoints > targetPoints &&
                      `超出目标 ${formatPoints(totalPoints - targetPoints)} 分。`}
                    {selected.some((item) => item.points <= 0) &&
                      "有题目尚未配分。"}
                    请核对配分后发布。
                  </p>
                ) : null}
                {selected.length === 0 ? (
                  <p className="mt-3 rounded-lg bg-slate-50 p-4 text-sm text-slate-600">
                    还没有选题。可在上方按知识点自动组卷，或从题库列表逐题「加入」。
                  </p>
                ) : null}
                <ol className="mt-3 max-h-[28rem] overflow-y-auto pr-1">
                  {selected.map((item, index) => (
                    <li
                      key={item.questionId}
                      className="relative flex flex-wrap items-center gap-2 border-b py-2 focus-within:bg-sky-50/40 hover:bg-sky-50/40"
                    >
                      <span className="min-w-0 flex-1 basis-48 [overflow-wrap:anywhere]">
                        {index + 1}.{" "}
                        <Link
                          href={`/teacher/questions/${item.questionId}?from=exam-create`}
                          prefetch={false}
                          className="underline decoration-slate-300 underline-offset-2 after:absolute after:inset-0 after:rounded-md hover:text-sky-800 hover:decoration-sky-500 focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-sky-700"
                        >
                          {item.title}
                        </Link>{" "}
                        {item.objectiveCodes && (
                          <ObjectiveTags
                            codes={item.objectiveCodes}
                            objectives={currentCourseObjectives}
                          />
                        )}
                      </span>
                      {(item.objectiveCodes?.length ?? 0) > 1 && (
                        <select
                          id={`exam-scoring-objective-${item.questionId}`}
                          aria-label={`第 ${index + 1} 题考试计分目标`}
                          className="relative z-10 h-10 max-w-full rounded-lg border bg-white px-2 text-sm"
                          value={item.scoringObjectiveCode ?? ""}
                          onChange={(event) => {
                            const scoringObjectiveCode =
                              event.target.value || undefined;
                            setSelected((old) =>
                              old.map((row) =>
                                row.questionId === item.questionId
                                  ? { ...row, scoringObjectiveCode }
                                  : row,
                              ),
                            );
                            clearFieldError("questions");
                          }}
                        >
                          <option value="">选择计分目标</option>
                          {item.objectiveCodes?.map((code) => (
                            <option key={code} value={code}>
                              {code} ·{" "}
                              {courseObjectives
                                .find((item) => item.courseId === courseId)
                                ?.objectives.find((item) => item.code === code)
                                ?.title ?? code}
                            </option>
                          ))}
                        </select>
                      )}
                      <input
                        aria-label={`第 ${index + 1} 题分值`}
                        className="relative z-10 h-10 w-20 rounded-lg border bg-white px-2 text-sm"
                        type="number"
                        min="0.01"
                        step="0.01"
                        value={item.points}
                        onChange={(e) => {
                          setScoresEdited(true);
                          setTypeSubtotals(null);
                          setScoreMode("custom");
                          setScoreMessage(null);
                          setSelected(
                            selected.map((row, i) =>
                              i === index
                                ? { ...row, points: Number(e.target.value) }
                                : row,
                            ),
                          );
                        }}
                      />
                      <button
                        type="button"
                        aria-label={`上移第 ${index + 1} 题`}
                        disabled={index === 0}
                        onClick={() => move(index, -1)}
                        className="relative z-10 inline-grid size-10 place-items-center rounded-lg border text-slate-600 hover:bg-sky-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:opacity-40 disabled:hover:bg-transparent"
                      >
                        <ChevronUp aria-hidden="true" className="size-4" />
                      </button>
                      <button
                        type="button"
                        aria-label={`下移第 ${index + 1} 题`}
                        disabled={index === selected.length - 1}
                        onClick={() => move(index, 1)}
                        className="relative z-10 inline-grid size-10 place-items-center rounded-lg border text-slate-600 hover:bg-sky-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:opacity-40 disabled:hover:bg-transparent"
                      >
                        <ChevronDown aria-hidden="true" className="size-4" />
                      </button>
                      <button
                        type="button"
                        aria-label={`移除第 ${index + 1} 题`}
                        onClick={() => remove(item.questionId)}
                        className="relative z-10 inline-grid size-10 place-items-center rounded-lg border border-red-200 text-red-700 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                      >
                        <Trash2 aria-hidden="true" className="size-4" />
                      </button>
                    </li>
                  ))}
                </ol>
              </section>
            </div>
          )}
          {activeStep === 2 && (
            <section
              key="exam-review"
              className="bg-card sl-fade-slide space-y-5 rounded-xl border p-5"
              aria-labelledby="exam-review-title"
            >
              <h2 id="exam-review-title" className="font-semibold">
                3 核对并发布
              </h2>
              <p className="text-muted-foreground text-sm">
                请核对考试安排、试卷和规则。发布后会冻结试卷和考试规则。
              </p>
              <dl className="grid gap-4 text-sm sm:grid-cols-2">
                {[
                  ["考试名称", title || "未填写"],
                  ["课程", courseLabel],
                  ["考试类型", examTypeLabel(type)],
                  ["考试时间", timeLabel],
                  [
                    "参加班级",
                    availableClassrooms
                      .filter((room) => classroomIds.includes(room.id))
                      .map((room) => room.name)
                      .join("、") || "未选择",
                  ],
                  ["试卷", `${selected.length} 题 · ${totalPoints} 分`],
                  ["允许切屏", `${allowedSwitches} 次`],
                  ["允许考试次数", `${allowedAttempts} 次`],
                  [
                    "考试期间退出",
                    autoSubmitOnExit
                      ? "自动交卷并计 1 次"
                      : "保留作答，可继续考试",
                  ],
                  [
                    "成绩发布",
                    autoPublishOnGraded
                      ? selected.some((item) => item.type === "SHORT_ANSWER")
                        ? "已开启自动发布（含简答题，须教师人工审阅后再发布）"
                        : "批改完成自动发布（考试结束收卷后自动公布）"
                      : "人工确认后手动发布",
                  ],
                ].map(([label, value]) => (
                  <div key={label} className="min-w-0">
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="mt-1 font-medium break-words">{value}</dd>
                  </div>
                ))}
              </dl>
              <div className="flex gap-3">
                <button
                  type="button"
                  className="tt-btn-line"
                  onClick={() => goToStep(0)}
                >
                  修改考试安排
                </button>
                <button
                  type="button"
                  className="tt-btn-line"
                  onClick={() => goToStep(1)}
                >
                  修改试卷选题
                </button>
              </div>
              {selected.length ? (
                (() => {
                  const detailById = new Map(
                    questions.map((item) => [item.id, item]),
                  );
                  const sections: Array<{
                    type: QuestionType;
                    items: Array<{ row: Selected; number: number }>;
                    subtotal: number;
                  }> = [];
                  selected.forEach((row, index) => {
                    const last = sections[sections.length - 1];
                    if (last && last.type === row.type) {
                      last.items.push({ row, number: index + 1 });
                      last.subtotal =
                        Math.round((last.subtotal + row.points) * 100) / 100;
                    } else {
                      sections.push({
                        type: row.type,
                        items: [{ row, number: index + 1 }],
                        subtotal: Math.round(row.points * 100) / 100,
                      });
                    }
                  });
                  return (
                    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                      <header className="border-b border-slate-200 bg-slate-50/75 px-6 py-5 text-center">
                        <h3 className="text-lg font-bold break-words text-slate-950">
                          {title || "未命名试卷"}
                        </h3>
                        <p className="mt-1.5 text-xs text-slate-600 tabular-nums">
                          {courseLabel} · {examTypeLabel(type)} · 共{" "}
                          {selected.length} 题 · 满分 {totalPoints} 分
                          {durationLabel ? ` · 时长 ${durationLabel}` : ""}
                        </p>
                        <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-xs">
                          {sections.map((section, sIdx) => (
                            <span
                              key={`${section.type}-${sIdx}`}
                              className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-slate-700 tabular-nums"
                            >
                              {CN_SECTION_NUMS[sIdx] ?? sIdx + 1}、
                              {QUESTION_TYPE_LABELS[section.type]}（
                              {section.items.length} 题，{section.subtotal} 分）
                            </span>
                          ))}
                        </div>
                      </header>
                      <div className="divide-y divide-slate-200 px-6 py-5">
                        {sections.map((section, sIdx) => (
                          <div
                            key={`${section.type}-${sIdx}`}
                            className="space-y-4 py-4 first:pt-0 last:pb-0"
                          >
                            <div className="flex flex-wrap items-baseline justify-between gap-2">
                              <h4 className="text-sm font-bold text-slate-900">
                                {CN_SECTION_NUMS[sIdx] ?? sIdx + 1}、
                                {QUESTION_TYPE_LABELS[section.type]}
                              </h4>
                              <span className="text-xs text-slate-500 tabular-nums">
                                共 {section.items.length} 题，小计{" "}
                                {section.subtotal} 分
                              </span>
                            </div>
                            <ol className="space-y-4">
                              {section.items.map(({ row, number }) => {
                                const detail = detailById.get(row.questionId);
                                const content =
                                  row.content ?? detail?.content ?? "";
                                const options =
                                  row.options ?? detail?.options ?? [];
                                const objCodes = row.scoringObjectiveCode
                                  ? [row.scoringObjectiveCode]
                                  : (row.objectiveCodes ??
                                    detail?.objectiveCodes ??
                                    []);
                                return (
                                  <li
                                    key={row.questionId}
                                    className="rounded-lg border border-slate-200/80 bg-slate-50/40 p-4 text-sm"
                                  >
                                    <div className="flex flex-wrap items-start justify-between gap-2">
                                      <div className="min-w-0 flex-1 font-medium break-words text-slate-900">
                                        <span className="me-1.5 font-semibold text-sky-800 tabular-nums">
                                          {number}.
                                        </span>
                                        {row.title}
                                        {objCodes.length > 0 ? (
                                          <span className="ms-1.5 inline-flex flex-wrap gap-1 align-middle">
                                            {objCodes.map((code) => (
                                              <span
                                                key={code}
                                                className="rounded bg-sky-50 px-1.5 py-0.5 text-[11px] font-semibold text-sky-700"
                                              >
                                                {code}
                                              </span>
                                            ))}
                                          </span>
                                        ) : null}
                                      </div>
                                      <span className="shrink-0 rounded-md bg-white px-2 py-0.5 text-xs font-semibold text-slate-700 tabular-nums ring-1 ring-slate-200">
                                        {row.points} 分
                                      </span>
                                    </div>
                                    {content && content !== row.title ? (
                                      <p className="mt-2.5 leading-7 break-words whitespace-pre-wrap text-slate-700">
                                        {content}
                                      </p>
                                    ) : null}
                                    {options.length > 0 ? (
                                      <ul className="mt-2.5 grid gap-1.5 text-slate-700 sm:grid-cols-2">
                                        {options.map((option) => (
                                          <li
                                            key={option.label}
                                            className="rounded-md bg-white px-3 py-1.5 text-xs leading-6 break-words whitespace-pre-wrap ring-1 ring-slate-200/70"
                                          >
                                            <span className="me-1.5 font-semibold text-slate-900">
                                              {option.label}.
                                            </span>
                                            {option.content}
                                          </li>
                                        ))}
                                      </ul>
                                    ) : null}
                                  </li>
                                );
                              })}
                            </ol>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()
              ) : (
                <p className="text-muted-foreground text-sm">
                  尚未选题，请返回试卷选题补充。
                </p>
              )}
            </section>
          )}
          <div className="flex items-center justify-between gap-3">
            {activeStep > 0 ? (
              <button
                type="button"
                className="tt-btn-line"
                disabled={busy || assembling}
                onClick={() => goToStep(activeStep - 1)}
              >
                上一步
              </button>
            ) : (
              <span />
            )}
            {activeStep < 2 && (
              <button
                type="button"
                className="tt-btn-cta"
                disabled={!hydrated || busy || assembling}
                onClick={() => goToStep(activeStep + 1)}
              >
                下一步：{activeStep === 0 ? "试卷选题" : "核对并发布"}
              </button>
            )}
          </div>
        </div>
        <aside
          id="exam-publish"
          className="min-w-0 scroll-mt-24 xl:sticky xl:top-16"
        >
          <div className="border-border bg-muted/40 space-y-3 rounded-xl border p-4">
            <div>
              <h2 className="text-sm font-semibold">考试概要</h2>
              <p className="text-muted-foreground mt-0.5 text-xs">
                发布前核对这四项
              </p>
            </div>
            <div className="space-y-1.5">
              <p className="text-sm font-medium [overflow-wrap:anywhere]">
                {courseLabel}
              </p>
              <p className="text-muted-foreground text-xs leading-5">
                {examTypeLabel(type)} · {timeLabel}
              </p>
              <p className="text-muted-foreground text-xs leading-5">
                参加班级 {classroomIds.length} 个 · {selected.length} 题 ·{" "}
                {totalPoints} 分
              </p>
            </div>
            <div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground">
                  题量上限（班级 × 题目）
                </span>
                <span
                  className={
                    capacityFull
                      ? "font-semibold text-red-700"
                      : "text-muted-foreground"
                  }
                >
                  {capacity} / 400
                </span>
              </div>
              <div className="bg-muted mt-1.5 h-1.5 overflow-hidden rounded-full">
                <div
                  className={`h-full rounded-full ${
                    capacityFull ? "bg-red-500" : "bg-sky-600"
                  }`}
                  style={{ width: `${Math.min(100, capacity / 4)}%` }}
                />
              </div>
            </div>
            {issueCount ? (
              <p
                role="alert"
                className="rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
              >
                有 {issueCount} 处需要修正，已定位到第一处标红项。
              </p>
            ) : error ? (
              <p
                role="alert"
                className="rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
              >
                {error}
              </p>
            ) : step1Done && step2Done ? (
              <p
                role="status"
                className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800"
              >
                信息齐备，可以核对发布。
              </p>
            ) : (
              <p className="bg-muted/70 text-muted-foreground rounded-lg px-3 py-2 text-xs leading-5">
                还差：{!step1Done ? "考试安排" : ""}
                {!step1Done && !step2Done ? "、" : ""}
                {!step2Done ? "试卷选题" : ""}
                ，补齐后即可发布。
              </p>
            )}
            <button
              type="button"
              className="tt-btn-cta inline-flex min-h-10 w-full items-center justify-center rounded-lg bg-sky-700 px-4 text-sm font-medium text-white hover:bg-sky-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 disabled:opacity-50"
              disabled={busy || assembling}
              onClick={() =>
                activeStep === 2
                  ? void previewPublication()
                  : goToStep(activeStep + 1)
              }
            >
              {activeStep === 2
                ? "核对并发布"
                : activeStep === 0
                  ? "下一步：试卷选题"
                  : "下一步：核对并发布"}
            </button>
          </div>
        </aside>
      </div>
      {scoreDialog && (
        <TypedScoreDialog
          questions={selected.map((row) => ({
            id: row.questionId,
            title: row.title,
            type: row.type,
            points: row.points,
          }))}
          target={targetPoints}
          initiallyLocked={[]}
          exam={{
            fixedTarget: autoMode,
            preset: scoreDialog,
            initialSubtotals: typeSubtotals ?? undefined,
            recommend: (goal) =>
              sumExamPointsByType(
                distributeExamPoints(selected, weights, goal),
              ),
          }}
          onApply={(points, goal) => {
            applyScores(points, goal, "typed");
            closeScoreDialog();
          }}
          onClose={closeScoreDialog}
        />
      )}
      <ConfirmDialog
        open={evenPreview !== null}
        title="预览全卷均分"
        busy={false}
        confirmLabel="应用分值"
        onCancel={() => setEvenPreview(null)}
        onConfirm={() => {
          if (evenPreview) applyScores(evenPreview, targetPoints, "even");
          setEvenPreview(null);
        }}
      >
        {evenPreview && (
          <p>
            共 {evenPreview.length} 题，
            {evenPreview[0] === evenPreview.at(-1)
              ? `每题 ${evenPreview[0]} 分`
              : `每题 ${evenPreview.at(-1)}–${evenPreview[0]} 分，尾差按题序分配`}
            ，合计 {targetPoints} 分。
          </p>
        )}
      </ConfirmDialog>
      <ConfirmDialog
        open={pendingCourseId !== null}
        title="切换课程会清空当前试卷"
        busy={false}
        confirmLabel="清空并切换"
        onCancel={() => setPendingCourseId(null)}
        onConfirm={() => {
          const next = pendingCourseId;
          setPendingCourseId(null);
          if (next) applyCourse(next);
        }}
      >
        <p>
          当前已选 {selected.length} 道题、{classroomIds.length} 个教学班
          {conceptIds.length ? `、${conceptIds.length} 个知识点` : ""}
          。切换课程后这些内容会清空，且无法撤销。
        </p>
      </ConfirmDialog>
      <ConfirmDialog
        open={pendingOrganize}
        title="按题型重新排列题目"
        busy={false}
        confirmLabel="重新排列"
        onCancel={() => setPendingOrganize(false)}
        onConfirm={() => {
          setPendingOrganize(false);
          organizeOrder();
        }}
      >
        <p>
          将按「单选 → 多选 → 判断 → 填空 → 编程 → 简答」重排 {selected.length}{" "}
          道题，同题型内保持当前顺序；你手动调整过的位置会被覆盖。
        </p>
      </ConfirmDialog>
      <ConfirmDialog
        open={pendingClear}
        title="清空本次选题"
        busy={false}
        confirmLabel="清空"
        onCancel={() => setPendingClear(false)}
        onConfirm={() => {
          setSelected([]);
          setTypeSubtotals(null);
          setAutoMode(false);
          setScoresEdited(false);
          setPendingClear(false);
          setScoreMode("weights");
          setOrderAdjusted(false);
          setScoreMessage({
            text: "已清空本次选题，题库原题不受影响",
            tone: "info",
          });
        }}
      >
        <p>
          将移除本次选题的 {selected.length} 道题及已配分值，题库原题不受影响。
        </p>
      </ConfirmDialog>
      <ExamPublicationDialog
        exam={publication}
        course={
          courses.find((item) => item.id === publication?.courseId)?.name ?? ""
        }
        classrooms={availableClassrooms
          .filter(({ id }) => publication?.classroomIds.includes(id))
          .map(({ name }) => name)}
        busy={busy}
        error={error}
        onClose={() => {
          setPublication(null);
          setError("");
        }}
        onConfirm={() => void publish()}
      />
    </>
  );
}
