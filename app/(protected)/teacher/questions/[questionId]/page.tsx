import { Role } from "@prisma/client";
import { notFound } from "next/navigation";

import { QuestionDetailWorkbench } from "@/components/questions/question-detail-workbench";
import { prisma } from "@/lib/prisma";
import { resolveTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import { assignmentIdSchema } from "@/services/assignments/schemas";
import { ResourceNotFoundError } from "@/services/auth/authorization";
import { requirePageRole } from "@/services/auth/page-authorization";
import { classroomIdSchema } from "@/services/classrooms/schemas";
import { listTeacherBindingCourses } from "@/services/question-graph-bindings/service";
import { listQuestionObjectiveCourses } from "@/services/question-objectives/editing";
import { questionIdSchema } from "@/services/questions/schemas";
import {
  getTeacherQuestion,
  listKnowledgePointOptions,
  listTeacherQuestionCategoryOptions,
} from "@/services/questions/service";

interface QuestionDetailPageProps {
  params: Promise<{ questionId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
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

  const [
    courses,
    objectiveCourses,
    knowledgePoints,
    categories,
    rawGraphBindings,
  ] = await Promise.all([
    listTeacherBindingCourses(teacher.id),
    listQuestionObjectiveCourses(teacher.id, question.id),
    listKnowledgePointOptions(),
    listTeacherQuestionCategoryOptions(teacher.id),
    prisma.questionKnowledgeGraphBinding.findMany({
      where: {
        questionId: question.id,
        course: { teacherId: teacher.id },
      },
      orderBy: [{ bindingType: "asc" }, { createdAt: "asc" }],
      select: {
        id: true,
        bindingType: true,
        course: { select: { name: true } },
        sourceNode: { select: { code: true, name: true } },
      },
    }),
  ]);
  const graphBindings = rawGraphBindings.map((item) => ({
    id: item.id,
    courseName: item.course.name,
    code: item.sourceNode.code,
    name: item.sourceNode.name,
    type: item.bindingType,
  }));

  const correctLabels =
    question.answer.kind === "CHOICE"
      ? question.answer.correctOptionLabels
      : [];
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

  const rawSearch = await searchParams;
  const returnOrigin = resolveTeacherReturnOrigin(rawSearch);
  const initialCourseId =
    typeof rawSearch.courseId === "string" ? rawSearch.courseId : undefined;
  const { bindingKeyword, from, assignmentId, classroomId, returnQuery, mode } =
    rawSearch;

  const safeReturnQuery =
    typeof returnQuery === "string" &&
    returnQuery.length > 0 &&
    returnQuery.length <= 4096 &&
    !returnQuery.includes("://") &&
    !returnQuery.startsWith("/")
      ? `?${returnQuery}`
      : "";
  const editId = assignmentIdSchema.safeParse(assignmentId);
  const classroom = classroomIdSchema.safeParse(classroomId);
  const createPreview = from === "assignment-create";
  const editPreview = from === "assignment-edit" && editId.success;
  const examPreview = from === "exam-create";
  const coverageCourse =
    typeof bindingKeyword === "string"
      ? courses.find((course) => course.id === initialCourseId)
      : undefined;
  const backHref = examPreview
    ? "/teacher/exams/new/questions"
    : createPreview
      ? `/teacher/assignments/new${classroom.success ? `?classroomId=${classroom.data}` : ""}#assignment-editor`
      : editPreview
        ? `/teacher/assignments/${editId.data}/edit`
        : coverageCourse
          ? `/teacher/courses/${coverageCourse.id}/content-coverage?open=gaps&limit=all#course-content-coverage`
          : (returnOrigin?.href ?? `/teacher/questions${safeReturnQuery}`);
  const backLabel = examPreview
    ? "返回新建考试"
    : createPreview
      ? "返回创建作业"
      : editPreview
        ? "返回编辑作业"
        : coverageCourse
          ? "返回内容覆盖检查"
          : (returnOrigin?.label ?? "返回题库");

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
    <QuestionDetailWorkbench
      answer={answer}
      backHref={backHref}
      backLabel={backLabel}
      categories={categories}
      closePreviewTab={createPreview || editPreview}
      correctLabels={correctLabels}
      courseObjectiveBadges={courseObjectiveBadges}
      courses={courses}
      graphBindings={graphBindings}
      initialCourseId={initialCourseId}
      initialEditing={mode === "edit"}
      initialKeyword={
        typeof bindingKeyword === "string" ? bindingKeyword : undefined
      }
      knowledgePoints={knowledgePoints}
      objectiveCourses={objectiveCourses}
      objectiveKindLabel={objectiveKindLabel}
      question={question}
    />
  );
}
