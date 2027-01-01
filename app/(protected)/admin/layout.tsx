import { Role } from "@prisma/client";
import type { ReactNode } from "react";

import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { RouteTransition } from "@/components/dashboard/route-transition";
import { readSchoolGovernanceOverview } from "@/services/accreditation/school-overview";
import { requirePageRole } from "@/services/auth/page-authorization";
import { getPublicSystemConfig } from "@/services/system-config/service";

export default async function AdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  const user = await requirePageRole(Role.ADMIN);
  const [config, complianceBadge] = await Promise.all([
    getPublicSystemConfig(),
    readSchoolGovernanceOverview(user, { activeOnly: true })
      .then((overview) => overview.totals.blockingAnomalyCount)
      .catch(() => 0),
  ]);
  const navBadges: Record<string, number> =
    complianceBadge > 0
      ? { "/admin/governance/compliance": complianceBadge }
      : {};

  return (
    <DashboardShell
      navBadges={navBadges}
      platformAnnouncement={config.platformAnnouncement}
      platformName={config.platformName}
      title="管理员工作台"
      user={user}
    >
      <RouteTransition>{children}</RouteTransition>
    </DashboardShell>
  );
}
