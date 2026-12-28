import { gradingPolicyLabel } from "./paper-review-setting";
import React from "react";
import { ASSIGNMENT_CATEGORY_LABELS } from "@/services/assignments/category";
import type { AssignmentCategory } from "@prisma/client";
import { QUESTION_TYPE_LABELS } from "@/services/questions/constants";
import type { QuestionType } from "@prisma/client";

const SECTION_CN_NUMERALS = ["一", "二", "三", "四", "五", "六", "七", "八"];

interface AssignmentReviewProps {
  title: string;
  category: AssignmentCategory;
  description: string;
  course: string;
  classrooms: string[];
  publishedAt: string;
  dueAt: string;
  allowResubmission: boolean;
  allowPaperReview?: boolean;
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
  const publishPolicyLabel = gradingPolicyLabel(props.allowPaperReview);

  // 表单已按教师选择排好题序。仅将相邻同类题归组，避免预览与学生原卷题号不一致。
  const groupedSections: Array<{
    type: QuestionType;
    items: AssignmentReviewProps["questions"];
    pointsSum: number;
  }> = [];
  for (const question of props.questions) {
    const previous = groupedSections.at(-1);
    if (previous?.type === question.type) {
      previous.items.push(question);
      previous.pointsSum =
        Math.round((previous.pointsSum + question.points) * 100) / 100;
    } else {
      groupedSections.push({
        type: question.type,
        items: [question],
        pointsSum: question.points,
      });
    }
  }

  let runningIndex = 0;

  return (
    <section aria-label="作业发布预览" className="space-y-4">
      {/* 上方紧凑三列作业安排核对卡 */}
      <div className="workspace-panel space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-sky-50 text-[11px] font-semibold text-sky-700 ring-1 ring-sky-200">
              3
            </span>
            <div>
              <h2 className="font-semibold text-slate-950">作业安排核对</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                请确认基本信息、发布时间与查卷规则。
              </p>
            </div>
          </div>
          <button
            className="tt-btn-line"
            type="button"
            onClick={props.onEditBasic}
          >
            修改作业安排
          </button>
        </div>

        <dl className="grid gap-x-6 gap-y-3 border-t border-slate-100 pt-3 text-sm sm:grid-cols-2 xl:grid-cols-3">
          {[
            ["作业名称", props.title || "未填写"],
            ["作业类别", ASSIGNMENT_CATEGORY_LABELS[props.category]],
            ["所属课程", props.course],
            ["发布班级", props.classrooms.join("、") || "未选择"],
            [
              "时间窗口",
              `${formatDate(props.publishedAt)} 至 ${formatDate(props.dueAt)}`,
            ],
            ["作业形式", props.task ? "直接布置任务" : "题库组卷"],
            [
              "重复提交",
              props.allowResubmission ? "允许（独立保留每次记录）" : "不允许",
            ],
            ["成绩发布", publishPolicyLabel],
            ["满分分值", `${props.totalPoints} 分`],
          ].map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-xs text-slate-500">{label}</dt>
              <dd className="mt-0.5 font-medium break-words text-slate-900">
                {value}
              </dd>
            </div>
          ))}
        </dl>

        {props.description ? (
          <div className="border-t border-slate-100 pt-3">
            <h3 className="text-xs font-medium text-slate-500">作业说明</h3>
            <p className="mt-1 text-sm break-words whitespace-pre-wrap text-slate-700">
              {props.description}
            </p>
          </div>
        ) : null}
      </div>

      {/* 下方按题型分大题的整卷预览（与创建考试 Step 3 对齐） */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div
          className="border-b border-slate-100 px-5 py-4"
          style={{
            background: "linear-gradient(135deg, #f8fbff 0%, #ffffff 70%)",
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="truncate text-base font-bold text-slate-950">
                {props.title || "未命名作业"}
              </h2>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 tabular-nums">
                {props.task ? (
                  <span>直接布置任务 · 满分 {props.totalPoints} 分</span>
                ) : (
                  <>
                    <span>共 {props.questions.length} 题</span>
                    <span>满分 {props.totalPoints} 分</span>
                    {groupedSections.map((sec) => (
                      <span
                        key={sec.items[0].id}
                        className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-700"
                      >
                        {QUESTION_TYPE_LABELS[sec.type]} {sec.items.length} 题（
                        {sec.pointsSum} 分）
                      </span>
                    ))}
                  </>
                )}
              </div>
            </div>
            <button
              className="tt-btn-line shrink-0"
              type="button"
              onClick={props.onEditQuestions}
            >
              {props.task ? "修改任务内容" : "修改题目与配分"}
            </button>
          </div>
        </div>

        {props.task ? (
          <div className="space-y-4 p-5 text-sm">
            <p className="leading-7 break-words whitespace-pre-wrap text-slate-800">
              {props.task.prompt}
            </p>
            <p className="text-xs text-slate-500">
              学生附件：{props.allowAttachments ? "允许上传" : "不允许上传"}
            </p>
            {props.resources.length > 0 ? (
              <div>
                <h3 className="text-xs font-semibold text-slate-600">
                  教师附件
                </h3>
                <ul className="mt-1.5 space-y-1 text-sm text-slate-700">
                  {props.resources.map((file) => (
                    <li key={file.id} className="break-words">
                      {file.name}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {props.task.referenceAnswer ? (
              <details className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                <summary className="cursor-pointer text-xs font-medium text-slate-700">
                  评分参考（
                  {props.allowPaperReview ? "交卷后学生可见" : "仅教师可见"}）
                </summary>
                <p className="mt-2 text-sm break-words whitespace-pre-wrap text-slate-700">
                  {props.task.referenceAnswer}
                </p>
              </details>
            ) : null}
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {groupedSections.map((section, sectionIdx) => (
              <div key={section.items[0].id} className="p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900">
                    {SECTION_CN_NUMERALS[sectionIdx] ?? sectionIdx + 1}、
                    {QUESTION_TYPE_LABELS[section.type]}
                  </h3>
                  <span className="text-xs text-slate-500 tabular-nums">
                    共 {section.items.length} 题，合计 {section.pointsSum} 分
                  </span>
                </div>
                <ol className="space-y-4">
                  {section.items.map((question) => {
                    runningIndex += 1;
                    return (
                      <li
                        key={question.id}
                        className="rounded-lg border border-slate-100 bg-slate-50/40 px-4 py-3"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <p className="min-w-0 text-sm font-medium break-words text-slate-900">
                            <span className="mr-1.5 font-semibold text-sky-700 tabular-nums">
                              {runningIndex}.
                            </span>
                            {question.title}
                          </p>
                          <span className="shrink-0 rounded-md bg-white px-2 py-0.5 text-xs font-semibold text-slate-600 tabular-nums ring-1 ring-slate-200">
                            {question.points} 分
                          </span>
                        </div>
                        {question.content &&
                        question.content.trim() !== question.title.trim() ? (
                          <p className="mt-2 text-sm leading-6 break-words whitespace-pre-wrap text-slate-700">
                            {question.content}
                          </p>
                        ) : null}
                        {question.options && question.options.length > 0 ? (
                          <ul className="mt-2.5 grid gap-1.5 text-sm text-slate-700 sm:grid-cols-2">
                            {question.options.map((option) => (
                              <li
                                key={option.label}
                                className="break-words whitespace-pre-wrap"
                              >
                                <span className="font-semibold text-slate-800">
                                  {option.label}.
                                </span>{" "}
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
        )}
      </div>
    </section>
  );
}
