import { Role } from "@prisma/client";
import { requirePageRole } from "@/services/auth/page-authorization";
import { UsageDashboard } from "@/components/super-admin/usage/dashboard";
import { listUsageSchools } from "@/services/super-admin/usage-schools";
import { beijingDay } from "@/services/super-admin/usage-range";

export default async function UsagePage({
  searchParams,
}: {
  searchParams: Promise<{
    schoolId?: string;
    tab?: string;
    region?: string;
    from?: string;
  }>;
}) {
  const actor = await requirePageRole(Role.SUPER_ADMIN, {
    loginPath: "/admin-login",
  });
  const schools = await listUsageSchools(actor.id);
  const { schoolId, tab, region, from } = await searchParams;
  const origin =
    typeof region === "string" && /^(?:\d{6}|unlocated)$/.test(region)
      ? region
      : undefined;
  const selected = schools.find((s) => s.id === schoolId)?.id;
  return (
    <UsageDashboard
      key={JSON.stringify([schoolId, tab, origin])}
      initialSchool={selected}
      missingSchool={schoolId !== undefined && !selected}
      region={origin}
      from={from === "showcase" || from === "workbench" ? from : undefined}
      initialTab={tab === "cost" ? 3 : 0}
      schools={schools}
      today={beijingDay(new Date())}
    />
  );
}
