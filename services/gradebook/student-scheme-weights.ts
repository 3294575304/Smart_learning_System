import "server-only";

import { prisma } from "@/lib/prisma";
import type { StudentSchemeComponentWeight } from "@/components/grades/student-course-grade-modal";

export async function listCoursePublicSchemeWeights(
  courseIds: string[],
): Promise<Map<string, StudentSchemeComponentWeight[]>> {
  const uniqueIds = [...new Set(courseIds)].filter(Boolean);
  const map = new Map<string, StudentSchemeComponentWeight[]>();
  if (uniqueIds.length === 0) return map;

  const courses = await prisma.course.findMany({
    where: { id: { in: uniqueIds } },
    select: {
      id: true,
      currentPublishedAssessmentScheme: {
        select: {
          components: {
            where: { enabled: true },
            orderBy: { sortOrder: "asc" },
            select: { name: true, weight: true },
          },
        },
      },
    },
  });

  for (const course of courses) {
    const comps = course.currentPublishedAssessmentScheme?.components ?? [];
    if (comps.length === 0) continue;
    const rawWeights = comps.map((c) => Number(c.weight));
    const total = rawWeights.reduce((sum, w) => sum + w, 0);
    const factor = total > 0 && total <= 1.05 ? 100 : 1;
    map.set(
      course.id,
      comps.map((c, idx) => ({
        name: c.name,
        weightPercent: Math.round(rawWeights[idx]! * factor * 10) / 10,
      })),
    );
  }
  return map;
}
