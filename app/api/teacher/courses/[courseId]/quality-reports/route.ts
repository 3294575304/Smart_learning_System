import { Role } from "@prisma/client";

import {
  historyReportIdSchema,
  parseConfirmedPlatformRequest,
} from "@/services/quality-reports/schemas";
import { apiError, apiSuccess } from "@/lib/api-response";
import { qualityReportApiError } from "@/lib/quality-report-api";
import { enforceTeacherRateLimit } from "@/lib/teacher-rate-limit";
import { auditRequestContext } from "@/services/audit/request-context";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import { scheduleBackgroundWorkerWakeup } from "@/services/background-jobs/wakeup";
import {
  courseClassroomQuerySchema,
  courseIdSchema,
} from "@/services/courses/schemas";
import {
  previewTeacherHistory,
  getTeacherQualityReports,
  queuePlatformQualityReport,
  queueUploadedQualityReport,
} from "@/services/quality-reports/service";

type Context = { params: Promise<{ courseId: string }> };

export async function GET(_request: Request, context: Context) {
  const courseId = courseIdSchema.safeParse((await context.params).courseId);
  if (!courseId.success) return apiError("课程 ID 格式无效", 400);
  try {
    const teacher = await requireAuthenticatedUser([Role.TEACHER]);
    const prior = new URL(_request.url).searchParams.get("historyReportId");
    if (prior !== null) {
      const parsed = historyReportIdSchema.safeParse(prior);
      if (!parsed.success) return apiError("历史报告编号无效", 400);
      return apiSuccess(
        await previewTeacherHistory(teacher.id, courseId.data, parsed.data),
        200,
        { "Cache-Control": "private, no-store" },
      );
    }
    const query = courseClassroomQuerySchema.safeParse({
      classroomId:
        new URL(_request.url).searchParams.get("classroomId") ?? undefined,
    });
    if (!query.success) return apiError("班级筛选参数无效", 400);
    return apiSuccess(
      await getTeacherQualityReports(
        teacher.id,
        courseId.data,
        query.data.classroomId,
      ),
    );
  } catch (error) {
    return qualityReportApiError(error);
  }
}

export async function POST(request: Request, context: Context) {
  const courseId = courseIdSchema.safeParse((await context.params).courseId);
  if (!courseId.success) return apiError("课程 ID 格式无效", 400);
  try {
    const teacher = await requireAuthenticatedUser([Role.TEACHER]);
    const limited = enforceTeacherRateLimit(
      teacher.id,
      "quality_report_generate",
    );
    if (limited) return limited;
    const requestContext = auditRequestContext(request);
    const contentType = request.headers.get("content-type") ?? "";
    let queued;
    if (contentType.includes("multipart/form-data")) {
      if (Number(request.headers.get("content-length") ?? 0) > 22 * 1024 * 1024)
        return apiError("上传文件总大小超过 22 MB。", 413);
      const form = await request.formData();
      const file = form.get("file");
      const survey = form.get("survey");
      if (form.has("input")) {
        let input: unknown;
        try {
          input = JSON.parse(String(form.get("input")));
        } catch {
          return apiError("报告设置格式无效。", 400);
        }
        if (
          input &&
          typeof input === "object" &&
          "sourceType" in input &&
          input.sourceType === "PLATFORM"
        ) {
          queued = await queuePlatformQualityReport(
            teacher.id,
            courseId.data,
            parseConfirmedPlatformRequest(input),
            requestContext,
            survey instanceof File ? survey : null,
          );
        } else {
          queued = await queueUploadedQualityReport(
            teacher.id,
            courseId.data,
            input,
            file instanceof File ? file : null,
            requestContext,
            survey instanceof File ? survey : null,
          );
        }
      } else {
        let templateMappings: unknown;
        try {
          templateMappings = form.has("templateMappings")
            ? JSON.parse(String(form.get("templateMappings")))
            : undefined;
        } catch {
          return apiError("模板字段对应关系格式无效，请重新确认。", 400);
        }
        queued = await queueUploadedQualityReport(
          teacher.id,
          courseId.data,
          {
            sourceType: "UPLOAD",
            classroomId: String(form.get("classroomId") ?? "") || undefined,
            courseNature: String(form.get("courseNature") ?? ""),
            credits: String(form.get("credits") ?? "0"),
            majorClass: String(form.get("majorClass") ?? ""),
            college: String(form.get("college") ?? ""),
            major: String(form.get("major") ?? ""),
            teachingMethodDetails: String(
              form.get("teachingMethodDetails") ?? "",
            ),
            scoringCriteria: String(form.get("scoringCriteria") ?? ""),
            templateFileVersionId:
              String(form.get("templateFileVersionId") ?? "") || undefined,
            templateMappingConfirmed: form.has("templateMappingConfirmed")
              ? form.get("templateMappingConfirmed") === "true"
              : undefined,
            templateMappings,
            regenerate: form.get("regenerate") === "true",
          },
          file instanceof File ? file : null,
          requestContext,
        );
      }
    } else {
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        return apiError("请求内容必须是合法 JSON", 400);
      }
      queued = await queuePlatformQualityReport(
        teacher.id,
        courseId.data,
        parseConfirmedPlatformRequest(body),
        requestContext,
      );
    }
    if (queued.shouldExecute) scheduleBackgroundWorkerWakeup();
    return apiSuccess(queued, queued.reused ? 200 : 202);
  } catch (error) {
    return qualityReportApiError(error);
  }
}
