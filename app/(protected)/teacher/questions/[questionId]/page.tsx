import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { StatusBadge } from "@/components/ui/status-badge";
import { Role } from "@prisma/client";
import { FolderOpen, Sparkles, Tag, UserRound } from "lucide-react";
import { notFound } from "next/navigation";

import { QuestionReviewContent } from "@/components/questions/question-review-content";
import { QuestionActions } from "@/components/questions/question-actions";
import { QuestionCourseObjectivePanel } from "@/components/questions/question-course-objective-panel";
import { QuestionGraphBindingPanel } from "@/components/questions/question-graph-binding-panel";
import { assignmentIdSchema } from "@/services/assignments/schemas";
import { classroomIdSchema } from "@/services/classrooms/schemas";
import { listTeacherBindingCourses } from "@/services/question-graph-bindings/service";
import { ResourceNotFoundError } from "@/services/auth/authorization";
import { requirePageRole } from "@/services/auth/page-authorization";
import {
  QUESTION_ORIGIN_LABELS,
  QUESTION_TYPE_LABELS,
} from "@/services/questions/constants";
import { questionIdSchema } from "@/services/questions/schemas";
import { getTeacherQuestion } from "@/services/questions/service";
import { listQuestionObjectiveCourses } from "@/services/question-objectives/editing";

interface QuestionDetailPageProps {
  params: Promise<{ questionId: string }>;
  searchParams: Promise<{
    courseId?: string;
    bindingKeyword?: string | string[];
    from?: string | string[];
    assignmentId?: string | string[];
    classroomId?: string | string[];
    returnQuery?: string | string[];
  }>;
}

export default async function QuestionDetailPage({
  params,
  searchParams,
}: QuestionDetailPageProps) {
  const teacher = await requirePageRole(Role.TEACHER);
  const parsedId = questionIdSchema.safeParse((await params).questionId);
  if (!parsedId.success) notFound();
  let question;
  try {
    question = await getTeacherQuestion(teacher.id, parsedId.data);
  } catch (error: unknown) {
    if (error instanceof ResourceNotFoundError) notFound();
    throw error;
  }
  const correctLabels =
    question.answer.kind === "CHOICE"
      ? new Set(question.answer.correctOptionLabels)
      : new Set<string>();
  const answer =
    question.answer.kind === "BOOLEAN"
      ? { label: "标准答案", value: question.answer.value ? "正确" : "错误" }
      : question.answer.kind === "TEXT"
        ? {
            label: "可接受答案",
            value: question.answer.acceptableAnswers.join("；"),
            note: question.answer.caseSensitive ? "区分大小写" : "不区分大小写",
          }
        : question.answer.kind === "REFERENCE"
          ? { label: "参考答案", value: question.answer.value }
          : undefined;
  const courses = await listTeacherBindingCourses(teacher.id);
  const objectiveCourses = await listQuestionObjectiveCourses(
    teacher.id,
    question.id,
  );
  const {
    courseId: initialCourseId,
    bindingKeyword,
    from,
    assignmentId,
    classroomId,
    returnQuery,
  } = await searchParams;
  const safeReturnQuery =
    typeof returnQuery === "string" &&
    returnQuery.length > 0 &&
    returnQuery.length <= 500 &&
    !returnQuery.includes("://") &&
    !returnQuery.startsWith("/")
      ? `?${returnQuery}`
      : "";
  const editId = assignmentIdSchema.safeParse(assignmentId);
  const classroom = classroomIdSchema.safeParse(classroomId);
  const createPreview = from === "assignment-create";
  const editPreview = from === "assignment-edit" && editId.success;
  // 从「新建考试」的选题区进来：返回时回到同一个表单（内容由答题草稿恢复）
  const examPreview = from === "exam-create";
  const coverageCourse =
    typeof bindingKeyword === "string"
      ? courses.find((course) => course.id === initialCourseId)
      : undefined;
  const backHref = examPreview
    ? "/teacher/exams/new"
    : createPreview
      ? `/teacher/assignments/new${classroom.success ? `?classroomId=${classroom.data}` : ""}#assignment-editor`
      : editPreview
        ? `/teacher/assignments/${editId.data}/edit`
        : coverageCourse
          ? `/teacher/courses/${coverageCourse.id}/content-coverage?open=gaps&limit=all#course-content-coverage`
          : `/teacher/questions${safeReturnQuery}`;
  const backLabel = examPreview
    ? "返回新建考试"
    : createPreview
      ? "返回创建作业"
      : editPreview
        ? "返回编辑作业"
        : coverageCourse
          ? "返回内容覆盖自检"
          : "返回题库";
  const preferredObjectiveCourse =
    objectiveCourses.find((course) => course.courseId === initialCourseId) ??
    objectiveCourses.find((course) => course.objectiveCodes.length > 0) ??
    objectiveCourses[0];
  const courseObjectiveBadges =
    preferredObjectiveCourse?.objectiveCodes.map((code) => {
      const matched = preferredObjectiveCourse.objectives.find(
        (item) => item.code === code,
      );
      return matched ? `${matched.code} · ${matched.title}` : code;
    }) ?? [];
  const objectiveKindLabel =
    question.defaultObjectiveKind === "KNOWLEDGE"
      ? "1 · 知识"
      : question.defaultObjectiveKind === "ABILITY"
        ? "2 · 能力"
        : question.defaultObjectiveKind === "LITERACY"
          ? "3 · 素养"
          : "待分类";

  return (
    <section className="w-full min-w-0 space-y-5">
      <header className="tt-hero-card tt-hero-assignment">
        <div className="p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-1 basis-64">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="min-w-0 text-xl font-semibold tracking-tight [overflow-wrap:anywhere] text-slate-900 sm:text-2xl">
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
                    ? "使用中"
                    : question.status === "DRAFT"
                      ? "草稿 · 待配置"
                      : "已归档"}
                </StatusBadge>
              </div>
              <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1.5 rounded-md border border-sky-200/80 bg-sky-50/85 px-2.5 py-1 font-medium text-sky-800">
                  {QUESTION_TYPE_LABELS[question.type]}
                </span>
                {courseObjectiveBadges.length > 0 ? (
                  <span className="inline-flex items-center gap-1.5 rounded-md border border-[#1b56e8]/25 bg-[#eef4ff] px-2.5 py-1 font-medium text-[#1b56e8]">
                    <Tag aria-hidden="true" className="size-3.5" />
                    课程目标：{courseObjectiveBadges.join(" / ")}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-200/85 bg-slate-50/90 px-2.5 py-1 text-slate-700">
                    <Tag
                      aria-hidden="true"
                      className="size-3.5 text-slate-400"
                    />
                    通用目标：{objectiveKindLabel}
                  </span>
                )}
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
                {question.origin !== "MANUAL" ? (
                  <span className="inline-flex items-center gap-1.5 rounded-md border border-violet-200 bg-violet-50/80 px-2.5 py-1 font-medium text-violet-800">
                    <Sparkles aria-hidden="true" className="size-3.5" />
                    {QUESTION_ORIGIN_LABELS[question.origin]}
                    {question.aiSource
                      ? ` · 提示词版本 ${question.aiSource.promptVersion}`
                      : null}
                  </span>
                ) : null}
              </div>
            </div>
            <div className="ms-auto flex shrink-0 flex-wrap items-center justify-end gap-2">
              <QuestionActions questionId={question.id} />
              <TeacherBackLink
                href={backHref}
                closePreviewTab={createPreview || editPreview}
              >
                {backLabel}
              </TeacherBackLink>
            </div>
          </div>
        </div>
      </header>
      {question.assignmentReferenceCount > 0 ? (
        <div className="rounded-md bg-amber-50 p-3 text-sm text-amber-800">
          该题已被 {question.assignmentReferenceCount}{" "}
          份作业引用。编辑不会改变历史作业快照，归档后题目不再进入新作业和推荐。
        </div>
      ) : null}
      <div className="space-y-6 rounded-xl border bg-white p-6">
        <QuestionReviewContent
          content={question.content}
          options={question.options.map(({ id, label, content }) => ({
            id: id ?? label,
            label,
            content,
            isCorrect: correctLabels.has(label),
          }))}
          explanation={question.explanation}
          answer={answer}
        />
        <div>
          <h2 className="font-semibold">知识点与标签</h2>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {question.knowledgePoints.map((point) => (
              <span
                className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-800"
                key={point.id}
              >
                {point.name}
              </span>
            ))}
            {question.tags.map((tag) => (
              <span
                className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-600"
                key={tag}
              >
                #{tag}
              </span>
            ))}
          </div>
        </div>
      </div>
      <QuestionGraphBindingPanel
        courses={courses}
        initialCourseId={initialCourseId}
        initialKeyword={
          typeof bindingKeyword === "string" ? bindingKeyword : undefined
        }
        questionId={question.id}
      />
      <QuestionCourseObjectivePanel
        questionId={question.id}
        courses={objectiveCourses}
      />
    </section>
  );
}
