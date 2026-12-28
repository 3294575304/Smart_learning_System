import { Role } from "@prisma/client";
import { SchoolComplianceView } from "@/components/admin/governance/school-governance-views";
import { readSchoolGovernanceOverview } from "@/services/accreditation/school-overview";
import { requirePageRole } from "@/services/auth/page-authorization";

export default async function AdminGovernanceCompliancePage() {
  const user = await requirePageRole(Role.ADMIN);
  const overview = await readSchoolGovernanceOverview(user);
  return <SchoolComplianceView initial={overview} />;
}
