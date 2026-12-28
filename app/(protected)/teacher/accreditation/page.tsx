import { Role } from "@prisma/client";
import { redirect } from "next/navigation";
import { requirePageRole } from "@/services/auth/page-authorization";
import { canManageAccreditation } from "@/services/accreditation/access";
export default async function Page() {
  const user = await requirePageRole(Role.TEACHER);
  if (!(await canManageAccreditation(user))) redirect("/teacher/courses");
  redirect("/teacher/accreditation/instances");
}
