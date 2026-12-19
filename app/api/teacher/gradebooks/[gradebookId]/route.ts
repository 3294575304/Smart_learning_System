import { Role } from "@prisma/client";

import { apiError, apiSuccess } from "@/lib/api-response";
import { gradebookApiError } from "@/lib/gradebook-api";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import { getLegacyImportedComponentScores } from "@/services/gradebook/grade-import-service";
import { gradebookIdSchema } from "@/services/gradebook/schemas";
import { getTeacherGradebookWorkspace } from "@/services/gradebook/service";

interface RouteContext {
  params: Promise<{ gradebookId: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  const id = gradebookIdSchema.safeParse((await context.params).gradebookId);
  if (!id.success) return apiError("形成性评价数据 ID 格式无效", 400);
  try {
    const teacher = await requireAuthenticatedUser([Role.TEACHER]);
    const workspace = await getTeacherGradebookWorkspace(teacher.id, id.data);
    const overrideIds = workspace.students.flatMap(({ latestGrade }) => {
      const snapshot = latestGrade?.inputSnapshotJson;
      if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot))
        return [];
      const override = snapshot.override;
      if (!override || typeof override !== "object" || Array.isArray(override))
        return [];
      return typeof override.revisionId === "string"
        ? [override.revisionId]
        : [];
    });
    const legacyScores = await getLegacyImportedComponentScores(
      teacher.id,
      id.data,
      overrideIds,
    );
    return apiSuccess({
      ...workspace,
      students: workspace.students.map((student) => ({
        ...student,
        importedComponentScores: legacyScores[student.id],
      })),
    });
  } catch (error: unknown) {
    return gradebookApiError(error);
  }
}
