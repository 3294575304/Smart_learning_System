import "server-only";
import { prisma } from "@/lib/prisma";
import { provinceName } from "@/services/schools/provinces";
import { requireSuperAdmin } from "./access";

export async function listUsageSchools(actorId: string) {
  await requireSuperAdmin(prisma, actorId);
  const schools = await prisma.school.findMany({
    select: { id: true, name: true, provinceCode: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });
  return schools.map(({ id, name, provinceCode }) => ({
    id,
    name,
    province: provinceName(provinceCode),
  }));
}
export type UsageSchoolChoice = Awaited<
  ReturnType<typeof listUsageSchools>
>[number];
