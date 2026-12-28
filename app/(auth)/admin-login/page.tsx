import { Role } from "@prisma/client";
import { redirect } from "next/navigation";

import { SpaceAuthLayout } from "@/components/auth/space-auth-layout";
import { isAccreditationManagementOnly } from "@/services/accreditation/access";
import { getPublicSystemConfig } from "@/services/system-config/service";

import { AdminLoginForm } from "@/components/auth/admin-login-form";
import { roleHomePath } from "@/services/auth/authorization";
import { getCurrentUser } from "@/services/auth/session";

export default async function AdminLoginPage() {
  const user = await getCurrentUser();
  if (user) {
    if (user.mustChangePassword) {
      redirect("/change-initial-password");
    }
    if (
      user.role === Role.TEACHER &&
      (await isAccreditationManagementOnly(user))
    ) {
      redirect("/teacher/accreditation/home");
    }
    redirect(roleHomePath(user.role));
  }

  const config = await getPublicSystemConfig();

  return (
    <SpaceAuthLayout
      platformName={config.platformName}
      title="管理员登录"
      description="校级、院级、专业管理员与超级管理员统一从此入口登录。"
      entryLabel="四级管理员统一入口"
      announcement={config.platformAnnouncement}
    >
      <AdminLoginForm />
    </SpaceAuthLayout>
  );
}
