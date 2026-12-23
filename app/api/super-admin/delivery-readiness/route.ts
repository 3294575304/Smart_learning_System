import { Role } from "@prisma/client";

import { apiSuccess } from "@/lib/api-response";
import {
  dashboardApiError,
  privateNoStoreHeaders,
} from "@/services/admin/dashboard/errors";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import {
  formatDeliveryReportMarkdown,
  getDeliveryReadinessReport,
} from "@/services/system-health/delivery-check";

export async function GET(request: Request) {
  try {
    await requireAuthenticatedUser([Role.SUPER_ADMIN]);
    const report = await getDeliveryReadinessReport();
    const format = new URL(request.url).searchParams.get("format");
    if (format === "markdown") {
      const stamp = report.checkedAt.slice(0, 10).replaceAll("-", "");
      return new Response(formatDeliveryReportMarkdown(report), {
        status: 200,
        headers: {
          ...privateNoStoreHeaders,
          "Content-Type": "text/markdown; charset=utf-8",
          "Content-Disposition": `attachment; filename="delivery-readiness-${stamp}.md"`,
        },
      });
    }
    return apiSuccess(report, 200, privateNoStoreHeaders);
  } catch (error: unknown) {
    return dashboardApiError(error);
  }
}
