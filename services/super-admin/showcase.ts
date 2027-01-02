import "server-only";

import { Prisma, Role } from "@prisma/client";
import { withSchoolCounts } from "./school-counts";

import { prisma } from "@/lib/prisma";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import { getStorageService } from "@/services/storage";
import { partnerSchoolIdSchema } from "@/services/super-admin/provisioning-schemas";
import { buildSchoolDistribution } from "@/services/super-admin/showcase-metrics";

const SCHOOL_LOGO_KEY_PATTERN = /^school-logos\/[0-9a-f-]+\.(png|jpg|webp)$/;

export async function getApplicationShowcase() {
  await requireAuthenticatedUser([Role.SUPER_ADMIN]);
  // 与合作学校目录一致，教师注册产生的学校也可能尚未绑定管理员。
  const { schools, generatedReports } = await prisma.$transaction(
    async (tx) => ({
      schools: await withSchoolCounts(
        tx,
        await tx.school.findMany({
          orderBy: [{ name: "asc" }, { id: "asc" }],
          select: {
            id: true,
            name: true,
            provinceCode: true,
            pausedAt: true,
            createdAt: true,
            updatedAt: true,
            logoUrl: true,
            logoStorageKey: true,
          },
        }),
      ),
      generatedReports: await tx.courseQualityReport.count({
        where: { status: "SUCCEEDED" },
      }),
    }),
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
  );
  return {
    ...buildSchoolDistribution(
      schools.map((school) => ({
        id: school.id,
        name: school.name,
        logoUrl:
          school.logoStorageKey &&
          SCHOOL_LOGO_KEY_PATTERN.test(school.logoStorageKey)
            ? `/api/super-admin/schools/${encodeURIComponent(school.id)}/logo?v=${school.updatedAt.getTime()}`
            : school.logoUrl,
        provinceCode: school.provinceCode,
        joinedAt: school.createdAt.toISOString(),
        hasAdmin: school.adminCount > 0,
        paused: !!school.pausedAt,
        teacherCount: school.teacherCount,
        studentCount: school.studentCount,
      })),
    ),
    generatedReports,
    generatedAt: new Date().toISOString(),
  };
}

export async function getApplicationShowcaseSchoolLogo(rawSchoolId: unknown) {
  await requireAuthenticatedUser([Role.SUPER_ADMIN]);
  const schoolId = partnerSchoolIdSchema.parse(rawSchoolId);
  const school = await prisma.school.findUnique({
    where: { id: schoolId },
    select: { logoStorageKey: true },
  });
  const key = school?.logoStorageKey;
  if (!key || !SCHOOL_LOGO_KEY_PATTERN.test(key)) return null;

  const extension = key.slice(key.lastIndexOf(".") + 1);
  const contentType =
    extension === "png"
      ? "image/png"
      : extension === "jpg"
        ? "image/jpeg"
        : "image/webp";
  return { data: await getStorageService().read(key), contentType };
}

export type ApplicationShowcaseData = Awaited<
  ReturnType<typeof getApplicationShowcase>
>;
