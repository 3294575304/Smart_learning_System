import { Role } from "@prisma/client";
import {
  governanceBack,
  type ListSearch,
} from "@/components/admin/list-navigation";
import { SchoolOrganizationView } from "@/components/admin/governance/school-governance-views";
import { readSchoolGovernanceOverview } from "@/services/accreditation/school-overview";
import { requirePageRole } from "@/services/auth/page-authorization";

export default async function AdminGovernanceOrganizationPage({
  searchParams,
}: {
  searchParams: Promise<ListSearch>;
}) {
  const user = await requirePageRole(Role.ADMIN);
  const overview = await readSchoolGovernanceOverview(user);
  return (
    <SchoolOrganizationView
      initial={overview}
      back={governanceBack("organization", await searchParams)}
    />
  );
}
