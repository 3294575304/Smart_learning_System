import { Role } from "@prisma/client";
import Link from "next/link";
import { PageHeader } from "@/components/dashboard/page-header";
import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { PaperDraftList } from "@/components/exams/paper-draft-list";
import { requirePageRole } from "@/services/auth/page-authorization";
import { listPaperDrafts } from "@/services/exams/paper-drafts";

export default async function ExamDraftsPage() {
  const teacher = await requirePageRole(Role.TEACHER);
  const drafts = await listPaperDrafts(teacher.id, {}, "CATALOG");
  return (
    <section className="w-full min-w-0 space-y-5">
      <PageHeader
        title="试卷草稿箱"
        description="按最近更新时间排列。打开未发布的试卷，查看解析进度或继续审核。"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <TeacherBackLink href="/teacher/exams">
              返回考试管理
            </TeacherBackLink>
            <Link className="tt-btn-cta" href="/teacher/exams/import">
              上传试卷
            </Link>
          </div>
        }
      />
      <PaperDraftList drafts={drafts} />
    </section>
  );
}
