import { Role } from "@prisma/client";
import { z } from "zod";
import { apiError, apiSuccess } from "@/lib/api-response";
import { recommendationApiError } from "@/lib/recommendation-api";
import { enforceTeacherRateLimit } from "@/lib/teacher-rate-limit";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import { getTeacherReportingScope } from "@/services/assignment-results/scope";
import {
  diagnoseCourse,
  previousCourse,
} from "@/services/course-analytics/course-insights";
const schema = z
  .object({
    courseId: z.string().cuid(),
    mode: z.enum(["formal", "process", "blended"]),
    action: z.enum(["history", "diagnose"]),
  })
  .strict();
export async function POST(request: Request) {
  try {
    const teacher = await requireAuthenticatedUser([Role.TEACHER]);
    const input = schema.safeParse(await request.json().catch(() => null));
    if (!input.success) return apiError("请检查课程及评价方式。", 400);
    const { courseId, mode, action } = input.data;
    if (action === "diagnose") {
      const limited = enforceTeacherRateLimit(teacher.id, "ai_diagnosis");
      if (limited) return limited;
    }
    await getTeacherReportingScope(
      teacher.id,
      { courseId, section: "ALL" },
      new Date(),
    );
    return apiSuccess(
      action === "history"
        ? await previousCourse(teacher.id, courseId)
        : await diagnoseCourse(teacher.id, courseId, mode),
      200,
      { "Cache-Control": "private, no-store" },
    );
  } catch (error) {
    return recommendationApiError(error);
  }
}
