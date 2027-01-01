import "server-only";

import type { Prisma, School } from "@prisma/client";
import { ResourceNotFoundError } from "@/services/auth/policy";

/** 学校和管理员变更都先锁同一行，校内的检查和写入才能在一个事务中串行。 */
export async function lockSchool(
  tx: Prisma.TransactionClient,
  schoolId: string,
): Promise<School> {
  const [school] = await tx.$queryRaw<School[]>`
    SELECT * FROM "School" WHERE id = ${schoolId} FOR UPDATE
  `;
  if (!school) throw new ResourceNotFoundError("学校不存在或已删除");
  return school;
}
