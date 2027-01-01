import { Role } from "@prisma/client";
import { ZodError } from "zod";
import { apiError, apiSuccess } from "@/lib/api-response";
import { enforceTeacherRateLimit } from "@/lib/teacher-rate-limit";
import { qualityReportApiError } from "@/lib/quality-report-api";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import { auditRequestContext } from "@/services/audit/request-context";
import { processGradeTemplate } from "@/services/quality-reports/grade-template-service";

export async function POST(request: Request) {
  try {
    const teacher = await requireAuthenticatedUser([Role.TEACHER]);
    const limited = enforceTeacherRateLimit(teacher.id, "gradebook_export");
    if (limited) return limited;
    if (Number(request.headers.get("content-length")) > 27 * 1024 * 1024)
      return apiError("上传文件总大小超过 27 MB。", 413);
    const form = await request.formData().catch(() => null);
    if (!form) return apiError("无法读取上传文件。", 400);
    const result = await processGradeTemplate(
      teacher.id,
      form,
      auditRequestContext(request),
    );
    const headers = {
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    };
    if (result.file)
      return new Response(new Uint8Array(result.file), {
        headers: {
          ...headers,
          "Content-Type":
            result.extension === "xls"
              ? "application/vnd.ms-excel"
              : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename=grades.${result.extension}`,
        },
      });
    return apiSuccess(result.data, 200, headers);
  } catch (error) {
    if (error instanceof ZodError)
      return apiError("请核对工作表、表头及三个不同的列。", 400);
    return qualityReportApiError(error);
  }
}
