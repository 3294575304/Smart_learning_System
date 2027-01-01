import { Role } from "@prisma/client";
import { SchoolCockpitView } from "@/components/admin/governance/school-governance-views";
import { readSchoolGovernanceOverview } from "@/services/accreditation/school-overview";
import { requirePageRole } from "@/services/auth/page-authorization";

export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<{ cycleName?: string; collegeId?: string }>;
}) {
  const scope = await searchParams;
  const cycleName =
    typeof scope.cycleName === "string" ? scope.cycleName : undefined;
  const user = await requirePageRole(Role.ADMIN);
  const overview = await readSchoolGovernanceOverview(user, {
    cycleName,
    alignLatest: cycleName === undefined,
  });
  return (
    <SchoolCockpitView initial={overview} initialCollege={scope.collegeId} />
  );
}
