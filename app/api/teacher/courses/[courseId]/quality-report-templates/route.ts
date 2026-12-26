import { Role } from "@prisma/client";
import { apiError, apiSuccess } from "@/lib/api-response";
import { qualityReportApiError } from "@/lib/quality-report-api";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import { auditRequestContext } from "@/services/audit/request-context";
import { courseIdSchema } from "@/services/courses/schemas";
import {
  listReportTemplates,
  uploadReportTemplate,
} from "@/services/quality-reports/template-service";

type Context = { params: Promise<{ courseId: string }> };
export async function GET(_request: Request, context: Context) {
  try {
    const teacher = await requireAuthenticatedUser([Role.TEACHER]);
    const courseId = courseIdSchema.parse((await context.params).courseId);
    return apiSuccess(await listReportTemplates(teacher.id, courseId));
  } catch (error) {
    return qualityReportApiError(error);
  }
}
export async function POST(request: Request, context: Context) {
  try {
    const teacher = await requireAuthenticatedUser([Role.TEACHER]);
    const courseId = courseIdSchema.parse((await context.params).courseId);
    if (Number(request.headers.get("content-length") ?? 0) > 11 * 1024 * 1024)
      return apiError("DOCX 报告模板不能超过 10 MB。", 413);
    const formData = await request.formData().catch(() => null);
    if (!formData) return apiError("上传内容格式无效，请重新选择文件。", 400);
    const file = formData.get("file");
    if (!(file instanceof File)) return apiError("请选择 DOCX 报告模板。", 400);
    return apiSuccess(
      await uploadReportTemplate(
        teacher.id,
        courseId,
        file,
        auditRequestContext(request),
      ),
      201,
    );
  } catch (error) {
    return qualityReportApiError(error);
  }
}
