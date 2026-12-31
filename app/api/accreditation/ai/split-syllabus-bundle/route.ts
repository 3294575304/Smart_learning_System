import { Role } from "@prisma/client";
import { apiError, apiSuccess } from "@/lib/api-response";
import { canManageAccreditation } from "@/services/accreditation/access";
import {
  saveAccreditationDocument,
  splitSyllabusBundleText,
} from "@/services/accreditation/document-store";
import { resolveCyclePlan } from "@/services/accreditation/helpers";
import { accreditationFailure } from "@/services/accreditation/http";
import { readAccreditation } from "@/services/accreditation/service";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import { extractSyllabusText } from "@/services/syllabus-parsing/source-extractor";

export const dynamic = "force-dynamic";
const MAX_BYTES = 20 * 1024 * 1024;

export async function POST(request: Request) {
  try {
    const user = await requireAuthenticatedUser([Role.ADMIN, Role.TEACHER]);
    if (!(await canManageAccreditation(user))) {
      return apiError("无权使用教学大纲汇总拆分功能", 403);
    }

    const form = await request.formData();
    const file = form.get("file");
    const workspaceId = String(form.get("workspaceId") ?? "").trim();
    const cycleId = String(form.get("cycleId") ?? "").trim();
    const commitFiles = String(form.get("commit") ?? "") === "1";

    if (!workspaceId || !cycleId) {
      return apiError("缺少 workspaceId 或 cycleId", 400);
    }
    if (!(file instanceof File) || file.size < 1 || file.size > MAX_BYTES) {
      return apiError("请上传 20 MB 以内的 PDF、Word (.doc/.docx) 或 Markdown/TXT 大纲汇总文件", 400);
    }
    if (!/\.(pdf|docx?|md|txt)$/iu.test(file.name)) {
      return apiError("仅支持 PDF、Word (.doc/.docx)、Markdown (.md) 或 TXT 大纲汇总文档", 400);
    }

    const payload = await readAccreditation(user, workspaceId, cycleId);
    const ws = payload.workspace;
    if (!ws?.manager) {
      return apiError("无权操作该专业的教学大纲", 403);
    }
    const cycle = ws.state.cycles.find((c) => c.id === cycleId) ?? ws.state.cycles[0];
    if (!cycle) return apiError("未找到对应届次", 404);

    const plan = resolveCyclePlan(ws.state, cycle);
    const buffer = Buffer.from(await file.arrayBuffer());
    let rawText = "";
    if (/\.(md|txt)$/iu.test(file.name)) {
      rawText = buffer.toString("utf8").replace(/^\uFEFF/u, "");
    } else {
      const extracted = await extractSyllabusText(buffer, file.name);
      rawText = extracted.pages.map((p) => p.text).join("\n\n");
    }

    const items = splitSyllabusBundleText(
      rawText,
      plan.courses.map((c) => c.name),
    );
    if (!items.length) {
      return apiError(
        "未在汇总文档中识别到可拆分的课程大纲章节（请确认包含「《课程名》教学大纲」或「课程名称：xxx」等分节标题）",
        422,
      );
    }

    if (commitFiles) {
      for (const item of items) {
        if (!item.matchedCourse) continue;
        await saveAccreditationDocument({
          workspaceId,
          cycleId: cycle.id,
          kind: "syllabus",
          courseName: item.matchedCourse,
          fileName: `${item.matchedCourse}-${plan.version}-教学大纲.md`,
          buffer: Buffer.from(item.content, "utf8"),
          mimeType: "text/markdown; charset=utf-8",
          textPreview: item.content.slice(0, 6000),
          fromBundle: true,
        });
      }
    }

    return apiSuccess(
      {
        fileName: file.name,
        totalSections: items.length,
        matchedCount: items.filter((i) => Boolean(i.matchedCourse)).length,
        items,
      },
      200,
      { "Cache-Control": "private, no-store" },
    );
  } catch (error) {
    return accreditationFailure(error);
  }
}
