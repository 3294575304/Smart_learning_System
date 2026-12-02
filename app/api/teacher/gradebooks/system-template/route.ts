import { Role } from "@prisma/client";

import { gradebookApiError } from "@/lib/gradebook-api";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import { getSystemGradeImportTemplateDownload } from "@/services/gradebook/grade-import-service";

export async function GET() {
  try {
    await requireAuthenticatedUser([Role.TEACHER]);
    const file = await getSystemGradeImportTemplateDownload();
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
