import { historyReportIdSchema } from "@/services/quality-reports/schemas";
import {
  courseHistoryOptions,
  previewTeacherHistory,
} from "@/services/quality-reports/service";
import { Role } from "@prisma/client";
import { apiError, apiSuccess } from "@/lib/api-response";
import { qualityReportApiError } from "@/lib/quality-report-api";
import { enforceTeacherRateLimit } from "@/lib/teacher-rate-limit";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import { auditRequestContext } from "@/services/audit/request-context";
import { scheduleBackgroundWorkerWakeup } from "@/services/background-jobs/wakeup";
import {
  listStandaloneQualityReports,
  queueStandaloneQualityReport,
} from "@/services/quality-reports/standalone";

export async function GET(request: Request) {
  try {
    const teacher = await requireAuthenticatedUser([Role.TEACHER]);
    const query = new URL(request.url).searchParams;
    const prior = query.get("historyReportId");
    const headers = { "Cache-Control": "private, no-store" };
    if (prior !== null) {
      const parsed = historyReportIdSchema.safeParse(prior);
      if (!parsed.success) return apiError("历史报告编号无效", 400);
      return apiSuccess(
        await previewTeacherHistory(teacher.id, null, parsed.data),
        200,
        headers,
      );
    }
    if (query.has("courseHistory"))
      return apiSuccess(await courseHistoryOptions(teacher.id), 200, headers);
    return apiSuccess(await listStandaloneQualityReports(teacher.id));
  } catch (error) {
    return qualityReportApiError(error);
  }
}
export async function POST(request: Request) {
  try {
    const teacher = await requireAuthenticatedUser([Role.TEACHER]);
    const limited = enforceTeacherRateLimit(
      teacher.id,
      "quality_report_generate",
    );
    if (limited) return limited;
    if (Number(request.headers.get("content-length") ?? 0) > 22 * 1024 * 1024)
      return apiError("上传文件总大小超过 22 MB。", 413);
    const form = await request.formData();
    let input: unknown;
    try {
      input = JSON.parse(String(form.get("input") ?? ""));
    } catch {
      return apiError("报告设置格式无效。", 400);
    }
    const grade = form.get("grade"),
      survey = form.get("survey");
    const queued = await queueStandaloneQualityReport(
      teacher.id,
      input,
      grade instanceof File ? grade : null,
      survey instanceof File ? survey : null,
      auditRequestContext(request),
      form.get("regenerate") === "true",
    );
    if (queued.shouldExecute) scheduleBackgroundWorkerWakeup();
    return apiSuccess(queued, queued.reused ? 200 : 202);
  } catch (error) {
    return qualityReportApiError(error);
  }
}
