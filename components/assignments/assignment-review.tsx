import React from "react";
import { ASSIGNMENT_CATEGORY_LABELS } from "@/services/assignments/category";
import type { AssignmentCategory } from "@prisma/client";
import { QUESTION_TYPE_LABELS } from "@/services/questions/constants";
import type { QuestionType } from "@prisma/client";

interface AssignmentReviewProps {
  title: string;
  category: AssignmentCategory;
  description: string;
  course: string;
  classrooms: string[];
  publishedAt: string;
  dueAt: string;
  allowResubmission: boolean;
  allowAttachments: boolean;
  task?: { prompt: string; referenceAnswer?: string; points: number };
  resources: Array<{ id: string; name: string }>;
  questions: Array<{
    id: string;
    title: string;
    content?: string;
    options?: Array<{ label: string; content: string }>;
    type: QuestionType;
    points: number;
  }>;
  totalPoints: number;
  onEditBasic: () => void;
  onEditQuestions: () => void;
}

export function AssignmentReview(props: AssignmentReviewProps) {
  const formatDate = (value: string) => value.replace("T", " ");
  return (
    <section aria-label="作业发布预览" className="space-y-4">
      <div className="workspace-panel space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">基本信息与发布设置</h2>
          <button
            className="tt-btn-line"
            type="button"
            onClick={props.onEditBasic}
          >
            修改基本信息
          </button>
        </div>
        <h3 className="text-xl font-semibold break-words">{props.title}</h3>
        <dl className="grid gap-4 text-sm sm:grid-cols-2">
          {[
            ["作业类别", ASSIGNMENT_CATEGORY_LABELS[props.category]],
            ["课程", props.course],
            ["发布班级", props.classrooms.join("、")],
            ["作业形式", props.task ? "直接布置任务" : "题库组卷"],
            ["发布时间", formatDate(props.publishedAt)],
            ["截止时间", formatDate(props.dueAt)],
            [
              "重复提交",
              props.allowResubmission ? "允许，独立保留每次记录" : "不允许",
            ],
            ["总分", `${props.totalPoints} 分`],
          ].map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-slate-500">{label}</dt>
              <dd className="mt-1 font-medium break-words">{value}</dd>
            </div>
          ))}
        </dl>
        {props.description && (
          <div className="border-t pt-4">
            <h3 className="text-sm font-medium">作业说明</h3>
            <p className="mt-2 text-sm break-words whitespace-pre-wrap">
              {props.description}
            </p>
          </div>
        )}
      </div>
      <div className="workspace-panel space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">
            {props.task
              ? "任务预览"
              : `题目预览（${props.questions.length} 道）`}
          </h2>
          <button
            className="tt-btn-line"
            type="button"
            onClick={props.onEditQuestions}
          >
            {props.task ? "修改任务" : "修改题目与配分"}
          </button>
        </div>
        {props.task ? (
          <div className="space-y-4 text-sm">
            <p className="break-words whitespace-pre-wrap">
              {props.task.prompt}
            </p>
            <p>
              学生附件：{props.allowAttachments ? "允许上传" : "不允许上传"}
            </p>
            {props.resources.length > 0 && (
              <div>
                <h3 className="font-medium">教师附件</h3>
                <ul className="mt-2 space-y-1">
                  {props.resources.map((file) => (
                    <li key={file.id} className="break-words">
                      {file.name}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {props.task.referenceAnswer && (
              <details className="rounded-lg border p-3">
                <summary>评分参考（仅教师可见）</summary>
                <p className="mt-2 break-words whitespace-pre-wrap">
                  {props.task.referenceAnswer}
                </p>
              </details>
            )}
          </div>
        ) : (
          <ol className="space-y-3">
            {props.questions.map((question, index) => (
              <li
                key={question.id}
                className="rounded-xl border border-slate-200 p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h3 className="min-w-0 font-medium break-words">
                    {index + 1}. {question.title}
                  </h3>
                  <span className="shrink-0 text-sm text-slate-500">
                    {QUESTION_TYPE_LABELS[question.type]} · {question.points} 分
                  </span>
                </div>
                <p className="mt-3 text-sm leading-7 break-words whitespace-pre-wrap">
                  {question.content ||
                    "暂无题干内容，请返回选题页查看题目详情。"}
                </p>
                {question.options && question.options.length > 0 && (
                  <ul className="mt-2 space-y-2 text-sm">
                    {question.options.map((option) => (
                      <li
                        key={option.label}
                        className="break-words whitespace-pre-wrap"
                      >
                        {option.label}. {option.content}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
