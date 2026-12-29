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
  const user = await requirePageRole(Role.TEACHER);
  if (!(await canManageAccreditation(user))) redirect("/teacher");
  const { section } = await params;
  if (
    ![
      "home",
      "wizard",
      "approval",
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
