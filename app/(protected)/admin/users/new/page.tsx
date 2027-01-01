import { Role } from "@prisma/client";

import { CreateUserForm } from "@/components/admin/create-user-form";
import { PageHeader } from "@/components/dashboard/page-header";
import { AdminBackLink } from "@/components/dashboard/admin-back-link";
import {
  listSuffix,
  type ListSearch,
} from "@/components/admin/list-navigation";
import { requirePageRole } from "@/services/auth/page-authorization";

export default async function NewAdminUserPage({
  searchParams,
}: {
  searchParams: Promise<ListSearch>;
}) {
  await requirePageRole(Role.ADMIN);
  const returnHref = "/admin/users" + listSuffix(await searchParams);
  return (
    <section className="space-y-6">
      <PageHeader
        actions={<AdminBackLink href={returnHref} label="返回全校师生名录" />}
        description="用学号或工号为师生建号，账号可立即用学号/工号和初始密码登录；邮箱由本人后续绑定。"
        title="创建用户"
      />
      <CreateUserForm returnHref={returnHref} />
    </section>
  );
}
