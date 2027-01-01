import { Role } from "@prisma/client";
import { requirePageRole } from "@/services/auth/page-authorization";
import { SupervisionBoard } from "@/components/accreditation/supervision-board";
import { PageHeader } from "@/components/dashboard/page-header";
import { AdminBackLink } from "@/components/dashboard/admin-back-link";
import {
  complianceHref,
  type ListSearch,
} from "@/components/admin/list-navigation";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<ListSearch>;
}) {
  await requirePageRole(Role.ADMIN);
  const params = await searchParams;
  return (
    <div className="space-y-5">
      <PageHeader
        actions={
          params.from === "compliance" && (
            <AdminBackLink
              href={complianceHref(params)}
              label="返回评价合规检查"
            />
          )
        }
        title="整改与持续改进"
        description="跟进学院分派、专业反馈和院级验收，核对整改结果后关闭督办。"
      />
      <SupervisionBoard role="school" />
    </div>
  );
}
