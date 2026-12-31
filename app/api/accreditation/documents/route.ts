import { Role } from "@prisma/client";
import { apiError, apiSuccess } from "@/lib/api-response";
import { canManageAccreditation } from "@/services/accreditation/access";
import {
  buildSyllabusBundleMarkdown,
  buildSyllabusBundleZip,
  listCycleSyllabusDocuments,
  readAccreditationDocument,
  renderCourseSyllabusMarkdown,
  saveAccreditationDocument,
  type CourseSyllabusInfo,
} from "@/services/accreditation/document-store";
import {
  normalizeCourseName,
  resolveCyclePlan,
} from "@/services/accreditation/helpers";
import { accreditationFailure } from "@/services/accreditation/http";
import { readAccreditation } from "@/services/accreditation/service";
import { requireAuthenticatedUser } from "@/services/auth/authorization";

export const dynamic = "force-dynamic";
const MAX_BYTES = 20 * 1024 * 1024;

function contentDisposition(fileName: string): string {
  const ascii = fileName.replace(/[^\x20-\x7E]/gu, "_").replace(/"/gu, "");
  return `attachment; filename="${ascii || "download"}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

export async function GET(request: Request) {
  try {
    const user = await requireAuthenticatedUser([Role.ADMIN, Role.TEACHER]);
    const url = new URL(request.url);
    const workspaceId = url.searchParams.get("workspaceId")?.trim() ?? "";
    const cycleId = url.searchParams.get("cycleId")?.trim() ?? "";
    const kind = url.searchParams.get("kind")?.trim() ?? "";
    const courseName = url.searchParams.get("courseName")?.trim() ?? "";

    if (!workspaceId || !cycleId) {
      return apiError("缺少 workspaceId 或 cycleId 参数", 400);
    }

    const payload = await readAccreditation(user, workspaceId, cycleId);
    const ws = payload.workspace;
    if (!ws) return apiError("未找到对应专业工作区", 404);
    const cycle = ws.state.cycles.find((c) => c.id === cycleId) ?? ws.state.cycles[0];
    if (!cycle) return apiError("未找到对应届次", 404);

    const plan = resolveCyclePlan(ws.state, cycle);
    const courseInfos: CourseSyllabusInfo[] = plan.courses.map((c) => ({
      name: c.name,
      category: c.category,
      teacher: c.teacher,
      syllabusName: c.syllabusName,
      syllabusSummary: c.syllabusSummary,
      syllabusUploadedAt: c.syllabusUploadedAt,
      goals: c.goals,
      linkedPoints: plan.points
        .filter((p) => p.supports.some((s) => s.course === c.name))
        .map((p) => p.id),
    }));

    if (kind === "plan-preview") {
      const stored = await readAccreditationDocument({
        workspaceId,
        cycleId: cycle.id,
        kind: "plan",
      });
      return apiSuccess(
        {
          hasOriginalFile: Boolean(stored),
          fileName: stored?.meta.fileName || plan.source || `${plan.name}-${plan.version}培养方案`,
          size: stored?.meta.size ?? null,
          updatedAt: stored?.meta.updatedAt ?? null,
          version: plan.version,
          threshold: plan.threshold,
          requirements: plan.requirements,
          pointCount: plan.points.length,
          courseCount: plan.courses.length,
          textPreview: stored?.meta.textPreview ?? "",
        },
        200,
        { "Cache-Control": "private, no-store" },
      );
    }

    if (kind === "plan-download") {
      const stored = await readAccreditationDocument({
        workspaceId,
        cycleId: cycle.id,
        kind: "plan",
      });
      if (stored) {
        return new Response(new Uint8Array(stored.buffer), {
          status: 200,
          headers: {
            "Content-Type": stored.meta.mimeType,
            "Content-Disposition": contentDisposition(stored.meta.fileName),
            "Cache-Control": "private, no-store",
          },
        });
      }
      const jsonText = JSON.stringify(plan, null, 2);
      const fallbackName = `${plan.name}-${cycle.name}-${plan.version}-培养方案.json`;
      return new Response(jsonText, {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": contentDisposition(fallbackName),
          "Cache-Control": "private, no-store",
        },
      });
    }

    if (kind === "syllabus-preview") {
      if (!courseName) return apiError("缺少 courseName 参数", 400);
      const target = courseInfos.find(
        (c) => normalizeCourseName(c.name) === normalizeCourseName(courseName),
      );
      if (!target) return apiError("未找到对应课程", 404);
      const stored = await readAccreditationDocument({
        workspaceId,
        cycleId: cycle.id,
        kind: "syllabus",
        courseName: target.name,
      });
      return apiSuccess(
        {
          courseName: target.name,
          hasOriginalFile: Boolean(stored),
          fileName: stored?.meta.fileName || target.syllabusName || `${target.name}-教学大纲.md`,
          size: stored?.meta.size ?? null,
          updatedAt: stored?.meta.updatedAt || target.syllabusUploadedAt || null,
          fromBundle: stored?.meta.fromBundle ?? false,
          summary: target.syllabusSummary ?? "",
          goals: target.goals,
          linkedPoints: target.linkedPoints ?? [],
          markdown: renderCourseSyllabusMarkdown(target, stored?.meta ?? null, "#"),
        },
        200,
        { "Cache-Control": "private, no-store" },
      );
    }

    if (kind === "syllabus-download") {
      if (!courseName) return apiError("缺少 courseName 参数", 400);
      const target = courseInfos.find(
        (c) => normalizeCourseName(c.name) === normalizeCourseName(courseName),
      );
      if (!target) return apiError("未找到对应课程", 404);
      const stored = await readAccreditationDocument({
        workspaceId,
        cycleId: cycle.id,
        kind: "syllabus",
        courseName: target.name,
      });
      if (stored) {
        return new Response(new Uint8Array(stored.buffer), {
          status: 200,
          headers: {
            "Content-Type": stored.meta.mimeType,
            "Content-Disposition": contentDisposition(stored.meta.fileName),
            "Cache-Control": "private, no-store",
          },
        });
      }
      const md = renderCourseSyllabusMarkdown(target, null, "#");
      const fallbackName = `${target.name}-${plan.version}-教学大纲.md`;
      return new Response("\uFEFF" + md, {
        status: 200,
        headers: {
          "Content-Type": "text/markdown; charset=utf-8",
          "Content-Disposition": contentDisposition(fallbackName),
          "Cache-Control": "private, no-store",
        },
      });
    }

    if (kind === "bundle-preview") {
      const storedList = await listCycleSyllabusDocuments(workspaceId, cycle.id);
      const storedMap = new Map(
        storedList
          .filter((m) => m.courseName)
          .map((m) => [normalizeCourseName(m.courseName!), m]),
      );
      const markdown = buildSyllabusBundleMarkdown({
        majorName: plan.name,
        cycleName: cycle.name,
        version: plan.version,
        courses: courseInfos,
        storedMap,
      });
      const items = courseInfos
        .filter(
          (c) =>
            Boolean(c.syllabusName) ||
            c.goals.length > 0 ||
            storedMap.has(normalizeCourseName(c.name)),
        )
        .map((c) => {
          const meta = storedMap.get(normalizeCourseName(c.name));
          return {
            courseName: c.name,
            fileName: meta?.fileName || c.syllabusName || `${c.name}-教学大纲.md`,
            hasOriginalFile: Boolean(meta),
            fromBundle: meta?.fromBundle ?? false,
            goalCount: c.goals.length,
          };
        });
      return apiSuccess(
        {
          totalCourses: courseInfos.length,
          includedCount: items.length,
          items,
          markdown,
        },
        200,
        { "Cache-Control": "private, no-store" },
      );
    }

    if (kind === "bundle-doc") {
      const storedList = await listCycleSyllabusDocuments(workspaceId, cycle.id);
      const storedMap = new Map(
        storedList
          .filter((m) => m.courseName)
          .map((m) => [normalizeCourseName(m.courseName!), m]),
      );
      const markdown = buildSyllabusBundleMarkdown({
        majorName: plan.name,
        cycleName: cycle.name,
        version: plan.version,
        courses: courseInfos,
        storedMap,
      });
      const fileName = `${plan.name}-${cycle.name}-${plan.version}-教学大纲汇总.md`;
      return new Response("\uFEFF" + markdown, {
        status: 200,
        headers: {
          "Content-Type": "text/markdown; charset=utf-8",
          "Content-Disposition": contentDisposition(fileName),
          "Cache-Control": "private, no-store",
        },
      });
    }

    if (kind === "bundle-zip") {
      const { buffer } = await buildSyllabusBundleZip({
        workspaceId,
        cycleId: cycle.id,
        majorName: plan.name,
        cycleName: cycle.name,
        version: plan.version,
        courses: courseInfos,
      });
      const fileName = `${plan.name}-${cycle.name}-${plan.version}-分课教学大纲.zip`;
      return new Response(new Uint8Array(buffer), {
        status: 200,
        headers: {
          "Content-Type": "application/zip",
          "Content-Disposition": contentDisposition(fileName),
          "Cache-Control": "private, no-store",
        },
      });
    }

    return apiError("不支持的文档操作类型", 400);
  } catch (error) {
    return accreditationFailure(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireAuthenticatedUser([Role.ADMIN, Role.TEACHER]);
    if (!(await canManageAccreditation(user))) {
      return apiError("无权保存工程认证文档", 403);
    }

    const form = await request.formData();
    const workspaceId = String(form.get("workspaceId") ?? "").trim();
    const cycleId = String(form.get("cycleId") ?? "").trim();
    const kind = String(form.get("kind") ?? "").trim();
    const courseName = String(form.get("courseName") ?? "").trim();
    const textPreview = String(form.get("textPreview") ?? "").trim();
    const file = form.get("file");

    if (!workspaceId || !cycleId) {
      return apiError("缺少 workspaceId 或 cycleId", 400);
    }
    if (kind !== "plan" && kind !== "syllabus") {
      return apiError("kind 仅支持 plan 或 syllabus", 400);
    }
    if (kind === "syllabus" && !courseName) {
      return apiError("保存教学大纲原件必须指定 courseName", 400);
    }
    if (!(file instanceof File) || file.size < 1 || file.size > MAX_BYTES) {
      return apiError("请上传 20 MB 以内的有效文档文件", 400);
    }

    // 校验当前用户对该专业有管理权限
    const payload = await readAccreditation(user, workspaceId, cycleId);
    if (!payload.workspace?.manager) {
      return apiError("无权修改该专业认证文档", 403);
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const meta = await saveAccreditationDocument({
      workspaceId,
      cycleId,
      kind,
      courseName: kind === "syllabus" ? courseName : undefined,
      fileName: file.name,
      buffer,
      mimeType: file.type || undefined,
      textPreview: textPreview || undefined,
    });

    return apiSuccess(meta, 200, { "Cache-Control": "private, no-store" });
  } catch (error) {
    return accreditationFailure(error);
  }
}
