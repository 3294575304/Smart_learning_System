import { readSyllabi } from "@/services/accreditation/syllabus-tables";
import { Role } from "@prisma/client";
import { apiError, apiSuccess } from "@/lib/api-response";
import { canManageAccreditation } from "@/services/accreditation/access";
import { parseCourseSyllabusWithAI } from "@/services/accreditation/ai-parser";
import { accreditationFailure } from "@/services/accreditation/http";
import { requireAuthenticatedUser } from "@/services/auth/authorization";

export const dynamic = "force-dynamic";
const MAX_BYTES = 20 * 1024 * 1024;

export async function POST(request: Request) {
  try {
    const user = await requireAuthenticatedUser([Role.ADMIN, Role.TEACHER]);
    if (!(await canManageAccreditation(user))) {
      return apiError("无权使用教学大纲 AI 解析", 403);
    }

    const formData = await request.formData();
    const file = formData.get("file");
    const courseName = String(formData.get("courseName") ?? "").trim();

    if (!(file instanceof File) || file.size < 1) {
      return apiError("请上传有效的 PDF 或 Word (.doc/.docx) 教学大纲", 400);
    }
    if (file.size > MAX_BYTES) {
      return apiError("文件体积不能超过 20MB", 400);
    }
    if (!/\.(pdf|docx?)$/iu.test(file.name)) {
      return apiError(
        "仅支持文本型 PDF 或 Word (.doc / .docx) 教学大纲文档",
        400,
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    if (formData.get("mode") === "matrix") {
      if (!/\.docx$/i.test(file.name))
        return apiError("批量提取目标对应表请上传 DOCX 大纲。", 400);
      const items = readSyllabi(buffer, file.name);
      if (!items.length)
        return apiError(
          "未找到课程目标与指标点对应表，请检查表头和编号。",
          422,
        );
      return apiSuccess(items, 200, { "Cache-Control": "private, no-store" });
    }
    const parsed = await parseCourseSyllabusWithAI(
      buffer,
      file.name,
      courseName,
    );
    return apiSuccess(parsed, 200, { "Cache-Control": "private, no-store" });
  } catch (error) {
    return accreditationFailure(error);
  }
}
