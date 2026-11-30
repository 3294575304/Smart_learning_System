import { Role } from "@prisma/client";

import { CreateUserForm } from "@/components/admin/create-user-form";
import { PageHeader } from "@/components/dashboard/page-header";
import { requirePageRole } from "@/services/auth/page-authorization";

export default async function NewAdminUserPage() {
  await requirePageRole(Role.ADMIN);
  return (
    <section className="space-y-6">
      <PageHeader
        description="用学号或工号为师生建号，账号可立即用学号/工号和初始密码登录；邮箱由本人后续绑定。"
        title="创建用户"
      />
      <CreateUserForm />
    </section>
  );
}
