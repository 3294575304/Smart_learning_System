import { Role } from "@prisma/client";
import { PaperUpload } from "@/components/exams/paper-upload";
import { PageHeader } from "@/components/dashboard/page-header";
import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { requirePageRole } from "@/services/auth/page-authorization";
import { getTeacherAssignmentEditorOptions } from "@/services/assignments/service";
import { listPaperDrafts } from "@/services/exams/paper-drafts";

export default async function ExamPaperImportPage() {
  const teacher = await requirePageRole(Role.TEACHER);
  const [options, drafts] = await Promise.all([
    getTeacherAssignmentEditorOptions(teacher.id),
    listPaperDrafts(teacher.id),
  ]);
  return (
    <section className="w-full min-w-0 space-y-5">
      <PageHeader
        actions={
          <TeacherBackLink href="/teacher/exams">返回考试管理</TeacherBackLink>
        }
        description="上传试卷文档生成待审核草稿，核对题目与分值后一键发布考试。"
        title="上传试卷"
      />
      <PaperUpload courses={options.publicationCourses} drafts={drafts} />
    </section>
  );
}
