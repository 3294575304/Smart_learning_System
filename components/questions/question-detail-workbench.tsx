"use client";

import { QuestionGraphBindingType, QuestionType } from "@prisma/client";
import {
  BookOpen,
  FolderOpen,
  GitBranch,
  Sparkles,
  Tag,
  Target,
  UserRound,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { EditorDialog } from "@/components/assignments/editor-dialog";
import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { ProgrammingConfigPanel } from "@/components/questions/programming-config-panel";
import { QuestionActions } from "@/components/questions/question-actions";
import { QuestionCourseObjectivePanel } from "@/components/questions/question-course-objective-panel";
import { QuestionForm } from "@/components/questions/question-form";
import { QuestionGraphBindingPanel } from "@/components/questions/question-graph-binding-panel";
import { QuestionReviewContent } from "@/components/questions/question-review-content";
import { StatusBadge } from "@/components/ui/status-badge";
import type { listTeacherBindingCourses } from "@/services/question-graph-bindings/service";
import type { listQuestionObjectiveCourses } from "@/services/question-objectives/editing";
import {
  QUESTION_ORIGIN_LABELS,
  QUESTION_TYPE_LABELS,
} from "@/services/questions/constants";
import type {
  KnowledgePointOption,
  QuestionDetail,
} from "@/services/questions/types";

type BindingCourses = Awaited<ReturnType<typeof listTeacherBindingCourses>>;
type ObjectiveCourses = Awaited<
  ReturnType<typeof listQuestionObjectiveCourses>
>;

interface BoundGraphKnowledgePoint {
  id: string;
  courseName: string;
  code: string;
  name: string;
  type: QuestionGraphBindingType;
}

interface QuestionDetailWorkbenchProps {
  question: QuestionDetail;
  categories: Array<{ id: string; name: string }>;
  knowledgePoints: KnowledgePointOption[];
  courses: BindingCourses;
  graphBindings: BoundGraphKnowledgePoint[];
  objectiveCourses: ObjectiveCourses;
  courseObjectiveBadges: string[];
  objectiveKindLabel: string;
  answer?: { label: string; value: string; note?: string };
  correctLabels: string[];
  backHref: string;
  backLabel: string;
  closePreviewTab: boolean;
  initialCourseId?: string;
  initialKeyword?: string;
  initialEditing?: boolean;
}

export function QuestionDetailWorkbench({
  question,
  categories,
  knowledgePoints,
  courses,
  graphBindings,
  objectiveCourses,
  courseObjectiveBadges,
  objectiveKindLabel,
  answer,
  correctLabels,
  backHref,
  backLabel,
  closePreviewTab,
  initialCourseId,
  initialKeyword,
  initialEditing = false,
}: QuestionDetailWorkbenchProps) {
  const router = useRouter();
  const [isEditing, setIsEditing] = useState(
    Boolean(initialEditing && question.canEdit),
  );
  const [objectiveDialogOpen, setObjectiveDialogOpen] = useState(false);
  const [bindingDialogOpen, setBindingDialogOpen] = useState(false);
  const correctSet = new Set(correctLabels);

  return (
    <section className="space-y-5">
      <header className="rounded-xl border border-slate-200/90 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold text-slate-900">
                {question.title}
              </h1>
              <StatusBadge
                tone={
                  question.status === "ACTIVE"
                    ? "success"
                    : question.status === "DRAFT"
                      ? "warning"
                      : "neutral"
                }
              >
                {question.status === "ACTIVE"
                  ? "已启用"
                  : question.status === "DRAFT"
                    ? "草稿"
                    : "已归档"}
              </StatusBadge>
              {isEditing ? (
                <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-xs font-medium text-sky-800">
                  编辑模式
                </span>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5 rounded-md border border-sky-200/80 bg-sky-50/85 px-2.5 py-1 font-medium text-sky-800">
                {QUESTION_TYPE_LABELS[question.type]}
              </span>
              {question.origin !== "MANUAL" ? (
                <span className="inline-flex items-center gap-1.5 rounded-md border border-violet-200 bg-violet-50/80 px-2.5 py-1 font-medium text-violet-800">
                  <Sparkles aria-hidden="true" className="size-3.5" />
                  {QUESTION_ORIGIN_LABELS[question.origin]}
                </span>
              ) : null}
              <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-200/85 bg-slate-50/90 px-2.5 py-1 text-slate-700">
                <FolderOpen
                  aria-hidden="true"
                  className="size-3.5 text-slate-400"
                />
                {question.questionCategoryName ?? "待补课程分类"}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-200/85 bg-slate-50/90 px-2.5 py-1 text-slate-700">
                <UserRound
                  aria-hidden="true"
                  className="size-3.5 text-slate-400"
                />
                创建者：{question.creator.displayName ?? "未设置"}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
            <QuestionActions
              canEdit={question.canEdit}
              isEditing={isEditing}
              onEditToggle={() => setIsEditing((prev) => !prev)}
              questionId={question.id}
            />
            <TeacherBackLink href={backHref} closePreviewTab={closePreviewTab}>
              {backLabel}
            </TeacherBackLink>
          </div>
        </div>
      </header>

      {question.assignmentReferenceCount > 0 ? (
        <div className="rounded-lg border border-amber-200/80 bg-amber-50/80 px-4 py-2.5 text-xs text-amber-900">
          该题已被 <strong>{question.assignmentReferenceCount}</strong>{" "}
          份作业引用。修改本题不会影响历史已发布作业快照，归档后不再进入新作业与推荐。
        </div>
      ) : null}

      {isEditing ? (
        /* 编辑态：全宽对称双栏（复用 QuestionForm 内置双栏，不再重复渲染第三栏侧栏） */
        <div className="space-y-5">
          <QuestionForm
            categories={categories}
            extraAttributesSlot={
              <div className="space-y-3 text-xs">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 font-medium text-slate-700">
                      <Target
                        aria-hidden="true"
                        className="size-3.5 text-slate-500"
                      />
                      课程目标
                    </span>
                    <button
                      type="button"
                      onClick={() => setObjectiveDialogOpen(true)}
                      className="font-medium text-sky-700 hover:underline"
                    >
                      修改目标
                    </button>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {courseObjectiveBadges.length > 0 ? (
                      courseObjectiveBadges.map((badge) => (
                        <span
                          key={badge}
                          className="inline-flex items-center rounded-md border border-[#1b56e8]/25 bg-[#eef4ff] px-2 py-0.5 font-medium text-[#1b56e8]"
                        >
                          {badge}
                        </span>
                      ))
                    ) : (
                      <span className="text-slate-500">
                        通用目标：{objectiveKindLabel}
                      </span>
                    )}
                  </div>
                </div>
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 font-medium text-slate-700">
                      <GitBranch
                        aria-hidden="true"
                        className="size-3.5 text-slate-500"
                      />
                      知识图谱关联
                    </span>
                    <button
                      type="button"
                      onClick={() => setBindingDialogOpen(true)}
                      className="font-medium text-sky-700 hover:underline"
                    >
                      调整关联
                    </button>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {graphBindings.length > 0 ? (
                      graphBindings.map((item) => {
                        const isPrimary =
                          item.type === QuestionGraphBindingType.PRIMARY;
                        return (
                          <span
                            key={item.id}
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-medium ${
                              isPrimary
                                ? "border-sky-300 bg-sky-50 text-sky-900"
                                : "border-slate-200 bg-slate-50 text-slate-700"
                            }`}
                          >
                            <span className="text-[10px] opacity-75">
                              {isPrimary ? "主" : "次"}
                            </span>
                            <span>
                              {item.code} {item.name}
                            </span>
                          </span>
                        );
                      })
                    ) : (
                      <span className="text-slate-400">
                        暂未绑定，点击右侧「调整关联」添加
                      </span>
                    )}
                  </div>
                </div>
              </div>
            }
            knowledgePoints={knowledgePoints}
            mode="edit"
            onCancel={() => setIsEditing(false)}
            question={question}
          />
          {question.type === QuestionType.PYTHON_PROGRAMMING ? (
            <section id="programming-config" className="scroll-mt-24">
              <ProgrammingConfigPanel questionId={question.id} />
            </section>
          ) : null}
        </div>
      ) : (
        /* 预览态：干净的 2/3 主内容 + 1/3 精简教学属性侧栏 */
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(280px,1fr)] lg:items-start">
          <div className="min-w-0 space-y-5">
            <div className="space-y-6 rounded-xl border border-slate-200/90 bg-white p-6 shadow-xs">
              <QuestionReviewContent
                content={question.content}
                options={question.options.map(({ id, label, content }) => ({
                  id: id ?? label,
                  label,
                  content,
                  isCorrect: correctSet.has(label),
                }))}
                explanation={question.explanation}
                answer={answer}
              />
              {question.type === QuestionType.PYTHON_PROGRAMMING ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-100 bg-sky-50/70 px-4 py-3 text-xs text-sky-900">
                  <span>
                    编程题支持自动判题与版本化测试用例配置，点击右上角「编辑本题」可调整参考代码与用例。
                  </span>
                  {question.canEdit ? (
                    <button
                      type="button"
                      onClick={() => setIsEditing(true)}
                      className="font-medium text-sky-700 underline underline-offset-2 hover:text-sky-900"
                    >
                      配置判题用例 →
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>

          <aside className="rounded-xl border border-slate-200/90 bg-white p-5 shadow-xs">
            <h2 className="flex items-center gap-2 border-b border-slate-100 pb-3 text-sm font-semibold text-slate-900">
              <BookOpen aria-hidden="true" className="size-4 text-sky-700" />
              教学属性与关联
            </h2>

            <dl className="mt-4 space-y-4 text-xs">
              <div>
                <dt className="text-slate-500">所属课程分类</dt>
                <dd className="mt-1 font-medium text-slate-800">
                  {question.questionCategoryName ?? "待补课程分类"}
                </dd>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="flex items-center gap-1.5 text-slate-500">
                    <Target aria-hidden="true" className="size-3.5" />
                    课程目标
                  </dt>
                  <button
                    type="button"
                    onClick={() => setObjectiveDialogOpen(true)}
                    className="font-medium text-sky-700 hover:underline"
                  >
                    修改目标
                  </button>
                </div>
                <dd className="mt-1.5 flex flex-wrap gap-1.5">
                  {courseObjectiveBadges.length > 0 ? (
                    courseObjectiveBadges.map((badge) => (
                      <span
                        key={badge}
                        className="inline-flex items-center rounded-md border border-[#1b56e8]/25 bg-[#eef4ff] px-2 py-0.5 font-medium text-[#1b56e8]"
                      >
                        {badge}
                      </span>
                    ))
                  ) : (
                    <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-slate-700">
                      通用目标：{objectiveKindLabel}
                    </span>
                  )}
                </dd>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="flex items-center gap-1.5 text-slate-500">
                    <GitBranch aria-hidden="true" className="size-3.5" />
                    关联知识点
                  </dt>
                  <button
                    type="button"
                    onClick={() => setBindingDialogOpen(true)}
                    className="font-medium text-sky-700 hover:underline"
                  >
                    调整关联
                  </button>
                </div>
                <dd className="mt-1.5 flex flex-wrap gap-1.5">
                  {graphBindings.length > 0 ? (
                    graphBindings.map((item) => {
                      const isPrimary =
                        item.type === QuestionGraphBindingType.PRIMARY;
                      return (
                        <span
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-medium ${
                            isPrimary
                              ? "border-sky-300 bg-sky-50 text-sky-900"
                              : "border-slate-200 bg-slate-50 text-slate-700"
                          }`}
                          key={item.id}
                          title={`${item.courseName} · ${isPrimary ? "主知识点" : "次要知识点"}`}
                        >
                          <span className="text-[10px] opacity-75">
                            {isPrimary ? "主" : "次"}
                          </span>
                          <span>
                            {item.code} {item.name}
                          </span>
                        </span>
                      );
                    })
                  ) : question.knowledgePoints.length > 0 ? (
                    question.knowledgePoints.map((point) => (
                      <span
                        className="inline-flex items-center rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 font-medium text-sky-800"
                        key={point.id}
                      >
                        {point.name}
                      </span>
                    ))
                  ) : (
                    <span className="text-slate-400">
                      暂未绑定，点击右上角「调整关联」添加
                    </span>
                  )}
                </dd>
              </div>

              <div>
                <dt className="flex items-center gap-1.5 text-slate-500">
                  <Tag aria-hidden="true" className="size-3.5" />
                  题目标签
                </dt>
                <dd className="mt-1.5 flex flex-wrap gap-1.5">
                  {question.tags.length > 0 ? (
                    question.tags.map((tag) => (
                      <span
                        className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-slate-600"
                        key={tag}
                      >
                        #{tag}
                      </span>
                    ))
                  ) : (
                    <span className="text-slate-400">无标签</span>
                  )}
                </dd>
              </div>

              <div className="border-t border-slate-100 pt-3 text-slate-500">
                引用统计：已被{" "}
                <strong className="text-slate-800">
                  {question.assignmentReferenceCount}
                </strong>{" "}
                份作业引用
              </div>
            </dl>
          </aside>
        </div>
      )}

      {/* 按需弹窗：课程目标关联 */}
      <EditorDialog
        open={objectiveDialogOpen}
        onClose={() => {
          setObjectiveDialogOpen(false);
          router.refresh();
        }}
        showCloseButton
        title="调整课程目标关联"
      >
        <p className="mb-3 text-xs text-slate-500">
          为这道题配置各课程大纲对应的课程目标，保存后自动生效。
        </p>
        <QuestionCourseObjectivePanel
          questionId={question.id}
          courses={objectiveCourses}
        />
      </EditorDialog>

      {/* 按需弹窗：知识图谱绑定 */}
      <EditorDialog
        open={bindingDialogOpen}
        onClose={() => setBindingDialogOpen(false)}
        panelClassName="max-w-2xl"
        showCloseButton
        title="调整知识图谱关联"
      >
        <p className="mb-3 text-xs text-slate-500">
          为这道题选择所属课程知识图谱中的主/次知识点，保存后左侧与右侧属性栏会自动同步。
        </p>
        <QuestionGraphBindingPanel
          courses={courses}
          initialCourseId={initialCourseId}
          initialKeyword={initialKeyword}
          onChanged={() => router.refresh()}
          onClose={() => setBindingDialogOpen(false)}
          questionId={question.id}
        />
      </EditorDialog>
    </section>
  );
}
