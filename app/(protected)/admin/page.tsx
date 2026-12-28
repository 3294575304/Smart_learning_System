import { Role } from "@prisma/client";
import { SchoolCockpitView } from "@/components/admin/governance/school-governance-views";
import { readSchoolGovernanceOverview } from "@/services/accreditation/school-overview";
import { requirePageRole } from "@/services/auth/page-authorization";

export default async function AdminPage() {
  const user = await requirePageRole(Role.ADMIN);
  const overview = await readSchoolGovernanceOverview(user);
  return <SchoolCockpitView initial={overview} />;
}
