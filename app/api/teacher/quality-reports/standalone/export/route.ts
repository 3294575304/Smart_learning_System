import { Role } from "@prisma/client";
import { ZodError } from "zod";

import { apiError } from "@/lib/api-response";
import { qualityReportApiError } from "@/lib/quality-report-api";
import { enforceTeacherRateLimit } from "@/lib/teacher-rate-limit";
import { auditRequestContext } from "@/services/audit/request-context";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import { formativeExportSchema } from "@/services/quality-reports/formative-workbook";
import { exportStandaloneGrades } from "@/services/quality-reports/standalone-export";

export async function POST(request: Request) {
  try {
    const teacher = await requireAuthenticatedUser([Role.TEACHER]);
    const limited = enforceTeacherRateLimit(teacher.id, "gradebook_export");
    if (limited) return limited;
    if (Number(request.headers.get("content-length") ?? 0) > 22 * 1024 * 1024)
      return apiError("上传文件总大小超过 22 MB。", 413);
    let form: FormData;
    let input: unknown;
    try {
      form = await request.formData();
      input = JSON.parse(String(form.get("input") ?? ""));
    } catch {
      return apiError("报告设置格式无效。", 400);
    }
    const format = formativeExportSchema.safeParse(form.get("format"));
    if (!format.success) return apiError("请选择有效的导出表格。", 400);
    const grade = form.get("grade");
    const survey = form.get("survey");
    if (!(grade instanceof File)) return apiError("请选择成绩文件。", 400);
    if (survey !== null && !(survey instanceof File))
      return apiError("请核对问卷文件。", 400);
    const result = await exportStandaloneGrades(
      teacher.id,
      input,
      grade,
      survey,
      format.data,
      auditRequestContext(request),
    );
    return new Response(new Uint8Array(result.data), {
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(result.fileName)}`,
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if (error instanceof ZodError)
      return apiError("请核对报告设置与成绩数据后重新试算。", 400);
    return qualityReportApiError(error);
  }
}
