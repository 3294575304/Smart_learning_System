import "server-only";

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { validGrant } from "@/services/accreditation/access";
import type { ManagerRole } from "./types";

// 与管理员登录共用授权到期规则。按学校批量读取，避免逐个教师查询。
export async function loadManagerRoles(
  schoolId: string,
  userIds?: string[],
  client: Prisma.TransactionClient = prisma,
) {
  const roles = new Map<string, ManagerRole[]>();
  if (userIds?.length === 0) return roles;
  const filter = userIds ? { hasSome: userIds } : { isEmpty: false };
  const colleges = await client.accreditationCollege.findMany({
    where: {
      schoolId,
      OR: [
        { managerIds: filter },
        { workspaces: { some: { managerIds: filter } } },
      ],
    },
    select: {
      managerIds: true,
      audit: true,
      workspaces: {
        where: { managerIds: filter },
        select: { id: true, managerIds: true },
      },
    },
  });
  function add(ids: string[], role: ManagerRole) {
    for (const id of ids) {
      const current = roles.get(id) ?? [];
      if (!current.includes(role)) roles.set(id, [...current, role]);
    }
  }
  for (const college of colleges) {
    if (validGrant(college.audit)) add(college.managerIds, "COLLEGE_ADMIN");
    for (const workspace of college.workspaces) {
      if (validGrant(college.audit, workspace.id))
        add(workspace.managerIds, "MAJOR_ADMIN");
    }
  }
  return roles;
}
