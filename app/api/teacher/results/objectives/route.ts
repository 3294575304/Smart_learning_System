import { Role } from "@prisma/client";
import { apiError, apiSuccess } from "@/lib/api-response";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import { getErrorStatus, getSafeErrorMessage } from "@/services/auth/policy";
import { teacherResultsOverviewQuerySchema } from "@/services/assignment-results/schemas";
import { getTeacherReportingScope } from "@/services/assignment-results/scope";
import {
  getTeacherCourseObjectiveAnalytics,
  getTeacherMultiCourseObjectiveOverview,
} from "@/services/course-analytics/objective-diagnostics";

const filters = teacherResultsOverviewQuerySchema
  .pick({ courseId: true, classroomId: true, section: true })
  .strict();

export async function GET(request: Request) {
  try {
    const teacher = await requireAuthenticatedUser([Role.TEACHER]);
    const params = new URL(request.url).searchParams;
    const parsed = filters.safeParse(Object.fromEntries(params));
    if (
      !parsed.success ||
      params.size !== new Set(params.keys()).size ||
      (!parsed.data.courseId && parsed.data.classroomId)
    ) {
      return apiError("请检查课程、班级和教学范围。", 400);
    }
    const { courseId } = parsed.data;
    const section = "ALL";
    const now = new Date();
    const headers = { "Cache-Control": "private, no-store" };
    if (!courseId) {
      const rows = await getTeacherMultiCourseObjectiveOverview(teacher.id, {
        now,
        section,
      });
      return apiSuccess({ kind: "overview", rows }, 200, headers);
    }
    await getTeacherReportingScope(
      teacher.id,
      { ...parsed.data, section },
      now,
    );
    const analytics = await getTeacherCourseObjectiveAnalytics(
      teacher.id,
      courseId,
      undefined,
      { now, section },
    );
    return apiSuccess({ kind: "course", analytics }, 200, headers);
  } catch (error) {
    const status = getErrorStatus(error);
    if (status === 500) {
      console.error(
        "[teacher-objectives]",
        error instanceof Error ? error.name : "UnknownError",
      );
      return apiError("课程目标数据加载失败，请稍后重试。", 500);
    }
    return apiError(getSafeErrorMessage(error), status);
  }
}
