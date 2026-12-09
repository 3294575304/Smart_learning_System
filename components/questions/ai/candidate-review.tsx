"use client";

import { QuestionType } from "@prisma/client";
import Link from "next/link";
import { useState } from "react";

import { AIObjectivePicker } from "@/components/questions/ai-objective-picker";
import { requestQuestionApi } from "@/components/questions/request-api";
import { QuestionAnswerEditor } from "@/components/questions/shared/question-answer-editor";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FieldRequirement } from "@/components/ui/field-requirement";
import { presentAiCandidateStatus } from "@/services/ai-question-generation/presenters";
import type { AICandidateQuestion } from "@/services/ai-question-generation/schemas";
import { generationObjectiveCodes } from "@/services/ai-question-generation/selection";
import type { ProgrammingConfigRevisionInput } from "@/services/programming-questions/schemas";
import { QUESTION_TYPE_LABELS } from "@/services/questions/constants";
import type { QuestionUpsertData } from "@/services/questions/schemas";

export interface Candidate {
  id: string;
  ordinal: number;
  status: string;
  revision: number;
  questionJson: AICandidateQuestion;
  primaryConceptId: string | null;
  programmingConfig: ProgrammingConfigRevisionInput | null;
  sourceRefs: Array<{ id: string; locator: string; text: string }>;
  qualityFlags: string[];
  reviewHistory: Array<{
    revision: number;
    questionJson: AICandidateQuestion;
    replacedAt: string;
  }>;
  confirmedQuestionId: string | null;
}

function readableAnswer(question: QuestionUpsertData): string {
  const answer = question.answer;
  switch (answer.kind) {
    case "CHOICE":
      return answer.correctOptionLabels
        .map((label) => {
          const option = question.options.find((item) => item.label === label);
          return option ? `${label}. ${option.content}` : label;
        })
        .join("；");
    case "BOOLEAN":
      return answer.value ? "正确" : "错误";
    case "TEXT":
      return answer.acceptableAnswers.join("；");
    case "REFERENCE":
      return answer.value;
    case "PROGRAMMING":
      return "参考代码与测试用例见下方教师审核区";
  }
}

const TONE_CLASS = {
  neutral: "border-slate-200 bg-slate-100 text-slate-600",
  info: "border-[#1b56e8]/25 bg-[#eef4ff] text-[#1b56e8]",
  success: "border-emerald-200 bg-emerald-50 text-emerald-700",
  warning: "border-amber-200 bg-amber-50 text-amber-700",
  danger: "border-rose-200 bg-rose-50 text-rose-700",
} as const;

const INPUT_CLASS =
  "mt-1 w-full rounded-[4px] border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 outline-none transition focus:border-[#1b56e8] focus:ring-2 focus:ring-[#1b56e8]/15";

function formatSourceLocator(locator: string): string {
  const cleaned = locator
    .replace(
      /chapters\.CH-(\d+)\.knowledgePoints\.KP-([\d-]+)/gi,
      "· 第 $1 章 · 知识点 $2",
    )
    .replace(/chapters\.CH-(\d+)/gi, "· 第 $1 章")
    .replace(/knowledgePoints\.KP-([\d-]+)/gi, "· 知识点 $1")
    .replace(/objectives\.OBJ-([\d-]+)/gi, "· 课程目标 $1")
    .replace(/sections\.(\S+)/gi, "· 小节 $1")
    .replace(/\s*·\s*·\s*/g, " · ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || "课程教学资料";
}

export function CandidateReview({
  candidate,
  batchId,
  graphNodes,
  objectives,
  hasSyllabus,
  onChange,
  onError,
  selectedConceptId,
  onConceptChange,
  onEditingChange,
  onConfirmed,
}: {
  candidate: Candidate;
  batchId: string;
  graphNodes: Array<{
    id: string;
    conceptId: string;
    code: string;
    name: string;
    objectiveCodes?: string[];
  }>;
  objectives: Array<{ code: string; title: string }>;
  hasSyllabus: boolean;
  onChange: () => void;
  onError: (message: string) => void;
  selectedConceptId: string;
  onConceptChange: (value: string) => void;
  onEditingChange: (editing: boolean) => void;
  onConfirmed?: (id: string, title: string, type: QuestionType) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState("");
  const [objectiveError, setObjectiveError] = useState("");
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);
  const [question, setQuestion] = useState(candidate.questionJson);
  const [configText, setConfigText] = useState(
    candidate.programmingConfig
      ? JSON.stringify(candidate.programmingConfig, null, 2)
      : "",
  );

  const mappedCodes = graphNodes.find(
    (node) => node.conceptId === selectedConceptId,
  )?.objectiveCodes;
  const mappedOptions = objectives.filter(({ code }) =>
    mappedCodes?.includes(code),
  );
  const editingObjectives = mappedOptions.length ? mappedOptions : objectives;
  const statusMeta = presentAiCandidateStatus(candidate.status);

  async function action(
    path: string,
    body: Record<string, unknown>,
    method: "POST" | "PATCH" = "POST",
  ) {
    setBusy(true);
    setLocalError("");
    onError("");
    const result = await requestQuestionApi<{ questionId?: string }>(
      `/api/teacher/ai-question-batches/${batchId}/candidates/${candidate.id}${path}`,
      {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
    );
    setBusy(false);
    if (!result.success) {
      setLocalError(result.error);
      onError(result.error);
      return false;
    }
    if (path === "/confirm" && result.data.questionId) {
      onConfirmed?.(
        result.data.questionId,
        candidate.questionJson.title,
        candidate.questionJson.type,
      );
    }
    onChange();
    return true;
  }

  async function save() {
    const codes = generationObjectiveCodes(question);
    if (!codes.length) {
      setObjectiveError("请至少选择 1 个课程目标");
      return;
    }
    setObjectiveError("");
    let programmingConfig = candidate.programmingConfig;
    if (question.type === QuestionType.PYTHON_PROGRAMMING) {
      try {
        programmingConfig = JSON.parse(
          configText,
        ) as ProgrammingConfigRevisionInput;
      } catch {
        const msg = "编程判题配置 JSON 格式无效";
        setLocalError(msg);
        onError(msg);
        return;
      }
    }
    if (
      await action(
        "",
        {
          expectedRevision: candidate.revision,
          question: {
            ...question,
            objectiveCodes: codes,
            objectiveCode: null,
          },
          programmingConfig,
          sourceIds: candidate.sourceRefs.map(({ id }) => id),
          primaryConceptId: selectedConceptId || null,
        },
        "PATCH",
      )
    ) {
      setEditing(false);
      onEditingChange(false);
    }
  }

  return (
    <article className="rounded-[6px] border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="rounded-[3px] border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-700">
          第 {candidate.ordinal} 题
        </span>
        <span className="rounded-[3px] border border-[#1b56e8]/25 bg-[#eef4ff] px-1.5 py-0.5 font-medium text-[#1b56e8]">
          {QUESTION_TYPE_LABELS[candidate.questionJson.type]}
        </span>
        <span
          className={`rounded-[3px] border px-1.5 py-0.5 font-medium ${TONE_CLASS[statusMeta.tone]}`}
        >
          {statusMeta.label}
        </span>
        <span className="text-slate-500">
          课程目标：
          {generationObjectiveCodes(candidate.questionJson)
            .map((code) => {
              const matched = objectives.find((item) => item.code === code);
              return matched ? `${matched.code} · ${matched.title}` : code;
            })
            .join(" / ") || "待分类"}
        </span>
      </div>

      {candidate.status === "CONFIRMED" ? (
        <Link
          className="mt-2 inline-block text-sm font-semibold text-[#1b56e8] underline underline-offset-2"
          href={`/teacher/questions/${candidate.confirmedQuestionId}`}
        >
          查看已入库题目：{candidate.questionJson.title}
        </Link>
      ) : (
        <h3 className="mt-2 text-sm font-semibold text-slate-900">
          {candidate.questionJson.title}
        </h3>
      )}

      {editing ? (
        <div className="mt-3 space-y-3 border-t border-slate-100 pt-3 text-sm">
          <AIObjectivePicker
            options={editingObjectives}
            hasSyllabus={hasSyllabus}
            required
            value={generationObjectiveCodes(question)}
            onChange={(codes) => {
              setQuestion({
                ...question,
                objectiveCodes: codes,
                objectiveCode: null,
              });
              setObjectiveError("");
            }}
          />
          {objectiveError ? (
            <p role="alert" className="text-xs text-rose-600">
              {objectiveError}
            </p>
          ) : null}

          <label className="block">
            <span className="text-xs font-medium text-slate-600">
              标题
              <FieldRequirement />
            </span>
            <input
              className={INPUT_CLASS}
              value={question.title}
              onChange={(event) =>
                setQuestion({ ...question, title: event.target.value })
              }
            />
          </label>

          <label className="block">
            <span className="text-xs font-medium text-slate-600">
              题干
              <FieldRequirement />
            </span>
            <textarea
              rows={3}
              className={INPUT_CLASS}
              value={question.content}
              onChange={(event) =>
                setQuestion({ ...question, content: event.target.value })
              }
            />
          </label>

          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-slate-600">
              选项与标准答案
              <FieldRequirement />
            </span>
            <QuestionAnswerEditor
              type={question.type}
              options={question.options}
              answer={question.answer}
              compact
              onChange={(nextDraft) =>
                setQuestion({
                  ...question,
                  options: nextDraft.options,
                  answer: nextDraft.answer,
                })
              }
            />
          </div>

          <label className="block">
            <span className="text-xs font-medium text-slate-600">
              解析
              <FieldRequirement />
            </span>
            <textarea
              rows={2}
              className={INPUT_CLASS}
              value={question.explanation}
              onChange={(event) =>
                setQuestion({ ...question, explanation: event.target.value })
              }
            />
          </label>

          <label className="block">
            <span className="text-xs font-medium text-slate-600">
              标签（逗号分隔）
            </span>
            <input
              className={INPUT_CLASS}
              value={question.tags.join(", ")}
              onChange={(event) =>
                setQuestion({
                  ...question,
                  tags: event.target.value
                    .split(/[,，]+/u)
                    .map((value) => value.trim())
                    .filter(Boolean),
                })
              }
            />
          </label>

          {question.type === QuestionType.PYTHON_PROGRAMMING ? (
            <label className="block">
              <span className="text-xs font-medium text-slate-600">
                判题配置 JSON（含参考代码、公开样例与隐藏用例）
                <FieldRequirement />
              </span>
              <textarea
                rows={8}
                className={`${INPUT_CLASS} font-mono text-xs`}
                value={configText}
                onChange={(event) => setConfigText(event.target.value)}
              />
            </label>
          ) : null}

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              disabled={busy}
              className="rounded-[4px] bg-[#1b56e8] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#1546c4] disabled:opacity-50"
              onClick={() => void save()}
            >
              {busy ? "保存中…" : "保存修改"}
            </button>
            <button
              type="button"
              className="rounded-[4px] border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              onClick={() => {
                setEditing(false);
                setLocalError("");
                onEditingChange(false);
              }}
            >
              取消
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-2.5 grid gap-4 lg:grid-cols-[minmax(0,1.55fr)_minmax(240px,1fr)]">
          <div className="space-y-2 text-sm text-slate-700">
            <p className="whitespace-pre-wrap">
              {candidate.questionJson.content}
            </p>
            {candidate.questionJson.options.length ? (
              <ol className="space-y-1 rounded-[4px] border border-slate-100 bg-slate-50/80 px-3 py-2 text-xs">
                {candidate.questionJson.options.map((option) => (
                  <li key={option.label}>
                    <strong className="mr-1">{option.label}.</strong>
                    {option.content}
                  </li>
                ))}
              </ol>
            ) : null}
            <p className="text-xs">
              <strong className="text-slate-900">答案：</strong>
              {readableAnswer(candidate.questionJson)}
            </p>
            <p className="text-xs text-slate-600">
              <strong className="text-slate-800">解析：</strong>
              {candidate.questionJson.explanation}
            </p>
            {candidate.programmingConfig ? (
              <details className="rounded-[4px] border border-slate-200 bg-slate-50 p-2 text-xs">
                <summary className="cursor-pointer font-medium text-slate-700">
                  参考代码与测试用例（
                  {candidate.programmingConfig.testCases.length} 组用例 · 限时{" "}
                  {candidate.programmingConfig.limits.wallTimeMs}ms）
                </summary>
                <pre className="mt-2 overflow-x-auto text-[11px] whitespace-pre-wrap">
                  {JSON.stringify(candidate.programmingConfig, null, 2)}
                </pre>
              </details>
            ) : null}
          </div>

          <div className="space-y-2.5 lg:border-l lg:border-slate-100 lg:pl-4">
            <details className="rounded-[4px] border border-slate-200 bg-slate-50 p-2.5 text-xs">
              <summary className="cursor-pointer font-medium text-slate-700">
                出题参考与核验说明（{candidate.sourceRefs.length} 处参考）
              </summary>
              <div className="mt-2 space-y-2 text-slate-600">
                {candidate.sourceRefs.length > 0 ? (
                  <ul className="space-y-1.5">
                    {candidate.sourceRefs.map((item) => {
                      const trimmed = item.text.trim();
                      const looksLikeJson =
                        (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
                        (trimmed.startsWith("[") && trimmed.endsWith("]")) ||
                        trimmed.includes('"objectives":') ||
                        trimmed.includes('"chapters":');
                      const readableText = looksLikeJson
                        ? "已参考本课程正式教学大纲中的章节安排与课程目标要求"
                        : trimmed.length > 140
                          ? `${trimmed.slice(0, 140)}…`
                          : trimmed;
                      return (
                        <li
                          key={item.id}
                          className="rounded border border-slate-200/80 bg-white px-2.5 py-1.5"
                        >
                          <div className="font-medium text-slate-800">
                            参考来源：{formatSourceLocator(item.locator)}
                          </div>
                          <p className="mt-0.5 leading-5 text-slate-600">
                            {readableText}
                          </p>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="text-slate-500">
                    本题依据当前课程知识点与教学要求生成。
                  </p>
                )}
                {candidate.qualityFlags.length > 0 ? (
                  <div className="space-y-1 rounded border border-amber-200 bg-amber-50/70 px-2.5 py-1.5 text-amber-800">
                    <div className="font-medium">核验提醒：</div>
                    {candidate.qualityFlags.map((flag) => {
                      const friendlyFlags: Record<string, string> = {
                        PROGRAMMING_VERIFIED:
                          "参考代码与测试用例已通过沙箱运行验证",
                        UNVERIFIED_REFERENCE:
                          "建议老师复核一下参考答案与解析细节",
                        SIMILAR_TO_EXISTING:
                          "与题库已有题目略微相似，入库前可酌情微调题干",
                        OBJECTIVE_INFERRED:
                          "课程目标由 AI 根据知识点自动推断，可按需调整",
                      };
                      return (
                        <p key={flag}>• {friendlyFlags[flag] ?? flag}</p>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-emerald-700">
                    ✓ AI 已完成题干与答案核验，暂未发现明显问题，老师确认后即可入库。
                  </p>
                )}
              </div>
            </details>

            {candidate.reviewHistory.length ? (
              <details className="rounded-[4px] border border-slate-200 p-2.5 text-xs">
                <summary className="cursor-pointer font-medium text-slate-700">
                  已保存的审核修订（{candidate.reviewHistory.length}）
                </summary>
                <ol className="mt-2 space-y-1.5">
                  {candidate.reviewHistory.map((item) => (
                    <li
                      key={item.revision}
                      className="rounded-[4px] bg-slate-50 p-2"
                    >
                      <details>
                        <summary className="cursor-pointer">
                          修订 {item.revision} · {item.questionJson.title} ·{" "}
                          {new Date(item.replacedAt).toLocaleString("zh-CN")}
                        </summary>
                        <p className="mt-1.5 whitespace-pre-wrap">
                          {item.questionJson.content}
                        </p>
                      </details>
                    </li>
                  ))}
                </ol>
              </details>
            ) : null}

            {candidate.status === "REVIEW" ? (
              <div className="space-y-2 pt-1">
                <label className="block text-xs font-medium text-slate-600">
                  主知识点（AI 默认识别，可调整）
                  <select
                    className={INPUT_CLASS}
                    value={selectedConceptId}
                    onChange={(event) => onConceptChange(event.target.value)}
                  >
                    <option value="">不绑定</option>
                    {graphNodes.map((node) => (
                      <option key={node.id} value={node.conceptId}>
                        {node.code} · {node.name}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    className="rounded-[4px] border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    onClick={() => {
                      setEditing(true);
                      onEditingChange(true);
                    }}
                  >
                    修改
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    className="rounded-[4px] bg-[#1b56e8] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1546c4] disabled:opacity-50"
                    onClick={() =>
                      void action("/confirm", {
                        expectedRevision: candidate.revision,
                        primaryConceptId: selectedConceptId || null,
                      })
                    }
                  >
                    确认入库
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    className="rounded-[4px] border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                    onClick={() => setConfirmDiscardOpen(true)}
                  >
                    丢弃
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}

      {localError ? (
        <p
          role="alert"
          className="mt-3 rounded-[4px] border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
        >
          {localError}
        </p>
      ) : null}

      <ConfirmDialog
        open={confirmDiscardOpen}
        title="确认丢弃这道候选题？"
        busy={busy}
        tone="danger"
        confirmLabel="确认丢弃"
        onCancel={() => setConfirmDiscardOpen(false)}
        onConfirm={() => {
          setConfirmDiscardOpen(false);
          void action("/discard", { expectedRevision: candidate.revision });
        }}
      >
        <p className="text-sm text-slate-600">
          丢弃后该候选题将标记为「已丢弃」且不会写入题库。
        </p>
      </ConfirmDialog>
    </article>
  );
}
