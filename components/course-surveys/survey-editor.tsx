"use client";

import { EditorDialog } from "@/components/assignments/editor-dialog";
import { requestCourseSurveyApi } from "@/components/course-surveys/request";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FieldRequirement } from "@/components/ui/field-requirement";
import { SegmentedTabs } from "@/components/ui/segmented-tabs";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import { TaskProgressStrip } from "@/components/ui/task-progress-strip";
import { validateMarkedFields } from "@/lib/form-validation";
import {
  CourseSurveyDimension,
  CourseSurveyMode,
  CourseSurveyQuestionType,
  CourseSurveyStatus,
} from "@prisma/client";
import {
  ArrowRight,
  CalendarClock,
  Lock,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";

interface EditorQuestion {
  id?: string;
  type: CourseSurveyQuestionType;
  dimension: CourseSurveyDimension;
  prompt: string;
  required: boolean;
  sortOrder: number;
  outcomeCode: string | null;
  outcomeTitle: string | null;
  sourceRefsJson: unknown;
}

interface SurveyEditorValue {
  id: string;
  title: string;
  description: string | null;
  instructions: string;
  status: CourseSurveyStatus;
  mode: CourseSurveyMode;
  opensAt: string | Date;
  dueAt: string | Date;
  version: number;
  classroom?: { id: string; name: string };
  sourcePublishedSyllabusStructure?: {
    id: string;
    versionNumber: number;
  } | null;
  questions: EditorQuestion[];
  _count: { participations: number; responses: number };
  summaryRevisions: Array<{
    revisionNumber: number;
    responseCount: number;
    eligibleCount: number;
    isSuppressed: boolean;
    statisticsJson: unknown;
    themesJson: unknown;
  }>;
}

function localInput(value: string | Date) {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
}

function formatDateTime(value: string | Date) {
  return new Date(value).toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour12: false,
  });
}

const DIMENSION_LABELS: Record<CourseSurveyDimension, string> = {
  OUTCOME_SELF_ASSESSMENT: "课程目标自评",
  CONTENT: "教学内容",
  TEACHING_METHOD: "教学方法",
  ASSESSMENT: "考核方式",
  LEARNING_SUPPORT: "学习支持",
  PRACTICE: "实践能力",
  OPEN_FEEDBACK: "意见建议",
};

export function SurveyEditor({
  courseId,
  initialSurvey,
}: {
  courseId: string;
  initialSurvey: SurveyEditorValue;
}) {
  const router = useRouter();
  const [survey, setSurvey] = useState(initialSurvey);
  const [openImmediately, setOpenImmediately] = useState(
    () => new Date(initialSurvey.opensAt).getTime() <= Date.now(),
  );
  const [questions, setQuestions] = useState(initialSurvey.questions);
  const [detailTab, setDetailTab] = useState<"summary" | "content">("summary");
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmKind, setConfirmKind] = useState<
    "publish" | "close" | "retract" | null
  >(null);
  const [extendOpen, setExtendOpen] = useState(false);
  const [extendTitle, setExtendTitle] = useState(initialSurvey.title);
  const [extendDescription, setExtendDescription] = useState(
    initialSurvey.description ?? "",
  );
  const [extendDueAt, setExtendDueAt] = useState(
    localInput(initialSurvey.dueAt),
  );
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fields = useRef<HTMLDivElement>(null);

  const isDraft = survey.status === CourseSurveyStatus.DRAFT;
  const isPublished = survey.status === CourseSurveyStatus.PUBLISHED;
  const isEnded =
    survey.status === CourseSurveyStatus.CLOSED ||
    survey.status === CourseSurveyStatus.ARCHIVED;
  const isScheduled =
    isPublished && new Date(survey.opensAt).getTime() > Date.now();
  const responseCount = Math.max(
    survey._count.responses,
    survey._count.participations,
  );
  const canRetract = isPublished && responseCount === 0;

  const statusMeta: { label: string; tone: StatusTone } = isDraft
    ? { label: "草稿", tone: "warning" }
    : isPublished
      ? isScheduled
        ? { label: "待开放", tone: "info" }
        : { label: "进行中", tone: "success" }
      : { label: "已结束", tone: "neutral" };

  const questionBreakdown = useMemo(() => {
    let obj = 0;
    let standard = 0;
    let open = 0;
    for (const q of questions) {
      if (q.outcomeCode) obj += 1;
      else if (q.type === CourseSurveyQuestionType.OPEN_TEXT) open += 1;
      else standard += 1;
    }
    return { obj, standard, open };
  }, [questions]);

  function updateQuestion(index: number, patch: Partial<EditorQuestion>) {
    setQuestions((current) =>
      current.map((item, itemIndex) =>
        itemIndex === index ? { ...item, ...patch } : item,
      ),
    );
  }

  async function action(
    name: string,
    callback: () => Promise<SurveyEditorValue | unknown>,
  ) {
    setBusy(name);
    setError(null);
    setMessage(null);
    try {
      const result = await callback();
      let feedback = "操作已完成。";
      if (
        result &&
        typeof result === "object" &&
        "id" in result &&
        "questions" in result
      ) {
        const next = result as SurveyEditorValue;
        setSurvey(next);
        setQuestions(next.questions);
        if (name === "publish") {
          feedback =
            new Date(next.opensAt).getTime() > Date.now()
              ? `问卷已预约发布，将于 ${formatDateTime(next.opensAt)} 开放。`
              : "问卷已发布并开放，学生现在可以填写。";
          setDetailTab("summary");
        }
      }
      if (name === "save") feedback = "草稿已保存。";
      else if (name === "close") feedback = "问卷已结束并固化聚合汇总结果。";
      else if (name === "summary") feedback = "聚合统计已刷新。";
      else if (name === "retract") feedback = "已撤回为草稿，可修改后重新发布。";
      else if (name === "extend") feedback = "问卷截止时间与说明已更新并即时生效。";
      setMessage(feedback);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "操作失败，请重试。");
    } finally {
      setBusy(null);
    }
  }

  const endpoint = `/api/teacher/courses/${courseId}/surveys/${survey.id}`;

  async function saveDraft() {
    return requestCourseSurveyApi<SurveyEditorValue>(endpoint, {
      method: "PUT",
      body: JSON.stringify({
        expectedVersion: survey.version,
        title: survey.title,
        description: survey.description ?? "",
        instructions: survey.instructions,
        mode: survey.mode,
        opensAt: openImmediately
          ? new Date().toISOString()
          : new Date(survey.opensAt).toISOString(),
        dueAt: new Date(survey.dueAt).toISOString(),
        questions: questions.map((item, index) => ({
          ...(item.id ? { id: item.id } : {}),
          type: item.type,
          dimension: item.dimension,
          prompt: item.prompt,
          required: item.required,
          sortOrder: index + 1,
          outcomeCode: item.outcomeCode,
          outcomeTitle: item.outcomeTitle,
          sourceRefs: Array.isArray(item.sourceRefsJson)
            ? item.sourceRefsJson
            : [],
        })),
      }),
    });
  }

  function openExtendDialog() {
    setExtendTitle(survey.title);
    setExtendDescription(survey.description ?? "");
    setExtendDueAt(localInput(survey.dueAt));
    setError(null);
    setExtendOpen(true);
  }

  async function submitExtend() {
    const nextDue = new Date(extendDueAt);
    if (Number.isNaN(nextDue.getTime())) {
      setError("请选择有效的截止时间。");
      return;
    }
    if (nextDue.getTime() < new Date(survey.dueAt).getTime()) {
      setError("发布后仅支持向后延期截止时间；如需立即停止请点击「关闭并汇总」。");
      return;
    }
    setExtendOpen(false);
    await action("extend", () =>
      requestCourseSurveyApi<SurveyEditorValue>(endpoint, {
        method: "PATCH",
        body: JSON.stringify({
          action: "update_published",
          expectedVersion: survey.version,
          title: extendTitle.trim(),
          description: extendDescription.trim(),
          dueAt: nextDue.toISOString(),
        }),
      }),
    );
  }

  const latestSummary = survey.summaryRevisions[0];
  const statistics = latestSummary?.statisticsJson as
    | {
        responseRate?: number;
        overallMean?: number | null;
        outcomes?: Array<{ code: string; title: string; mean: number }>;
        dimensions?: Array<{ code: string; mean: number }>;
      }
    | undefined;
  const themes = latestSummary?.themesJson as
    | { narrative?: string }
    | undefined;
  const syllabusVersion =
    survey.sourcePublishedSyllabusStructure?.versionNumber;

  const settingsAndQuestionsSection = (
    <div className="space-y-5">
      <section className="space-y-4 rounded-xl border border-slate-200/80 bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">问卷设置</h2>
            <p className="mt-1 text-xs text-slate-500">
              问卷不计入课程成绩；匿名模式下回答记录不保存学生标识，无法按学生反查。
            </p>
          </div>
          {!isDraft ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-600">
              <Lock aria-hidden="true" className="size-3" />
              只读查看
            </span>
          ) : null}
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <label className="space-y-1.5 text-sm text-slate-700 md:col-span-2">
            <span className="font-medium">
              问卷名称
              {isDraft ? <FieldRequirement /> : null}
            </span>
            <input
              className="min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none disabled:bg-slate-50 disabled:text-slate-600"
              disabled={!isDraft || busy !== null}
              value={survey.title}
              onChange={(event) =>
                setSurvey({ ...survey, title: event.target.value })
              }
            />
          </label>
          <label className="space-y-1.5 text-sm text-slate-700 md:col-span-2">
            <span className="font-medium">问卷说明</span>
            <textarea
              className="min-h-20 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none disabled:bg-slate-50 disabled:text-slate-600"
              disabled={!isDraft || busy !== null}
              value={survey.description ?? ""}
              onChange={(event) =>
                setSurvey({ ...survey, description: event.target.value })
              }
            />
          </label>
          <label className="space-y-1.5 text-sm text-slate-700">
            <span className="font-medium">
              收集模式
              {isDraft ? <FieldRequirement /> : null}
            </span>
            <select
              className="min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none disabled:bg-slate-50 disabled:text-slate-600"
              disabled={!isDraft || busy !== null}
              value={survey.mode}
              onChange={(event) =>
                setSurvey({
                  ...survey,
                  mode: event.target.value as CourseSurveyMode,
                })
              }
            >
              <option value="ANONYMOUS">匿名收集（启用 5 人小样本保护）</option>
              <option value="IDENTIFIED">实名收集</option>
            </select>
          </label>
          <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-3 text-xs leading-5 text-slate-600">
            <strong className="text-slate-800">发布后约束：</strong>
            收到学生回答后，匿名模式与题目内容将永久锁定；进行中可随时向后延期截止时间或补充说明。
          </div>
          {isDraft ? (
            <div className="space-y-1.5 rounded-lg border border-sky-200/80 bg-sky-50/60 p-3 text-sm md:col-span-2">
              <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-slate-900">
                <input
                  type="checkbox"
                  checked={openImmediately}
                  disabled={busy !== null}
                  onChange={(event) => setOpenImmediately(event.target.checked)}
                  className="size-4 accent-sky-600"
                />
                发布后立即开放
              </label>
              <p className="text-xs leading-5 text-slate-600">
                {openImmediately
                  ? "发布成功后，学生即可填写并计入待处理任务。"
                  : "按下方预约时间开放；开放前显示为「待开放」，到时自动开放收集。"}
              </p>
            </div>
          ) : null}
          <label className="space-y-1.5 text-sm text-slate-700">
            <span className="font-medium">
              {!isDraft
                ? "开放时间"
                : openImmediately
                  ? "开放时间（以实际发布为准）"
                  : "预约开放时间"}
              {isDraft && !openImmediately ? <FieldRequirement /> : null}
            </span>
            <input
              className="min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none disabled:bg-slate-50 disabled:text-slate-600"
              disabled={!isDraft || busy !== null || openImmediately}
              type="datetime-local"
              value={localInput(survey.opensAt)}
              onChange={(event) =>
                setSurvey({ ...survey, opensAt: event.target.value })
              }
            />
          </label>
          <label className="space-y-1.5 text-sm text-slate-700">
            <span className="font-medium">
              截止时间
              {isDraft ? <FieldRequirement /> : null}
            </span>
            <input
              className="min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none disabled:bg-slate-50 disabled:text-slate-600"
              disabled={!isDraft || busy !== null}
              type="datetime-local"
              value={localInput(survey.dueAt)}
              onChange={(event) =>
                setSurvey({ ...survey, dueAt: event.target.value })
              }
            />
          </label>
        </div>
      </section>

      <section className="space-y-3.5 rounded-xl border border-slate-200/80 bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              题目清单与大纲映射（共 {questions.length} 题）
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              五级量表：1 非常不同意 ～ 5 非常同意；绑定大纲目标（OBJ）的题目支持润色措辞但不可删除。
            </p>
          </div>
          {isDraft ? (
            <button
              className="tt-btn-line"
              type="button"
              onClick={() =>
                setQuestions([
                  ...questions,
                  {
                    type: CourseSurveyQuestionType.OPEN_TEXT,
                    dimension: CourseSurveyDimension.OPEN_FEEDBACK,
                    prompt: "",
                    required: false,
                    sortOrder: questions.length + 1,
                    outcomeCode: null,
                    outcomeTitle: null,
                    sourceRefsJson: [],
                  },
                ])
              }
            >
              + 增加开放题
            </button>
          ) : null}
        </div>
        {questions.map((question, index) => (
          <div
            className="space-y-2.5 rounded-lg border border-slate-200/80 bg-slate-50/35 p-4"
            key={question.id ?? `new-${index}`}
          >
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-slate-800">
                第 {index + 1} 题
              </span>
              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-600">
                {question.type === "LIKERT_5" ? "五级量表" : "开放题"}
              </span>
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">
                {DIMENSION_LABELS[question.dimension]}
              </span>
              {question.outcomeCode ? (
                <span className="rounded border border-sky-200 bg-sky-50 px-2 py-0.5 font-semibold text-sky-800">
                  绑定大纲 {question.outcomeCode} · {question.outcomeTitle}
                </span>
              ) : question.type === "LIKERT_5" ? (
                <span className="rounded border border-slate-200 bg-white px-2 py-0.5 text-slate-500">
                  系统标准维度题
                </span>
              ) : null}
            </div>
            {isDraft ? (
              <label className="block space-y-1 text-sm text-slate-700">
                <span className="text-xs font-medium text-slate-600">
                  题目内容
                  <FieldRequirement />
                </span>
                <textarea
                  className="min-h-18 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none disabled:bg-slate-50 disabled:text-slate-600"
                  disabled={busy !== null}
                  value={question.prompt}
                  onChange={(event) =>
                    updateQuestion(index, { prompt: event.target.value })
                  }
                />
              </label>
            ) : (
              <p className="text-sm leading-6 text-slate-800">
                {question.prompt}
              </p>
            )}
            <div className="flex items-center justify-between text-xs text-slate-600">
              <label className="flex items-center gap-2">
                <input
                  checked={question.required}
                  className="size-4 accent-sky-600"
                  disabled={!isDraft || busy !== null}
                  type="checkbox"
                  onChange={(event) =>
                    updateQuestion(index, { required: event.target.checked })
                  }
                />
                {question.required ? "必答" : "选答"}
              </label>
              {isDraft && !question.outcomeCode ? (
                <button
                  className="font-medium text-rose-700 hover:underline"
                  type="button"
                  onClick={() =>
                    setQuestions(
                      questions
                        .filter((_, itemIndex) => itemIndex !== index)
                        .map((item, itemIndex) => ({
                          ...item,
                          sortOrder: itemIndex + 1,
                        })),
                    )
                  }
                >
                  删除题目
                </button>
              ) : question.outcomeCode ? (
                <span className="text-slate-400">大纲目标题不可删除</span>
              ) : null}
            </div>
          </div>
        ))}
      </section>
    </div>
  );

  return (
    <div className="space-y-4" ref={fields}>
      {/* 1. 顶部状态与快捷操作头卡 */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200/80 bg-white px-5 py-4">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge tone={statusMeta.tone}>{statusMeta.label}</StatusBadge>
            <StatusBadge tone="neutral">
              {survey.mode === "ANONYMOUS" ? "匿名收集" : "实名收集"}
            </StatusBadge>
            {survey.classroom ? (
              <span className="text-xs font-medium text-slate-700">
                {survey.classroom.name}
              </span>
            ) : null}
            <span className="text-xs text-slate-500 tabular-nums">
              · 已回收 {responseCount} 份回答
            </span>
          </div>
          <p className="text-xs text-slate-500 tabular-nums">
            收集窗口：{formatDateTime(survey.opensAt)} 至{" "}
            {formatDateTime(survey.dueAt)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isDraft ? (
            <>
              <button
                className="tt-btn-line disabled:opacity-50"
                disabled={busy !== null}
                onClick={() => {
                  if (fields.current && validateMarkedFields(fields.current))
                    void action("save", saveDraft);
                }}
                type="button"
              >
                {busy === "save" ? "保存中…" : "保存草稿"}
              </button>
              <button
                className="tt-btn disabled:opacity-50"
                disabled={busy !== null}
                onClick={() => {
                  if (!fields.current || !validateMarkedFields(fields.current))
                    return;
                  setConfirmKind("publish");
                }}
                type="button"
              >
                {busy === "publish"
                  ? "发布中…"
                  : openImmediately
                    ? "立即发布并开放"
                    : "预约发布问卷"}
              </button>
            </>
          ) : null}

          {isPublished ? (
            <>
              {canRetract ? (
                <button
                  className="tt-btn-line disabled:opacity-50"
                  disabled={busy !== null}
                  onClick={() => setConfirmKind("retract")}
                  type="button"
                >
                  <RotateCcw aria-hidden="true" className="size-3.5" />
                  撤回为草稿修改
                </button>
              ) : null}
              <button
                className="tt-btn-line disabled:opacity-50"
                disabled={busy !== null}
                onClick={openExtendDialog}
                type="button"
              >
                <CalendarClock aria-hidden="true" className="size-3.5" />
                延期截止 / 补说明
              </button>
              <button
                className="tt-btn-line disabled:opacity-50"
                disabled={busy !== null}
                onClick={() =>
                  void action("summary", async () => {
                    await requestCourseSurveyApi(`${endpoint}/summary`, {
                      method: "POST",
                    });
                    const next =
                      await requestCourseSurveyApi<SurveyEditorValue>(endpoint);
                    setSurvey(next);
                    return next;
                  })
                }
                type="button"
              >
                <RefreshCw
                  aria-hidden="true"
                  className={`size-3.5 ${busy === "summary" ? "animate-spin" : ""}`}
                />
                {busy === "summary" ? "汇总中…" : "刷新统计"}
              </button>
              <button
                className="inline-flex h-9 items-center rounded-lg border border-rose-200 bg-white px-3.5 text-sm font-medium text-rose-700 transition-colors hover:bg-rose-50 disabled:opacity-50"
                disabled={busy !== null}
                onClick={() => setConfirmKind("close")}
                type="button"
              >
                {busy === "close" ? "关闭中…" : "关闭并固化汇总"}
              </button>
            </>
          ) : null}

          {isEnded ? (
            <>
              <button
                className="tt-btn-line disabled:opacity-50"
                disabled={busy !== null}
                onClick={() =>
                  void action("summary", async () => {
                    await requestCourseSurveyApi(`${endpoint}/summary`, {
                      method: "POST",
                    });
                    const next =
                      await requestCourseSurveyApi<SurveyEditorValue>(endpoint);
                    setSurvey(next);
                    return next;
                  })
                }
                type="button"
              >
                <RefreshCw
                  aria-hidden="true"
                  className={`size-3.5 ${busy === "summary" ? "animate-spin" : ""}`}
                />
                {busy === "summary" ? "汇总中…" : "刷新汇总"}
              </button>
              <Link
                className="tt-btn"
                href={`/teacher/courses/${courseId}/quality-report`}
              >
                前往教学质量报告
                <ArrowRight aria-hidden="true" className="size-3.5" />
              </Link>
            </>
          ) : null}
        </div>
      </section>

      {/* 2. 大纲关联依据条 */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-4 py-3 text-xs text-slate-600">
        <p className="leading-5">
          <strong className="text-slate-900">大纲关联依据：</strong>
          本问卷由正式
          <strong className="mx-0.5 text-slate-900">
            教学大纲{syllabusVersion ? ` v${syllabusVersion}` : ""}
          </strong>
          生成，包含{" "}
          <strong className="text-sky-800">
            {questionBreakdown.obj} 道课程目标自评题（OBJ）
          </strong>
          （直接对接质量报告达成度对照）、
          <strong className="text-slate-800">
            {questionBreakdown.standard} 道标准教学维度题
          </strong>
          、
          <strong className="text-slate-800">
            {questionBreakdown.open} 道开放反馈题
          </strong>
          。
        </p>
        <span className="shrink-0 text-slate-500">
          不计入课程成绩 · 匿名满 5 份展示细分
        </span>
      </div>

      {/* 3. 动态编辑规则提示条 */}
      <div className="rounded-xl border border-slate-200/80 bg-white px-4 py-2.5 text-xs leading-5 text-slate-600">
        {isDraft ? (
          <span>
            <strong className="text-slate-900">编辑规则（草稿态）：</strong>
            当前可自由修改名称、说明、匿名/实名模式、时间窗口与题目；大纲目标自评题支持润色措辞但不可删除。
          </span>
        ) : canRetract ? (
          <span>
            <strong className="text-slate-900">
              发布后编辑规则（当前 0 份回答）：
            </strong>
            尚未收到学生提交，可直接点击上方「撤回为草稿修改」重新编辑题目或模式，也可随时延期截止时间。
          </span>
        ) : isPublished ? (
          <span>
            <strong className="text-slate-900">
              发布后编辑规则（已收 {responseCount} 份回答）：
            </strong>
            支持随时<strong>向后延期截止时间</strong>与
            <strong>补充问卷说明</strong>
            （保存即生效、不影响已提交答卷）；匿名模式与题目已锁定，保障统计口径一致。
          </span>
        ) : (
          <span>
            <strong className="text-slate-900">已结束状态（只读存档）：</strong>
            问卷已停止收集并固化汇总数据，不可再修改；如需再次发放请返回列表新建草稿。
          </span>
        )}
      </div>

      {busy === "summary" ? (
        <TaskProgressStrip
          className="sl-fade-slide"
          hint="正在重新聚合量表均值与开放题反馈主题…"
          label="正在刷新问卷聚合统计…"
          tone="brand"
        />
      ) : null}

      {error ? (
        <p
          className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700"
          role="alert"
        >
          {error}
        </p>
      ) : null}
      {message ? (
        <p
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800"
          role="status"
        >
          {message}
        </p>
      ) : null}

      {/* 4. 主内容区：草稿直接编辑；发布后 / 已结束默认双 Tab 直达汇总 */}
      {isDraft ? (
        settingsAndQuestionsSection
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <SegmentedTabs
              ariaLabel="问卷详情视图切换"
              items={[
                { value: "summary", label: "结果汇总与反馈" },
                {
                  value: "content",
                  label: `问卷内容与设置 (${questions.length})`,
                },
              ]}
              onChange={(next) => setDetailTab(next as "summary" | "content")}
              value={detailTab}
            />
            <span className="text-xs text-slate-500">
              {detailTab === "summary"
                ? "学生自评与客观成绩分开呈现，关闭后可引入教学质量报告"
                : "查看已发布的只读问卷设置与大纲目标映射"}
            </span>
          </div>

          {detailTab === "summary" ? (
            latestSummary ? (
              <div className="sl-fade-slide grid gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
                {/* 模块一：量化统计与课程目标自评 */}
                <section className="space-y-4 rounded-xl border border-slate-200/80 bg-white p-5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-slate-900">
                      量化统计与课程目标自评
                    </h2>
                    <span className="text-xs text-slate-500 tabular-nums">
                      汇总修订 v{latestSummary.revisionNumber}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2.5">
                      <p className="text-[11px] text-slate-500">
                        有效回收 / 应答
                      </p>
                      <p className="mt-0.5 text-lg font-bold text-slate-900 tabular-nums">
                        {latestSummary.responseCount}/
                        {latestSummary.eligibleCount}
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2.5">
                      <p className="text-[11px] text-slate-500">回收率</p>
                      <p className="mt-0.5 text-lg font-bold text-sky-700 tabular-nums">
                        {((statistics?.responseRate ?? 0) * 100).toFixed(1)}%
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2.5">
                      <p className="text-[11px] text-slate-500">量表总体均值</p>
                      <p className="mt-0.5 text-lg font-bold text-emerald-700 tabular-nums">
                        {latestSummary.isSuppressed
                          ? "—"
                          : (statistics?.overallMean?.toFixed(2) ?? "暂无")}
                        {!latestSummary.isSuppressed &&
                        statistics?.overallMean != null ? (
                          <span className="ml-0.5 text-xs font-normal text-slate-400">
                            / 5
                          </span>
                        ) : null}
                      </p>
                    </div>
                  </div>

                  {latestSummary.isSuppressed ? (
                    <p className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs leading-5 text-slate-600">
                      当前回收不足 5 份，已自动隐藏各课程目标均值细分，防止小样本反向识别学生身份。
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {(statistics?.outcomes ?? []).map((item) => {
                        const pct = Math.max(
                          0,
                          Math.min(100, (item.mean / 5) * 100),
                        );
                        return (
                          <div
                            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200/80 bg-white px-3 py-2.5 text-xs"
                            key={item.code}
                          >
                            <div className="min-w-0 flex-1">
                              <strong className="text-slate-900">
                                {item.code} · {item.title}
                              </strong>
                            </div>
                            <div className="flex items-center gap-2.5">
                              <div className="h-1.5 w-28 overflow-hidden rounded-full bg-slate-100">
                                <div
                                  className="h-full rounded-full bg-sky-700"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                              <span className="w-12 text-right font-bold text-slate-900 tabular-nums">
                                {item.mean.toFixed(2)} / 5
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                {/* 模块二：开放题主题总结与改进建议 */}
                <section className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200/80 bg-white p-5">
                  <div className="space-y-3">
                    <h2 className="text-sm font-semibold text-slate-900">
                      开放题主题总结与教学反馈
                    </h2>
                    {latestSummary.isSuppressed ? (
                      <p className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs leading-5 text-slate-600">
                        回答数满 5 份后将自动生成开放题主题提炼与改进建议摘要。
                      </p>
                    ) : (
                      <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3.5 text-sm leading-6 whitespace-pre-line text-slate-700">
                        {themes?.narrative || "暂无开放题文字反馈。"}
                      </div>
                    )}
                  </div>
                  <p className="border-t border-dashed border-slate-200 pt-2.5 text-xs text-slate-500">
                    学生自评均值仅作教学改进参考，不参与课程总评成绩计算。
                  </p>
                </section>
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200/80 bg-white px-6 py-10 text-center">
                <p className="text-sm font-medium text-slate-800">
                  尚未生成聚合汇总快照
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  当前已收到 {responseCount} 份回答，点击上方「刷新统计」即可生成最新量化均值与反馈主题。
                </p>
              </div>
            )
          ) : (
            <div className="sl-fade-slide">{settingsAndQuestionsSection}</div>
          )}
        </div>
      )}

      {/* A 类安全微调弹窗：延期截止 / 补充说明 */}
      <EditorDialog
        busy={busy !== null}
        onClose={() => {
          if (busy === null) setExtendOpen(false);
        }}
        open={extendOpen}
        title="延期截止时间 / 补充说明"
      >
        <div className="space-y-4">
          <p className="text-xs leading-5 text-slate-500">
            仅支持向后延期截止时间、修正标题与补充说明，保存后立即生效且不影响已回收答卷。
          </p>
          <label className="block space-y-1.5 text-sm text-slate-700">
            <span className="font-medium">
              问卷名称
              <FieldRequirement />
            </span>
            <input
              className="min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none"
              value={extendTitle}
              onChange={(event) => setExtendTitle(event.target.value)}
            />
          </label>
          <label className="block space-y-1.5 text-sm text-slate-700">
            <span className="font-medium">
              新截止时间（不得早于原截止时间）
              <FieldRequirement />
            </span>
            <input
              className="min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none"
              min={localInput(survey.dueAt)}
              type="datetime-local"
              value={extendDueAt}
              onChange={(event) => setExtendDueAt(event.target.value)}
            />
          </label>
          <label className="block space-y-1.5 text-sm text-slate-700">
            <span className="font-medium">补充说明</span>
            <textarea
              className="min-h-20 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none"
              value={extendDescription}
              onChange={(event) => setExtendDescription(event.target.value)}
            />
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              className="tt-btn-line"
              onClick={() => setExtendOpen(false)}
              type="button"
            >
              取消
            </button>
            <button
              className="tt-btn"
              disabled={busy !== null || extendTitle.trim().length < 2}
              onClick={() => void submitExtend()}
              type="button"
            >
              保存修改
            </button>
          </div>
        </div>
      </EditorDialog>

      {/* 发布 / 关闭 / 撤回 二次确认弹窗 */}
      <ConfirmDialog
        busy={busy !== null}
        busyLabel={
          confirmKind === "close"
            ? "正在关闭并固化汇总…"
            : confirmKind === "retract"
              ? "正在撤回为草稿…"
              : "正在发布问卷…"
        }
        cancelLabel="返回核对"
        confirmLabel={
          confirmKind === "close"
            ? "确认关闭并固化汇总"
            : confirmKind === "retract"
              ? "确认撤回为草稿"
              : openImmediately
                ? "确认立即发布"
                : "确认预约发布"
        }
        onCancel={() => {
          if (busy === null) setConfirmKind(null);
        }}
        onConfirm={() => {
          const kind = confirmKind;
          setConfirmKind(null);
          if (kind === "publish") {
            void action("publish", async () => {
              const saved = await saveDraft();
              setSurvey(saved);
              setQuestions(saved.questions);
              return requestCourseSurveyApi<SurveyEditorValue>(
                `${endpoint}/publish`,
                {
                  method: "POST",
                  body: JSON.stringify({
                    expectedVersion: saved.version,
                    openImmediately,
                  }),
                },
              );
            });
          } else if (kind === "close") {
            void action("close", () =>
              requestCourseSurveyApi(`${endpoint}/close`, {
                method: "POST",
              }).then(() =>
                requestCourseSurveyApi<SurveyEditorValue>(endpoint),
              ),
            );
          } else if (kind === "retract") {
            void action("retract", () =>
              requestCourseSurveyApi<SurveyEditorValue>(endpoint, {
                method: "PATCH",
                body: JSON.stringify({
                  action: "retract_to_draft",
                  expectedVersion: survey.version,
                }),
              }),
            );
          }
        }}
        open={confirmKind !== null}
        title={
          confirmKind === "close"
            ? "关闭问卷并固化汇总"
            : confirmKind === "retract"
              ? "撤回问卷为草稿"
              : "确认发布结课问卷"
        }
        tone={confirmKind === "publish" ? "info" : "warning"}
      >
        {confirmKind === "publish" ? (
          <p>
            {openImmediately
              ? "将保存当前内容并立即向目标班级开放填写。"
              : `将保存当前内容并预约于 ${formatDateTime(survey.opensAt)} 开放。`}
            收到学生回答后，匿名模式与题目将锁定；进行中仍可向后延期截止时间或补充说明。
          </p>
        ) : confirmKind === "close" ? (
          <p>
            关闭后问卷将进入「已结束」只读状态，学生无法继续提交，系统将立即固化聚合汇总结果供教学质量报告引用。
          </p>
        ) : confirmKind === "retract" ? (
          <p>
            当前尚未收到任何学生回答，撤回后问卷将恢复为「草稿」状态，可重新修改题目、时间或匿名模式后再次发布。
          </p>
        ) : null}
      </ConfirmDialog>
    </div>
  );
}
