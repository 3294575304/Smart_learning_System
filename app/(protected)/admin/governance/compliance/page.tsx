import { Role } from "@prisma/client";
import {
  governanceBack,
  type ListSearch,
} from "@/components/admin/list-navigation";
import { SchoolComplianceView } from "@/components/admin/governance/school-governance-views";
import { readSchoolGovernanceOverview } from "@/services/accreditation/school-overview";
import { requirePageRole } from "@/services/auth/page-authorization";

export default async function AdminGovernanceCompliancePage({
  searchParams,
}: {
  searchParams: Promise<ListSearch>;
}) {
  const params = await searchParams;
  const { cycleName, collegeId } = params;
  const user = await requirePageRole(Role.ADMIN);
  const overview = await readSchoolGovernanceOverview(user, {
    cycleName: typeof cycleName === "string" ? cycleName : undefined,
  });
  return (
    <SchoolComplianceView
      initial={overview}
      initialCollegeId={typeof collegeId === "string" ? collegeId : undefined}
      back={governanceBack("compliance", params)}
    />
  );
}
