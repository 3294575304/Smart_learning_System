import { Role } from "@prisma/client";
import { qualityReportApiError } from "@/lib/quality-report-api";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import { getSystemReportTemplateDownload } from "@/services/quality-reports/template-service";

export async function GET() {
  try {
    await requireAuthenticatedUser([Role.TEACHER]);
    const file = await getSystemReportTemplateDownload();
    return new Response(new Uint8Array(file.data), {
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
        "Cache-Control": "private, no-store, max-age=0",
      },
    });
  } catch (error) {
    return qualityReportApiError(error);
  }
}
