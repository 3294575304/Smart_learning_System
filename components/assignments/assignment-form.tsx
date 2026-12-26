"use client";
import {
  BankQuestionCard,
  BankTypeFilter,
  ObjectiveTags,
} from "@/components/questions/shared/bank-question-card";
import { FieldRequirement } from "@/components/ui/field-requirement";
import {
  assignmentCategorySchema,
  ASSIGNMENT_CATEGORY_LABELS,
} from "@/services/assignments/category";

import { zodResolver } from "@hookform/resolvers/zod";
import type { QuestionType } from "@prisma/client";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronRight,
  ExternalLink,
  ListOrdered,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { restoreCreationMemory } from "./creation-memory";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";

import { AssignmentReview } from "./assignment-review";
import styles from "./assignment-form.module.css";

import { requestAssignmentApi } from "@/components/assignments/request-api";
import { markTeacherWorkspaceDirty } from "@/components/dashboard/teacher-workspace-refresh";
import { SegmentedTabs } from "@/components/ui/segmented-tabs";
import { toast } from "@/components/ui/toast";
import { SUBMISSION_ATTACHMENT_FORMATS } from "@/services/assignments/attachment-formats";
import {
  distributeAssignmentPointsByType,
  selectAssignmentQuestions,
} from "@/services/assignments/editor-helpers";
import {
  DEFAULT_EXAM_TYPE_WEIGHTS,
  distributeIntegerByTypePoints,
  distributeIntegerEvenPoints,
  distributeIntegerExamPoints,
} from "@/services/exams/auto-assembly-scoring";
import type { AssignmentUpsertData } from "@/services/assignments/schemas";
import {
  validateEditorAction,
  courseSwitchImpact,
} from "@/services/assignments/editor-review";
import { EditorDialog } from "./editor-dialog";
import { AttachmentDropZone } from "./attachment-drop-zone";
import { TypedScoreDialog } from "./typed-score-dialog";
import {
  AssignmentAssemblyDialog,
  type AssemblyChapter,
} from "./assignment-assembly-dialog";
import type { AssignmentPublicationPreview } from "@/services/assignments/editor-assistance-schemas";
import type { TeacherAssignmentView } from "@/services/assignments/types";
import { QUESTION_TYPE_LABELS } from "@/services/questions/constants";
import {
  isAssignmentQuestionOrderOrganized,
  organizeAssignmentQuestions,
} from "@/services/assignments/question-order";

const formSchema = z.object({
  category: assignmentCategorySchema,
  title: z.string().trim().min(2, "作业名称至少需要 2 个字符").max(120),
  description: z.string().trim().max(5000),
  classroomId: z.string().min(1, "请选择发布班级"),
  publishedAt: z.string().min(1, "请选择发布时间"),
  dueAt: z.string().min(1, "请选择截止时间"),
  allowResubmission: z.boolean(),
  autoPublishOnGraded: z.boolean(),
});

type FormValues = z.infer<typeof formSchema>;

interface EditorQuestion {
  id: string;
  title: string;
  content?: string;
  options?: Array<{ label: string; content: string }>;
  type: QuestionType;
  questionCategoryId: string | null;
  questionCategory?: { name: string } | null;
  programmingTotalPoints?: number | null;
  graphBindings?: Array<{ courseId: string; conceptId: string }>;
  objectiveCodesByCourse?: Record<string, string[]>;
}

interface SelectedQuestion extends EditorQuestion {
  points: number;
}

interface AssignmentFormProps {
  memoryKey?: string;
  mode: "create" | "edit";
  assemblyChapters?: Record<string, AssemblyChapter[]>;
  courseObjectivesByCourse?: Record<
    string,
    Array<{ code: string; title: string }>
  >;
  publicationCourses?: Array<{ id: string; name: string; term: string }>;
  classrooms: Array<{
    id: string;
    name: string;
    courseId?: string | null;
    questionCategoryId?: string | null;
  }>;
  courses?: Array<{
    id: string;
    name: string;
    term?: string;
    courseNo?: string;
    courseIds?: string[];
    chapters: Array<{
      id: string;
      name: string;
      nodes: Array<{ conceptId: string; code?: string; name?: string }>;
    }>;
  }>;
  questions: EditorQuestion[];
  assignment?: TeacherAssignmentView;
  /** 编辑同批多班级草稿时的批次信息；单班草稿不传。 */
  batch?: {
    batchId: string;
    members: Array<{
      id: string;
      classroomId: string;
      classroomName: string;
      status: string;
    }>;
  };
  defaultDueDays?: number;
  defaultAllowResubmission?: boolean;
  initialClassroomId?: string;
  initialTitle?: string;
  initialDescription?: string;
  initialQuestionIds?: string[];
  returnHref?: string;
  returnLabel?: string;
}

interface PreparedAction {
  input: AssignmentUpsertData;
  classroomIds: string[];
  courseLabel: string;
  classroomNames: string[];
  resourceNames: string[];
  scoreMode: string;
  preview?: AssignmentPublicationPreview;
  publish: boolean;
}

function datetimeLocal(date: Date | null | undefined): string {
  if (!date) return "";
  const value = new Date(date);
  const local = new Date(value.getTime() - value.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

function initialQuestionPoints(
  question: Pick<EditorQuestion, "type" | "programmingTotalPoints">,
) {
  return question.type === "PYTHON_PROGRAMMING" &&
    question.programmingTotalPoints != null
    ? question.programmingTotalPoints
    : 10;
}

export function AssignmentForm(props: AssignmentFormProps) {
  const key = props.mode === "create" ? props.memoryKey : undefined;
  const [revision, reset] = useState(0);
  return (
    <AssignmentEditor
      key={JSON.stringify([key, revision])}
      {...props}
      memoryKey={key}
      restart={() => reset((n) => n + 1)}
    />
  );
}

function AssignmentEditor({
  memoryKey,
  restart,
  mode,
  classrooms,
  questions,
  courses = [],
  publicationCourses = [],
  assemblyChapters = {},
  courseObjectivesByCourse = {},
  assignment,
  batch,
  defaultDueDays = 7,
  defaultAllowResubmission = false,
  initialClassroomId,
  initialTitle,
  initialDescription,
  initialQuestionIds,
  returnHref,
  returnLabel,
}: AssignmentFormProps & { restart: () => void }) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const wizard = true;
  function goToStep(next: 1 | 2 | 3) {
    setServerError(null);
    setStep(next);
    document
      .getElementById("assignment-editor")
      ?.scrollIntoView({ block: "start" });
  }
  async function nextStep() {
    if (step === 1) {
      if (!(await form.trigger())) return;
      const { publishedAt, dueAt } = form.getValues();
      if (
        new Date(dueAt) <= new Date(publishedAt) ||
        new Date(dueAt) <= new Date()
      ) {
        form.setError("dueAt", {
          message: "截止时间必须晚于发布时间，且晚于当前时间。",
        });
        return;
      }
      goToStep(2);
    } else {
      await form.handleSubmit(
        (values) => persist(values, true, true),
        () => goToStep(1),
      )();
    }
  }
  const [confirmation, setConfirmation] = useState<PreparedAction | null>(null);
  const questionPreviewSource = new URLSearchParams(
    mode === "edit" && assignment
      ? { from: "assignment-edit", assignmentId: assignment.id }
      : {
          from: "assignment-create",
          ...(initialClassroomId ? { classroomId: initialClassroomId } : {}),
        },
  ).toString();
  const [switchTarget, setSwitchTarget] = useState<{
    courseId: string;
    classroomId: string;
  } | null>(null);
  const [result, setResult] = useState<{
    assignments: TeacherAssignmentView[];
    publish: boolean;
    reused: boolean;
  } | null>(null);
  const savedPublication = useRef<string | null>(null);
  const inFlight = useRef(false);
  const initialClassroom =
    assignment?.classroom.id ?? initialClassroomId ?? classrooms[0]?.id ?? "";
  const [selectedClassroomIds, setSelectedClassroomIds] = useState<string[]>(
    initialClassroom ? [initialClassroom] : [],
  );
  const [publishCourseId, setPublishCourseId] = useState(
    classrooms.find((item) => item.id === initialClassroom)?.courseId ?? "",
  );
  const [resourceFiles, setResourceFiles] = useState(
    assignment?.resourceFiles ?? [],
  );
  const [uploading, setUploading] = useState<string | null>(null);
  const resourceUploadPending = useRef(false);
  const [pickCount, setPickCount] = useState(10);
  const [targetPoints, setTargetPoints] = useState(100);
  const [scoreMode, setScoreMode] = useState<
    "weights" | "typed" | "byType" | "even" | "custom"
  >("weights");
  const [scoreDialogOpen, setScoreDialogOpen] = useState(false);
  const [typedScore, setTypedScore] = useState<{
    target: number;
    signature: string;
    lockedIds: string[];
  } | null>(null);
  const [assemblyOpen, setAssemblyOpen] = useState(false);
  const [preflighting, setPreflighting] = useState(false);
  const [defaultHundredPoints, setDefaultHundredPoints] = useState(
    mode === "create",
  );
  const requestVersion = useRef<{ signature: string; id: string } | null>(null);

  const [assignmentType, setAssignmentType] = useState(
    assignment?.submissionTask ? "task" : "bank",
  );
  const [task, setTask] = useState(
    assignment?.submissionTask ?? {
      prompt: "",
      referenceAnswer: "",
      points: 100,
    },
  );
  const [allowAttachments, setAllowAttachments] = useState(
    assignment?.allowAttachments ?? true,
  );
  const [selectedObjectiveCodes, setSelectedObjectiveCodes] = useState<
    string[]
  >(() => assignment?.objectiveCodes ?? []);
  const courseForClassroom = useCallback(
    (classroomId: string) => {
      const courseId = classrooms.find(
        (item) => item.id === classroomId,
      )?.courseId;
      return (
        courses.find(
          (item) =>
            item.id === courseId || item.courseIds?.includes(courseId ?? ""),
        )?.id ?? ""
      );
    },
    [classrooms, courses],
  );
  const defaultClassroomId =
    assignment?.classroom.id ?? initialClassroomId ?? classrooms[0]?.id ?? "";
  const [filterCourse, setFilterCourse] = useState(() =>
    courseForClassroom(defaultClassroomId),
  );
  const [filterCategory, setFilterCategory] = useState(
    () =>
      classrooms.find((item) => item.id === initialClassroom)
        ?.questionCategoryId ?? null,
  );
  const [filterChapter, setFilterChapter] = useState("");
  const [filterConcept, setFilterConcept] = useState("");
  const [filterObjective, setFilterObjective] = useState("");
  const [keyword, setKeyword] = useState("");
  const [filterType, setFilterType] = useState("");
  const [page, setPage] = useState(1);
  const [showDescription, setShowDescription] = useState(() =>
    Boolean(assignment?.description?.trim() || initialDescription?.trim()),
  );
  const [basketCollapsed, setBasketCollapsed] = useState(false);
  const [selectedFilterType, setSelectedFilterType] = useState("");
  const [selectedKeyword, setSelectedKeyword] = useState("");
  const course = courses.find((item) => item.id === filterCourse);
  const chapter = course?.chapters.find((item) => item.id === filterChapter);
  const availableWithoutType = questions.filter(
    (question) =>
      (!filterCategory || question.questionCategoryId === filterCategory) &&
      (!keyword ||
        `${question.title} ${question.content ?? ""}`
          .toLowerCase()
          .includes(keyword.trim().toLowerCase())) &&
      (!filterObjective ||
        question.objectiveCodesByCourse?.[publishCourseId]?.includes(
          filterObjective,
        )) &&
      (!filterCourse ||
        question.graphBindings?.some(
          (binding) =>
            (course?.courseIds ?? [filterCourse]).includes(binding.courseId) &&
            (!chapter ||
              chapter.nodes.some(
                (node) =>
                  node.conceptId === binding.conceptId &&
                  (!filterConcept ||
                    (node.code ?? node.conceptId) === filterConcept),
              )),
        )),
  );
  const available = availableWithoutType.filter(
    (question) => !filterType || question.type === filterType,
  );
  const [selected, setSelected] = useState<SelectedQuestion[]>(() => {
    if (assignment) {
      return (assignment.questions ?? []).flatMap((item) => {
        const source = questions.find(
          (question) => question.id === item.questionId,
        );
        if (assignment.submissionTask) return [];
        return [
          {
            ...(source ?? {
              id: item.questionId,
              title: item.title,
              type: item.type,
              questionCategoryId: null,
            }),
            points: item.points,
          },
        ];
      });
    }
    if (!initialQuestionIds?.length) return [];
    const seen = new Set<string>();
    return initialQuestionIds.flatMap((id) => {
      if (seen.has(id)) return [];
      seen.add(id);
      const source = questions.find((question) => question.id === id);
      return source
        ? [{ ...source, points: initialQuestionPoints(source) }]
        : [];
    });
  });
  const [serverError, setServerError] = useState<string | null>(null);
  const [autoOrganize, setAutoOrganize] = useState(
    () => mode === "create" || isAssignmentQuestionOrderOrganized(selected),
  );
  const [orderFeedback, setOrderFeedback] = useState<string | null>(null);
  const [questionTab, setQuestionTab] = useState<"bank" | "selected">("bank");
  const [confirmClear, setConfirmClear] = useState(false);
  const [submittingAction, setSubmittingAction] = useState<
    "save" | "publish" | null
  >(null);
  const defaultPublishedAt = assignment?.publishedAt ?? new Date();
  const defaultDueAt =
    assignment?.dueAt ??
    new Date(defaultPublishedAt.getTime() + defaultDueDays * 86_400_000);
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      category: assignment?.category ?? undefined,
      title: assignment?.title ?? initialTitle ?? "",
      description: assignment?.description ?? initialDescription ?? "",
      classroomId: defaultClassroomId,
      publishedAt: datetimeLocal(defaultPublishedAt),
      dueAt: datetimeLocal(defaultDueAt),
      allowResubmission:
        assignment?.allowResubmission ?? defaultAllowResubmission,
      autoPublishOnGraded: assignment?.autoPublishOnGraded ?? true,
    },
  });

  const fields = useWatch({ control: form.control });
  const [memoryStatus, setMemoryStatus] = useState("");
  const [confirmRestart, setConfirmRestart] = useState(false);
  const memoryReady = useRef(false);
  const lastMemory = useRef("");
  const snapshot =
    memoryKey && !result
      ? JSON.stringify({
          fields,
          courseId: publishCourseId,
          classroomIds: selectedClassroomIds,
          kind: assignmentType,
          task,
          allowAttachments,
          files: resourceFiles,
          objectives: selectedObjectiveCodes,
          questions: selected.map(({ id, points }) => ({ id, points })),
          step,
          tab: questionTab,
          autoOrganize,
          defaultHundredPoints,
          targetPoints,
          scoreMode,
          typedScore,
        })
      : "";
  useEffect(() => {
    if (!memoryKey || !snapshot || lastMemory.current === snapshot) return;
    lastMemory.current = snapshot;
    try {
      if (!memoryReady.current) {
        memoryReady.current = true;
        const raw = sessionStorage.getItem(memoryKey);
        if (!raw) return;
        const draft = restoreCreationMemory(
          raw,
          classrooms,
          questions,
          courseObjectivesByCourse,
        );
        if (!draft) {
          sessionStorage.removeItem(memoryKey);
          setMemoryStatus("上次记录已失效，请重新填写。");
          return;
        }
        const primary = draft.classroomIds[0] ?? "";
        form.reset({
          ...draft.fields,
          category: draft.fields.category || undefined,
          classroomId: primary,
        });
        setPublishCourseId(draft.courseId);
        setSelectedClassroomIds(draft.classroomIds);
        const source =
          primary ||
          classrooms.find((c) => c.courseId === draft.courseId)?.id ||
          "";
        setFilterCourse(courseForClassroom(source));
        setFilterCategory(
          classrooms.find((c) => c.id === source)?.questionCategoryId ?? null,
        );
        setShowDescription(Boolean(draft.fields.description));
        setAssignmentType(draft.kind);
        setTask(draft.task);
        setAllowAttachments(draft.allowAttachments);
        setResourceFiles(draft.files);
        setSelectedObjectiveCodes(draft.objectives);
        setSelected(draft.selected);
        setDefaultHundredPoints(draft.defaultHundredPoints);
        setTargetPoints(draft.targetPoints);
        setScoreMode(draft.scoreMode);
        setTypedScore(draft.typedScore);
        setAutoOrganize(draft.autoOrganize);
        setQuestionTab(draft.tab);
        setStep(draft.resumeStep);
        setMemoryStatus(
          "已恢复上次编辑" +
            (draft.changed ? "，已移除不可用的班级、题目或目标，请核对" : "") +
            (draft.expired ? "，请更新截止时间" : "") +
            (draft.step === 3 ? "，请重新核对后发布" : ""),
        );
        return;
      }
      sessionStorage.setItem(memoryKey, snapshot);
      setMemoryStatus((current) =>
        current.startsWith("已恢复") ? current : "已自动记忆本次编辑",
      );
    } catch {
      setMemoryStatus("浏览器未能读取或保存编辑记录，请手动保存草稿。");
    }
  }, [
    memoryKey,
    snapshot,
    classrooms,
    questions,
    courseObjectivesByCourse,
    form,
    courseForClassroom,
  ]);

  function clearCreationMemory() {
    if (!memoryKey) return true;
    try {
      sessionStorage.removeItem(memoryKey);
      return true;
    } catch {
      setMemoryStatus("无法清除浏览器记录，请检查浏览器存储权限。");
      return false;
    }
  }

  useEffect(() => {
    if (result) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (form.formState.isDirty || selected.length > 0) {
        event.preventDefault();
      }
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [form.formState.isDirty, result, selected.length]);

  useEffect(() => {
    if (!defaultHundredPoints || selected.length === 0) return;
    try {
      const points = distributeAssignmentPointsByType(selected, 100);
      if (selected.every((item, index) => item.points === points[index]))
        return;
      setSelected((items) =>
        items.map((item, index) => ({ ...item, points: points[index] })),
      );
    } catch (error) {
      setOrderFeedback(
        error instanceof Error ? error.message : "无法按题型分配总分",
      );
    }
  }, [defaultHundredPoints, selected]);

  function addQuestion(question: EditorQuestion) {
    if (selected.some((item) => item.id === question.id)) return;
    setOrderFeedback(null);
    setSelected((items) => {
      const next = [
        ...items,
        { ...question, points: initialQuestionPoints(question) },
      ];
      return autoOrganize ? organizeAssignmentQuestions(next) : next;
    });
  }

  function organizeQuestions() {
    setSelected((items) => organizeAssignmentQuestions(items));
    setAutoOrganize(true);
    setOrderFeedback("题序已整理，同类题保留当前顺序。新增题目也会自动归类。");
  }

  function clearQuestions() {
    if (selected.length === 0) return;
    setSelected([]);
    setConfirmClear(false);
    setOrderFeedback(
      "已清空作业题目，可从题库重新添加。请保存草稿以保留修改。",
    );
  }

  function moveQuestion(index: number, direction: -1 | 1) {
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= selected.length) return;
    setAutoOrganize(false);
    setOrderFeedback("已切换为手动排序，保存和发布均采用当前题序。");
    setSelected((items) => {
      const copy = [...items];
      [copy[index], copy[nextIndex]] = [copy[nextIndex], copy[index]];
      return copy;
    });
  }

  async function uploadResourceFiles(files: File[]) {
    if (!files.length || busy || resourceUploadPending.current) return;
    const courseId = classrooms.find(
      (item) => item.id === form.getValues("classroomId"),
    )?.courseId;
    if (!courseId) {
      setServerError("请先选择已关联课程的班级，再上传教师附件");
      return;
    }
    if (resourceFiles.length + files.length > 5) {
      setServerError("教师任务附件最多5个");
      return;
    }
    setServerError(null);
    resourceUploadPending.current = true;
    try {
      for (const file of files) {
        if (file.size > 5 * 1024 * 1024) {
          setServerError(`${file.name} 超过5MB，请压缩后重试`);
          return;
        }
        setUploading(file.name);
        const data = new FormData();
        data.set("courseId", courseId);
        data.set("file", file);
        const response = await requestAssignmentApi<{
          id: string;
          name: string;
          sizeBytes: number;
        }>("/api/teacher/assignment-resources", { method: "POST", body: data });
        if (!response.success) {
          setServerError(response.error);
          return;
        }
        setResourceFiles((items) => [...items, response.data]);
      }
    } finally {
      resourceUploadPending.current = false;
      setUploading(null);
    }
  }
  function autoPickQuestions() {
    try {
      if (selected.length + pickCount > 200)
        throw new Error("每份作业最多200题");
      const chosen = selectAssignmentQuestions(
        available,
        selected.map((item) => item.id),
        pickCount,
      ).map((item) => ({
        ...item,
        points: initialQuestionPoints(item),
      }));
      setSelected((items) =>
        autoOrganize
          ? organizeAssignmentQuestions([...items, ...chosen])
          : [...items, ...chosen],
      );
      setOrderFeedback(
        `已按当前筛选条件加入${chosen.length}道题，请核对题目和分值后发布。`,
      );
    } catch (error) {
      setOrderFeedback(
        error instanceof Error ? error.message : "选题失败，请调整条件",
      );
    }
  }
  function applyAssembly(ids: string[]) {
    const current = new Set(selected.map((item) => item.id));
    const byId = new Map(questions.map((item) => [item.id, item]));
    const added = ids.flatMap((id) => {
      const item = byId.get(id);
      return item && !current.has(id)
        ? [{ ...item, points: initialQuestionPoints(item) }]
        : [];
    });
    const next = [...selected, ...added].slice(0, 200);
    setSelected(autoOrganize ? organizeAssignmentQuestions(next) : next);
    setAssemblyOpen(false);
    setOrderFeedback(
      `已加入 ${next.length - selected.length} 道审核通过的建议题，请核对分值。`,
    );
  }
  function organizePoints() {
    try {
      const goal = Math.round(targetPoints);
      const points = distributeIntegerEvenPoints(selected.length, goal);
      setTypedScore(null);
      setDefaultHundredPoints(false);
      setScoreMode("even");
      setSelected((items) =>
        items.map((item, index) => ({ ...item, points: points[index] })),
      );
      setOrderFeedback(`已按整数全卷均分，合计 ${goal} 分。`);
    } catch (error) {
      setOrderFeedback(
        error instanceof Error ? error.message : "请检查目标总分",
      );
    }
  }
  /** 按题型等额整数配分：每个题型拿到尽量相等的整数小计，题型内整数均分。 */
  function organizePointsByType() {
    try {
      const goal = Math.round(targetPoints);
      const points = distributeIntegerByTypePoints(selected, goal);
      setDefaultHundredPoints(false);
      setScoreMode("byType");
      setTypedScore({
        target: goal,
        signature: selectedSignature,
        lockedIds: [],
      });
      setSelected((items) =>
        items.map((item, index) => ({ ...item, points: points[index] })),
      );
      setOrderFeedback(`已按各题型等额整数配分，合计 ${goal} 分。`);
    } catch (error) {
      setOrderFeedback(
        error instanceof Error ? error.message : "请检查目标总分",
      );
    }
  }
  /** 按权重推荐整数配分：按题型权重分配整数分，合计精确等于目标总分。 */
  function applySmartIntegerPoints() {
    if (!selected.length) return;
    try {
      const goal = Math.round(
        Number.isFinite(targetPoints) && targetPoints > 0 ? targetPoints : 100,
      );
      const points = distributeIntegerExamPoints(
        selected,
        DEFAULT_EXAM_TYPE_WEIGHTS,
        goal,
      );
      setTypedScore(null);
      setDefaultHundredPoints(false);
      setScoreMode("weights");
      setSelected((items) =>
        items.map((item, index) => ({ ...item, points: points[index] })),
      );
      setOrderFeedback(`已按题型权重整数配分，合计 ${goal} 分。`);
    } catch (error) {
      setOrderFeedback(
        error instanceof Error ? error.message : "请检查目标总分",
      );
    }
  }
  function courseLabelFor(classroomId: string) {
    const id = classrooms.find((item) => item.id === classroomId)?.courseId;
    const value =
      publicationCourses.find((item) => item.id === id) ??
      courses.find(
        (item) => item.id === id || item.courseIds?.includes(id ?? ""),
      );
    return value
      ? `${value.name}${value.term ? ` · ${value.term}` : ""}`
      : "未关联课程";
  }
  function applyCourseChange(target: {
    courseId: string;
    classroomId: string;
  }) {
    const nextClass = classrooms.find((item) => item.id === target.classroomId);
    const oldCourse =
      classrooms.find((item) => item.id === form.getValues("classroomId"))
        ?.courseId ?? "";
    const impact = courseSwitchImpact(
      selected,
      nextClass?.questionCategoryId ?? null,
      resourceFiles.length,
      oldCourse !== target.courseId,
    );
    setSelected(impact.retained);
    if (impact.removedAttachments) setResourceFiles([]);
    if (oldCourse !== target.courseId) setSelectedObjectiveCodes([]);
    setPublishCourseId(target.courseId);
    setSelectedClassroomIds(target.classroomId ? [target.classroomId] : []);
    form.setValue("classroomId", target.classroomId, { shouldValidate: true });
    setFilterCourse(courseForClassroom(target.classroomId));
    setFilterCategory(nextClass?.questionCategoryId ?? null);
    setFilterObjective("");
    setFilterChapter("");
    setFilterConcept("");
    setPage(1);
    setOrderFeedback(
      `已更新课程和班级范围${impact.removedCount ? `，移除${impact.removedCount}道不适用题目` : ""}${impact.removedAttachments ? `，解除${impact.removedAttachments}个课程附件引用（原文件保留）` : ""}。`,
    );
    setSwitchTarget(null);
  }
  function requestCourseChange(courseId: string, classroomId: string) {
    const oldCourse =
      classrooms.find((item) => item.id === form.getValues("classroomId"))
        ?.courseId ?? "";
    const category =
      classrooms.find((item) => item.id === classroomId)?.questionCategoryId ??
      null;
    const impact = courseSwitchImpact(
      selected,
      category,
      resourceFiles.length,
      oldCourse !== courseId,
    );
    if (impact.removedCount || impact.removedAttachments)
      setSwitchTarget({ courseId, classroomId });
    else applyCourseChange({ courseId, classroomId });
  }
  async function persist(
    values: FormValues,
    publish: boolean,
    reviewOnly = false,
  ) {
    if (inFlight.current) return;
    setServerError(null);
    try {
      if (publish && scoreNeedsReview)
        throw new Error("题目或分值已变动，请重新核对题型配分");
      const input = validateEditorAction(
        {
          ...values,
          publishedAt: new Date(values.publishedAt),
          dueAt: new Date(values.dueAt),
          scoreTarget:
            publish && assignmentType === "bank"
              ? typedScore?.target
              : undefined,
          allowAttachments: assignmentType === "task" && allowAttachments,
          objectiveCodes: selectedObjectiveCodes,
          submissionTask:
            assignmentType === "task"
              ? {
                  ...task,
                  resourceFileIds: resourceFiles.map((file) => file.id),
                }
              : undefined,
          questions: (assignmentType === "task"
            ? []
            : autoOrganize
              ? organizeAssignmentQuestions(selected)
              : selected
          ).map((q, index) => ({
            questionId: q.id,
            sortOrder: index + 1,
            points: q.points,
          })),
        },
        publish,
      );
      // 编辑同批多班草稿：一次提交写入批次内全部仍为草稿的班级。
      const batchClassroomIds =
        mode === "edit" && batch
          ? batch.members
              .filter((member) => member.status === "DRAFT")
              .map((member) => member.classroomId)
          : [];
      const classroomIds =
        mode === "create"
          ? [...selectedClassroomIds]
          : batchClassroomIds.length > 1
            ? batchClassroomIds
            : [input.classroomId];
      if (!classroomIds.length) throw new Error("请至少选择一个班级");
      if (classroomIds.length * Math.max(1, input.questions.length) > 400)
        throw new Error("单次最多复制400题次，请减少班级或题目后分批发布");
      const action: PreparedAction = {
        input,
        classroomIds,
        publish,
        courseLabel: courseLabelFor(input.classroomId),
        classroomNames: classroomIds.map(
          (id) =>
            classrooms.find((item) => item.id === id)?.name ?? "班级不可用",
        ),
        resourceNames:
          assignmentType === "task"
            ? resourceFiles.map((file) => file.name)
            : [],
        scoreMode:
          assignmentType === "task"
            ? task.points === 100
              ? "百分制"
              : "自定义总分"
            : typedScore
              ? "按题型配分"
              : defaultHundredPoints
                ? "默认百分制"
                : "自定义总分",
      };
      if (reviewOnly) {
        goToStep(3);
        return;
      }
      if (publish) {
        inFlight.current = true;
        setPreflighting(true);
        try {
          const preview =
            await requestAssignmentApi<AssignmentPublicationPreview>(
              "/api/teacher/assignments/editor-assistance",
              {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                  action: "PREFLIGHT",
                  assignment: input,
                  classroomIds,
                  assignmentId: assignment?.id,
                }),
              },
            );
          if (!preview.success) throw new Error(preview.error);
          setConfirmation({ ...action, preview: preview.data });
        } finally {
          inFlight.current = false;
          setPreflighting(false);
        }
      } else void execute(action);
    } catch (error) {
      setServerError(
        error instanceof z.ZodError
          ? (error.issues[0]?.message ?? "请检查作业信息")
          : error instanceof Error
            ? error.message
            : "请检查作业信息",
      );
    }
  }
  async function execute(action: PreparedAction) {
    if (inFlight.current) return;
    inFlight.current = true;
    setSubmittingAction(action.publish ? "publish" : "save");
    setServerError(null);
    const fail = (message: string) => {
      setServerError(message);
      setConfirmation(null);
    };
    try {
      const signature = JSON.stringify({
        assignment: action.input,
        classroomIds: [...action.classroomIds].sort(),
        publish: action.publish,
      });
      if (mode === "create") {
        if (requestVersion.current?.signature !== signature)
          requestVersion.current = { signature, id: crypto.randomUUID() };
        const response = await requestAssignmentApi<{
          assignments: TeacherAssignmentView[];
          reused: boolean;
        }>("/api/teacher/assignments/batch", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            requestId: requestVersion.current.id,
            classroomIds: action.classroomIds,
            publish: action.publish,
            assignment: action.input,
          }),
        });
        if (!response.success) {
          fail(response.error);
          return;
        }
        clearCreationMemory();
        setResult({ ...response.data, publish: action.publish });
      } else {
        let saved: TeacherAssignmentView | undefined;
        const batchQuery =
          mode === "edit" && batch && action.classroomIds.length > 1
            ? "?batch=1"
            : "";
        if (!(action.publish && savedPublication.current === signature)) {
          const response = await requestAssignmentApi<TeacherAssignmentView>(
            `/api/teacher/assignments/${assignment?.id}${batchQuery}`,
            {
              method: "PATCH",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(action.input),
            },
          );
          if (!response.success) {
            fail(response.error);
            return;
          }
          saved = response.data;
          savedPublication.current = action.publish ? signature : null;
        }
        if (action.publish) {
          const response = await requestAssignmentApi<TeacherAssignmentView>(
            `/api/teacher/assignments/${assignment?.id}/publish${batchQuery}`,
            { method: "POST" },
          );
          if (!response.success) {
            fail(`草稿已保存，但发布失败：${response.error}`);
            return;
          }
          saved = response.data;
        }
        if (saved)
          setResult({
            assignments: [saved],
            publish: action.publish,
            reused: false,
          });
      }
      setConfirmation(null);
      toast("success", action.publish ? "作业已发布。" : "草稿已保存。");
      markTeacherWorkspaceDirty();
    } catch (error) {
      // 之前这里只有 finally，浏览器端异常（例如非安全上下文缺少
      // crypto.randomUUID）会让请求直接不发出、弹窗也停在原地，
      // 用户只看到"点了没反应"。统一转成可见的错误提示。
      fail(
        error instanceof Error && error.message
          ? error.message
          : action.publish
            ? "发布失败，请刷新后重试"
            : "保存失败，请刷新后重试",
      );
    } finally {
      inFlight.current = false;
      setSubmittingAction(null);
    }
  }

  const busy = preflighting || submittingAction !== null || uploading !== null;
  const effectiveClassroomIds =
    mode === "create" ? selectedClassroomIds : [form.watch("classroomId")];
  const totalPoints =
    assignmentType === "task"
      ? task.points
      : Math.round(selected.reduce((sum, q) => sum + q.points, 0) * 100) / 100;
  const selectedSignature = selected
    .map((q) => q.id)
    .sort()
    .join(",");
  const scoreNeedsReview =
    assignmentType === "bank" &&
    typedScore !== null &&
    (typedScore.signature !== selectedSignature ||
      typedScore.target !== totalPoints);
  /** 依据当前每题分值反推配分方式，避免多处状态各自维护导致显示漂移。 */
  function describeScoreMode(): string {
    if (assignmentType === "task")
      return task.points === 100 ? "百分制" : "自定义总分";
    if (!selected.length)
      return defaultHundredPoints ? "默认百分制" : "自定义总分";
    const round2 = (value: number) => Math.round(value * 100) / 100;
    const values = selected.map((item) => round2(item.points));
    if (defaultHundredPoints) {
      try {
        const expected = distributeAssignmentPointsByType(selected, 100);
        if (values.every((value, index) => value === round2(expected[index])))
          return "默认百分制 · 按题型配分";
      } catch {
        // Keep the current score summary visible if the programming total is incompatible.
      }
    }
    const allSame = values.every((value) => value === values[0]);
    if (allSame) {
      if (
        defaultHundredPoints &&
        values[0] === round2(targetPoints / selected.length)
      )
        return "默认百分制 · 全卷均分";
      return `全卷均分 · 每题 ${values[0]} 分`;
    }
    const byType = new Map<string, Set<number>>();
    for (const item of selected) {
      const set = byType.get(item.type) ?? new Set<number>();
      set.add(round2(item.points));
      byType.set(item.type, set);
    }
    const typeUniform = [...byType.values()].every((set) => set.size === 1);
    return typeUniform ? `按题型均分 · ${byType.size} 个题型` : "自定义配分";
  }
  const assemblyCourseId =
    classrooms.find((item) => item.id === effectiveClassroomIds[0])?.courseId ??
    "";
  const currentCourseObjectives =
    courseObjectivesByCourse[assemblyCourseId || publishCourseId] ?? [];
  const inferredObjectiveCodes = Array.from(
    new Set(
      assignmentType === "bank" && assemblyCourseId
        ? selected.flatMap(
            (question) =>
              question.objectiveCodesByCourse?.[assemblyCourseId] ?? [],
          )
        : [],
    ),
  );
  const currentAssemblyChapters = assemblyChapters[assemblyCourseId] ?? [];
  const switchImpact = switchTarget
    ? courseSwitchImpact(
        selected,
        classrooms.find((item) => item.id === switchTarget.classroomId)
          ?.questionCategoryId ?? null,
        resourceFiles.length,
        (classrooms.find((item) => item.id === form.getValues("classroomId"))
          ?.courseId ?? "") !== switchTarget.courseId,
      )
    : null;
  if (result)
    return (
      <section
        aria-live="polite"
        className="space-y-4 rounded-2xl border bg-white p-5 sm:p-6"
      >
        <h2 className="text-xl font-semibold text-emerald-800">
          {result.publish ? "作业已发布" : "草稿已保存"}
        </h2>
        <p className="text-sm text-slate-600">
          已为 {result.assignments.length} 个班级
          {result.publish ? "发布" : "保存"} {result.assignments.length}{" "}
          份独立作业，各班分别管理。
          {result.reused ? "本次复用了已成功的请求，没有重复创建。" : ""}
        </p>
        <ul className="divide-y rounded-xl border">
          {result.assignments.map((item) => (
            <li
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-3 p-3"
            >
              <span className="min-w-0 text-sm break-words">
                {item.classroom.name} · {item.title}
              </span>
              <Link
                className="inline-flex h-10 shrink-0 items-center rounded-lg border px-3 text-sm text-sky-700"
                href={`/teacher/assignments/${item.id}${result.publish ? "" : "/edit"}`}
              >
                {result.publish ? "查看作业" : "继续编辑草稿"}
              </Link>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            className="tt-btn"
            href={`/teacher/assignments${publishCourseId ? `?courseId=${publishCourseId}` : ""}`}
          >
            返回作业管理
          </Link>
          {returnHref && returnHref !== "/teacher/assignments" ? (
            <Link className="tt-btn-line" href={returnHref}>
              {returnLabel ?? "返回来源课程"}
            </Link>
          ) : null}
        </div>
      </section>
    );
  return (
    <form
      data-validate-required=""
      className={`space-y-4 [&_input:not([type=checkbox]):not([type=radio]):not([type=file])]:h-10 [&_select]:h-10 ${wizard && step === 1 ? styles.basicStep : ""}`}
      onSubmit={form.handleSubmit(
        (v) => persist(v, false),
        () => {
          if (wizard) goToStep(1);
        },
      )}
    >
      <fieldset disabled={busy} className="min-w-0 space-y-4">
        {memoryKey && memoryStatus && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-100 bg-sky-50/60 px-4 py-2 text-xs text-slate-700">
            <span role="status">
              {memoryStatus} · 仅当前标签页，长期保留请保存草稿
            </span>
            {confirmRestart ? (
              <div className="flex flex-wrap items-center gap-3">
                <span>清除本次编辑并重新填写？</span>
                <button
                  type="button"
                  className="font-medium text-slate-700"
                  onClick={() => setConfirmRestart(false)}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="font-semibold text-rose-700"
                  onClick={() => {
                    if (clearCreationMemory()) restart();
                  }}
                >
                  确认清除
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="font-semibold text-sky-800 hover:underline"
                onClick={() => setConfirmRestart(true)}
              >
                重新填写
              </button>
            )}
          </div>
        )}
        {wizard && (
          <nav
            aria-label="创建作业步骤"
            data-guide-target="assignment-steps"
            className="min-w-0"
          >
            <ol className="border-border bg-card divide-border grid divide-y rounded-xl border sm:grid-cols-3 sm:divide-x sm:divide-y-0">
              {[
                {
                  stepNum: 1 as const,
                  label: "作业安排",
                  hint: "名称、时间与班级",
                  done: Boolean(
                    form.watch("title")?.trim() &&
                    form.watch("category") &&
                    effectiveClassroomIds.filter(Boolean).length > 0 &&
                    form.watch("publishedAt") &&
                    form.watch("dueAt"),
                  ),
                },
                {
                  stepNum: 2 as const,
                  label: assignmentType === "task" ? "任务要求" : "作业选题",
                  hint:
                    assignmentType === "task"
                      ? task.prompt.trim()
                        ? "已填写任务要求"
                        : "填写任务与评分"
                      : `已选 ${selected.length} 题`,
                  done:
                    assignmentType === "task"
                      ? Boolean(task.prompt.trim().length >= 2)
                      : selected.length > 0,
                },
                {
                  stepNum: 3 as const,
                  label: "核对并发布",
                  hint: "核对安排、内容与规则",
                  done: false,
                },
              ].map((item, index) => (
                <li key={item.label} className="min-w-0">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      if (item.stepNum <= step) {
                        goToStep(item.stepNum);
                      } else if (mode === "edit" && item.stepNum === 2) {
                        goToStep(2);
                      } else if (step === 1 && item.stepNum === 2) {
                        void nextStep();
                      } else if (item.stepNum === 3) {
                        void form.handleSubmit(
                          (values) => persist(values, true, true),
                          () => goToStep(1),
                        )();
                      }
                    }}
                    aria-current={step === item.stepNum ? "step" : undefined}
                    className={`hover:bg-muted/60 flex min-h-14 w-full items-center gap-3 px-3 py-2.5 text-left transition-colors ${
                      step === item.stepNum
                        ? "bg-sky-50 ring-2 ring-sky-600 ring-inset"
                        : item.done
                          ? "bg-emerald-50/60 hover:bg-emerald-50"
                          : ""
                    }`}
                  >
                    <span
                      className={`grid size-7 shrink-0 place-items-center rounded-full text-xs font-semibold ${
                        item.done
                          ? "bg-emerald-600 text-white"
                          : "bg-sky-100 text-sky-800"
                      }`}
                    >
                      {item.done ? (
                        <Check aria-hidden="true" className="size-4" />
                      ) : (
                        item.stepNum
                      )}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">
                        {item.label}
                      </span>
                      <span className="text-muted-foreground block truncate text-xs">
                        {item.hint}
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
          </nav>
        )}
        {wizard && step === 3 && (
          <AssignmentReview
            title={form.watch("title")}
            category={form.watch("category")}
            description={form.watch("description")}
            course={courseLabelFor(form.watch("classroomId"))}
            classrooms={
              mode === "edit" && batch
                ? batch.members.map((item) => item.classroomName)
                : classrooms
                    .filter((item) =>
                      (mode === "create"
                        ? selectedClassroomIds
                        : [form.watch("classroomId")]
                      ).includes(item.id),
                    )
                    .map((item) => item.name)
            }
            publishedAt={form.watch("publishedAt")}
            dueAt={form.watch("dueAt")}
            allowResubmission={form.watch("allowResubmission")}
            autoPublishOnGraded={form.watch("autoPublishOnGraded")}
            allowAttachments={allowAttachments}
            task={assignmentType === "task" ? task : undefined}
            resources={resourceFiles}
            questions={
              autoOrganize ? organizeAssignmentQuestions(selected) : selected
            }
            totalPoints={totalPoints}
            onEditBasic={() => goToStep(1)}
            onEditQuestions={() => goToStep(2)}
          />
        )}

        <div
          className={
            wizard && step === 3
              ? "hidden"
              : wizard && step === 1
                ? "grid items-start gap-6"
                : "grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px]"
          }
        >
          <div
            key={wizard ? `step-${step}` : "edit-mode"}
            className={`workspace-panel sl-fade-slide min-w-0 space-y-4 ${wizard && step === 1 ? "p-5" : ""}`}
          >
            <section
              aria-labelledby="assignment-basic-heading"
              data-guide-target="assignment-basic"
              className={
                wizard && step !== 1
                  ? "hidden"
                  : wizard
                    ? "grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-3"
                    : "min-w-0 space-y-3"
              }
            >
              <div
                className={
                  wizard
                    ? "flex flex-wrap items-center justify-between gap-2 sm:col-span-2 xl:col-span-3"
                    : "flex flex-wrap items-center justify-between gap-2"
                }
              >
                <div className="flex items-start gap-2.5">
                  {wizard ? (
                    <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-sky-50 text-[11px] font-semibold text-sky-700 ring-1 ring-sky-200">
                      1
                    </span>
                  ) : null}
                  <div>
                    <h2
                      id="assignment-basic-heading"
                      className="font-semibold text-slate-950"
                    >
                      {wizard ? "作业安排" : "基本信息"}
                    </h2>
                    {wizard ? (
                      <p className="mt-0.5 text-xs text-slate-500">
                        名称、课程与时间窗口；发布班级决定哪些学生可以看到这份作业。
                      </p>
                    ) : null}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowDescription((prev) => !prev)}
                    className="rounded-md px-2 py-1 text-xs font-medium text-sky-700 transition-colors hover:bg-sky-50"
                  >
                    {showDescription
                      ? "− 收起作业说明"
                      : "+ 添加作业说明（选填）"}
                  </button>
                </div>
              </div>

              {wizard ? (
                <>
                  {/* 第 1 行（3 列，与创建考试 1:1 对齐）：作业名称 | 作业类别 | 课程 */}
                  <label className="grid min-w-0 content-start gap-1.5 text-sm font-medium">
                    <span>
                      作业名称
                      <FieldRequirement />
                    </span>
                    <input
                      className="h-10 w-full min-w-0 rounded-lg border px-3 font-normal"
                      placeholder="例如：第三章 循环结构巩固练习"
                      {...form.register("title")}
                    />
                    {form.formState.errors.title?.message ? (
                      <span className="text-xs font-normal text-red-600">
                        {form.formState.errors.title.message}
                      </span>
                    ) : null}
                  </label>
                  <label className="grid min-w-0 content-start gap-1.5 text-sm font-medium">
                    <span>
                      作业类别
                      <FieldRequirement />
                    </span>
                    <select
                      className="h-10 w-full min-w-0 rounded-lg border px-3 font-normal"
                      defaultValue=""
                      aria-label="作业类别"
                      {...form.register("category")}
                    >
                      <option value="" disabled>
                        请选择作业类别
                      </option>
                      {Object.entries(ASSIGNMENT_CATEGORY_LABELS).map(
                        ([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ),
                      )}
                    </select>
                    {form.formState.errors.category?.message ? (
                      <span className="text-xs font-normal text-red-600">
                        {form.formState.errors.category.message}
                      </span>
                    ) : null}
                  </label>
                  {mode === "create" ? (
                    <label className="grid min-w-0 content-start gap-1.5 text-sm font-medium">
                      <span>
                        课程
                        <FieldRequirement />
                      </span>
                      <select
                        aria-label="发布所属课程"
                        className="h-10 w-full min-w-0 rounded-lg border px-3 font-normal"
                        value={publishCourseId}
                        onChange={(event) => {
                          const id = event.target.value;
                          requestCourseChange(
                            id,
                            classrooms.find(
                              (item) => (item.courseId ?? "") === id,
                            )?.id ?? "",
                          );
                        }}
                      >
                        {[
                          ...new Set(
                            classrooms.map((item) => item.courseId ?? ""),
                          ),
                        ].map((id) => (
                          <option key={id || "unassigned"} value={id}>
                            {courseLabelFor(
                              classrooms.find(
                                (item) => (item.courseId ?? "") === id,
                              )?.id ?? "",
                            )}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : batch ? (
                    <div className="grid min-w-0 content-start gap-1.5 text-sm font-medium">
                      <span>教学班（{batch.members.length} 班联发）</span>
                      <div className="flex h-10 items-center truncate rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-normal text-slate-700">
                        {batch.members.map((m) => m.classroomName).join("、")}
                      </div>
                    </div>
                  ) : (
                    <label className="grid min-w-0 content-start gap-1.5 text-sm font-medium">
                      <span>
                        教学班
                        <FieldRequirement />
                      </span>
                      <select
                        aria-label="发布班级"
                        className="h-10 w-full min-w-0 rounded-lg border px-3 font-normal"
                        value={form.watch("classroomId")}
                        onChange={(event) => {
                          const item = classrooms.find(
                            (c) => c.id === event.target.value,
                          );
                          requestCourseChange(
                            item?.courseId ?? "",
                            event.target.value,
                          );
                        }}
                      >
                        {classrooms.map((item) => (
                          <option key={item.id} value={item.id}>
                            {courseLabelFor(item.id)} · {item.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  {showDescription ? (
                    <label className="grid min-w-0 gap-1.5 text-sm font-medium sm:col-span-2 xl:col-span-3">
                      <span>作业说明（选填）</span>
                      <textarea
                        className="min-h-20 w-full rounded-lg border p-3 font-normal"
                        placeholder="可补充作答要求、提交格式或参考资料说明…"
                        {...form.register("description")}
                      />
                    </label>
                  ) : null}

                  {/* 第 2 行（3 列）：发布时间 | 截止时间 | 作业形式 */}
                  <label className="grid min-w-0 content-start gap-1.5 text-sm font-medium">
                    <span>
                      发布时间
                      <FieldRequirement />
                    </span>
                    <input
                      className="h-10 w-full min-w-0 rounded-lg border px-2.5 font-normal"
                      type="datetime-local"
                      {...form.register("publishedAt")}
                    />
                    {form.formState.errors.publishedAt?.message ? (
                      <span className="text-xs font-normal text-red-600">
                        {form.formState.errors.publishedAt.message}
                      </span>
                    ) : null}
                  </label>
                  <label className="grid min-w-0 content-start gap-1.5 text-sm font-medium">
                    <span>
                      截止时间
                      <FieldRequirement />
                    </span>
                    <input
                      className="h-10 w-full min-w-0 rounded-lg border px-2.5 font-normal"
                      type="datetime-local"
                      {...form.register("dueAt")}
                    />
                    {form.formState.errors.dueAt?.message ? (
                      <span className="text-xs font-normal text-red-600">
                        {form.formState.errors.dueAt.message}
                      </span>
                    ) : null}
                  </label>
                  <div className="grid min-w-0 content-start gap-1.5 text-sm font-medium">
                    <span>作业形式</span>
                    <SegmentedTabs
                      ariaLabel="作业形式"
                      className="w-full [&>button]:flex-1"
                      items={[
                        { value: "bank", label: "从题库选题" },
                        { value: "task", label: "直接布置任务" },
                      ]}
                      onChange={(next) => setAssignmentType(next)}
                      size="md"
                      value={assignmentType}
                    />
                  </div>

                  {/* 第 3 行：浅灰规则条（自动发布 + 重复提交） */}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200/90 bg-slate-50/70 px-3.5 py-2.5 sm:col-span-2 xl:col-span-3">
                    <label className="flex cursor-pointer items-start gap-2.5 text-sm">
                      <input
                        type="checkbox"
                        className="mt-0.5 size-4 shrink-0 accent-sky-700"
                        {...form.register("autoPublishOnGraded")}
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
                    <label className="flex cursor-pointer items-start gap-2.5 text-sm">
                      <input
                        type="checkbox"
                        className="mt-0.5 size-4 shrink-0 accent-sky-700"
                        {...form.register("allowResubmission")}
                      />
                      <span className="min-w-0">
                        <span className="block font-medium text-slate-900">
                          允许截止前重复提交
                        </span>
                        <span className="block text-xs text-slate-500">
                          独立保留每次提交记录
                        </span>
                      </span>
                    </label>
                  </div>

                  {mode === "create" ? (
                    <>
                      <div className="border-border border-t sm:col-span-2 xl:col-span-3" />
                      <fieldset className="min-w-0 sm:col-span-2 xl:col-span-3">
                        <legend className="mb-2 text-sm font-medium text-slate-900">
                          发布班级（已选 {selectedClassroomIds.length} 个）
                          <FieldRequirement />
                        </legend>
                        <input
                          type="hidden"
                          {...form.register("classroomId")}
                        />
                        <div className="flex max-h-40 flex-wrap gap-2 overflow-y-auto">
                          {classrooms
                            .filter(
                              (item) =>
                                (item.courseId ?? "") === publishCourseId,
                            )
                            .map((item) => {
                              const checked = selectedClassroomIds.includes(
                                item.id,
                              );
                              return (
                                <label
                                  key={item.id}
                                  className={`inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm transition-colors ${
                                    checked
                                      ? "border-sky-400 bg-sky-50 font-semibold text-sky-800"
                                      : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    className="size-4 accent-sky-700"
                                    checked={checked}
                                    disabled={
                                      !publishCourseId &&
                                      selectedClassroomIds.length > 0 &&
                                      !checked
                                    }
                                    onChange={(event) => {
                                      const next = event.target.checked
                                        ? [...selectedClassroomIds, item.id]
                                        : selectedClassroomIds.filter(
                                            (id) => id !== item.id,
                                          );
                                      setSelectedClassroomIds(next);
                                      form.setValue(
                                        "classroomId",
                                        next[0] ?? "",
                                        { shouldValidate: true },
                                      );
                                    }}
                                  />
                                  <span className="truncate" title={item.name}>
                                    {item.name}
                                  </span>
                                </label>
                              );
                            })}
                        </div>
                        {form.formState.errors.classroomId?.message ? (
                          <p className="mt-1 text-xs text-red-600">
                            {form.formState.errors.classroomId.message}
                          </p>
                        ) : null}
                      </fieldset>
                    </>
                  ) : null}
                </>
              ) : (
                <>
                  <div className="grid gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                    <label className="block space-y-1 text-sm">
                      <span className="font-medium">
                        作业名称
                        <FieldRequirement />
                      </span>
                      <input
                        className="w-full rounded-lg border px-3"
                        {...form.register("title")}
                      />
                      <span className="text-xs text-red-600">
                        {form.formState.errors.title?.message}
                      </span>
                    </label>
                    <label className="block space-y-1 text-sm">
                      <span className="font-medium">
                        作业类别
                        <FieldRequirement />
                      </span>
                      <select
                        className="w-full rounded-lg border px-3"
                        defaultValue=""
                        aria-label="作业类别"
                        {...form.register("category")}
                      >
                        <option value="" disabled>
                          请选择作业类别
                        </option>
                        {Object.entries(ASSIGNMENT_CATEGORY_LABELS).map(
                          ([value, label]) => (
                            <option key={value} value={value}>
                              {label}
                            </option>
                          ),
                        )}
                      </select>
                      <span className="text-xs text-red-600">
                        {form.formState.errors.category?.message}
                      </span>
                    </label>
                  </div>
                  {showDescription ? (
                    <label className="block space-y-1 text-sm">
                      <span className="font-medium">作业说明（选填）</span>
                      <textarea
                        className="min-h-20 w-full rounded-lg border p-3"
                        placeholder="可补充作答要求、提交格式或参考资料说明…"
                        {...form.register("description")}
                      />
                    </label>
                  ) : null}
                  <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-slate-100 pt-3 text-sm">
                    <fieldset className="flex flex-wrap items-center gap-x-5 gap-y-2">
                      <legend className="sr-only">作业形式</legend>
                      <span className="font-medium text-slate-700">
                        作业形式
                      </span>
                      {[
                        ["bank", "从题库选择题目"],
                        ["task", "直接布置任务"],
                      ].map(([value, label]) => (
                        <label
                          key={value}
                          className="flex cursor-pointer items-center gap-1.5"
                        >
                          <input
                            type="radio"
                            name="assignmentType"
                            checked={assignmentType === value}
                            onChange={() => setAssignmentType(value)}
                          />
                          {label}
                        </label>
                      ))}
                    </fieldset>
                    <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600 sm:text-sm">
                      <input
                        type="checkbox"
                        {...form.register("allowResubmission")}
                      />
                      允许截止前重复提交（独立保留每次记录）
                    </label>
                  </div>
                  <div className="rounded-lg border border-slate-200/90 bg-slate-50/70 px-3.5 py-2.5">
                    <label className="flex cursor-pointer items-start gap-2.5 text-sm">
                      <input
                        type="checkbox"
                        className="mt-0.5 size-4 shrink-0 accent-sky-700"
                        {...form.register("autoPublishOnGraded")}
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
                </>
              )}
              {currentCourseObjectives.length > 0 ? (
                <div
                  className={
                    wizard
                      ? "space-y-2 border-t border-slate-100 pt-3 sm:col-span-2 xl:col-span-3"
                      : "space-y-2 border-t border-slate-100 pt-3"
                  }
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-slate-700">
                      关联大纲课程目标（选填 · 支持多选，汇入学情过程性掌握度）
                    </span>
                    {inferredObjectiveCodes.length > 0 ? (
                      <span className="text-emerald-700">
                        已选题目自动覆盖：{inferredObjectiveCodes.join("、")}
                      </span>
                    ) : (
                      <span className="text-slate-500">
                        {assignmentType === "task"
                          ? "直接布置任务无小题，建议勾选本次考查的 OBJ"
                          : "可为未单独绑标的题目补充整体目标归属"}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {currentCourseObjectives.map((objective) => {
                      const checked = selectedObjectiveCodes.includes(
                        objective.code,
                      );
                      const autoCovered = inferredObjectiveCodes.includes(
                        objective.code,
                      );
                      return (
                        <button
                          key={objective.code}
                          type="button"
                          aria-pressed={checked}
                          onClick={() =>
                            setSelectedObjectiveCodes((prev) =>
                              prev.includes(objective.code)
                                ? prev.filter((item) => item !== objective.code)
                                : [...prev, objective.code],
                            )
                          }
                          className={`inline-flex max-w-full items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition ${
                            checked
                              ? "border-sky-500 bg-sky-50 font-semibold text-sky-900"
                              : autoCovered
                                ? "border-emerald-200 bg-emerald-50/50 text-emerald-800 hover:border-emerald-300"
                                : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900"
                          }`}
                          title={`${objective.code}：${objective.title}`}
                        >
                          <span className="shrink-0 font-semibold">
                            {objective.code}
                          </span>
                          <span className="max-w-48 truncate">
                            {objective.title}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </section>
            <div
              className={
                wizard && step !== 2
                  ? "hidden"
                  : "space-y-4 border-t border-slate-200/80 pt-4"
              }
              role="group"
              aria-label="作业内容"
            >
              {assignmentType === "task" ? (
                <section className="space-y-4">
                  <h2 className="font-semibold">任务要求与评分</h2>
                  <label className="block text-sm">
                    <span>
                      任务内容
                      <FieldRequirement />
                    </span>
                    <textarea
                      className="mt-2 min-h-40 w-full rounded-lg border p-3"
                      maxLength={10000}
                      value={task.prompt}
                      onChange={(event) =>
                        setTask({ ...task, prompt: event.target.value })
                      }
                    />
                  </label>
                  <div className="grid gap-4 sm:grid-cols-[1fr_160px]">
                    <label className="block text-sm">
                      <span>
                        评分参考（仅教师可见）
                        <FieldRequirement optional />
                      </span>
                      <textarea
                        className="mt-2 min-h-24 w-full rounded-lg border p-3"
                        maxLength={10000}
                        value={task.referenceAnswer}
                        onChange={(event) =>
                          setTask({
                            ...task,
                            referenceAnswer: event.target.value,
                          })
                        }
                      />
                    </label>
                    <label className="block text-sm">
                      <span>
                        总分
                        <FieldRequirement />
                      </span>
                      <input
                        className="mt-2 w-full rounded-lg border p-3"
                        type="number"
                        min="0.01"
                        max="10000"
                        step="0.01"
                        value={task.points}
                        onChange={(event) =>
                          setTask({
                            ...task,
                            points: Number(event.target.value),
                          })
                        }
                      />
                    </label>
                  </div>
                  <AttachmentDropZone
                    label="教师任务附件"
                    className="rounded-lg border border-slate-200 bg-slate-50/60 p-3"
                    disabled={busy || resourceFiles.length >= 5}
                    onFiles={(files) => void uploadResourceFiles(files)}
                  >
                    <p className="text-sm font-medium">教师任务附件</p>
                    <label className="mt-2 inline-flex cursor-pointer items-center rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-700 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-sky-600 has-[:disabled]:cursor-default has-[:disabled]:opacity-50">
                      选择文件
                      <input
                        aria-label="选择教师任务附件"
                        type="file"
                        multiple
                        accept=".pdf,.docx,.png,.jpg,.jpeg,.txt,.py"
                        className="pointer-events-none sr-only"
                        onChange={(event) => {
                          void uploadResourceFiles(
                            Array.from(event.target.files ?? []),
                          );
                          event.target.value = "";
                        }}
                        disabled={busy || resourceFiles.length >= 5}
                      />
                    </label>
                    <p className="mt-2 text-xs text-slate-500">
                      可将文件拖到此处或点击选择文件。最多 5 个，每个不超过 5
                      MB。
                    </p>
                    {uploading ? (
                      <p role="status" className="mt-2 text-xs text-sky-700">
                        正在上传：{uploading}
                      </p>
                    ) : null}
                    <ul className="mt-2 space-y-2">
                      {resourceFiles.map((file) => (
                        <li
                          key={file.id}
                          className="flex min-w-0 items-center gap-2 rounded-md bg-white px-2 py-2 text-xs"
                        >
                          <a
                            className="min-w-0 flex-1 truncate text-sky-700 underline"
                            href={`/api/teacher/course-files/${file.id}/download`}
                            title={file.name}
                          >
                            {file.name}
                          </a>
                          <span className="shrink-0 text-slate-500">
                            {Math.ceil(file.sizeBytes / 1024)}KB
                          </span>
                          <button
                            type="button"
                            className="shrink-0 text-red-600"
                            onClick={() =>
                              setResourceFiles((items) =>
                                items.filter((item) => item.id !== file.id),
                              )
                            }
                          >
                            移除
                          </button>
                        </li>
                      ))}
                    </ul>
                  </AttachmentDropZone>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={allowAttachments}
                      onChange={(e) => setAllowAttachments(e.target.checked)}
                    />
                    允许学生上传作答附件（{SUBMISSION_ATTACHMENT_FORMATS}
                    ，每题最多 5 个，每个 5 MB）
                  </label>
                </section>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <SegmentedTabs
                      ariaLabel="作业选题与已选题目切换"
                      items={[
                        {
                          value: "bank",
                          label: "题库选题",
                          count: available.length,
                        },
                        {
                          value: "selected",
                          label: `已选题目（${selected.length} 题 · ${
                            Math.round(
                              selected.reduce(
                                (sum, item) => sum + item.points,
                                0,
                              ) * 100,
                            ) / 100
                          } 分）`,
                        },
                      ]}
                      onChange={setQuestionTab}
                      size="md"
                      value={questionTab}
                    />
                    {questionTab === "bank" ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="inline-flex items-center overflow-hidden rounded-lg border border-slate-200 bg-white">
                          <span className="pl-2.5 text-xs text-slate-500">
                            随机抽
                          </span>
                          <input
                            aria-label="一键出题数量"
                            className="!h-8 w-12 border-0 bg-transparent px-1 text-center text-xs font-semibold text-slate-800 focus:outline-none"
                            type="number"
                            min="1"
                            max="200"
                            value={pickCount}
                            onChange={(event) =>
                              setPickCount(Number(event.target.value))
                            }
                          />
                          <button
                            type="button"
                            className="inline-flex h-8 shrink-0 items-center gap-1 border-l border-slate-200 bg-slate-50 px-2.5 text-xs font-medium whitespace-nowrap text-sky-800 hover:bg-sky-50"
                            onClick={autoPickQuestions}
                          >
                            <Plus aria-hidden="true" className="size-3.5" />
                            抽取
                          </button>
                        </div>
                        <Link
                          href={
                            publishCourseId
                              ? "/teacher/questions/ai?courseId=" +
                                encodeURIComponent(publishCourseId)
                              : "/teacher/questions/ai"
                          }
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-violet-200 bg-violet-50 px-2.5 text-xs font-medium text-violet-800 hover:bg-violet-100"
                        >
                          <Sparkles aria-hidden="true" className="size-3" />
                          AI 补题
                          <ExternalLink aria-hidden="true" className="size-3" />
                        </Link>
                        <button
                          type="button"
                          onClick={() => setAssemblyOpen(true)}
                          disabled={
                            !effectiveClassroomIds.length ||
                            !currentAssemblyChapters.length ||
                            selected.length >= 200
                          }
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-sky-700 px-3 text-xs font-medium text-white shadow-xs hover:bg-sky-800 disabled:opacity-50"
                        >
                          <Sparkles aria-hidden="true" className="size-3.5" />
                          智能组卷
                        </button>
                      </div>
                    ) : null}
                  </div>
                  <section className="min-w-0" hidden={questionTab !== "bank"}>
                    <div
                      data-guide-target="assignment-picker"
                      className="space-y-3 border-y border-slate-100 py-3"
                    >
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1.2fr)_minmax(0,1fr)_auto] [&>input]:min-w-0 [&>select]:min-w-0">
                        <input
                          aria-label="搜索题目"
                          placeholder="搜索题目标题或题干…"
                          className="rounded-lg border px-3 text-sm"
                          value={keyword}
                          onChange={(e) => {
                            setKeyword(e.target.value);
                            setPage(1);
                          }}
                        />
                        <select
                          aria-label="按章节与知识点选题"
                          disabled={!course?.chapters.length}
                          className="rounded-lg border px-2.5 text-sm"
                          value={
                            filterChapter
                              ? filterConcept
                                ? `kp:${filterChapter}:${filterConcept}`
                                : `chapter:${filterChapter}`
                              : ""
                          }
                          onChange={(e) => {
                            const raw = e.target.value;
                            if (!raw) {
                              setFilterChapter("");
                              setFilterConcept("");
                            } else if (raw.startsWith("chapter:")) {
                              setFilterChapter(raw.slice("chapter:".length));
                              setFilterConcept("");
                            } else if (raw.startsWith("kp:")) {
                              const rest = raw.slice("kp:".length);
                              const sep = rest.indexOf(":");
                              if (sep > 0) {
                                setFilterChapter(rest.slice(0, sep));
                                setFilterConcept(rest.slice(sep + 1));
                              }
                            }
                            setPage(1);
                          }}
                        >
                          <option value="">全部章节 / 知识点</option>
                          {course?.chapters.map((ch) => {
                            const uniqueNodes = [
                              ...new Map(
                                ch.nodes.map((node) => [
                                  node.code ?? node.conceptId,
                                  node,
                                ]),
                              ).values(),
                            ].sort((a, b) =>
                              (a.code ?? a.conceptId).localeCompare(
                                b.code ?? b.conceptId,
                                "zh-CN",
                                { numeric: true },
                              ),
                            );
                            return (
                              <optgroup key={ch.id} label={ch.name}>
                                {uniqueNodes.length > 0 ? (
                                  <option value={`chapter:${ch.id}`}>
                                    整章：{ch.name}（含 {uniqueNodes.length}{" "}
                                    个知识点）
                                  </option>
                                ) : null}
                                {uniqueNodes.map((node) => {
                                  const key = node.code ?? node.conceptId;
                                  return (
                                    <option
                                      key={key}
                                      value={`kp:${ch.id}:${key}`}
                                    >
                                      {node.code
                                        ? `${node.code} · ${node.name ?? "知识点"}`
                                        : (node.name ?? "知识点")}
                                    </option>
                                  );
                                })}
                              </optgroup>
                            );
                          })}
                        </select>
                        <select
                          aria-label="按课程目标筛选"
                          className="rounded-lg border px-2.5 text-sm"
                          disabled={currentCourseObjectives.length === 0}
                          value={filterObjective}
                          onChange={(event) => {
                            setFilterObjective(event.target.value);
                            setPage(1);
                          }}
                        >
                          <option value="">全部课程目标 (OBJ)</option>
                          {currentCourseObjectives.map((objective) => (
                            <option key={objective.code} value={objective.code}>
                              {objective.code} · {objective.title}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className="h-10 shrink-0 rounded-lg border bg-white px-3 text-xs font-medium whitespace-nowrap text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                          onClick={() => {
                            setFilterChapter("");
                            setFilterConcept("");
                            setFilterObjective("");
                            setKeyword("");
                            setFilterType("");
                            setPage(1);
                          }}
                        >
                          重置
                        </button>
                      </div>
                      <BankTypeFilter
                        items={availableWithoutType}
                        value={filterType}
                        onChange={(value) => {
                          setFilterType(value);
                          setPage(1);
                        }}
                      />
                    </div>
                    <div className="mt-4 space-y-2.5">
                      {available.length === 0 ? (
                        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-slate-500">
                          没有符合条件的题目，请调整筛选。
                        </p>
                      ) : (
                        available
                          .slice((page - 1) * 12, page * 12)
                          .map((question) => {
                            const added = selected.some(
                              (item) => item.id === question.id,
                            );
                            return (
                              <BankQuestionCard
                                key={question.id}
                                item={question}
                                added={added}
                                href={`/teacher/questions/${question.id}?${questionPreviewSource}`}
                                category={question.questionCategory?.name}
                                objectives={currentCourseObjectives}
                                codes={
                                  question.objectiveCodesByCourse?.[
                                    publishCourseId
                                  ] ?? []
                                }
                                onFilter={(code) => {
                                  setFilterObjective(
                                    code === filterObjective ? "" : code,
                                  );
                                  setPage(1);
                                }}
                                onToggle={() => {
                                  if (!added) {
                                    addQuestion(question);
                                    return;
                                  }
                                  setOrderFeedback(null);
                                  setSelected((items) =>
                                    items.filter(
                                      (item) => item.id !== question.id,
                                    ),
                                  );
                                }}
                              />
                            );
                          })
                      )}
                    </div>
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-600">
                      <span className="tabular-nums">
                        {available.length} 道可选 · 已选 {selected.length} 道
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          className="inline-flex min-h-8 items-center rounded-lg border border-slate-200 bg-white px-2.5 font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
                          disabled={page <= 1}
                          onClick={() => setPage(page - 1)}
                        >
                          上一页
                        </button>
                        <span className="tabular-nums">
                          {page} /{" "}
                          {Math.max(1, Math.ceil(available.length / 12))}
                        </span>
                        <button
                          type="button"
                          className="inline-flex min-h-8 items-center rounded-lg border border-slate-200 bg-white px-2.5 font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
                          disabled={page * 12 >= available.length}
                          onClick={() => setPage(page + 1)}
                        >
                          下一页
                        </button>
                      </div>
                    </div>
                  </section>

                  <section
                    className="min-w-0"
                    hidden={questionTab !== "selected"}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <h2 className="font-semibold">已选作业题目</h2>
                      <span className="rounded-full bg-sky-50 px-3 py-1 text-sm font-medium text-sky-800">
                        {selected.length} 道题 · 总分{" "}
                        {Math.round(
                          selected.reduce((sum, item) => sum + item.points, 0) *
                            100,
                        ) / 100}
                      </span>
                    </div>
                    <div className="mt-4 space-y-4 rounded-lg border border-slate-200 bg-slate-50/70 p-3 sm:p-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-800">
                          <input
                            type="checkbox"
                            className="size-4 accent-sky-600"
                            checked={autoOrganize}
                            onChange={(event) => {
                              if (event.target.checked) organizeQuestions();
                              else {
                                setAutoOrganize(false);
                                setOrderFeedback(
                                  "已切换为手动排序，保存和发布均采用当前题序。",
                                );
                              }
                            }}
                          />
                          自动按题型排列
                        </label>
                        <button
                          type="button"
                          disabled={selected.length < 2}
                          onClick={organizeQuestions}
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border bg-white px-3 py-2 text-xs font-medium whitespace-nowrap text-sky-800 transition hover:bg-sky-50 focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:outline-none disabled:opacity-50"
                        >
                          <ListOrdered aria-hidden="true" className="size-4" />
                          一键整理题序
                        </button>
                      </div>
                      <div className="space-y-3 border-t pt-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-800">
                            <input
                              type="checkbox"
                              className="size-4 accent-sky-600"
                              checked={defaultHundredPoints}
                              onChange={(event) => {
                                setDefaultHundredPoints(event.target.checked);
                                if (event.target.checked) setTypedScore(null);
                                setOrderFeedback(
                                  event.target.checked
                                    ? "已恢复默认百分制，当前题目自动均分至100分。"
                                    : "已切换为自定义总分，保留当前分值。",
                                );
                              }}
                            />
                            总分固定 100 分，自动按题型配分
                          </label>
                          {selected.length > 0
                            ? (() => {
                                const goal =
                                  Number.isFinite(targetPoints) &&
                                  targetPoints > 0
                                    ? targetPoints
                                    : 100;
                                const diff =
                                  Math.round((totalPoints - goal) * 100) / 100;
                                const exact = Math.abs(diff) < 0.01;
                                return (
                                  <span
                                    className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium tabular-nums ${
                                      exact
                                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                        : "border-amber-200 bg-amber-50 text-amber-800"
                                    }`}
                                  >
                                    {exact
                                      ? `当前总分 ${totalPoints} / ${goal} 分 · 刚好凑满 ✓`
                                      : diff < 0
                                        ? `当前 ${totalPoints} 分 · 距 ${goal} 分还差 ${Math.abs(diff)} 分`
                                        : `当前 ${totalPoints} 分 · 超出 ${goal} 分 ${diff} 分`}
                                  </span>
                                );
                              })()
                            : null}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600">
                            <span className="whitespace-nowrap">目标总分</span>
                            <input
                              aria-label="整理分值目标总分"
                              className="!h-7 w-16 border-0 bg-transparent px-1 text-right text-sm font-semibold text-slate-900 tabular-nums focus:outline-none"
                              type="number"
                              min="1"
                              max="10000"
                              step="1"
                              value={targetPoints}
                              onChange={(event) =>
                                setTargetPoints(Number(event.target.value))
                              }
                            />
                          </label>
                          <div
                            role="group"
                            aria-label="作业配分方式"
                            className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-slate-100/85 p-0.5"
                          >
                            {(
                              [
                                [
                                  "weights",
                                  "按权重推荐",
                                  applySmartIntegerPoints,
                                ],
                                [
                                  "typed",
                                  "按题型设总分",
                                  () => {
                                    setScoreMode("typed");
                                    setScoreDialogOpen(true);
                                  },
                                ],
                                ["byType", "各题型等额", organizePointsByType],
                                ["even", "全卷均分", organizePoints],
                              ] as const
                            ).map(([modeKey, modeLabel, handler]) => (
                              <button
                                key={modeKey}
                                type="button"
                                aria-pressed={scoreMode === modeKey}
                                disabled={!selected.length}
                                onClick={handler}
                                className={`h-8 shrink-0 rounded-md px-3 text-xs font-medium whitespace-nowrap transition-all active:scale-[0.98] disabled:opacity-50 ${
                                  scoreMode === modeKey
                                    ? "bg-sky-700 font-semibold text-white shadow-xs"
                                    : "text-slate-600 hover:bg-white/70 hover:text-slate-900"
                                }`}
                              >
                                {modeLabel}
                              </button>
                            ))}
                          </div>
                        </div>
                        {typedScore ? (
                          <p
                            role="status"
                            className={
                              scoreNeedsReview
                                ? "text-xs text-amber-800"
                                : "text-xs text-emerald-800"
                            }
                          >
                            题型配分目标 {typedScore.target} 分 ·{" "}
                            {scoreNeedsReview
                              ? "题目或分值已变化，请重新配分后发布。"
                              : "各题型小计已应用。"}
                          </p>
                        ) : null}
                        {scoreNeedsReview ? (
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={organizePointsByType}
                              className="rounded-md border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100"
                            >
                              按题型重新均分
                            </button>
                            <button
                              type="button"
                              onClick={() => setScoreDialogOpen(true)}
                              className="rounded-md border bg-white px-3 py-1.5 text-xs text-sky-800 hover:bg-sky-50"
                            >
                              打开自定义配分
                            </button>
                          </div>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                        <button
                          type="button"
                          disabled={selected.length === 0}
                          onClick={() => setConfirmClear(true)}
                          aria-expanded={confirmClear && selected.length > 0}
                          aria-controls="assignment-clear-confirmation"
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-2 text-xs whitespace-nowrap text-red-600 hover:bg-red-50 disabled:opacity-40"
                        >
                          <Trash2 aria-hidden="true" className="size-4" />
                          一键清空题目
                        </button>
                      </div>
                      {confirmClear && selected.length > 0 ? (
                        <div
                          id="assignment-clear-confirmation"
                          role="group"
                          aria-label="确认清空作业题目"
                          className="space-y-3 rounded-lg border border-red-200 bg-red-50 p-3"
                        >
                          <p className="text-sm font-medium text-red-800">
                            确认清空当前作业的 {selected.length} 道题目？
                          </p>
                          <p className="text-sm text-red-700">
                            题库原题不会被删除。
                          </p>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => setConfirmClear(false)}
                              className="rounded-md border bg-white px-3 py-2 text-sm hover:bg-slate-50"
                            >
                              取消清空
                            </button>
                            <button
                              type="button"
                              onClick={clearQuestions}
                              className="rounded-md bg-red-600 px-3 py-2 text-sm text-white hover:bg-red-700"
                            >
                              确认清空 {selected.length} 道题目
                            </button>
                          </div>
                        </div>
                      ) : null}
                      {orderFeedback ? (
                        <p
                          role="status"
                          className="rounded-md bg-sky-50 px-3 py-2 text-xs leading-5 text-sky-800"
                        >
                          {orderFeedback}
                        </p>
                      ) : null}
                    </div>
                    {selected.length === 0 ? (
                      <p className="mt-4 rounded-md border border-dashed p-8 text-center text-sm text-slate-500">
                        尚未选择题目
                      </p>
                    ) : (
                      (() => {
                        const selectedByType = selected.reduce<
                          Record<
                            string,
                            { count: number; subtotal: number; unit: number }
                          >
                        >((acc, item) => {
                          if (!acc[item.type]) {
                            acc[item.type] = {
                              count: 0,
                              subtotal: 0,
                              unit: item.points,
                            };
                          }
                          acc[item.type].count += 1;
                          acc[item.type].subtotal = Number(
                            (acc[item.type].subtotal + item.points).toFixed(2),
                          );
                          return acc;
                        }, {});
                        const filteredSelected = selected
                          .map((item, originalIndex) => ({
                            item,
                            originalIndex,
                          }))
                          .filter(
                            ({ item }) =>
                              (!selectedFilterType ||
                                item.type === selectedFilterType) &&
                              (!selectedKeyword.trim() ||
                                item.title
                                  .toLowerCase()
                                  .includes(
                                    selectedKeyword.trim().toLowerCase(),
                                  )),
                          );
                        return (
                          <div className="mt-4 space-y-3">
                            {/* 按题型批量设单题分卡片 */}
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                              {Object.entries(selectedByType).map(
                                ([typeKey, info]) => (
                                  <div
                                    key={typeKey}
                                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs"
                                  >
                                    <div>
                                      <div className="font-semibold text-slate-800">
                                        {
                                          QUESTION_TYPE_LABELS[
                                            typeKey as QuestionType
                                          ]
                                        }{" "}
                                        <span className="font-normal text-slate-500">
                                          ({info.count}题)
                                        </span>
                                      </div>
                                      <div className="text-[11px] text-slate-500">
                                        小计{" "}
                                        <strong className="text-slate-800 tabular-nums">
                                          {info.subtotal}
                                        </strong>{" "}
                                        分
                                      </div>
                                    </div>
                                    <label className="inline-flex shrink-0 items-center gap-1">
                                      <span className="text-[11px] text-slate-500">
                                        每题
                                      </span>
                                      <input
                                        type="number"
                                        step="0.5"
                                        min="0.5"
                                        aria-label={`${QUESTION_TYPE_LABELS[typeKey as QuestionType]}每题分值`}
                                        value={info.unit}
                                        onChange={(event) => {
                                          const unit = Math.max(
                                            0.5,
                                            Number(event.target.value) || 0.5,
                                          );
                                          setDefaultHundredPoints(false);
                                          setSelected((items) =>
                                            items.map((it) =>
                                              it.type === typeKey
                                                ? { ...it, points: unit }
                                                : it,
                                            ),
                                          );
                                        }}
                                        className="h-8 w-14 rounded border bg-white px-1.5 text-center font-mono text-xs"
                                      />
                                      <span>分</span>
                                    </label>
                                  </div>
                                ),
                              )}
                            </div>

                            {/* 已选题目内部筛选与搜索 */}
                            <div className="flex flex-wrap items-center justify-between gap-2 border-y border-slate-100 py-2.5 text-xs">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setSelectedFilterType("")}
                                  className={`rounded-full border px-2.5 py-1 transition ${
                                    !selectedFilterType
                                      ? "border-sky-700 bg-sky-700 font-medium text-white"
                                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                                  }`}
                                >
                                  全部 {selected.length}
                                </button>
                                {Object.entries(selectedByType).map(
                                  ([typeKey, info]) => (
                                    <button
                                      key={typeKey}
                                      type="button"
                                      onClick={() =>
                                        setSelectedFilterType(
                                          selectedFilterType === typeKey
                                            ? ""
                                            : typeKey,
                                        )
                                      }
                                      className={`rounded-full border px-2.5 py-1 transition ${
                                        selectedFilterType === typeKey
                                          ? "border-sky-700 bg-sky-700 font-medium text-white"
                                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                                      }`}
                                    >
                                      {
                                        QUESTION_TYPE_LABELS[
                                          typeKey as QuestionType
                                        ]
                                      }{" "}
                                      {info.count}
                                    </button>
                                  ),
                                )}
                              </div>
                              <input
                                type="search"
                                aria-label="在已选题目中搜索"
                                placeholder="在已选题目中搜索…"
                                value={selectedKeyword}
                                onChange={(event) =>
                                  setSelectedKeyword(event.target.value)
                                }
                                className="h-8 w-44 rounded-lg border px-2.5 text-xs"
                              />
                            </div>

                            {filteredSelected.length === 0 ? (
                              <p className="rounded-md border border-dashed p-6 text-center text-xs text-slate-500">
                                当前筛选条件下暂无已选题目。
                              </p>
                            ) : (
                              <div className="max-h-[36rem] space-y-2.5 overflow-y-auto pr-1">
                                {filteredSelected.map(
                                  ({
                                    item: question,
                                    originalIndex: index,
                                  }) => (
                                    <div
                                      className="rounded-lg border p-3 sm:p-4"
                                      key={question.id}
                                    >
                                      <div className="flex items-start justify-between gap-3">
                                        <div className="min-w-0 flex-1">
                                          <p className="text-sm leading-6 font-medium break-words">
                                            {index + 1}. {question.title}
                                          </p>
                                          <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                                            <ObjectiveTags
                                              objectives={
                                                currentCourseObjectives
                                              }
                                              codes={
                                                question
                                                  .objectiveCodesByCourse?.[
                                                  publishCourseId
                                                ] ?? []
                                              }
                                            />
                                            {
                                              QUESTION_TYPE_LABELS[
                                                question.type
                                              ]
                                            }
                                          </p>
                                        </div>
                                        <button
                                          className="shrink-0 rounded-md px-2 py-1 text-sm whitespace-nowrap text-red-600 hover:bg-red-50"
                                          aria-label={`移除第 ${index + 1} 题`}
                                          onClick={() => {
                                            setOrderFeedback(null);
                                            setSelected((items) =>
                                              items.filter(
                                                (item) =>
                                                  item.id !== question.id,
                                              ),
                                            );
                                          }}
                                          type="button"
                                        >
                                          移除
                                        </button>
                                      </div>
                                      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 text-sm">
                                        <button
                                          className="inline-flex shrink-0 items-center gap-1 rounded border px-2 py-1.5 whitespace-nowrap hover:bg-slate-50 disabled:opacity-40"
                                          aria-label={`上移第 ${index + 1} 题`}
                                          disabled={index === 0}
                                          onClick={() =>
                                            moveQuestion(index, -1)
                                          }
                                          type="button"
                                        >
                                          <ArrowUp
                                            aria-hidden="true"
                                            className="size-3.5"
                                          />
                                          上移
                                        </button>
                                        <button
                                          className="inline-flex shrink-0 items-center gap-1 rounded border px-2 py-1.5 whitespace-nowrap hover:bg-slate-50 disabled:opacity-40"
                                          aria-label={`下移第 ${index + 1} 题`}
                                          disabled={
                                            index === selected.length - 1
                                          }
                                          onClick={() => moveQuestion(index, 1)}
                                          type="button"
                                        >
                                          <ArrowDown
                                            aria-hidden="true"
                                            className="size-3.5"
                                          />
                                          下移
                                        </button>
                                        <label className="ml-auto flex items-center gap-2 whitespace-nowrap">
                                          <span>
                                            分值
                                            <FieldRequirement />
                                          </span>
                                          <input
                                            aria-label={`第 ${index + 1} 题分值`}
                                            className="w-20 rounded border px-2 py-1.5"
                                            min="0.01"
                                            onChange={(event) => {
                                              setDefaultHundredPoints(false);
                                              setSelected((items) =>
                                                items.map((item) =>
                                                  item.id === question.id
                                                    ? {
                                                        ...item,
                                                        points: Number(
                                                          event.target.value,
                                                        ),
                                                      }
                                                    : item,
                                                ),
                                              );
                                            }}
                                            step="0.01"
                                            type="number"
                                            value={question.points}
                                          />
                                        </label>
                                      </div>
                                    </div>
                                  ),
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })()
                    )}
                  </section>
                </div>
              )}
            </div>
          </div>
          <aside
            className={
              wizard && step === 1
                ? "min-w-0 space-y-4"
                : "min-w-0 space-y-4 lg:sticky lg:top-20"
            }
          >
            {!wizard ? (
              <section
                aria-labelledby="assignment-publish-heading"
                className="workspace-panel min-w-0 space-y-3"
              >
                <h2 id="assignment-publish-heading" className="font-semibold">
                  发布设置
                </h2>
                {batch ? (
                  <div className="space-y-1 text-sm">
                    <span className="font-medium">
                      教学班（{batch.members.length} 个班级一起保存与发布）
                    </span>
                    <ul className="space-y-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-700">
                      {batch.members.map((member) => (
                        <li key={member.id} className="truncate">
                          {member.classroomName}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <label className="block space-y-1 text-sm">
                    <span className="font-medium">
                      教学班（单班草稿）
                      <FieldRequirement />
                    </span>
                    <select
                      aria-label="发布班级"
                      className="w-full rounded-lg border px-3"
                      value={form.watch("classroomId")}
                      onChange={(event) => {
                        const item = classrooms.find(
                          (c) => c.id === event.target.value,
                        );
                        requestCourseChange(
                          item?.courseId ?? "",
                          event.target.value,
                        );
                      }}
                    >
                      {classrooms.map((item) => (
                        <option key={item.id} value={item.id}>
                          {courseLabelFor(item.id)} · {item.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <p className="text-xs text-red-600">
                  {form.formState.errors.classroomId?.message}
                </p>
                <div
                  className={
                    wizard ? "grid gap-5 md:grid-cols-2" : "grid gap-3"
                  }
                >
                  <label className="min-w-0 space-y-1 text-sm">
                    <span className="font-medium">
                      发布时间
                      <FieldRequirement />
                    </span>
                    <input
                      className="w-full min-w-0 rounded-lg border px-2"
                      type="datetime-local"
                      {...form.register("publishedAt")}
                    />
                    <span className="text-xs text-red-600">
                      {form.formState.errors.publishedAt?.message}
                    </span>
                  </label>
                  <label className="min-w-0 space-y-1 text-sm">
                    <span className="font-medium">
                      截止时间
                      <FieldRequirement />
                    </span>
                    <input
                      className="w-full min-w-0 rounded-lg border px-2"
                      type="datetime-local"
                      {...form.register("dueAt")}
                    />
                    <span className="text-xs text-red-600">
                      {form.formState.errors.dueAt?.message}
                    </span>
                  </label>
                </div>
              </section>
            ) : null}
            {(!wizard || step === 2) &&
            assignmentType === "bank" &&
            questionTab === "bank" ? (
              <section
                aria-label="已选题目速览"
                className={`workspace-panel flex min-w-0 flex-col gap-2.5 text-xs ${
                  basketCollapsed ? "" : "h-[396px]"
                }`}
              >
                <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-100 pb-2">
                  <h2 className="text-sm font-semibold text-slate-900">
                    已选题目速览
                  </h2>
                  <span className="rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 font-semibold text-sky-800 tabular-nums">
                    {selected.length} 题 ·{" "}
                    {Number.isFinite(totalPoints) ? totalPoints : 0} 分
                  </span>
                </div>
                <div className="flex shrink-0 items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500">题型构成</span>
                  <button
                    type="button"
                    onClick={() => setBasketCollapsed((prev) => !prev)}
                    className="text-[11px] text-slate-500 hover:text-slate-800 hover:underline"
                  >
                    {basketCollapsed ? "展开列表 ▾" : "收起列表 ▴"}
                  </button>
                </div>
                <div className="flex min-h-[52px] shrink-0 flex-wrap content-start gap-1.5 text-[11px]">
                  {selected.length === 0 ? (
                    <span className="text-slate-400">暂未选题</span>
                  ) : (
                    Object.entries(
                      selected.reduce<Record<string, number>>((acc, item) => {
                        acc[item.type] = (acc[item.type] ?? 0) + 1;
                        return acc;
                      }, {}),
                    ).map(([typeKey, count]) => (
                      <span
                        key={typeKey}
                        className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-slate-600"
                      >
                        {QUESTION_TYPE_LABELS[typeKey as QuestionType]}{" "}
                        <strong className="text-slate-900">{count}</strong>
                      </span>
                    ))
                  )}
                </div>
                {currentCourseObjectives.length > 0 && (
                  <div className="max-h-28 shrink-0 space-y-1 overflow-y-auto">
                    <p className="font-medium text-slate-600">
                      目标覆盖{" "}
                      {
                        currentCourseObjectives.filter((o) =>
                          inferredObjectiveCodes.includes(o.code),
                        ).length
                      }{" "}
                      / {currentCourseObjectives.length}
                    </p>
                    {currentCourseObjectives.map((o) => (
                      <div
                        key={o.code}
                        className="flex items-center justify-between gap-2"
                      >
                        <ObjectiveTags
                          objectives={currentCourseObjectives}
                          codes={[o.code]}
                          onFilter={(code) => {
                            setFilterObjective(
                              code === filterObjective ? "" : code,
                            );
                            setPage(1);
                          }}
                        />
                        <span>
                          {
                            selected.filter((q) =>
                              q.objectiveCodesByCourse?.[
                                publishCourseId
                              ]?.includes(o.code),
                            ).length
                          }{" "}
                          题
                        </span>
                      </div>
                    ))}
                  </div>
                )}
                {!basketCollapsed ? (
                  <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1">
                    {selected.length === 0 ? (
                      <div className="flex h-full items-center justify-center text-slate-400">
                        在题库中点击「＋ 加入」即可选题
                      </div>
                    ) : (
                      selected.map((item, idx) => (
                        <div
                          key={item.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-slate-50/70 px-2.5 py-1.5"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-medium text-slate-800">
                              {idx + 1}. {item.title}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {QUESTION_TYPE_LABELS[item.type]} · {item.points}{" "}
                              分
                            </p>
                          </div>
                          <button
                            type="button"
                            aria-label={`移出第 ${idx + 1} 题`}
                            onClick={() => {
                              setOrderFeedback(null);
                              setSelected((items) =>
                                items.filter((entry) => entry.id !== item.id),
                              );
                            }}
                            className="shrink-0 rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <X aria-hidden="true" className="size-3.5" />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                ) : null}
                <div className="flex shrink-0 items-center justify-between border-t border-slate-100 pt-2">
                  <span className="text-[11px] text-slate-500">
                    固定高度 · 内部滚动
                  </span>
                  <button
                    type="button"
                    onClick={() => setQuestionTab("selected")}
                    className="font-medium text-sky-700 hover:underline"
                  >
                    详细配分与调序 →
                  </button>
                </div>
              </section>
            ) : null}
          </aside>
        </div>
        {serverError ? (
          <div
            role="alert"
            className="rounded-xl bg-red-50 p-3 text-sm text-red-700"
          >
            <p>{serverError}</p>
          </div>
        ) : null}
        <div
          data-back-to-top-toolbar
          data-guide-target="assignment-footer"
          className="workspace-panel sl-dock-obsidian sticky bottom-2 z-20 flex flex-wrap items-center justify-between gap-3 px-5 py-3"
        >
          <p className="text-sm text-slate-600">
            {assignmentType === "task" ? "直接任务" : `${selected.length} 道题`}{" "}
            · 总分{" "}
            <strong className="font-mono text-slate-900">
              {Number.isFinite(totalPoints) ? totalPoints : "—"}
            </strong>{" "}
            · {describeScoreMode()} · 已选{" "}
            <strong className="font-mono text-slate-900">
              {effectiveClassroomIds.filter(Boolean).length}
            </strong>{" "}
            个班级
            {assignmentType === "bank" &&
            selected.length > 0 &&
            effectiveClassroomIds.filter(Boolean).length > 0 ? (
              <>
                {" "}
                · 题量{" "}
                <strong
                  className={`font-mono ${
                    effectiveClassroomIds.filter(Boolean).length *
                      selected.length >
                    400
                      ? "text-red-700"
                      : "text-slate-900"
                  }`}
                >
                  {effectiveClassroomIds.filter(Boolean).length *
                    selected.length}
                  /400
                </strong>
              </>
            ) : null}
          </p>
          <div className="flex flex-wrap gap-2.5">
            {wizard && step > 1 && (
              <button
                type="button"
                className="tt-btn-line"
                onClick={() => goToStep(step === 3 ? 2 : 1)}
              >
                上一步
              </button>
            )}
            {wizard && step < 3 && (
              <button
                type="button"
                className="tt-btn"
                onClick={() => void nextStep()}
              >
                下一步：
                {step === 1
                  ? assignmentType === "task"
                    ? "任务要求"
                    : "作业选题"
                  : "核对并发布"}
              </button>
            )}
            <button
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 active:scale-[0.98] disabled:opacity-50"
              disabled={busy}
              type="submit"
            >
              {submittingAction === "save" ? (
                <>
                  <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                  保存中…
                </>
              ) : (
                "保存草稿"
              )}
            </button>
            <button
              className={
                wizard && step !== 3
                  ? "hidden"
                  : "tt-btn inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-5 text-sm font-semibold text-white transition active:scale-[0.98] disabled:opacity-50"
              }
              disabled={busy}
              hidden={wizard && step !== 3}
              onClick={form.handleSubmit(
                (v) => persist(v, true),
                () => {
                  if (wizard) goToStep(1);
                },
              )}
              type="button"
            >
              {preflighting ? (
                <>
                  <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                  检查中…
                </>
              ) : submittingAction === "publish" ? (
                <>
                  <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                  发布中…
                </>
              ) : mode === "create" && selectedClassroomIds.length > 1 ? (
                `发布到${selectedClassroomIds.length}个班级`
              ) : (
                "发布作业"
              )}
            </button>
          </div>
        </div>
      </fieldset>
      {scoreDialogOpen && (
        <TypedScoreDialog
          questions={selected}
          target={typedScore?.target ?? targetPoints}
          initiallyLocked={typedScore?.lockedIds ?? []}
          onClose={() => setScoreDialogOpen(false)}
          onApply={(points, target, lockedIds) => {
            setDefaultHundredPoints(false);
            setTypedScore({ target, signature: selectedSignature, lockedIds });
            setSelected((items) =>
              items.map((item, index) => ({ ...item, points: points[index] })),
            );
            setScoreDialogOpen(false);
          }}
        />
      )}
      {assemblyOpen && (
        <AssignmentAssemblyDialog
          chapters={currentAssemblyChapters}
          classroomIds={effectiveClassroomIds}
          excludedIds={selected.map((q) => q.id)}
          questionContents={new Map(questions.map((q) => [q.id, q.content]))}
          onAdd={applyAssembly}
          onClose={() => setAssemblyOpen(false)}
        />
      )}
      <EditorDialog
        open={Boolean(confirmation)}
        title="确认发布作业"
        busy={busy}
        onClose={() => setConfirmation(null)}
      >
        {confirmation ? (
          <>
            <dl className="mt-4 grid grid-cols-[5rem_minmax(0,1fr)] gap-x-3 gap-y-3 text-sm">
              <dt className="text-slate-500">作业名称</dt>
              <dd className="break-words">{confirmation.input.title}</dd>
              <dt className="text-slate-500">作业类别</dt>
              <dd>
                {
                  ASSIGNMENT_CATEGORY_LABELS[
                    confirmation.input.category ?? "PRACTICE"
                  ]
                }
              </dd>
              <dt className="text-slate-500">课程</dt>
              <dd className="break-words">{confirmation.courseLabel}</dd>
              <dt className="text-slate-500">发布班级</dt>
              <dd>
                <ul className="max-h-32 space-y-1 overflow-y-auto">
                  {confirmation.classroomNames.map((name, i) => (
                    <li
                      className="break-words"
                      key={confirmation.classroomIds[i]}
                    >
                      {name}
                      {confirmation.preview?.classrooms[i] && (
                        <span className="ms-2 text-xs text-slate-600">
                          {confirmation.preview.classrooms[i].sameTitleCount
                            ? ` · 同名作业 ${confirmation.preview.classrooms[i].sameTitleCount} 份`
                            : ""}
                          {confirmation.preview.classrooms[i]
                            .recentQuestionCount
                            ? ` · 近 90 天已用 ${confirmation.preview.classrooms[i].recentQuestionCount} 题`
                            : ""}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </dd>
              <dt className="text-slate-500">开放方式</dt>
              <dd>
                {confirmation.input.publishedAt &&
                confirmation.input.publishedAt.getTime() > Date.now()
                  ? "预约开放"
                  : "确认后立即开放"}
              </dd>
              <dt className="text-slate-500">发布时间</dt>
              <dd>{confirmation.input.publishedAt?.toLocaleString("zh-CN")}</dd>
              <dt className="text-slate-500">截止时间</dt>
              <dd>{confirmation.input.dueAt?.toLocaleString("zh-CN")}</dd>
              <dt className="text-slate-500">作业内容</dt>
              <dd>
                {confirmation.input.submissionTask
                  ? `直接任务 · ${confirmation.resourceNames.length}个教师附件`
                  : `题库组卷 · ${confirmation.input.questions.length}道题`}
              </dd>
              <dt className="text-slate-500">总分</dt>
              <dd>
                {confirmation.input.submissionTask?.points ??
                  Math.round(
                    confirmation.input.questions.reduce(
                      (sum, q) => sum + q.points,
                      0,
                    ) * 100,
                  ) / 100}{" "}
                分 · {confirmation.scoreMode}
              </dd>
              <dt className="text-slate-500">重复提交</dt>
              <dd>
                {confirmation.input.allowResubmission
                  ? "允许截止前重复提交"
                  : "仅允许提交一次"}
              </dd>
              <dt className="text-slate-500">成绩发布</dt>
              <dd>
                {confirmation.input.autoPublishOnGraded
                  ? confirmation.input.submissionTask ||
                    selected.some((item) => item.type === "SHORT_ANSWER")
                    ? "已开启自动发布（含简答题/任务题，须人工审阅后再发布）"
                    : "批改完成自动发布（客观题/自动判题）"
                  : "人工确认后手动发布"}
              </dd>
            </dl>
            {confirmation.resourceNames.length ? (
              <ul className="mt-3 space-y-1 rounded-lg bg-slate-50 p-3 text-xs">
                {confirmation.resourceNames.map((name, index) => (
                  <li className="break-all" key={index}>
                    {name}
                  </li>
                ))}
              </ul>
            ) : null}
            <p className="mt-4 rounded-lg bg-sky-50 p-3 text-sm leading-6 text-sky-900">
              发布后题目、题序、分值和教师附件冻结，各班独立记录提交及成绩。
            </p>
            <div className="mt-5 flex flex-wrap justify-end gap-3">
              <button
                type="button"
                className="h-10 rounded-lg border px-4 text-sm transition hover:bg-slate-50 active:scale-[0.98] active:bg-slate-100 disabled:opacity-50"
                disabled={busy}
                onClick={() => setConfirmation(null)}
              >
                返回修改
              </button>
              <button
                type="button"
                className="tt-btn-cta inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-sky-700 px-4 text-sm text-white transition hover:bg-sky-800 active:scale-[0.98] active:bg-sky-800 disabled:opacity-50"
                disabled={busy}
                onClick={() => void execute(confirmation)}
              >
                {busy ? (
                  <>
                    <Loader2
                      aria-hidden="true"
                      className="size-4 animate-spin"
                    />
                    发布中…
                  </>
                ) : (
                  `确认发布到${confirmation.classroomIds.length}个班级`
                )}
              </button>
            </div>
          </>
        ) : null}
      </EditorDialog>
      <EditorDialog
        open={Boolean(switchTarget)}
        title="确认切换课程范围"
        onClose={() => setSwitchTarget(null)}
      >
        <p className="mt-4 text-sm leading-7">
          将移除 {switchImpact?.removedCount ?? 0} 道不适用题目，并解除{" "}
          {switchImpact?.removedAttachments ?? 0}{" "}
          个课程附件引用。已上传文件保留，不会被删除。
        </p>
        <div className="mt-5 flex justify-end gap-3">
          <button
            type="button"
            className="h-10 rounded-lg border px-4 text-sm"
            onClick={() => setSwitchTarget(null)}
          >
            取消切换
          </button>
          <button
            type="button"
            className="h-10 rounded-lg bg-sky-700 px-4 text-sm text-white"
            onClick={() => {
              if (switchTarget) applyCourseChange(switchTarget);
            }}
          >
            确认切换
          </button>
        </div>
      </EditorDialog>
    </form>
  );
}
