import { Role } from "@prisma/client";

import { studentImportApiError } from "@/lib/student-import-api";
import { requireAuthenticatedUser } from "@/services/auth/authorization";

export async function GET() {
  try {
    await requireAuthenticatedUser([Role.TEACHER]);
    const content = "\uFEFF学号,姓名\r\n";
    return new Response(content, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent("学生名单系统通用模板.csv")}`,
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error: unknown) {
    return studentImportApiError(error);
  }
}
