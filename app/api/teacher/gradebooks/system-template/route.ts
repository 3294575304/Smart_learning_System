import { Role } from "@prisma/client";

import { gradebookApiError } from "@/lib/gradebook-api";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import { getSystemGradeImportTemplateDownload } from "@/services/gradebook/grade-import-service";

import { gradebookIdSchema } from "@/services/gradebook/schemas";

export async function GET(request: Request) {
  try {
    const teacher = await requireAuthenticatedUser([Role.TEACHER]);
    const id = new URL(request.url).searchParams.get("gradebookId");
    const file = await getSystemGradeImportTemplateDownload(
      id === null
        ? undefined
        : { teacherId: teacher.id, gradebookId: gradebookIdSchema.parse(id) },
    );
    return new Response(new Uint8Array(file.data), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error: unknown) {
    return gradebookApiError(error);
  }
}
