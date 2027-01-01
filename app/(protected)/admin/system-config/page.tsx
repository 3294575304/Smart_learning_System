import { Role } from "@prisma/client";

import { SystemConfigEditor } from "@/components/admin/system-config/system-config-editor";
import { PageHeader } from "@/components/dashboard/page-header";
import { AdminBackLink } from "@/components/dashboard/admin-back-link";
import { requirePageRole } from "@/services/auth/page-authorization";
import { getAdminSchoolBinding } from "@/services/schools/service";
import { getAdminSystemConfig } from "@/services/system-config/service";

export default async function SystemConfigPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string }>;
}) {
  const admin = await requirePageRole(Role.ADMIN);
  const { from } = await searchParams;
  const [config, school] = await Promise.all([
    getAdminSystemConfig(),
    getAdminSchoolBinding(admin.id),
  ]);
  return (
    <section className="space-y-6">
      <PageHeader
        actions={
          from === "grants" && (
            <AdminBackLink
              href="/admin/governance/grants"
              label="返回角色与分级授权"
            />
          )
        }
        description="管理会真实影响注册、维护状态、作业默认行为和 AI 学情分析的受控参数。密钥仍由环境变量管理。"
        title="系统配置"
      />
      <SystemConfigEditor initialSchool={school} initialView={config} />
    </section>
  );
}
