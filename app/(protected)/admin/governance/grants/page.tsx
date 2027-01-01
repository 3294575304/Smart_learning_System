import { Role } from "@prisma/client";
import {
  governanceBack,
  type ListSearch,
} from "@/components/admin/list-navigation";
import { SchoolGrantsView } from "@/components/admin/governance/school-governance-views";
import { readSchoolGovernanceOverview } from "@/services/accreditation/school-overview";
import { requirePageRole } from "@/services/auth/page-authorization";

export default async function AdminGovernanceGrantsPage({
  searchParams,
}: {
  searchParams: Promise<ListSearch>;
}) {
  const user = await requirePageRole(Role.ADMIN);
  const overview = await readSchoolGovernanceOverview(user);
  const params = await searchParams;
  return (
    <SchoolGrantsView
      initial={overview}
      back={governanceBack("grants", params)}
    />
  );
}
