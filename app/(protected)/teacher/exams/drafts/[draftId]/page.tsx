import { Role } from "@prisma/client";
import { notFound } from "next/navigation";

import { PageHeader } from "@/components/dashboard/page-header";
import { PaperDraftEditor } from "@/components/exams/paper-draft-editor";
import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { getTeacherAssignmentEditorOptions } from "@/services/assignments/service";
import { requirePageRole } from "@/services/auth/page-authorization";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { getPaperDraft } from "@/services/exams/paper-drafts";

export default async function ExamDraftPage({
  params,
}: {
  params: Promise<{ draftId: string }>;
}) {
  const teacher = await requirePageRole(Role.TEACHER);
  const { draftId } = await params;
  try {
    const [draft, options] = await Promise.all([
      getPaperDraft(teacher.id, draftId),
      getTeacherAssignmentEditorOptions(teacher.id),
    ]);
    return (
      <section className="w-full min-w-0 space-y-5">
        <PageHeader
          actions={
            <TeacherBackLink href="/teacher/exams">
              返回考试管理
            </TeacherBackLink>
          }
          description="逐题核对解析结果、分值与目标教学班，确认无误后发布考试。"
          title="审核试卷草稿"
        />
        <PaperDraftEditor
          initial={draft}
          classrooms={options.classrooms}
          courseName={
            options.publicationCourses.find(({ id }) => id === draft.courseId)
              ?.name ?? "原试卷课程"
          }
        />
      </section>
    );
  } catch (error) {
    if (error instanceof ResourceNotFoundError) notFound();
    throw error;
  }
}
