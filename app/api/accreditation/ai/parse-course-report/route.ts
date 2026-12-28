import { Role } from "@prisma/client";
import { apiError, apiSuccess } from "@/lib/api-response";
import { canManageAccreditation } from "@/services/accreditation/access";
import {
  parseConsolidatedCourseReportsWithAI,
  parseCourseQualityReportWithAI,
} from "@/services/accreditation/ai-parser";
import { accreditationFailure } from "@/services/accreditation/http";
import { requireAuthenticatedUser } from "@/services/auth/authorization";

export const dynamic = "force-dynamic";
const MAX_BYTES = 25 * 1024 * 1024;

export async function POST(request: Request) {
  try {
    const user = await requireAuthenticatedUser([Role.ADMIN, Role.TEACHER]);
    if (!(await canManageAccreditation(user))) {
      return apiError("无权使用课程教学质量报告 AI 解析", 403);
    }
    const form = await request.formData();
    const file = form.get("file");
    const courseNameRaw = form.get("courseName");
    const courseNamesRaw = form.get("courseNames");
    const courseName =
      typeof courseNameRaw === "string" && courseNameRaw.trim()
        ? courseNameRaw.trim()
        : undefined;

    let expectedCourses: string[] = [];
    if (typeof courseNamesRaw === "string" && courseNamesRaw.trim()) {
      try {
        const parsedNames = JSON.parse(courseNamesRaw) as unknown;
        if (Array.isArray(parsedNames)) {
          expectedCourses = parsedNames.filter(
            (x): x is string => typeof x === "string" && x.trim().length > 0,
          );
        }
      } catch {
        // 忽略无效的候选课程清单
      }
    }

    if (!(file instanceof File)) {
      return apiError(
        "请上传 PDF、Word 或 Excel/CSV 格式的课程教学质量报告",
        400,
      );
    }
    if (
      !/\.(pdf|docx?|xlsx|xls|csv)$/iu.test(file.name) ||
      file.size < 1 ||
      file.size > MAX_BYTES
    ) {
      return apiError(
        "请选择 25 MB 以内的 PDF、Word（.doc/.docx）或 Excel/CSV 报告文件",
        400,
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const wantsStream =
      request.headers.get("accept")?.includes("text/event-stream") ?? false;
    const isSingleCourseMode =
      Boolean(courseName) && expectedCourses.length === 0 && !wantsStream;

    if (isSingleCourseMode) {
      const single = await parseCourseQualityReportWithAI(
        buffer,
        file.name,
        courseName,
      );
      return apiSuccess(
        { ...single, courses: [single] },
        200,
        { "Cache-Control": "private, no-store" },
      );
    }

    if (!wantsStream) {
      const multi = await parseConsolidatedCourseReportsWithAI(
        buffer,
        file.name,
        expectedCourses,
      );
      const first = multi.courses[0];
      return apiSuccess(
        {
          ...multi,
          courseName: first?.courseName ?? file.name,
          summary: first?.summary ?? "",
          objectives: first?.objectives ?? [],
        },
        200,
        { "Cache-Control": "private, no-store" },
      );
    }

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const send = (payload: Record<string, unknown>) => {
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify(payload)}\n\n`),
          );
        };
        try {
          send({
            type: "progress",
            percent: 6,
            stage: `已接收《${file.name}》，正在准备汇总报告识别引擎…`,
          });
          const multi = await parseConsolidatedCourseReportsWithAI(
            buffer,
            file.name,
            expectedCourses,
            (percent, stage) => {
              send({ type: "progress", percent, stage });
            },
          );
          send({
            type: "progress",
            percent: 100,
            stage: `解析完成，共识别 ${multi.courses.length} 门课程`,
          });
          send({ type: "result", data: multi });
        } catch (err) {
          send({
            type: "error",
            error:
              err instanceof Error && err.message
                ? err.message
                : "课程质量报告解析失败，请核对文件内容",
          });
        } finally {
          controller.close();
        }
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "private, no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  } catch (error) {
    if (error instanceof Error && error.message) {
      return apiError(error.message, 422);
    }
    return accreditationFailure(error);
  }
}
