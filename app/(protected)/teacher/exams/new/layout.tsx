import { Role } from "@prisma/client";
import Link from "next/link";
import { Upload } from "lucide-react";
import { PageHeader } from "@/components/dashboard/page-header";
import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { requirePageRole } from "@/services/auth/page-authorization";
import { getTeacherAssignmentEditorOptions } from "@/services/assignments/service";
import { ExamForm } from "@/components/exams/exam-form";
import { listExamCourseObjectives } from "@/services/exams/service";

export default async function NewExamLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const teacher = await requirePageRole(Role.TEACHER);
  const [options, courseObjectives] = await Promise.all([
    getTeacherAssignmentEditorOptions(teacher.id),
    listExamCourseObjectives(teacher.id),
  ]);
  return (
    <section className="w-full min-w-0 space-y-5">
      <PageHeader
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/teacher/exams/import" className="tt-btn-line">
              <Upload aria-hidden="true" className="size-4" />
              上传试卷
            </Link>
            <TeacherBackLink href="/teacher/exams">
              返回考试管理
            </TeacherBackLink>
          </div>
        }
        description="选择课程与教学班、配置考试时间窗并完成组卷发布。"
        title="新建考试"
      />
      {children}
      <ExamForm
        courses={options.publicationCourses}
        classrooms={options.classrooms}
        conceptGroups={options.courses}
        assemblyChapters={options.assemblyChapters}
        courseObjectives={courseObjectives}
      />
    </section>
  );
}
