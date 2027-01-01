import type { Prisma } from "@prisma/client";

/** 注册、签发会话时与暂停、解除合作串行，避免在清理旧会话后又签发新会话。 */
export async function lockActiveSchool(
  tx: Prisma.TransactionClient,
  schoolId: string,
): Promise<{ id: string } | null> {
  const [school] = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "School"
    WHERE id = ${schoolId} AND "pausedAt" IS NULL
    FOR SHARE
  `;
  return school ?? null;
}
