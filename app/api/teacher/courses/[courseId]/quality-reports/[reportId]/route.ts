import { Role } from "@prisma/client";
import { apiError, apiSuccess } from "@/lib/api-response";
import { qualityReportApiError } from "@/lib/quality-report-api";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import { auditRequestContext } from "@/services/audit/request-context";
import { deleteTeacherQualityReport } from "@/services/quality-reports/delete-report";

type Context = { params: Promise<{ reportId: string; courseId: string }> };
export async function DELETE(request: Request, context: Context) {
  const { reportId, courseId } = await context.params;
  if (
    !/^c[a-z0-9]{20,}$/u.test(reportId) ||
    !/^c[a-z0-9]{20,}$/u.test(courseId)
  )
    return apiError("报告参数无效。", 400);
  try {
    const teacher = await requireAuthenticatedUser([Role.TEACHER]);
    return apiSuccess(
      await deleteTeacherQualityReport(
        teacher.id,
        courseId,
        reportId,
        auditRequestContext(request),
      ),
    );
  } catch (error) {
    return qualityReportApiError(error);
  }
}
