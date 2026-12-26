"use client";

import { useId, useState } from "react";
import { QuestionType } from "@prisma/client";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";

import {
  moveChoiceOption,
  parseAcceptableAnswersText,
  removeChoiceOption,
  type QuestionAnswerDraft,
} from "@/services/questions/form-draft";
import type { QuestionAnswer } from "@/services/questions/types";

export interface QuestionAnswerOptionItem {
  label: string;
  content: string;
  sortOrder: number;
}

interface QuestionAnswerEditorProps {
  type: QuestionType;
  options: QuestionAnswerOptionItem[];
  answer: QuestionAnswer;
  onChange: (next: QuestionAnswerDraft) => void;
  disabled?: boolean;
  compact?: boolean;
}

const INPUT_CLASS =
  "w-full rounded-[4px] border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 outline-none transition focus:border-[#1b56e8] focus:ring-2 focus:ring-[#1b56e8]/15 disabled:bg-slate-50 disabled:text-slate-400";

export function QuestionAnswerEditor({
  type,
  options,
  answer,
  onChange,
  disabled = false,
  compact = false,
}: QuestionAnswerEditorProps) {
  const groupId = useId();
  const [typedAnswers, setTypedAnswers] = useState<{
    raw: string;
    values: string[];
  } | null>(null);
  if (
    (type === QuestionType.SINGLE_CHOICE ||
      type === QuestionType.MULTIPLE_CHOICE) &&
    answer.kind === "CHOICE"
  ) {
    const isMultiple = type === QuestionType.MULTIPLE_CHOICE;
    const correctSet = new Set(answer.correctOptionLabels);

    const toggleCorrect = (label: string) => {
      if (isMultiple) {
        const next = new Set(correctSet);
        if (next.has(label)) next.delete(label);
        else next.add(label);
        onChange({
          options,
          answer: { kind: "CHOICE", correctOptionLabels: Array.from(next) },
        });
      } else {
        onChange({
          options,
          answer: { kind: "CHOICE", correctOptionLabels: [label] },
        });
      }
    };

    const addOption = () => {
      if (options.length >= 20) return;
      const nextLabel = String.fromCharCode(65 + options.length);
      onChange({
        options: [
          ...options,
          { label: nextLabel, content: "", sortOrder: options.length + 1 },
        ],
        answer,
      });
    };

    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-slate-600">
            {isMultiple
              ? "勾选全部正确选项（至少选 1 项，支持上下调整顺序）"
              : "勾选唯一正确选项（支持上下调整顺序）"}
            <span className="block text-slate-500">支持 2–20 个选项</span>
          </span>
          <button
            type="button"
            disabled={disabled || options.length >= 20}
            onClick={addOption}
            className="inline-flex items-center gap-1 rounded-[4px] border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            添加选项
          </button>
        </div>

        <div className="space-y-1.5">
          {options.map((option, index) => {
            const checked = correctSet.has(option.label);
            return (
              <div
                key={`${option.label}-${index}`}
                className={`flex items-center gap-2 rounded-[4px] border px-2 py-1.5 transition ${
                  checked
                    ? "border-[#1b56e8]/45 bg-[#eef4ff]/60"
                    : "border-slate-200 bg-white"
                }`}
              >
                <label className="inline-flex shrink-0 cursor-pointer items-center gap-1.5">
                  <input
                    type={isMultiple ? "checkbox" : "radio"}
                    name={isMultiple ? undefined : `choice-ans-${groupId}`}
                    checked={checked}
                    disabled={disabled}
                    onChange={() => toggleCorrect(option.label)}
                    className="h-3.5 w-3.5 accent-[#1b56e8]"
                  />
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-[3px] border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700">
                    {option.label}
                  </span>
                </label>

                <input
                  type="text"
                  value={option.content}
                  disabled={disabled}
                  placeholder={`输入选项 ${option.label} 内容`}
                  onChange={(event) => {
                    const nextOptions = options.map((item, i) =>
                      i === index
                        ? { ...item, content: event.target.value }
                        : item,
                    );
                    onChange({ options: nextOptions, answer });
                  }}
                  className={INPUT_CLASS}
                />

                <div className="flex shrink-0 items-center gap-0.5">
                  <button
                    type="button"
                    title="上移选项"
                    disabled={disabled || index === 0}
                    onClick={() =>
                      onChange(
                        moveChoiceOption({ options, answer }, index, index - 1),
                      )
                    }
                    className="rounded-[3px] p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    title="下移选项"
                    disabled={disabled || index === options.length - 1}
                    onClick={() =>
                      onChange(
                        moveChoiceOption({ options, answer }, index, index + 1),
                      )
                    }
                    className="rounded-[3px] p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    title="删除选项"
                    disabled={disabled || options.length <= 2}
                    onClick={() =>
                      onChange(removeChoiceOption({ options, answer }, index))
                    }
                    className="rounded-[3px] p-1 text-slate-500 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  if (type === QuestionType.TRUE_FALSE && answer.kind === "BOOLEAN") {
    return (
      <div className="flex items-center gap-3">
        {[
          { label: "正确", value: true },
          { label: "错误", value: false },
        ].map((item) => {
          const active = answer.value === item.value;
          return (
            <button
              key={item.label}
              type="button"
              disabled={disabled}
              onClick={() =>
                onChange({
                  options: [],
                  answer: { kind: "BOOLEAN", value: item.value },
                })
              }
              className={`rounded-[4px] border px-4 py-1.5 text-sm font-medium transition ${
                active
                  ? "border-[#1b56e8] bg-[#eef4ff] text-[#1b56e8]"
                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>
    );
  }

  if (type === QuestionType.FILL_BLANK && answer.kind === "TEXT") {
    return (
      <div className="space-y-2">
        <textarea
          rows={compact ? 2 : 3}
          disabled={disabled}
          aria-label="可接受答案"
          value={
            typedAnswers?.values === answer.acceptableAnswers
              ? typedAnswers.raw
              : answer.acceptableAnswers.join("\n")
          }
          onBlur={() => setTypedAnswers(null)}
          onChange={(event) => {
            const raw = event.currentTarget.value;
            const values = parseAcceptableAnswersText(raw);
            setTypedAnswers({ raw, values });
            onChange({
              options: [],
              answer: {
                kind: "TEXT",
                acceptableAnswers: values,
                caseSensitive: answer.caseSensitive,
              },
            });
          }}
          placeholder="每行填写一个可接受答案，也兼容使用分号（; 或 ；）分隔"
          className={INPUT_CLASS}
        />
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>支持换行或分号分隔多个等价答案</span>
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700">
            <input
              type="checkbox"
              disabled={disabled}
              checked={answer.caseSensitive}
              onChange={(event) =>
                onChange({
                  options: [],
                  answer: {
                    kind: "TEXT",
                    acceptableAnswers: answer.acceptableAnswers,
                    caseSensitive: event.target.checked,
                  },
                })
              }
              className="h-3.5 w-3.5 accent-[#1b56e8]"
            />
            区分大小写
          </label>
        </div>
      </div>
    );
  }

  if (type === QuestionType.SHORT_ANSWER && answer.kind === "REFERENCE") {
    return (
      <textarea
        rows={compact ? 3 : 4}
        disabled={disabled}
        value={answer.value}
        onChange={(event) =>
          onChange({
            options: [],
            answer: { kind: "REFERENCE", value: event.target.value },
          })
        }
        placeholder="填写参考答案或得分要点"
        className={INPUT_CLASS}
      />
    );
  }

  return (
    <div className="rounded-[4px] border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
      编程题通过下方判题配置与测试用例自动评分。
    </div>
  );
}
