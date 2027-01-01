import { Role } from "@prisma/client";
import { SchoolComplianceView } from "@/components/admin/governance/school-governance-views";
import { readSchoolGovernanceOverview } from "@/services/accreditation/school-overview";
import { requirePageRole } from "@/services/auth/page-authorization";

export default async function AdminGovernanceCompliancePage({
  searchParams,
}: {
  searchParams: Promise<{ cycleName?: string; collegeId?: string }>;
}) {
  const { cycleName, collegeId } = await searchParams;
  const user = await requirePageRole(Role.ADMIN);
  const overview = await readSchoolGovernanceOverview(user, {
    cycleName: typeof cycleName === "string" ? cycleName : undefined,
  });
  return (
    <SchoolComplianceView initial={overview} initialCollegeId={collegeId} />
  );
}
