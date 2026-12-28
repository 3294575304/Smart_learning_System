import { Role } from "@prisma/client";

import { CourseCategoryWorkspace } from "@/components/admin/course-category-workspace";
import { prisma } from "@/lib/prisma";
import { requirePageRole } from "@/services/auth/page-authorization";
import { listQuestionCourseCategories } from "@/services/question-course-categories/service";
import { requireUserSchoolId } from "@/services/schools/tenant";

export default async function QuestionCourseCategoriesPage() {
  const admin = await requirePageRole(Role.ADMIN);
  const schoolId = await requireUserSchoolId(admin.id);
  const [categories, colleges] = await Promise.all([
    listQuestionCourseCategories(admin.id, false),
    prisma.accreditationCollege.findMany({
      where: { schoolId },
      orderBy: [{ name: "asc" }, { createdAt: "asc" }],
      select: { id: true, name: true },
    }),
  ]);
  return (
    <CourseCategoryWorkspace
      initialCategories={categories}
      colleges={colleges}
    />
  );
}
