import "server-only";
import { cache } from "react";
import { Role, type Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { AuthenticatedUser } from "@/services/auth/types";
export function grantEnd(audit: Prisma.JsonValue, workspaceId?: string) {
  if (!Array.isArray(audit)) return "";
  const grant = [...audit]
    .reverse()
    .find(
      (x) =>
        x &&
        typeof x === "object" &&
        !Array.isArray(x) &&
        (workspaceId
          ? x.action === "professionalGrant" && x.workspaceId === workspaceId
          : x.action === "managers"),
    ) as { expires?: string } | undefined;
  return grant?.expires ?? "";
}
export function validGrant(audit: Prisma.JsonValue, workspaceId?: string) {
  const until = grantEnd(audit, workspaceId);
  return !until || Date.now() <= Date.parse(until + "T23:59:59.999+08:00");
}
export async function getAccreditationScope(
  userId: string,
): Promise<"college" | "major" | null> {
  const colleges = await prisma.accreditationCollege.findMany({
    select: {
      audit: true,
      managerIds: true,
      workspaces: {
        where: { managerIds: { has: userId } },
        select: { id: true },
      },
    },
    where: {
      school: {
        admins: { some: { id: userId, status: "ACTIVE", deletedAt: null } },
      },
      OR: [
        { managerIds: { has: userId } },
        { workspaces: { some: { managerIds: { has: userId } } } },
      ],
    },
  });
  if (
    colleges.some((c) => c.managerIds.includes(userId) && validGrant(c.audit))
  )
    return "college";
  if (colleges.some((c) => c.workspaces.some((w) => validGrant(c.audit, w.id))))
    return "major";
  return null;
}

export async function hasAccreditationAdminGrant(userId: string) {
  return (await getAccreditationScope(userId)) !== null;
}

export const canManageAccreditation = cache(async (user: AuthenticatedUser) => {
  if (user.role === Role.ADMIN) return true;
  if (user.role !== Role.TEACHER) return false;
  return (await getUserAccreditationScope(user)) !== null;
});

export const getUserAccreditationScope = cache(
  async (user: AuthenticatedUser): Promise<"college" | "major" | null> => {
    if (user.role !== Role.TEACHER) return null;
    return getAccreditationScope(user.id);
  },
);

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

// Shared pages such as notifications must use the same grants as the teacher layout.
// Both checks use the same request-cached scope, never a role from a URL.
export async function withAccreditationContext(
  user: AuthenticatedUser,
): Promise<AuthenticatedUser> {
  if (user.role !== Role.TEACHER) return user;
  const [scope, managementOnly] = await Promise.all([
    getUserAccreditationScope(user),
    isAccreditationManagementOnly(user),
  ]);
  return {
    ...user,
    accreditationManager: scope !== null,
    accreditationScope: scope,
    accreditationManagementOnly: managementOnly,
  };
}
