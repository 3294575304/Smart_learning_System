import { Role } from "@prisma/client";
import { apiSuccess, apiError } from "@/lib/api-response";
import { qualityReportApiError } from "@/lib/quality-report-api";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import { getPilotAIProvider } from "@/services/ai/gateway";
import {
  issueContextSchema,
  selectTeachingIssues,
} from "@/services/quality-reports/issue-selection";

export async function POST(request: Request) {
  try {
    const teacher = await requireAuthenticatedUser([Role.TEACHER]);
    if (Number(request.headers.get("content-length") ?? 0) > 30000)
      return apiError("课程总结过长", 413);
    const parsed = issueContextSchema.safeParse(
      await request.json().catch(() => null),
    );
    if (!parsed.success) return apiError("课程总结无效", 400);
    const { provider } = await getPilotAIProvider({
      capability: "quality_report",
      actorId: teacher.id,
      requestId: crypto.randomUUID(),
    });
    const result = provider
      ? await selectTeachingIssues(provider, parsed.data.context).catch(
          (error: unknown) => {
            console.warn(
              "history-issues: selection failed",
              error instanceof Error ? error.name : "unknown",
            );
            return null;
          },
        )
      : null;
    return apiSuccess({ selection: result }, 200, {
      "Cache-Control": "private, no-store",
    });
  } catch (error) {
    return qualityReportApiError(error);
  }
}
