import { Role } from "@prisma/client";
import { PageHeader } from "@/components/dashboard/page-header";
import { ExamCreateShell } from "@/components/exams/exam-create-shell";
import { ExamCreationBackLink } from "@/components/exams/exam-creation-navigation";
import { requirePageRole } from "@/services/auth/page-authorization";
import { getTeacherAssignmentEditorOptions } from "@/services/assignments/service";
import { ExamForm } from "@/components/exams/exam-form";
import { listPaperDrafts } from "@/services/exams/paper-drafts";
import { listExamCourseObjectives } from "@/services/exams/service";

export default async function NewExamLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const teacher = await requirePageRole(Role.TEACHER);
  const [options, courseObjectives, drafts] = await Promise.all([
    getTeacherAssignmentEditorOptions(teacher.id),
    listExamCourseObjectives(teacher.id),
    listPaperDrafts(teacher.id),
  ]);
  return (
    <section className="w-full min-w-0 space-y-5">
      <PageHeader
        actions={<ExamCreationBackLink />}
        description="支持在线组卷或上传试卷文档，完成安排与核对后发布考试。"
        title="新建考试"
      />
      {children}
      <ExamCreateShell courses={options.publicationCourses} drafts={drafts}>
        <ExamForm
          teacherId={teacher.id}
          courses={options.publicationCourses}
          classrooms={options.classrooms}
          conceptGroups={options.courses}
          assemblyChapters={options.assemblyChapters}
          courseObjectives={courseObjectives}
        />
      </ExamCreateShell>
    </section>
  );
}
