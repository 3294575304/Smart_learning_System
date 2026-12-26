"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight, Trash2 } from "lucide-react";

import { QuestionAnswerEditor } from "@/components/questions/shared/question-answer-editor";
import { programmingConfigRevisionInputSchema } from "@/services/programming-questions/schemas";
import type {
  QuestionImportDraft,
  QuestionImportObjectiveCourse,
} from "@/services/question-import/types";
import {
  emptyImportAnswer,
  importObjectiveSelection,
  importObjectiveText,
  IMPORT_TYPE_LABELS,
  IMPORT_TYPE_OPTIONS,
} from "@/components/questions/import/import-helpers";
import { maxGenerationObjectives } from "@/services/ai-question-generation/selection";
import {
  conflictingObjectiveCodes,
  matchImportObjectivePoint,
} from "@/services/question-objectives/mapping-scope";

interface ImportQuestionRowProps {
  question: QuestionImportDraft;
  indexNumber: number;
  issues: string[];
  expanded: boolean;
  onToggleExpand: () => void;
  onUpdate: (updater: (q: QuestionImportDraft) => QuestionImportDraft) => void;
  onRemove: () => void;
  isAdmin: boolean;
  objectiveCourse?: QuestionImportObjectiveCourse;
  skipDuplicates: boolean;
}

const INPUT_CLASS =
  "w-full rounded-[4px] border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 outline-none transition focus:border-[#1b56e8] focus:ring-2 focus:ring-[#1b56e8]/15";

export function ImportQuestionRow({
  question,
  indexNumber,
  issues,
  expanded,
  onToggleExpand,
  onUpdate,
  onRemove,
  isAdmin,
  objectiveCourse,
  skipDuplicates,
}: ImportQuestionRowProps) {
  const [tagInput, setTagInput] = useState<{
    raw: string;
    tags: string[];
  } | null>(null);
  const editorAnswer =
    question.answer ??
    (question.type === "TRUE_FALSE" ? null : emptyImportAnswer(question.type));
  const hasIssues = issues.length > 0;
  const objectiveLabels = objectiveCourse?.objectives ?? [];
  const selection = importObjectiveSelection(question, objectiveCourse);
  const selectedCodes = selection.objectiveCodes;
  const evidence =
    expanded && objectiveCourse
      ? matchImportObjectivePoint(
          importObjectiveText(question),
          objectiveCourse.objectivePoints ?? [],
        )
      : undefined;
  const conflicts = conflictingObjectiveCodes(
    selectedCodes,
    evidence?.objectiveCodes ?? [],
  );

  const toggleObjectiveCode = (code: string) => {
    onUpdate((current) => {
      const existing = importObjectiveSelection(
        current,
        objectiveCourse,
      ).objectiveCodes;
      if (existing.includes(code)) {
        return {
          ...current,
          acceptedObjectiveSuggestion: undefined,
          objectiveCodes: existing.filter((item) => item !== code),
        };
      }
      if (existing.length >= maxGenerationObjectives) return current;
      return {
        ...current,
        acceptedObjectiveSuggestion: undefined,
        objectiveCodes: [...existing, code],
      };
    });
  };

  return (
    <div
      className={`rounded-[4px] border transition ${
        hasIssues
          ? "border-rose-200 bg-rose-50/20"
          : question.duplicate && skipDuplicates
            ? "border-amber-200/80 bg-amber-50/20"
            : "border-slate-200 bg-white"
      }`}
    >
      {/* 紧凑 44px 摘要行：海量题目不卡顿 */}
      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <button
          type="button"
          onClick={onToggleExpand}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          {expanded ? (
            <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
          ) : (
            <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
          )}
          <span className="inline-flex shrink-0 rounded-[3px] border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600">
            #{String(indexNumber).padStart(2, "0")}
          </span>
          <span className="inline-flex shrink-0 rounded-[3px] border border-[#1b56e8]/25 bg-[#eef4ff] px-1.5 py-0.5 text-[11px] font-medium text-[#1b56e8]">
            {IMPORT_TYPE_LABELS[question.type]}
          </span>
          <span className="truncate text-sm font-medium text-slate-900">
            {question.title.trim() ||
              question.content.trim() ||
              "（未命名题目）"}
          </span>
        </button>

        <div className="flex shrink-0 items-center gap-2">
          {hasIssues ? (
            <span className="inline-flex rounded-[3px] border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[11px] font-medium text-rose-700">
              需补充 ({issues.length})
            </span>
          ) : question.duplicate ? (
            <span className="inline-flex rounded-[3px] border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-700">
              {skipDuplicates ? "重复·将跳过" : "疑似重复"}
            </span>
          ) : (
            <span className="inline-flex rounded-[3px] border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700">
              可导入
            </span>
          )}
          <button
            type="button"
            title="移除此题"
            onClick={onRemove}
            className="inline-flex items-center gap-1 rounded-[4px] border border-slate-200 bg-white px-2 py-1 text-xs text-slate-600 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
          >
            <Trash2 className="h-3.5 w-3.5" />
            移除
          </button>
        </div>
      </div>

      {/* 按需挂载完整编辑器 */}
      {expanded ? (
        <div className="space-y-3 border-t border-slate-100 bg-white px-3.5 py-3">
          {hasIssues ? (
            <div className="rounded-[4px] border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              需处理：{issues.join("；")}
            </div>
          ) : null}

          <div className="grid gap-3 md:grid-cols-3">
            <div className="md:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-600">
                题目标题 *
              </label>
              <input
                type="text"
                aria-label="题目标题"
                value={question.title}
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  onUpdate((current) => ({ ...current, title: value }));
                }}
                className={INPUT_CLASS}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                题型
              </label>
              <select
                aria-label="题型"
                value={question.type}
                onChange={(event) => {
                  const nextType = event.target
                    .value as QuestionImportDraft["type"];
                  onUpdate((current) => ({
                    ...current,
                    type: nextType,
                    options:
                      nextType === "SINGLE_CHOICE" ||
                      nextType === "MULTIPLE_CHOICE"
                        ? current.options.length >= 2
                          ? current.options
                          : ["A", "B", "C", "D"].map((label, i) => ({
                              label,
                              content: "",
                              sortOrder: i + 1,
                            }))
                        : [],
                    answer:
                      (nextType === "SINGLE_CHOICE" ||
                        nextType === "MULTIPLE_CHOICE") &&
                      current.answer?.kind === "CHOICE"
                        ? current.answer
                        : nextType === "TRUE_FALSE"
                          ? null
                          : emptyImportAnswer(nextType),
                    programmingConfig: undefined,
                    programmingConfigText: undefined,
                    issues: current.issues.filter(
                      (i) => !i.startsWith("判题配置无效"),
                    ),
                  }));
                }}
                className={INPUT_CLASS}
              >
                {IMPORT_TYPE_OPTIONS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">
              题干内容 *
            </label>
            <textarea
              rows={Math.min(
                12,
                Math.max(3, question.content.split("\n").length),
              )}
              aria-label="题干内容"
              value={question.content}
              onChange={(event) => {
                const value = event.currentTarget.value;
                onUpdate((current) => ({ ...current, content: value }));
              }}
              className={INPUT_CLASS}
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">
              标准答案与选项 *
            </label>
            {editorAnswer ? (
              <QuestionAnswerEditor
                type={question.type}
                options={question.options}
                answer={editorAnswer}
                compact
                onChange={(nextDraft) =>
                  onUpdate((current) => ({
                    ...current,
                    options: nextDraft.options,
                    answer: nextDraft.answer,
                  }))
                }
              />
            ) : (
              <div className="flex gap-2">
                {[true, false].map((value) => (
                  <button
                    type="button"
                    key={String(value)}
                    className="rounded border border-slate-300 bg-white px-3 py-2 text-sm hover:bg-sky-50"
                    onClick={() =>
                      onUpdate((current) => ({
                        ...current,
                        answer: { kind: "BOOLEAN", value },
                      }))
                    }
                  >
                    {value ? "正确" : "错误"}
                  </button>
                ))}
              </div>
            )}
          </div>

          {question.type === "PYTHON_PROGRAMMING" ? (
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                编程题判题配置（JSON）
              </label>
              <textarea
                rows={4}
                aria-label="编程题判题配置"
                value={
                  question.programmingConfigText ??
                  (question.programmingConfig
                    ? JSON.stringify(question.programmingConfig, null, 2)
                    : "")
                }
                placeholder='{"language":"PYTHON","timeLimitMs":2000,"memoryLimitMb":128,"testCases":[...]}'
                onChange={(event) => {
                  const raw = event.currentTarget.value;
                  let config: QuestionImportDraft["programmingConfig"];
                  let error = "";
                  if (raw.trim()) {
                    try {
                      const parsed =
                        programmingConfigRevisionInputSchema.safeParse(
                          JSON.parse(raw),
                        );
                      if (parsed.success) config = parsed.data;
                      else
                        error = parsed.error.issues[0]?.message ?? "格式错误";
                    } catch {
                      error = "JSON 语法错误";
                    }
                  }
                  onUpdate((current) => ({
                    ...current,
                    answer: error ? null : { kind: "PROGRAMMING" },
                    programmingConfigText: raw,
                    programmingConfig: config,
                    issues: [
                      ...current.issues.filter(
                        (i) => !i.startsWith("判题配置无效"),
                      ),
                      ...(error ? ["判题配置无效：" + error] : []),
                    ],
                  }));
                }}
                className={`${INPUT_CLASS} font-mono text-xs`}
              />
            </div>
          ) : null}

          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                答案解析
              </label>
              <textarea
                rows={2}
                aria-label="答案解析"
                value={question.explanation}
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  onUpdate((current) => ({ ...current, explanation: value }));
                }}
                className={INPUT_CLASS}
              />
            </div>

            <div className="space-y-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  知识点标签（逗号分隔，最多 10 个）
                </label>
                <input
                  type="text"
                  aria-label="知识点标签"
                  value={
                    tagInput?.tags === question.tags
                      ? tagInput.raw
                      : question.tags.join(", ")
                  }
                  onBlur={() => setTagInput(null)}
                  onChange={(event) => {
                    const raw = event.currentTarget.value;
                    const tags = raw
                      .split(/[,，]+/u)
                      .map((item) => item.trim())
                      .filter(Boolean);
                    setTagInput({ raw, tags });
                    onUpdate((current) => ({ ...current, tags }));
                  }}
                  className={INPUT_CLASS}
                />
              </div>

              {!isAdmin && objectiveLabels.length > 0 ? (
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    课程目标（可多选）
                  </label>
                  <div className="mb-2 space-y-1 text-xs text-slate-600">
                    {selection.objectiveConceptId && evidence ? (
                      <p>
                        已采用「{evidence.code} · {evidence.name}」的目标绑定。
                      </p>
                    ) : conflicts.length && evidence ? (
                      <p className="text-amber-800">
                        {conflicts.join("、")} 与「{evidence.code} ·{" "}
                        {evidence.name}」的已确认绑定不一致，请核对。
                      </p>
                    ) : !selectedCodes.length &&
                      evidence?.objectiveCodes.length ? (
                      <p>
                        匹配「{evidence.code} · {evidence.name}」，建议{" "}
                        {evidence.objectiveCodes.join("、")}。
                      </p>
                    ) : !selectedCodes.length ? (
                      <p>暂无明确的知识点目标绑定，可手动选择课程目标。</p>
                    ) : null}
                    {selection.objectiveConceptId ? (
                      <button
                        type="button"
                        className="text-sky-700 underline"
                        onClick={() =>
                          onUpdate((current) => ({
                            ...current,
                            acceptedObjectiveSuggestion: undefined,
                          }))
                        }
                      >
                        撤销采用
                      </button>
                    ) : !selectedCodes.length &&
                      evidence?.objectiveCodes.length &&
                      evidence.objectiveCodes.length <=
                        maxGenerationObjectives &&
                      objectiveCourse?.graphVersionId ? (
                      <button
                        type="button"
                        className="text-sky-700 underline"
                        onClick={() => {
                          const graphVersionId = objectiveCourse.graphVersionId;
                          if (!graphVersionId) return;
                          onUpdate((current) => ({
                            ...current,
                            acceptedObjectiveSuggestion: {
                              courseId: objectiveCourse.id,
                              syllabusStructureId:
                                objectiveCourse.syllabusStructureId,
                              graphVersionId,
                              conceptId: evidence.conceptId,
                              text: importObjectiveText(current),
                              objectiveCodes: [...evidence.objectiveCodes],
                            },
                          }));
                        }}
                      >
                        采用建议并绑定知识点
                      </button>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {selectedCodes
                      .filter(
                        (code) =>
                          !objectiveLabels.some((obj) => obj.code === code),
                      )
                      .map((code) => (
                        <button
                          type="button"
                          key={code}
                          className="rounded border border-amber-300 px-2 py-0.5 text-xs text-amber-900"
                          onClick={() => toggleObjectiveCode(code)}
                        >
                          移除无效编码 {code}
                        </button>
                      ))}
                    {objectiveLabels.map((obj) => {
                      const active = selectedCodes.includes(obj.code);
                      return (
                        <button
                          key={obj.code}
                          type="button"
                          aria-pressed={active}
                          onClick={() => toggleObjectiveCode(obj.code)}
                          className={`rounded-[3px] border px-2 py-0.5 text-xs transition ${
                            active
                              ? "border-[#1b56e8] bg-[#eef4ff] font-medium text-[#1b56e8]"
                              : "border-slate-300 bg-white text-slate-600 hover:bg-slate-50"
                          }`}
                        >
                          {obj.code}
                          {obj.title ? ` · ${obj.title.slice(0, 12)}` : ""}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
