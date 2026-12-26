import { Role } from "@prisma/client";
import { apiError, apiSuccess } from "@/lib/api-response";
import { prisma } from "@/lib/prisma";
import { recommendationApiError } from "@/lib/recommendation-api";
import { enforceStudentRateLimit } from "@/lib/student-rate-limit";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import { getStudentTaskOverview } from "@/services/dashboard/student-task-service";
import { hasActiveExamAttempt } from "@/services/exams/assistant-policy";
import { isStudyAssistantPilotStudent } from "@/services/student-assistant/pilot";
import {
  findStudyDestination,
  studyAssistantInput,
  todayStudyTasks,
} from "@/services/student-assistant/rules";

const privateResponse = { "Cache-Control": "private, no-store" };

export async function GET() {
  try {
    const student = await requireAuthenticatedUser([Role.STUDENT]);
    const [blocked, memberships] = await Promise.all([
      hasActiveExamAttempt(student.id),
      prisma.classMembership.findMany({
        where: {
          studentId: student.id,
          status: "ACTIVE",
          classroom: {
            dissolvedAt: null,
            courseId: { not: null },
          },
        },
        select: {
          classroom: {
            select: {
              course: {
                select: { id: true, name: true, term: true, status: true },
              },
            },
          },
        },
      }),
    ]);
    const courseMap = new Map<
      string,
      { id: string; name: string; term: string; archived: boolean }
    >();
    for (const m of memberships) {
      const course = m.classroom.course;
      if (!course || courseMap.has(course.id)) continue;
      courseMap.set(course.id, {
        id: course.id,
        name: course.name,
        term: course.term,
        archived: course.status === "ARCHIVED",
      });
    }
    const courses = [...courseMap.values()].sort(
      (a, b) =>
        Number(a.archived) - Number(b.archived) ||
        b.term.localeCompare(a.term) ||
        a.name.localeCompare(b.name),
    );
    return apiSuccess({ blocked, courses }, 200, privateResponse);
  } catch (error) {
    return recommendationApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const student = await requireAuthenticatedUser([Role.STUDENT]);
    const limited = enforceStudentRateLimit(student.id, "ai_study_assistant");
    if (limited) return limited;
    if (!isStudyAssistantPilotStudent(student.id))
      return apiError("学习助手暂未开放。", 404);
    const input = studyAssistantInput.safeParse(
      await request.json().catch(() => null),
    );
    if (!input.success)
      return apiError("请选择操作或输入 1–120 字的功能名称。", 400);
    const now = new Date();
    if (await hasActiveExamAttempt(student.id, now))
      return apiError(
        "考试作答期间，学习助手暂不可用。",
        403,
        undefined,
        "EXAM_IN_PROGRESS",
      );
    if (input.data.action === "find")
      return apiSuccess(
        findStudyDestination(input.data.text),
        200,
        privateResponse,
      );
    const overview = await getStudentTaskOverview(student.id, now);
    if (await hasActiveExamAttempt(student.id))
      return apiError(
        "考试作答期间，学习助手暂不可用。",
        403,
        undefined,
        "EXAM_IN_PROGRESS",
      );
    return apiSuccess(todayStudyTasks(overview, now), 200, privateResponse);
  } catch (error) {
    return recommendationApiError(error);
  }
}
