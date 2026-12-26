"use client";
import { completePlaceholderExampleOnTab } from "@/components/ui/complete-placeholder-example";

import { zodResolver } from "@hookform/resolvers/zod";
import { QuestionGraphBindingType, QuestionType } from "@prisma/client";
import { CheckCircle2, Eye } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useForm } from "react-hook-form";

import { QuestionAnswerEditor } from "@/components/questions/shared/question-answer-editor";
import { requestQuestionApi } from "@/components/questions/request-api";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FieldRequirement } from "@/components/ui/field-requirement";
import {
  QUESTION_TYPE_DESCRIPTIONS,
  QUESTION_TYPE_GROUPS,
  QUESTION_TYPE_LABELS,
} from "@/services/questions/constants";
import {
  defaultAnswerDraft,
  questionValidationMessages,
  type QuestionAnswerDraft,
} from "@/services/questions/form-draft";
import { editQuestionKnowledgeTag } from "@/services/questions/knowledge-tags";
import {
  questionUpsertSchema,
  type QuestionUpsertData,
} from "@/services/questions/schemas";
import type {
  KnowledgePointOption,
  QuestionDetail,
} from "@/services/questions/types";

interface QuestionFormProps {
  mode: "create" | "edit";
  categories: Array<{ id: string; name: string }>;
  knowledgePoints: KnowledgePointOption[];
  question?: QuestionDetail;
  defaultCategoryId?: string;
  coverage?: {
    courseId: string;
    categoryId: string;
    nodeCode: string;
    nodeName: string;
    conceptId: string;
    graphVersionId: string;
    publishedNodeId: string;
  };
  extraAttributesSlot?: ReactNode;
  onCancel?: () => void;
}

type CoverageContext = NonNullable<QuestionFormProps["coverage"]>;

const INPUT_CLASS =
  "w-full rounded-[4px] border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-[#1b56e8] focus:ring-2 focus:ring-[#1b56e8]/15";

async function bindCoverageConcept(
  questionId: string,
  coverage: CoverageContext,
) {
  const result = await requestQuestionApi<unknown>(
    `/api/teacher/questions/${questionId}/knowledge-graph-bindings`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        courseId: coverage.courseId,
        graphVersionId: coverage.graphVersionId,
        expectedRevision: 0,
        bindings: [
          {
            conceptId: coverage.conceptId,
            publishedNodeId: coverage.publishedNodeId,
            type: QuestionGraphBindingType.PRIMARY,
          },
        ],
      }),
    },
  );
  return result.success;
}

function emptyQuestion(
  categoryId: string,
  type: QuestionType = QuestionType.SINGLE_CHOICE,
): QuestionUpsertData {
  return {
    title: "",
    content: "",
    type,
    defaultObjectiveKind: null,
    questionCategoryId: categoryId,
    ...defaultAnswerDraft(type),
    explanation: "",
    knowledgePointIds: [],
    tags: [],
  };
}

function initialQuestion(
  question: QuestionDetail | undefined,
  categories: Array<{ id: string; name: string }>,
  defaultCategoryId?: string,
): QuestionUpsertData {
  if (!question) {
    const resolvedCategoryId =
      defaultCategoryId &&
      categories.some((item) => item.id === defaultCategoryId)
        ? defaultCategoryId
        : categories.length === 1
          ? categories[0].id
          : "";
    return emptyQuestion(resolvedCategoryId);
  }
  return {
    title: question.title,
    content: question.content,
    type: question.type,
    defaultObjectiveKind:
      question.defaultObjectiveKind === "KNOWLEDGE" ||
      question.defaultObjectiveKind === "ABILITY" ||
      question.defaultObjectiveKind === "LITERACY"
        ? question.defaultObjectiveKind
        : null,
    questionCategoryId: question.questionCategoryId ?? "",
    revision: question.revision,
    options: question.options.map(({ label, content, sortOrder }) => ({
      label,
      content,
      sortOrder,
    })),
    answer: question.answer,
    explanation: question.explanation,
    knowledgePointIds: question.knowledgePoints.map(({ id }) => id),
    tags: question.tags,
  };
}

export function QuestionForm({
  mode,
  categories,
  knowledgePoints,
  question,
  defaultCategoryId,
  coverage,
  extraAttributesSlot,
  onCancel,
}: QuestionFormProps) {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const [lastCreated, setLastCreated] = useState<{
    id: string;
    title: string;
  } | null>(null);
  const [tagDraft, setTagDraft] = useState("");
  const [editingTag, setEditingTag] = useState<number | null>(null);
  const [tagError, setTagError] = useState<string | null>(null);
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);
  const continueCreateRef = useRef(false);

  const form = useForm<QuestionUpsertData>({
    resolver: zodResolver(questionUpsertSchema),
    defaultValues:
      coverage && categories.some((item) => item.id === coverage.categoryId)
        ? emptyQuestion(coverage.categoryId)
        : initialQuestion(question, categories, defaultCategoryId),
  });

  const answerDrafts = useRef<
    Partial<Record<QuestionType, QuestionAnswerDraft>>
  >({});
  const validationRef = useRef<HTMLDivElement>(null);

  const type = form.watch("type");
  const title = form.watch("title");
  const content = form.watch("content");
  const options = form.watch("options");
  const answer = form.watch("answer");
  const tags = form.watch("tags");
  const selectedKnowledgePoints = form.watch("knowledgePointIds");
  const validationMessages = questionValidationMessages(form.formState.errors);

  // 未保存离开保护
  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!form.formState.isDirty) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [form.formState.isDirty]);

  function saveKnowledgeTag() {
    const result = editQuestionKnowledgeTag(
      form.getValues("tags"),
      tagDraft,
      editingTag,
    );
    if (result.error) {
      setTagError(result.error);
      return false;
    }
    if (!result.tags) return false;
    form.setValue("tags", result.tags, {
      shouldValidate: true,
      shouldDirty: true,
    });
    setTagDraft("");
    setEditingTag(null);
    setTagError(null);
    return true;
  }

  function changeType(nextType: QuestionType) {
    if (nextType === type) return;
    answerDrafts.current[type] = structuredClone({
      options: form.getValues("options"),
      answer: form.getValues("answer"),
    });
    const next = answerDrafts.current[nextType] ?? defaultAnswerDraft(nextType);
    form.clearErrors();
    form.setValue("type", nextType, { shouldDirty: true });
    form.setValue("options", next.options, { shouldDirty: true });
    form.setValue("answer", next.answer, { shouldDirty: true });
  }

  function toggleKnowledgePoint(id: string, checked: boolean) {
    form.setValue(
      "knowledgePointIds",
      checked
        ? [...new Set([...selectedKnowledgePoints, id])]
        : selectedKnowledgePoints.filter((value) => value !== id),
      { shouldValidate: true, shouldDirty: true },
    );
  }

  async function submit(input: QuestionUpsertData) {
    setServerError(null);
    const shouldContinue =
      continueCreateRef.current &&
      mode === "create" &&
      input.type !== QuestionType.PYTHON_PROGRAMMING;
    continueCreateRef.current = false;

    const endpoint =
      mode === "create"
        ? "/api/teacher/questions"
        : `/api/teacher/questions/${question?.id}`;
    const result = await requestQuestionApi<QuestionDetail>(endpoint, {
      method: mode === "create" ? "POST" : "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...input,
        ...(mode === "edit" && question ? { revision: question.revision } : {}),
      }),
    });
    if (!result.success) {
      setServerError(result.error);
      return;
    }

    const programming =
      input.type === QuestionType.PYTHON_PROGRAMMING && mode === "create";

    if (coverage && mode === "create" && !programming) {
      const bound =
        input.questionCategoryId === coverage.categoryId
          ? await bindCoverageConcept(result.data.id, coverage)
          : false;
      if (bound && !shouldContinue) {
        const query = new URLSearchParams({
          open: "gaps",
          limit: "all",
          created: coverage.nodeName,
        });
        router.push(
          `/teacher/courses/${coverage.courseId}/content-coverage?${query}#course-content-coverage`,
        );
        router.refresh();
        return;
      }
    }

    if (shouldContinue) {
      setLastCreated({ id: result.data.id, title: result.data.title });
      answerDrafts.current = {};
      form.reset(emptyQuestion(input.questionCategoryId, input.type));
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    const query = coverage
      ? `?${new URLSearchParams({ courseId: coverage.courseId, bindingKeyword: coverage.nodeCode })}`
      : "";
    router.push(
      `/teacher/questions/${result.data.id}${programming ? "/edit" : ""}${query}${programming ? "#programming-config" : coverage ? "#question-graph-binding" : ""}`,
    );
    router.refresh();
  }

  function handleCancelClick() {
    if (form.formState.isDirty) {
      setConfirmCancelOpen(true);
      return;
    }
    if (onCancel) {
      onCancel();
      return;
    }
    router.back();
  }

  return (
    <>
      <form
        data-validate-required=""
        onSubmit={(event) => {
          if (tagDraft.trim() && !saveKnowledgeTag()) {
            event.preventDefault();
            return;
          }
          void form.handleSubmit(submit, () => {
            continueCreateRef.current = false;
            requestAnimationFrame(() => validationRef.current?.focus());
          })(event);
        }}
        className="space-y-4"
      >
        {lastCreated ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
            <span className="inline-flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              已保存题目「{lastCreated.title}」，可继续录入下一道题。
            </span>
            <Link
              href={`/teacher/questions/${lastCreated.id}`}
              className="text-xs font-semibold text-emerald-700 underline underline-offset-2"
            >
              查看刚创建的题目
            </Link>
          </div>
        ) : null}

        {validationMessages.length ? (
          <div
            ref={validationRef}
            tabIndex={-1}
            role="alert"
            className="rounded-[6px] border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
          >
            <p className="font-semibold">请完善以下内容后保存：</p>
            <ul className="mt-1 list-inside list-disc text-xs">
              {validationMessages.map((msg) => (
                <li key={msg}>{msg}</li>
              ))}
            </ul>
          </div>
        ) : null}

        {serverError ? (
          <div
            role="alert"
            className="rounded-[6px] border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
          >
            {serverError}
          </div>
        ) : null}

        {/* 桌面双栏：左 62% 主编辑区 + 右 38% 吸顶属性与学生视角预览 */}
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.65fr)_minmax(320px,1fr)] lg:items-start">
          {/* 左栏：题型 + 题干 + 答案 + 解析 */}
          <div className="space-y-4">
            <fieldset
              disabled={form.formState.isSubmitting}
              className="space-y-3 rounded-[6px] border border-slate-200 bg-white p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <legend className="text-sm font-semibold text-slate-900">
                  1. 选择题型
                </legend>
                <span className="text-xs text-slate-500">
                  切换题型会自动保留已填答案草稿
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {QUESTION_TYPE_GROUPS.flatMap((group) => group.types).map(
                  (value) => {
                    const active = type === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => changeType(value)}
                        className={`rounded-[4px] border px-3 py-2 text-left transition ${
                          active
                            ? "border-[#1b56e8] bg-[#eef4ff] text-[#1b56e8]"
                            : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                        }`}
                      >
                        <span className="block text-sm font-semibold">
                          {QUESTION_TYPE_LABELS[value]}
                          {active ? " ✓" : ""}
                        </span>
                        <span className="mt-0.5 block text-[11px] text-slate-500">
                          {value === "PYTHON_PROGRAMMING"
                            ? "Python / C / C++ 沙箱判题"
                            : value === "SHORT_ANSWER"
                              ? "参考要点 · 人工批改"
                              : "标准答案 · 自动判分"}
                        </span>
                      </button>
                    );
                  },
                )}
              </div>
              <p
                id="question-type-description"
                className="text-xs text-slate-500"
              >
                {QUESTION_TYPE_DESCRIPTIONS[type]}
              </p>
            </fieldset>

            <div className="space-y-4 rounded-[6px] border border-slate-200 bg-white p-4">
              <h2 className="text-sm font-semibold text-slate-900">
                2. 题干、答案与解析
              </h2>

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-700">
                  题目标题
                  <FieldRequirement />
                </span>
                <input
                  className={INPUT_CLASS}
                  placeholder="输入简洁清晰的题目标题（2–200 字）"
                  {...form.register("title")}
                />
                {form.formState.errors.title?.message ? (
                  <p className="text-xs text-rose-600">
                    {form.formState.errors.title.message}
                  </p>
                ) : null}
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-700">
                  题干内容
                  <FieldRequirement />
                </span>
                <textarea
                  rows={7}
                  className={`${INPUT_CLASS} min-h-[168px] resize-y leading-6`}
                  placeholder="输入完整题干描述；填空题可用 ____ 标出空位"
                  {...form.register("content")}
                />
                {form.formState.errors.content?.message ? (
                  <p className="text-xs text-rose-600">
                    {form.formState.errors.content.message}
                  </p>
                ) : null}
              </label>

              <div className="space-y-1.5">
                <span className="block text-xs font-semibold text-slate-700">
                  选项与标准答案
                  <FieldRequirement />
                </span>
                {type === QuestionType.PYTHON_PROGRAMMING ? (
                  <div className="rounded-[4px] border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-600">
                    编程题创建后将直接进入判题配置区，配置参考代码、公开样例与隐藏测试用例后即可启用。
                  </div>
                ) : (
                  <QuestionAnswerEditor
                    type={type}
                    options={options}
                    answer={answer}
                    disabled={form.formState.isSubmitting}
                    onChange={(nextDraft) => {
                      form.setValue("options", nextDraft.options, {
                        shouldDirty: true,
                        shouldValidate: true,
                      });
                      form.setValue("answer", nextDraft.answer, {
                        shouldDirty: true,
                        shouldValidate: true,
                      });
                    }}
                  />
                )}
              </div>

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-700">
                  答案解析
                </span>
                <textarea
                  rows={5}
                  className={`${INPUT_CLASS} min-h-[120px] resize-y leading-6`}
                  placeholder="说明解题思路、常见误区或得分要点"
                  {...form.register("explanation")}
                />
                {form.formState.errors.explanation?.message ? (
                  <p className="text-xs text-rose-600">
                    {form.formState.errors.explanation.message}
                  </p>
                ) : null}
              </label>
            </div>
          </div>

          {/* 右栏：吸顶归属设置 + 学生作答视角实时预览 + 快捷保存 */}
          <div className="space-y-4 xl:sticky xl:top-20">
            <div className="space-y-3.5 rounded-[6px] border border-slate-200 bg-white p-4">
              <h2 className="text-sm font-semibold text-slate-900">
                3. 课程归属与标签
              </h2>

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-700">
                  课程分类
                  <FieldRequirement />
                </span>
                <select
                  className={INPUT_CLASS}
                  {...form.register("questionCategoryId")}
                >
                  <option value="">请选择所属课程分类…</option>
                  {categories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                    </option>
                  ))}
                </select>
                {form.formState.errors.questionCategoryId?.message ? (
                  <p className="text-xs text-rose-600">
                    {form.formState.errors.questionCategoryId.message}
                  </p>
                ) : null}
                {categories.length === 0 ? (
                  <p className="text-xs text-amber-700">
                    暂无可用课程分类，请联系管理员维护目录。
                  </p>
                ) : null}
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-700">
                  默认课程目标类型
                  <FieldRequirement optional />
                </span>
                <select
                  className={INPUT_CLASS}
                  {...form.register("defaultObjectiveKind", {
                    setValueAs: (value: string) => value || null,
                  })}
                >
                  <option value="">待分类</option>
                  <option value="KNOWLEDGE">1 · 知识</option>
                  <option value="ABILITY">2 · 能力</option>
                  <option value="LITERACY">3 · 素养</option>
                </select>
              </label>

              <div className="space-y-2">
                <span className="block text-xs font-semibold text-slate-700">
                  知识点标签（按回车添加，最多 10 个）
                </span>
                <div className="flex gap-1.5">
                  <input
                    aria-label="自定义知识点名称"
                    className={INPUT_CLASS}
                    placeholder="如：列表切片（Tab 补全）"
                    value={tagDraft}
                    maxLength={30}
                    onChange={(event) => setTagDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if(event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)return;
completePlaceholderExampleOnTab(event,setTagDraft);
if (event.key === "Enter") {
                        event.preventDefault();
                        saveKnowledgeTag();
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="shrink-0 rounded-[4px] border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    onClick={saveKnowledgeTag}
                  >
                    {editingTag === null ? "添加" : "保存"}
                  </button>
                </div>
                {tags.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {tags.map((tag, index) => (
                      <span
                        key={`${tag}-${index}`}
                        className="inline-flex items-center gap-1 rounded-[3px] border border-[#1b56e8]/25 bg-[#eef4ff] px-2 py-0.5 text-xs text-[#1b56e8]"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setTagDraft(tag);
                            setEditingTag(index);
                            setTagError(null);
                          }}
                        >
                          {tag}
                        </button>
                        <button
                          type="button"
                          aria-label={`删除知识点 ${tag}`}
                          onClick={() => {
                            form.setValue(
                              "tags",
                              tags.filter((_, i) => i !== index),
                              { shouldValidate: true, shouldDirty: true },
                            );
                            setEditingTag(null);
                            setTagDraft("");
                          }}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                ) : null}
                {tagError || form.formState.errors.tags?.message ? (
                  <p role="alert" className="text-xs text-rose-600">
                    {tagError ?? form.formState.errors.tags?.message}
                  </p>
                ) : null}
              </div>

              {extraAttributesSlot ? (
                <div className="space-y-3 border-t border-slate-100 pt-3">
                  {extraAttributesSlot}
                </div>
              ) : null}

              <details className="rounded-[4px] border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs text-slate-600">
                <summary className="cursor-pointer font-medium text-slate-700">
                  高级：兼容旧题库分类
                </summary>
                <div className="mt-2 space-y-2">
                  <p className="text-[11px] text-slate-500">
                    仅用于兼容历史题库筛选，日常建题无需勾选。
                  </p>
                  {knowledgePoints.length === 0 ? (
                    <p className="text-slate-400">暂无可用分类。</p>
                  ) : (
                    <div className="max-h-36 space-y-1.5 overflow-y-auto pr-1">
                      {knowledgePoints.map((item) => (
                        <label
                          className="flex items-center gap-2 text-slate-700"
                          key={item.id}
                        >
                          <input
                            type="checkbox"
                            checked={selectedKnowledgePoints.includes(item.id)}
                            onChange={(event) =>
                              toggleKnowledgePoint(
                                item.id,
                                event.target.checked,
                              )
                            }
                            className="accent-[#1b56e8]"
                          />
                          <span>
                            {item.name}{" "}
                            <span className="text-slate-400">{item.code}</span>
                          </span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              </details>
            </div>

            {/* 实时学生作答视角预览 */}
            <div className="space-y-2.5 rounded-[6px] border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                  <Eye className="h-3.5 w-3.5 text-[#1b56e8]" />
                  学生作答视角预览
                </span>
                <span className="rounded-[3px] border border-[#1b56e8]/25 bg-[#eef4ff] px-1.5 py-0.5 text-[11px] font-medium text-[#1b56e8]">
                  {QUESTION_TYPE_LABELS[type]}
                </span>
              </div>
              <div className="space-y-2 rounded-[4px] border border-slate-200 bg-slate-50 p-3 text-xs">
                {title.trim() ? (
                  <div className="font-semibold text-slate-900">{title}</div>
                ) : null}
                <div className="whitespace-pre-wrap text-slate-700">
                  {content.trim() ||
                    "（在左侧输入题干内容后，这里将实时预览学生看到的效果）"}
                </div>
                {(type === QuestionType.SINGLE_CHOICE ||
                  type === QuestionType.MULTIPLE_CHOICE) &&
                answer.kind === "CHOICE" ? (
                  <div className="space-y-1 pt-1">
                    {options.map((opt) => {
                      const isAns = answer.correctOptionLabels.includes(
                        opt.label,
                      );
                      return (
                        <div
                          key={opt.label}
                          className="flex items-center gap-1.5 text-slate-700"
                        >
                          <span className="font-semibold">{opt.label}.</span>
                          <span>{opt.content || "（待填写）"}</span>
                          {isAns ? (
                            <span className="rounded-[3px] border border-emerald-200 bg-emerald-50 px-1 text-[10px] font-medium text-emerald-700">
                              答案
                            </span>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                ) : null}
                {type === QuestionType.TRUE_FALSE &&
                answer.kind === "BOOLEAN" ? (
                  <div className="text-slate-600">
                    标准答案：
                    <strong className="text-emerald-700">
                      {answer.value ? "正确" : "错误"}
                    </strong>
                  </div>
                ) : null}
                {type === QuestionType.FILL_BLANK && answer.kind === "TEXT" ? (
                  <div className="text-slate-600">
                    参考答案：
                    {answer.acceptableAnswers.filter(Boolean).join(" / ") ||
                      "（待填写）"}
                  </div>
                ) : null}
              </div>
            </div>

            {/* 吸顶操作按钮区 */}
            <div className="space-y-2 rounded-[6px] border border-slate-200 bg-slate-50 p-3.5">
              <button
                className="w-full rounded-[4px] bg-[#1b56e8] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#1546c4] disabled:opacity-50"
                disabled={form.formState.isSubmitting}
                type="submit"
                onClick={() => {
                  continueCreateRef.current = false;
                }}
              >
                {form.formState.isSubmitting
                  ? "保存中…"
                  : mode === "create"
                    ? type === QuestionType.PYTHON_PROGRAMMING
                      ? "保存并配置判题 →"
                      : "创建题目"
                    : "保存修改"}
              </button>

              {mode === "create" && type !== QuestionType.PYTHON_PROGRAMMING ? (
                <button
                  className="w-full rounded-[4px] border border-[#1b56e8]/40 bg-white px-4 py-2 text-sm font-medium text-[#1b56e8] transition hover:bg-[#eef4ff] disabled:opacity-50"
                  disabled={form.formState.isSubmitting}
                  type="submit"
                  onClick={() => {
                    continueCreateRef.current = true;
                  }}
                >
                  保存并继续新建
                </button>
              ) : null}

              <button
                className="w-full rounded-[4px] border border-slate-300 bg-white px-4 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-100"
                type="button"
                onClick={handleCancelClick}
              >
                取消
              </button>
            </div>
          </div>
        </div>
      </form>

      <ConfirmDialog
        open={confirmCancelOpen}
        title="放弃未保存的题目内容？"
        busy={false}
        tone="warning"
        confirmLabel="确认放弃"
        onCancel={() => setConfirmCancelOpen(false)}
        onConfirm={() => {
          setConfirmCancelOpen(false);
          if (onCancel) {
            onCancel();
            return;
          }
          router.back();
        }}
      >
        <p className="text-sm text-slate-600">
          当前表单存在尚未保存的修改，离开后这些内容将丢失。确定要离开吗？
        </p>
      </ConfirmDialog>
    </>
  );
}
