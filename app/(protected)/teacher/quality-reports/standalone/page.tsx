import { Role } from "@prisma/client";
import { PageContainer } from "@/components/ui/workspace";
import { PageHeader } from "@/components/dashboard/page-header";
import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { requirePageRole } from "@/services/auth/page-authorization";
import { StandaloneQualityReportWorkspace } from "@/components/quality-reports/standalone-workspace";

export default async function StandaloneQualityReportPage() {
  const teacher = await requirePageRole(Role.TEACHER);
  return (
    <PageContainer density="compact">
      <PageHeader
        actions={<TeacherBackLink href="/teacher">返回工作台</TeacherBackLink>}
        title="AI 快捷生成教学质量报告"
        description="上传成绩表与可选教学大纲，核对核心信息与目标配比，在最后一步预览确认后一键生成待审核稿。"
      />
      <StandaloneQualityReportWorkspace
        teacherName={teacher.displayName ?? ""}
      />
    </PageContainer>
  );
}
