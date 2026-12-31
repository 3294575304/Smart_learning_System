import "server-only";
import { type Prisma, Role } from "@prisma/client";

export async function withSchoolCounts<T extends { id: string }>(
  tx: Prisma.TransactionClient,
  schools: T[],
) {
  const emptyCounts = () => ({
    adminCount: 0,
    teacherCount: 0,
    studentCount: 0,
    boundUsers: 0,
  });
  const counts = new Map<string, ReturnType<typeof emptyCounts>>();
  const rows = await tx.user.groupBy({
    by: ["schoolId", "role"],
    where: { schoolId: { in: schools.map(({ id }) => id) }, deletedAt: null },
    _count: { _all: true },
  });
  for (const { schoolId, role, _count } of rows) {
    if (!schoolId) continue;
    const count = counts.get(schoolId) ?? emptyCounts();
    counts.set(schoolId, count);
    count.boundUsers += _count._all;
    if (role === Role.ADMIN) count.adminCount = _count._all;
    if (role === Role.TEACHER) count.teacherCount = _count._all;
    if (role === Role.STUDENT) count.studentCount = _count._all;
  }
  return schools.map((school) => {
    const count = counts.get(school.id) ?? emptyCounts();
    return { ...school, ...count };
  });
}
