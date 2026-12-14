import { Role } from "@prisma/client";
import { redirect } from "next/navigation";

import { requirePageRole } from "@/services/auth/page-authorization";

export default async function LegacyGradebooksPage() {
  await requirePageRole(Role.TEACHER);
  redirect("/teacher/courses");
}
