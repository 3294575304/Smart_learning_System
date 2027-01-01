import { Role } from "@prisma/client";
import { requirePageRole } from "@/services/auth/page-authorization";
import { UsageDashboard } from "@/components/super-admin/usage/dashboard";
import { listUsageSchools } from "@/services/super-admin/usage-schools";
import { beijingDay } from "@/services/super-admin/usage-range";

export default async function UsagePage() {
  const actor = await requirePageRole(Role.SUPER_ADMIN, {
    loginPath: "/admin-login",
  });
  const schools = await listUsageSchools(actor.id);
  return <UsageDashboard schools={schools} today={beijingDay(new Date())} />;
}
