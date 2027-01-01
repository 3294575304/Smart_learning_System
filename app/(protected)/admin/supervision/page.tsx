import { Role } from "@prisma/client";
import { requirePageRole } from "@/services/auth/page-authorization";
import { SupervisionBoard } from "@/components/accreditation/supervision-board";
import { PageHeader } from "@/components/dashboard/page-header";

export default async function Page() {
  await requirePageRole(Role.ADMIN);
  return (
    <div className="space-y-5">
      <PageHeader
        title="整改与持续改进"
        description="跟进学院分派、专业反馈和院级验收，核对整改结果后关闭督办。"
      />
      <SupervisionBoard role="school" />
    </div>
  );
}
