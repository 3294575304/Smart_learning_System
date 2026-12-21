"use client";
import { GenerateRecommendationsForm } from "./generate-recommendations-form";

import { ArrowLeft, ArrowRight, Check, Clock, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import React, { useEffect, useRef, useState } from "react";

import { SystemSelect } from "@/components/ui/system-select";

interface ChapterOption {
  id: string;
  code: string;
  name: string;
  conceptIds: string[];
}

interface CourseOption {
  courseId: string;
  courseName: string;
  objectives?: Array<{ code: string; title: string }>;
  classroomId: string;
  classroomName: string;
  graphVersionNumber: number | null;
  progressRevisionNumber: number | null;
  concepts: Array<{ id: string; code: string; name: string }>;
  chapters: ChapterOption[];
}

type PracticeTemplate = "CHOICE20" | "TRUE_FALSE10" | "PYTHON5";
type SupportedPracticeType =
  | "SINGLE_CHOICE"
  | "MULTIPLE_CHOICE"
  | "TRUE_FALSE"
  | "FILL_BLANK"
  | "PYTHON_PROGRAMMING";
type WizardStep = 1 | 2 | 3;

const PRACTICE_TYPE_OPTIONS: ReadonlyArray<{
  value: SupportedPracticeType;
  label: string;
}> = [
  { value: "SINGLE_CHOICE", label: "单选题" },
  { value: "MULTIPLE_CHOICE", label: "多选题" },
  { value: "TRUE_FALSE", label: "判断题" },
  { value: "FILL_BLANK", label: "填空题" },
  { value: "PYTHON_PROGRAMMING", label: "Python 编程题" },
];

function initialTypesFromTemplate(
  template: PracticeTemplate,
): SupportedPracticeType[] {
  if (template === "TRUE_FALSE10") return ["TRUE_FALSE"];
  if (template === "PYTHON5") return ["PYTHON_PROGRAMMING"];
  return [];
}

function resolveTemplateForTypes(
  types: SupportedPracticeType[],
): PracticeTemplate | undefined {
  if (types.length === 1 && types[0] === "TRUE_FALSE") return "TRUE_FALSE10";
  if (types.length === 1 && types[0] === "PYTHON_PROGRAMMING") return "PYTHON5";
  if (
    types.length === 2 &&
    types.includes("SINGLE_CHOICE") &&
    types.includes("MULTIPLE_CHOICE")
  ) {
    return "CHOICE20";
  }
  return undefined;
}

function formatSelectedTypesLabel(types: SupportedPracticeType[]): string {
  if (!types.length) return "全部题型混合（单选/多选/判断/填空/编程）";
  return types
    .map(
      (val) =>
        PRACTICE_TYPE_OPTIONS.find((item) => item.value === val)?.label ?? val,
    )
    .join(" + ");
}

const GENERATION_STAGES = [
  { at: 14, label: "正在校验课程图谱与章节范围…" },
  { at: 42, label: "正在从已审核共享题库智能抽题…" },
  { at: 74, label: "正在组装题卷与知识点标签…" },
  { at: 92, label: "即将完成，正在准备作答界面…" },
];

function estimateMinutes(
  mode: "PRACTICE" | "TEST",
  types: SupportedPracticeType[],
  count: number,
) {
  if (mode === "TEST") return 45;
  if (types.length === 1 && types[0] === "PYTHON_PROGRAMMING") {
    return Math.max(5, count * 4);
  }
  if (types.length === 1 && types[0] === "TRUE_FALSE") {
    return Math.max(3, Math.round(count * 0.5));
  }
  return Math.max(4, Math.round(count * 0.9));
}

export function CoursePracticeCenter({
  studentId,
  courses,
  initialCourseId,
  initialClassroomId,
  initialConceptId,
  initialChapterId: requestedChapterId,
  initialChapterIds = [],
  initialObjectiveCode,
  initialTemplate = "CHOICE20",
  initialMode = "PRACTICE",
}: {
  courses: CourseOption[];
  initialCourseId?: string;
  studentId?: string;
  initialClassroomId?: string;
  initialConceptId?: string;
  initialChapterId?: string;
  initialChapterIds?: string[];
  initialObjectiveCode?: string;
  initialTemplate?: PracticeTemplate;
  initialMode?: "PRACTICE" | "TEST";
}) {
  const router = useRouter();
  const requestedCourse = courses.find(
    (item) =>
      (!initialCourseId || item.courseId === initialCourseId) &&
      (!initialClassroomId || item.classroomId === initialClassroomId),
  );
  const [selectedClassroomId, setSelectedClassroomId] = useState(
    requestedCourse?.classroomId ?? courses[0]?.classroomId ?? "",
  );
  const course =
    courses.find((item) => item.classroomId === selectedClassroomId) ??
    courses[0];
  const initialChapterId = requestedCourse?.chapters.find((chapter) =>
    chapter.conceptIds.includes(initialConceptId ?? ""),
  )?.id;
  const initialSelectionUnavailable = Boolean(
    ((initialCourseId || initialClassroomId) && !requestedCourse) ||
    (initialConceptId && !initialChapterId) ||
    initialChapterIds.some(
      (id) => !requestedCourse?.chapters.some((chapter) => chapter.id === id),
    ) ||
    (requestedChapterId &&
      !requestedCourse?.chapters.some(
        (chapter) => chapter.id === requestedChapterId,
      )),
  );
  const [chapterIds, setChapterIds] = useState<string[]>(() =>
    initialChapterIds.length && !initialConceptId
      ? initialChapterIds.filter((id) =>
          requestedCourse?.chapters.some((chapter) => chapter.id === id),
        )
      : !initialConceptId &&
          requestedCourse?.chapters.some(
            (chapter) => chapter.id === requestedChapterId,
          ) &&
          requestedChapterId
        ? [requestedChapterId]
        : !initialConceptId && initialChapterId
          ? [initialChapterId]
          : [],
  );
  const [focusedConceptId, setFocusedConceptId] = useState(
    initialConceptId ?? "",
  );
  const [mode, setMode] = useState<"PRACTICE" | "TEST">(initialMode);
  const [selectedTypes, setSelectedTypes] = useState<SupportedPracticeType[]>(
    () => initialTypesFromTemplate(initialTemplate),
  );
  const [objectiveCode, setObjectiveCode] = useState(
    initialObjectiveCode ?? "",
  );
  const [selectionNeedsReview, setSelectionNeedsReview] = useState(
    initialSelectionUnavailable,
  );
  const [step, setStep] = useState<WizardStep>(() =>
    initialConceptId && !initialSelectionUnavailable ? 3 : 1,
  );
  const [pending, setPending] = useState(false);
  const [progress, setProgress] = useState(0);
  const [feedback, setFeedback] = useState<string | null>(
    initialSelectionUnavailable
      ? "原学习主题当前不可用或已更新，请重新选择课程知识点或章节。"
      : null,
  );

  useEffect(() => {
    const applyAssistantSelection = (event: Event) => {
      const url = new URL(
        (event as CustomEvent<string>).detail,
        window.location.origin,
      );
      const selected = courses.find(
        (item) => item.courseId === url.searchParams.get("courseId"),
      );
      const conceptId = url.searchParams.get("conceptId") ?? "";
      const chapterSelection = [
        ...new Set(url.searchParams.getAll("chapterId")),
      ];
      const valid =
        selected &&
        (!conceptId ||
          selected.concepts.some((item) => item.id === conceptId)) &&
        chapterSelection.every((id) =>
          selected.chapters.some((item) => item.id === id),
        );
      if (!valid || pending) {
        setSelectionNeedsReview(true);
        setFeedback("请重新确认课程、知识点或章节后再生成练习。");
        setStep(1);
        return;
      }
      setSelectedClassroomId(selected.classroomId);
      setFocusedConceptId(conceptId);
      setChapterIds(chapterSelection);
      const requestedObjectiveCode =
        url.searchParams.get("objectiveCode") ?? "";
      setObjectiveCode(
        selected.objectives?.some(
          (item) => item.code === requestedObjectiveCode,
        )
          ? requestedObjectiveCode
          : "",
      );
      const requestedTemplate = url.searchParams.get("template");
      setSelectedTypes(
        requestedTemplate === "TRUE_FALSE10"
          ? ["TRUE_FALSE"]
          : requestedTemplate === "PYTHON5"
            ? ["PYTHON_PROGRAMMING"]
            : [],
      );
      setMode(url.searchParams.get("mode") === "TEST" ? "TEST" : "PRACTICE");
      setSelectionNeedsReview(false);
      setFeedback(null);
      setStep(3);
    };
    window.addEventListener(
      "learning-assistant-practice",
      applyAssistantSelection,
    );
    return () =>
      window.removeEventListener(
        "learning-assistant-practice",
        applyAssistantSelection,
      );
  }, [courses, pending]);

  // Smooth multi-stage progress bar while generating practice questions
  useEffect(() => {
    if (!pending) return;
    setProgress(12);
    const timer = window.setInterval(() => {
      setProgress((prev) => {
        if (prev >= 94) return prev;
        const delta = prev < 45 ? 11 : prev < 75 ? 7 : 3;
        return Math.min(94, prev + delta);
      });
    }, 320);
    return () => window.clearInterval(timer);
  }, [pending]);

  const resolvedPracticeTemplate = resolveTemplateForTypes(selectedTypes);
  const effectiveTemplate =
    mode === "TEST" ? "MIXED_TEST50" : resolvedPracticeTemplate;
  const maxAllowedPracticeCount = resolvedPracticeTemplate ? 50 : 20;
  const [practiceCount, setPracticeCount] = useState(
    initialTemplate === "PYTHON5" ? 5 : 10,
  );
  const count =
    mode === "TEST" ? 50 : Math.min(practiceCount, maxAllowedPracticeCount);
  const estMins = estimateMinutes(mode, selectedTypes, count);

  const generationRequest = useRef<{ signature: string; id: string } | null>(
    null,
  );
  const generationBusy = useRef(false);

  function applyQuickPreset(
    preset: "quick10" | "daily5" | "mock50" | "python5",
  ) {
    setFocusedConceptId("");
    setSelectionNeedsReview(false);
    setFeedback(null);
    setObjectiveCode("");
    if (preset === "quick10") {
      setMode("PRACTICE");
      setSelectedTypes([]);
      setPracticeCount(10);
      setChapterIds(
        course?.chapters
          .slice(0, Math.min(2, course.chapters.length))
          .map((c) => c.id) ?? [],
      );
    } else if (preset === "daily5") {
      setMode("PRACTICE");
      setSelectedTypes([]);
      setPracticeCount(5);
      setChapterIds([]);
    } else if (preset === "mock50") {
      setMode("TEST");
      setChapterIds([]);
    } else if (preset === "python5") {
      setMode("PRACTICE");
      setSelectedTypes(["PYTHON_PROGRAMMING"]);
      setPracticeCount(5);
      setChapterIds([]);
    }
    setStep(3);
  }

  async function generate() {
    if (!course || pending || generationBusy.current || selectionNeedsReview)
      return;
    if (
      mode === "PRACTICE" &&
      (!Number.isInteger(count) || count < 1 || count > maxAllowedPracticeCount)
    ) {
      setFeedback(`请输入 1–${maxAllowedPracticeCount} 的整数题量。`);
      setStep(2);
      return;
    }
    const signature = JSON.stringify({
      courseId: course.courseId,
      classroomId: course.classroomId,
      chapterIds,
      focusedConceptId,
      mode,
      effectiveTemplate: effectiveTemplate ?? "CUSTOM",
      selectedTypes,
      count,
      objectiveCode,
    });
    if (generationRequest.current?.signature !== signature)
      generationRequest.current = { signature, id: crypto.randomUUID() };
    generationBusy.current = true;
    setPending(true);
    setFeedback(null);
    try {
      const response = await fetch(
        `/api/student/courses/${encodeURIComponent(course.courseId)}/recommendations`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            requestId: generationRequest.current.id,
            classroomId: course.classroomId,
            chapterIds: focusedConceptId ? [] : chapterIds,
            conceptIds: focusedConceptId ? [focusedConceptId] : [],
            questionTypes: effectiveTemplate ? [] : selectedTypes,
            mode,
            ...(effectiveTemplate ? { template: effectiveTemplate } : {}),
            count,
            ...(mode === "PRACTICE" && effectiveTemplate
              ? { practiceCount: count }
              : {}),
            ...(objectiveCode ? { objectiveCode } : {}),
          }),
        },
      );
      const body: unknown = await response.json();
      if (
        !response.ok ||
        !body ||
        typeof body !== "object" ||
        !("success" in body) ||
        body.success !== true ||
        !("data" in body) ||
        !body.data ||
        typeof body.data !== "object" ||
        !("cycle" in body.data) ||
        !body.data.cycle ||
        typeof body.data.cycle !== "object" ||
        !("id" in body.data.cycle) ||
        typeof body.data.cycle.id !== "string"
      ) {
        const message =
          body &&
          typeof body === "object" &&
          "error" in body &&
          typeof body.error === "string"
            ? body.error
            : "生成失败，请调整条件后重试";
        setFeedback(message);
        return;
      }
      setProgress(100);
      router.push(`/student/practice/${body.data.cycle.id}`);
    } catch {
      setFeedback("网络连接异常，请稍后重试");
    } finally {
      generationBusy.current = false;
      setPending(false);
    }
  }

  if (!course)
    return (
      <p className="rounded-xl border bg-white p-5 text-sm text-gray-600">
        当前没有已关联课程的有效班级。
      </p>
    );

  const stageCaption = GENERATION_STAGES.reduce(
    (acc, item) => (progress >= item.at ? item.label : acc),
    GENERATION_STAGES[0].label,
  );

  const focusedConceptName =
    course.concepts.find((item) => item.id === focusedConceptId)?.name ??
    "已选知识点";
  const selectedObjectiveTitle = course.objectives?.find(
    (item) => item.code === objectiveCode,
  )?.title;

  return (
    <section
      id="course-practice-center"
      className="st-practice-builder space-y-4 rounded-2xl border border-slate-900/[0.08] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.035),0_10px_26px_-16px_rgba(15,23,42,0.12)]"
    >
      {/* 顶栏标题 + 历史记录 */}
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-4">
        <div>
          <h2 className="text-[15px] font-bold text-slate-900">
            按课程章节生成练习或测试
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            从共享题库筛选已审核题目；支持一键场景快选或 3
            步自定义组题，不计入课程成绩。
          </p>
        </div>
        <a
          className="inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-sky-700 transition hover:border-sky-300 hover:bg-sky-50/70"
          href={`/student/recommendations?section=HISTORY&courseId=${course.courseId}`}
        >
          历史记录
        </a>
      </div>

      {/* 3 步进度指示条 */}
      <nav
        aria-label="生成练习步骤"
        className="grid gap-2 rounded-xl bg-slate-50/90 p-2 sm:grid-cols-3"
      >
        {(
          [
            { id: 1, title: "选方向与范围", desc: "快捷预设或挑课程章节" },
            { id: 2, title: "定模式与题量", desc: "练习/测试 · 题型 · 题量" },
            { id: 3, title: "核对并开始", desc: "查看预计耗时一键开练" },
          ] as const
        ).map((item) => {
          const active = step === item.id;
          const done = step > item.id;
          return (
            <button
              aria-current={active ? "step" : undefined}
              className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-left transition ${
                active
                  ? "bg-white shadow-xs ring-1 ring-sky-200"
                  : "hover:bg-white/70"
              }`}
              disabled={pending}
              key={item.id}
              onClick={() => setStep(item.id)}
              type="button"
            >
              <span
                className={`flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold transition ${
                  active
                    ? "bg-sky-600 text-white shadow-[0_4px_10px_-3px_rgba(2,132,199,0.6)]"
                    : done
                      ? "bg-teal-100 text-teal-700"
                      : "bg-slate-200/80 text-slate-500"
                }`}
              >
                {done ? (
                  <Check aria-hidden="true" className="size-3.5" />
                ) : (
                  item.id
                )}
              </span>
              <span className="min-w-0">
                <span
                  className={`block truncate text-xs font-bold ${active ? "text-sky-800" : "text-slate-700"}`}
                >
                  {item.title}
                </span>
                <span className="block truncate text-[11px] text-slate-400">
                  {item.desc}
                </span>
              </span>
            </button>
          );
        })}
      </nav>

      {/* ==================== STEP 1：选方向与范围 ==================== */}
      {step === 1 ? (
        <div
          className="space-y-5"
          data-chart-motion="true"
          key="step-1"
          style={{
            animation: "slStateSwap 210ms cubic-bezier(0.22, 1, 0.36, 1) both",
          }}
        >
          {/* 一键快捷场景 */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700">
                不想手动配？点一个场景直达第 3 步
              </span>
              <span className="text-[11px] text-slate-400">1 秒完成配置</span>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {[
                {
                  id: "quick10" as const,
                  tag: "推荐 · 约 8 分钟",
                  tagClass: "bg-rose-50 text-rose-700",
                  title: "章节巩固快练",
                  desc: "精选核心章节 · 10 题即时解析",
                },
                {
                  id: "daily5" as const,
                  tag: "保手感 · 约 4 分钟",
                  tagClass: "bg-sky-50 text-sky-700",
                  title: "每日 5 题快练",
                  desc: "全章随机抽题 · 碎片时间巩固",
                },
                {
                  id: "mock50" as const,
                  tag: "考前自测 · 50 题",
                  tagClass: "bg-teal-50 text-teal-700",
                  title: "全章综合测试",
                  desc: "全部章节 · 交卷后统一出分",
                },
                {
                  id: "python5" as const,
                  tag: "代码实战 · 约 20 分钟",
                  tagClass: "bg-indigo-50 text-indigo-700",
                  title: "Python 编程专项",
                  desc: "5 道编程题 · 在线运行评测",
                },
              ].map((preset) => (
                <button
                  className="group rounded-xl border border-slate-200/90 bg-slate-50/50 p-3 text-left transition hover:-translate-y-0.5 hover:border-sky-300 hover:bg-sky-50/40 hover:shadow-xs"
                  disabled={pending || !course.chapters.length}
                  key={preset.id}
                  onClick={() => applyQuickPreset(preset.id)}
                  type="button"
                >
                  <span
                    className={`inline-block rounded-full px-2 py-0.5 text-[10.5px] font-bold ${preset.tagClass}`}
                  >
                    {preset.tag}
                  </span>
                  <span className="mt-1.5 block text-xs font-bold text-slate-900 group-hover:text-sky-800">
                    {preset.title}
                  </span>
                  <span className="mt-0.5 block text-[11px] text-slate-500">
                    {preset.desc}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* 课程与章节自定义 */}
          <div className="space-y-4 border-t border-slate-100 pt-4">
            <div className="max-w-sm">
              <span className="mb-1.5 block text-xs font-bold text-slate-700">
                选择课程与教学班（自主练习不受教师教学进度限制）
              </span>
              <SystemSelect
                ariaLabel="课程与教学班"
                disabled={pending}
                onChange={(next) => {
                  setSelectedClassroomId(next);
                  setObjectiveCode("");
                  setSelectionNeedsReview(false);
                  setFeedback(null);
                  setChapterIds([]);
                  setFocusedConceptId("");
                }}
                options={courses.map((item) => ({
                  value: item.classroomId,
                  label: `${item.courseName} · ${item.classroomName}`,
                }))}
                prefixLabel="课程"
                value={course.classroomId}
              />
            </div>

            {studentId && (
              <details className="rounded-xl border border-slate-200 p-3">
                <summary className="cursor-pointer text-sm font-semibold">
                  根据近期答题生成推荐 · {course.courseName}
                </summary>
                <p className="my-2 text-xs text-slate-600">
                  按当前课程和教学班智能推荐，不使用下方自选章节。
                </p>
                <GenerateRecommendationsForm
                  key={course.classroomId}
                  studentId={studentId}
                  initialClassroomId={course.classroomId}
                  classrooms={[
                    { id: course.classroomId, name: course.classroomName },
                  ]}
                />
              </details>
            )}
            {focusedConceptId ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50/80 px-3.5 py-2.5 text-xs text-sky-900">
                <span>
                  定向练习 · 当前知识点：
                  <strong className="font-bold">{focusedConceptName}</strong>
                  （仅从关联该知识点的题目中抽题）
                </span>
                <button
                  className="rounded-lg border border-sky-300 bg-white px-2.5 py-1 text-xs font-semibold text-sky-700 hover:bg-sky-100"
                  onClick={() => {
                    setFocusedConceptId("");
                    setSelectionNeedsReview(false);
                    setFeedback(null);
                    setChapterIds(initialChapterId ? [initialChapterId] : []);
                  }}
                  type="button"
                >
                  改为按章节选
                </button>
              </div>
            ) : (
              <fieldset>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <legend className="text-xs font-bold text-slate-700">
                    选择章节范围
                    <span className="ml-1.5 font-normal text-slate-400">
                      （不选默认覆盖全部 {course.chapters.length} 章）
                    </span>
                  </legend>
                  {chapterIds.length > 0 ? (
                    <button
                      className="text-xs font-semibold text-sky-700 hover:underline"
                      onClick={() => setChapterIds([])}
                      type="button"
                    >
                      清空已选（{chapterIds.length}）
                    </button>
                  ) : null}
                </div>
                {course.chapters.length ? (
                  <div className="flex flex-wrap gap-2">
                    {course.chapters.map((chapter) => {
                      const checked = chapterIds.includes(chapter.id);
                      return (
                        <button
                          aria-pressed={checked}
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                            checked
                              ? "border-sky-500 bg-sky-50 text-sky-800 shadow-xs"
                              : "border-slate-200 bg-white text-slate-600 hover:border-sky-300 hover:text-slate-900"
                          }`}
                          key={chapter.id}
                          onClick={() => {
                            setFocusedConceptId("");
                            setSelectionNeedsReview(false);
                            setFeedback(null);
                            setChapterIds((current) =>
                              checked
                                ? current.filter((id) => id !== chapter.id)
                                : [...current, chapter.id],
                            );
                          }}
                          type="button"
                        >
                          <span
                            aria-hidden="true"
                            className={`size-1.5 rounded-full ${checked ? "bg-sky-600" : "bg-slate-300"}`}
                          />
                          {chapter.code} {chapter.name}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-amber-700">
                    当前课程没有包含已授知识点的大章节。
                  </p>
                )}
              </fieldset>
            )}
          </div>

          <div className="flex items-center justify-between border-t border-slate-100 pt-4">
            <span className="text-xs text-slate-400">
              {focusedConceptId
                ? `已定向知识点：${focusedConceptName}`
                : chapterIds.length
                  ? `已选 ${chapterIds.length} 个章节`
                  : `默认覆盖全部 ${course.chapters.length} 个章节`}
            </span>
            <button
              className="bg-brand hover:bg-brand-strong inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold text-white shadow-xs transition disabled:opacity-50"
              disabled={!course.chapters.length}
              onClick={() => setStep(2)}
              type="button"
            >
              下一步：定模式与题量
              <ArrowRight aria-hidden="true" className="size-3.5" />
            </button>
          </div>
        </div>
      ) : null}

      {/* ==================== STEP 2：定模式与题量 ==================== */}
      {step === 2 ? (
        <div
          className="space-y-5"
          data-chart-motion="true"
          key="step-2"
          style={{
            animation: "slStateSwap 210ms cubic-bezier(0.22, 1, 0.36, 1) both",
          }}
        >
          {/* 模式双卡 */}
          <fieldset>
            <legend className="mb-2 text-xs font-bold text-slate-700">
              选择练习模式
            </legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <button
                aria-pressed={mode === "PRACTICE"}
                className={`rounded-xl border p-3.5 text-left transition ${
                  mode === "PRACTICE"
                    ? "border-sky-500 bg-sky-50/70 shadow-[0_0_0_3px_rgba(2,132,199,0.1)]"
                    : "border-slate-200 bg-white hover:border-sky-300"
                }`}
                onClick={() => setMode("PRACTICE")}
                type="button"
              >
                <span className="block text-sm font-bold text-slate-900">
                  日常练习（推荐）
                </span>
                <span className="mt-1 block text-xs text-slate-500">
                  逐题即时查看答案解析与知识点，边做边纠错，自由选题量。
                </span>
              </button>
              <button
                aria-pressed={mode === "TEST"}
                className={`rounded-xl border p-3.5 text-left transition ${
                  mode === "TEST"
                    ? "border-sky-500 bg-sky-50/70 shadow-[0_0_0_3px_rgba(2,132,199,0.1)]"
                    : "border-slate-200 bg-white hover:border-sky-300"
                }`}
                onClick={() => setMode("TEST")}
                type="button"
              >
                <span className="block text-sm font-bold text-slate-900">
                  综合模拟测试（固定 50 题）
                </span>
                <span className="mt-1 block text-xs text-slate-500">
                  按课程近期考试题型比例整卷组题，交卷后统一出分检验水平。
                </span>
              </button>
            </div>
          </fieldset>

          {/* 练习题型与题量 */}
          {mode === "PRACTICE" ? (
            <div className="space-y-4">
              <div>
                <span className="mb-2 block text-xs font-bold text-slate-700">
                  选择题型
                  <span className="ml-1.5 font-normal text-slate-400">
                    （支持自由多选组合，默认全部题型混合）
                  </span>
                </span>
                <div className="flex flex-wrap gap-2">
                  <button
                    aria-pressed={selectedTypes.length === 0}
                    className={`rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                      selectedTypes.length === 0
                        ? "border-sky-600 bg-sky-600 text-white shadow-xs"
                        : "border-slate-200 bg-white text-slate-700 hover:border-sky-300 hover:text-sky-700"
                    }`}
                    onClick={() => setSelectedTypes([])}
                    type="button"
                  >
                    全部题型混合
                  </button>
                  {PRACTICE_TYPE_OPTIONS.map((opt) => {
                    const active = selectedTypes.includes(opt.value);
                    return (
                      <button
                        aria-pressed={active}
                        className={`rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                          active
                            ? "border-sky-600 bg-sky-600 text-white shadow-xs"
                            : "border-slate-200 bg-white text-slate-700 hover:border-sky-300 hover:text-sky-700"
                        }`}
                        key={opt.value}
                        onClick={() => {
                          setSelectedTypes((prev) => {
                            const next = prev.includes(opt.value)
                              ? prev.filter((item) => item !== opt.value)
                              : [...prev, opt.value];
                            if (
                              next.length === 1 &&
                              next[0] === "PYTHON_PROGRAMMING" &&
                              practiceCount > 10
                            ) {
                              setPracticeCount(5);
                            }
                            return next;
                          });
                        }}
                        type="button"
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-1.5 text-[11px] text-slate-400">
                  单选、多选、判断、填空与 Python
                  编程题均支持自动判分；简答题需人工批改，不纳入自主快练。
                </p>
              </div>

              <div>
                <span className="mb-2 block text-xs font-bold text-slate-700">
                  选择题量（1–{maxAllowedPracticeCount} 题）
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {[5, 10, 15, 20].map((preset) => {
                    const active = count === preset;
                    return (
                      <button
                        aria-pressed={active}
                        className={`rounded-xl border px-3.5 py-1.5 text-xs font-semibold tabular-nums transition ${
                          active
                            ? "border-sky-600 bg-sky-600 text-white shadow-xs"
                            : "border-slate-200 bg-white text-slate-700 hover:border-sky-300 hover:text-sky-700"
                        }`}
                        key={preset}
                        onClick={() => setPracticeCount(preset)}
                        type="button"
                      >
                        {preset} 题
                      </button>
                    );
                  })}
                  <span className="ml-1 text-xs text-slate-500">自定义：</span>
                  <input
                    aria-label="练习题量"
                    className="h-8 w-20 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-900 tabular-nums focus:border-sky-500 focus:outline-none"
                    max={maxAllowedPracticeCount}
                    min={1}
                    onChange={(event) =>
                      setPracticeCount(Number(event.target.value))
                    }
                    type="number"
                    value={count}
                  />
                  <span className="inline-flex items-center gap-1 text-xs text-slate-400">
                    <Clock aria-hidden="true" className="size-3.5" />
                    预计约 {estMins} 分钟
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <p className="rounded-xl border border-sky-100 bg-sky-50/70 px-3.5 py-3 text-xs leading-5 text-sky-900">
              综合测试固定 50
              题，按本课程最近的测试/考试题型比例组卷；没有历史试卷时使用系统默认配比。
            </p>
          )}

          {/* 高级筛选：课程目标（默认折叠） */}
          {(course.objectives?.length ?? 0) > 0 ? (
            <details
              className="rounded-xl border border-slate-100 bg-slate-50/60 px-3.5 py-2.5 text-xs"
              open={Boolean(objectiveCode)}
            >
              <summary className="cursor-pointer font-semibold text-sky-700">
                高级筛选：按课程目标 OBJ 限定范围（可选）
              </summary>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                <button
                  aria-pressed={!objectiveCode}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                    !objectiveCode
                      ? "bg-sky-600 text-white"
                      : "bg-white text-slate-600 ring-1 ring-slate-200 hover:text-slate-900"
                  }`}
                  onClick={() => setObjectiveCode("")}
                  type="button"
                >
                  全部课程目标
                </button>
                {course.objectives?.map((objective) => {
                  const active = objectiveCode === objective.code;
                  return (
                    <button
                      aria-pressed={active}
                      className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                        active
                          ? "bg-sky-600 text-white"
                          : "bg-white text-slate-600 ring-1 ring-slate-200 hover:text-slate-900"
                      }`}
                      key={objective.code}
                      onClick={() => setObjectiveCode(objective.code)}
                      type="button"
                    >
                      {objective.code} · {objective.title}
                    </button>
                  );
                })}
              </div>
            </details>
          ) : null}

          <div className="flex items-center justify-between border-t border-slate-100 pt-4">
            <button
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 transition hover:border-sky-300 hover:bg-sky-50/60 hover:text-sky-700"
              onClick={() => setStep(1)}
              type="button"
            >
              <ArrowLeft aria-hidden="true" className="size-3.5" />
              上一步
            </button>
            <button
              className="bg-brand hover:bg-brand-strong inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold text-white shadow-xs transition"
              onClick={() => setStep(3)}
              type="button"
            >
              下一步：核对配置
              <ArrowRight aria-hidden="true" className="size-3.5" />
            </button>
          </div>
        </div>
      ) : null}

      {/* ==================== STEP 3：核对并开始 + 生成加载进度条 ==================== */}
      {step === 3 ? (
        <div
          className="space-y-4"
          data-chart-motion="true"
          key="step-3"
          style={{
            animation: "slStateSwap 210ms cubic-bezier(0.22, 1, 0.36, 1) both",
          }}
        >
          <div className="mx-auto max-w-xl rounded-2xl border border-sky-100 bg-sky-50/35 p-5">
            <h3 className="text-sm font-bold text-slate-900">确认条件</h3>
            <dl className="mt-3 divide-y divide-slate-200/70 text-xs">
              <div className="flex items-center justify-between gap-3 py-2.5">
                <dt className="text-slate-500">课程与班级</dt>
                <dd className="font-semibold text-slate-900">
                  {course.courseName} · {course.classroomName}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-2.5">
                <dt className="text-slate-500">练习范围</dt>
                <dd className="font-semibold text-slate-900">
                  {focusedConceptId
                    ? `定向知识点：${focusedConceptName}`
                    : chapterIds.length
                      ? `已选 ${chapterIds.length} 个大章节`
                      : `全部 ${course.chapters.length} 个大章节`}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-2.5">
                <dt className="text-slate-500">模式与题型</dt>
                <dd className="font-semibold text-slate-900">
                  {mode === "TEST"
                    ? "综合模拟测试（交卷出分）"
                    : `日常练习 · ${formatSelectedTypesLabel(selectedTypes)}`}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-2.5">
                <dt className="text-slate-500">题量与预计耗时</dt>
                <dd className="font-semibold text-sky-700 tabular-nums">
                  {count} 题 · 预计约 {estMins} 分钟
                </dd>
              </div>
              {objectiveCode ? (
                <div className="flex items-center justify-between gap-3 py-2.5">
                  <dt className="text-slate-500">课程目标</dt>
                  <dd className="font-semibold text-slate-900">
                    {objectiveCode}
                    {selectedObjectiveTitle
                      ? ` · ${selectedObjectiveTitle}`
                      : ""}
                  </dd>
                </div>
              ) : null}
            </dl>
            <p className="mt-3 rounded-xl bg-white/85 px-3 py-2 text-[11.5px] leading-5 text-slate-500 ring-1 ring-slate-200/70">
              • 整组总分 100 分，按实际题量均分，
              <strong>不计入课程正式成绩</strong>。<br />•
              若当前知识点题目不足，将按实际可用题目开始练习，不扩展到其他知识点。
            </p>
          </div>

          {/* 生成题目时的动态加载进度条 */}
          {pending ? (
            <div
              aria-live="polite"
              className="mx-auto max-w-xl rounded-2xl border border-sky-200 bg-white p-4 shadow-xs"
              data-chart-motion="true"
              role="status"
              style={{
                animation:
                  "slStateSwap 200ms cubic-bezier(0.22, 1, 0.36, 1) both",
              }}
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-sky-800">
                  <Sparkles
                    aria-hidden="true"
                    className="size-3.5 animate-pulse text-sky-600"
                  />
                  {stageCaption}
                </span>
                <span className="font-bold text-sky-700 tabular-nums">
                  {progress}%
                </span>
              </div>
              <div className="relative mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-sky-100">
                <div
                  className="relative h-full overflow-hidden rounded-full bg-gradient-to-r from-sky-500 via-cyan-500 to-sky-600 transition-[width] duration-300 ease-out"
                  style={{ width: `${progress}%` }}
                >
                  <span
                    aria-hidden="true"
                    className="absolute inset-0 bg-gradient-to-r from-transparent via-white/45 to-transparent"
                    style={{
                      animation: "aiShimmer 1.3s ease-in-out infinite",
                    }}
                  />
                </div>
              </div>
            </div>
          ) : null}

          {feedback ? (
            <p
              className="mx-auto max-w-xl rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700"
              role="alert"
            >
              {feedback}
            </p>
          ) : null}

          <div className="flex items-center justify-between border-t border-slate-100 pt-4">
            <button
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 transition hover:border-sky-300 hover:bg-sky-50/60 hover:text-sky-700 disabled:opacity-50"
              disabled={pending}
              onClick={() => setStep(2)}
              type="button"
            >
              <ArrowLeft aria-hidden="true" className="size-3.5" />
              返回微调
            </button>
            <button
              className="st-btn-cta bg-brand hover:bg-brand-strong inline-flex h-10 items-center gap-1.5 rounded-xl px-5 text-xs font-bold text-white shadow-[0_6px_16px_-6px_rgba(2,132,199,0.5)] transition hover:-translate-y-0.5 disabled:opacity-60"
              disabled={
                pending || selectionNeedsReview || !course.chapters.length
              }
              onClick={() => void generate()}
              type="button"
            >
              <Sparkles aria-hidden="true" className="size-3.5" />
              {pending
                ? "正在智能组卷…"
                : `立即生成并开始${mode === "TEST" ? "测试" : "练习"}（${count} 题）`}
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
