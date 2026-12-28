import "server-only";
import { prisma } from "@/lib/prisma";
import { requireUserSchoolId } from "@/services/schools/tenant";
import type {
  QuestionImportCourseOption,
  QuestionImportObjectiveCourse,
} from "@/services/question-import/types";
import { listCourseObjectives } from "@/services/learner-profiles/concept-objectives";

import { loadConfirmedObjectiveScope } from "@/services/question-objectives/mapping-scope-repository";

export async function listTeacherImportObjectiveCourses(
  teacherId: string,
): Promise<QuestionImportObjectiveCourse[]> {
  const courses = await prisma.course.findMany({
    where: {
      teacherId,
      status: { not: "ARCHIVED" },
      currentPublishedSyllabusStructureId: { not: null },
    },
    select: {
      id: true,
      name: true,
      term: true,
      questionCategoryId: true,
      currentPublishedKnowledgeGraphVersionId: true,
    },
    orderBy: { name: "asc" },
  });
  const objectives = await Promise.all(
    courses.map(async (course) => {
      const data = await listCourseObjectives(course.id);
      const graphVersionId = course.currentPublishedKnowledgeGraphVersionId;
      const points = await loadConfirmedObjectiveScope(
        course.id,
        data.structureId,
        graphVersionId,
      );
      const allowed = new Set(data.objectives.map(({ code }) => code));
      return {
        ...data,
        graphVersionId,
        points: points.map(({ conceptId, code, name, objectiveCodes }) => ({
          conceptId,
          code,
          name,
          objectiveCodes: objectiveCodes.filter((code) => allowed.has(code)),
        })),
      };
    }),
  );
  return courses.flatMap((course, index) => {
    const data = objectives[index];
    return data?.structureId && data.versionNumber && data.objectives.length
      ? [
          {
            id: course.id,
            name: `${course.name} · ${course.term}`,
            categoryId: course.questionCategoryId,
            syllabusStructureId: data.structureId,
            versionNumber: data.versionNumber,
            objectives: data.objectives,
            graphVersionId: data.graphVersionId,
            objectivePoints: data.points,
          },
        ]
      : [];
  });
}

export async function listQuestionImportCourses(
  actorId: string,
): Promise<QuestionImportCourseOption[]> {
  const schoolId = await requireUserSchoolId(actorId);
  const actor = await prisma.user.findUnique({
    where: { id: actorId },
    select: { role: true, collegeId: true },
  });
  return prisma.questionCourseCategory.findMany({
    where: {
      schoolId,
      isActive: true,
      ...(actor?.role === "TEACHER"
        ? {
            OR: [
              { collegeId: null },
              ...(actor.collegeId ? [{ collegeId: actor.collegeId }] : []),
              { courses: { some: { teacherId: actorId } } },
            ],
          }
        : {}),
    },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    select: { id: true, name: true },
  });
}
