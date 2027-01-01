import { Role } from "@prisma/client";
import { notFound, redirect } from "next/navigation";
import { requirePageRole } from "@/services/auth/page-authorization";
import { canManageAccreditation } from "@/services/accreditation/access";
import { AccreditationWorkspace } from "@/components/accreditation/workspace";
export default async function Page({
  params,
}: {
  params: Promise<{ section: string }>;
}) {
  const user = await requirePageRole(Role.ADMIN);
  if (!(await canManageAccreditation(user))) redirect("/admin");
  const { section } = await params;
  if (
    ![
      "home",
      "approval",
      "wizard",
      "instances",
      "points",
      "courses",
      "overview",
      "plan",
      "permissions",
      "improvement",
      "audit",
    ].includes(section)
  )
    notFound();
  return <AccreditationWorkspace key={section} initialTab={section} />;
}
