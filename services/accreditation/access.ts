import "server-only";
import { cache } from "react";
import { Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { AuthenticatedUser } from "@/services/auth/types";
export const canManageAccreditation = cache(async (user: AuthenticatedUser) => {
  if (user.role === Role.ADMIN) return true;
  if (user.role !== Role.TEACHER) return false;
  return (
    (await prisma.accreditationCollege.count({
      where: {
        school: {
          admins: { some: { id: user.id, status: "ACTIVE", deletedAt: null } },
        },
        OR: [
          { managerIds: { has: user.id } },
          { workspaces: { some: { managerIds: { has: user.id } } } },
        ],
      },
    })) > 0
  );
});

export const isAccreditationManagementOnly = cache(
  async (user: AuthenticatedUser) => {
    if (!(await canManageAccreditation(user)) || user.role !== Role.TEACHER)
      return false;
    const [courses, classrooms] = await Promise.all([
      prisma.course.count({ where: { teacherId: user.id } }),
      prisma.classroom.count({ where: { teacherId: user.id } }),
    ]);
    return courses === 0 && classrooms === 0;
  },
);
