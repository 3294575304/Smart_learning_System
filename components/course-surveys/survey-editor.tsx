"use client";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FieldRequirement } from "@/components/ui/field-requirement";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  CourseSurveyDimension,
  CourseSurveyMode,
  CourseSurveyQuestionType,
  CourseSurveyStatus,
} from "@prisma/client";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { validateMarkedFields } from "@/lib/form-validation";

import { requestCourseSurveyApi } from "@/components/course-surveys/request";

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
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmKind, setConfirmKind] = useState<"publish" | "close" | null>(
    null,
  );
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fields = useRef<HTMLDivElement>(null);
  const editable = survey.status === CourseSurveyStatus.DRAFT;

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
      let publishFeedback = "问卷已发布并通知目标班级。";
      if (
        result &&
        typeof result === "object" &&
        "id" in result &&
        "questions" in result
      ) {
        const next = result as SurveyEditorValue;
        setSurvey(next);
        setQuestions(next.questions);
        publishFeedback =
          new Date(next.opensAt).getTime() > Date.now()
            ? `问卷已预约发布，将于 ${new Date(next.opensAt).toLocaleString("zh-CN")} 开放。`
            : "问卷已发布并开放，学生现在可以填写。";
      }
      setMessage(
        name === "save"
          ? "草稿已保存。"
          : name === "publish"
            ? publishFeedback
            : name === "close"
              ? "问卷已关闭并生成汇总。"
              : "汇总已更新。",
      );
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
  const statistics = survey.summaryRevisions[0]?.statisticsJson as
    | {
        responseRate?: number;
        overallMean?: number | null;
        outcomes?: Array<{ code: string; title: string; mean: number }>;
        dimensions?: Array<{ code: string; mean: number }>;
      }
    | undefined;
  const themes = survey.summaryRevisions[0]?.themesJson as
    { narrative?: string } | undefined;

  return (
    <div className="space-y-6" ref={fields}>
      <section className="space-y-4 rounded-xl border border-slate-200/80 bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">问卷设置</h2>
            <p className="mt-1 text-sm text-slate-600">
              问卷明确不计入成绩；匿名模式下回答记录不保存学生标识。
            </p>
          </div>
          <StatusBadge
            tone={
              survey.status === "DRAFT"
                ? "warning"
                : survey.status === "PUBLISHED"
                  ? "success"
                  : "neutral"
            }
          >
            {survey.status === "DRAFT"
              ? "草稿"
              : survey.status === "PUBLISHED"
                ? "已发布"
                : "已关闭"}
          </StatusBadge>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <label className="space-y-1.5 text-sm text-slate-700 md:col-span-2">
            <span className="font-medium">
              名称
              <FieldRequirement />
            </span>
            <input
              className="min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none disabled:bg-slate-50 disabled:text-slate-500"
              disabled={!editable || busy !== null}
              value={survey.title}
              onChange={(event) =>
                setSurvey({ ...survey, title: event.target.value })
              }
            />
          </label>
          <label className="space-y-1.5 text-sm text-slate-700 md:col-span-2">
            <span className="font-medium">
              说明
              <FieldRequirement optional />
            </span>
            <textarea
              className="min-h-20 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none disabled:bg-slate-50 disabled:text-slate-500"
              disabled={!editable || busy !== null}
              value={survey.description ?? ""}
              onChange={(event) =>
                setSurvey({ ...survey, description: event.target.value })
              }
            />
          </label>
          <label className="space-y-1.5 text-sm text-slate-700">
            <span className="font-medium">
              模式
              <FieldRequirement />
            </span>
            <select
              className="min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none disabled:bg-slate-50 disabled:text-slate-500"
              disabled={!editable || busy !== null}
              value={survey.mode}
              onChange={(event) =>
                setSurvey({
                  ...survey,
                  mode: event.target.value as CourseSurveyMode,
                })
              }
            >
              <option value="ANONYMOUS">匿名</option>
              <option value="IDENTIFIED">实名</option>
            </select>
          </label>
          <div className="rounded-lg border border-amber-200/80 bg-amber-50/80 p-3 text-sm text-amber-800">
            发布后模式、题目和时间冻结；匿名回答无法按学生反查。
          </div>
          {editable ? (
            <div className="space-y-2 rounded-lg border border-sky-200/80 bg-sky-50/60 p-3 text-sm sm:col-span-2">
              <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-slate-900">
                <input
                  type="checkbox"
                  checked={openImmediately}
                  disabled={!editable || busy !== null}
                  onChange={(event) => setOpenImmediately(event.target.checked)}
                  className="size-4 accent-sky-600"
                />
                发布后立即开放
              </label>
              <p className="text-xs leading-5 text-slate-600">
                {openImmediately
                  ? "发布成功后，学生即可填写，首页和学习任务计入待处理。"
                  : "按下方时间预约开放；开放前学生可查看时间，到时自动进入待处理。"}
              </p>
            </div>
          ) : null}
          <label className="space-y-1.5 text-sm text-slate-700">
            <span className="font-medium">
              {!editable
                ? "开放时间"
                : openImmediately
                  ? "开放时间（以实际发布为准）"
                  : "预约开放时间"}
              {editable && !openImmediately ? <FieldRequirement /> : null}
            </span>
            <input
              className="min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none disabled:bg-slate-50 disabled:text-slate-500"
              disabled={!editable || busy !== null || openImmediately}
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
              <FieldRequirement />
            </span>
            <input
              className="min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none disabled:bg-slate-50 disabled:text-slate-500"
              disabled={!editable || busy !== null}
              type="datetime-local"
              value={localInput(survey.dueAt)}
              onChange={(event) =>
                setSurvey({ ...survey, dueAt: event.target.value })
              }
            />
          </label>
        </div>
      </section>

      <section className="space-y-4 rounded-xl border border-slate-200/80 bg-white p-5 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">题目审核</h2>
            <p className="text-sm text-slate-600">
              五级量表：非常不同意至非常同意。
            </p>
          </div>
          {editable ? (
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
              增加开放题
            </button>
          ) : null}
        </div>
        {questions.map((question, index) => (
          <div
            className="space-y-2.5 rounded-lg border border-slate-200/80 bg-slate-50/35 p-4"
            key={question.id ?? `new-${index}`}
          >
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="font-medium text-slate-700">
                第 {index + 1} 题
              </span>
              <span>
                {question.type === "LIKERT_5" ? "五级量表" : "开放题"}
              </span>
              <span>{DIMENSION_LABELS[question.dimension]}</span>
              {question.outcomeCode ? (
                <span>
                  {question.outcomeCode} · {question.outcomeTitle}
                </span>
              ) : null}
            </div>
            <label className="block space-y-1.5 text-sm text-slate-700">
              <span className="font-medium">
                题目内容
                <FieldRequirement />
              </span>
              <textarea
                className="min-h-20 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none disabled:bg-slate-50 disabled:text-slate-500"
                disabled={!editable || busy !== null}
                value={question.prompt}
                onChange={(event) =>
                  updateQuestion(index, { prompt: event.target.value })
                }
              />
            </label>
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  checked={question.required}
                  className="size-4 accent-sky-600"
                  disabled={!editable || busy !== null}
                  type="checkbox"
                  onChange={(event) =>
                    updateQuestion(index, { required: event.target.checked })
                  }
                />
                必答
              </label>
              {editable && !question.outcomeCode ? (
                <button
                  className="text-sm font-medium text-rose-700 hover:underline"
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
                  删除
                </button>
              ) : null}
            </div>
          </div>
        ))}
      </section>

      {error ? (
        <p
          className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700"
          role="alert"
        >
          {error}
        </p>
      ) : null}
      {message ? (
        <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800">
          {message}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-3">
        {editable ? (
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
        {survey.status === CourseSurveyStatus.PUBLISHED ? (
          <button
            className="min-h-10 rounded-lg border border-rose-200 bg-white px-4 py-2 text-sm font-medium text-rose-700 transition-colors hover:bg-rose-50 disabled:opacity-50"
            disabled={busy !== null}
            onClick={() => setConfirmKind("close")}
            type="button"
          >
            {busy === "close" ? "关闭中…" : "关闭并汇总"}
          </button>
        ) : null}
        {survey.status !== CourseSurveyStatus.DRAFT ? (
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
            {busy === "summary" ? "汇总中…" : "刷新聚合统计"}
          </button>
        ) : null}
      </div>

      {survey.summaryRevisions[0] ? (
        <section className="space-y-4 rounded-xl border border-slate-200/80 bg-white p-5 sm:p-6">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              问卷聚合结果
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              {survey.summaryRevisions[0].responseCount}/
              {survey.summaryRevisions[0].eligibleCount} 份，响应率{" "}
              {((statistics?.responseRate ?? 0) * 100).toFixed(1)}
              %。学生自评与客观成绩分开呈现。
            </p>
          </div>
          {survey.summaryRevisions[0].isSuppressed ? (
            <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              回答数低于 5 份，已隐藏量表细分和开放题主题，防止小样本重新识别。
            </p>
          ) : (
            <>
              <p className="text-sm font-medium text-slate-800">
                量表总体均值：{statistics?.overallMean?.toFixed(2) ?? "暂无"} /
                5
              </p>
              <div className="grid gap-3 md:grid-cols-2">
                {statistics?.outcomes?.map((item) => (
                  <div
                    className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 text-sm"
                    key={item.code}
                  >
                    <strong className="text-slate-900">
                      {item.code} {item.title}
                    </strong>
                    <p className="mt-1 text-slate-600">
                      学生自评均值 {item.mean.toFixed(2)} / 5
                    </p>
                  </div>
                ))}
              </div>
              <p className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 text-sm text-slate-700">
                {themes?.narrative}
              </p>
            </>
          )}
        </section>
      ) : null}

      <ConfirmDialog
        busy={busy !== null}
        cancelLabel="返回核对"
        confirmLabel={
          confirmKind === "close"
            ? "确认关闭并汇总"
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
          }
        }}
        open={confirmKind !== null}
        title={
          confirmKind === "close" ? "关闭问卷并生成汇总" : "确认发布结课问卷"
        }
        tone={confirmKind === "close" ? "warning" : "info"}
      >
        {confirmKind === "publish" ? (
          <p>
            {openImmediately
              ? "将保存当前编辑内容并立即向目标班级开放填写。"
              : `将保存当前编辑内容并预约于 ${new Date(survey.opensAt).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false })} 开放。`}
            发布后题目、匿名模式与时间窗口将冻结，确认发布吗？
          </p>
        ) : confirmKind === "close" ? (
          <p>
            关闭后学生将不能继续提交答卷，系统会立即生成聚合汇总结果，确认继续吗？
          </p>
        ) : null}
      </ConfirmDialog>
    </div>
  );
}
