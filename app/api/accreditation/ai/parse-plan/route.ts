import { requirePlanWorkspace } from "@/services/accreditation/service";
import { savePlanOriginal } from "@/services/accreditation/plan-original";
import { Role } from "@prisma/client";
import { apiError, apiSuccess } from "@/lib/api-response";
import { canManageAccreditation } from "@/services/accreditation/access";
import { parseApplicationFormDocx } from "@/services/accreditation/application-form-parser";
import { parseTrainingPlanWithAI } from "@/services/accreditation/ai-parser";
import { accreditationFailure } from "@/services/accreditation/http";
import { requireAuthenticatedUser } from "@/services/auth/authorization";

export const dynamic = "force-dynamic";
const MAX_BYTES = 20 * 1024 * 1024;

export async function POST(request: Request) {
  try {
    const user = await requireAuthenticatedUser([Role.ADMIN, Role.TEACHER]);
    if (!(await canManageAccreditation(user))) {
      return apiError("无权使用培养方案 AI 解析", 403);
    }
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return apiError("请上传 PDF 或 DOCX 格式的人才培养方案", 400);
    }
    if (
      !/\.(pdf|docx?)$/iu.test(file.name) ||
      file.size < 1 ||
      file.size > MAX_BYTES
    ) {
      return apiError("请选择 20 MB 以内的 PDF 或 Word 培养方案文件", 400);
    }
    const buffer = Buffer.from(await file.arrayBuffer());
    if (form.get("referenceOnly") === "true") {
      const parsed = parseApplicationFormDocx(buffer, file.name);
      if (!parsed?.referenceReport?.length) {
        return apiError(
          "未识别到原表 6，请选择包含评价依据和表 6 的原申请书 DOCX。",
          422,
        );
      }
      return apiSuccess(
        {
          requirements: parsed.requirements,
          referenceReport: parsed.referenceReport,
        },
        200,
        { "Cache-Control": "private, no-store" },
      );
    }
    const workspaceId = String(form.get("workspaceId") ?? "").trim();
    if (workspaceId) await requirePlanWorkspace(user, workspaceId);
    const original = () =>
      workspaceId ? savePlanOriginal(workspaceId, file, buffer) : undefined;
    const wantsStream =
      request.headers.get("accept")?.includes("text/event-stream") ?? false;

    if (!wantsStream) {
      const parsed = await parseTrainingPlanWithAI(buffer, file.name);
      return apiSuccess({ ...parsed, planOriginal: await original() }, 200, {
        "Cache-Control": "private, no-store",
      });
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
            stage: `已接收《${file.name}》，正在准备解析引擎…`,
          });
          const parsed = await parseTrainingPlanWithAI(
            buffer,
            file.name,
            (percent, stage) => {
              send({ type: "progress", percent, stage });
            },
          );
          send({ type: "progress", percent: 100, stage: "解析与初审完成" });
          send({
            type: "result",
            data: { ...parsed, planOriginal: await original() },
          });
        } catch (err) {
          send({
            type: "error",
            error:
              err instanceof Error && err.message
                ? err.message
                : "培养方案解析失败，请核对文件格式",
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
