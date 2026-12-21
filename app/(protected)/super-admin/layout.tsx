import { Role } from "@prisma/client";
import type { ReactNode } from "react";

import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { RouteTransition } from "@/components/dashboard/route-transition";
import { requirePageRole } from "@/services/auth/page-authorization";
import { getPublicSystemConfig } from "@/services/system-config/service";

export default async function SuperAdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  const user = await requirePageRole(Role.SUPER_ADMIN, {
    loginPath: "/admin-login",
  });
  const config = await getPublicSystemConfig();

  return (
    <DashboardShell
      platformAnnouncement={config.platformAnnouncement}
      platformName={config.platformName}
      title="超级管理员工作台"
      user={user}
    >
      <RouteTransition>{children}</RouteTransition>
    </DashboardShell>
  );
}
