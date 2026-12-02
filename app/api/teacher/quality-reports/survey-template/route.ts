import { Role } from "@prisma/client";

import { qualityReportApiError } from "@/lib/quality-report-api";
import { requireAuthenticatedUser } from "@/services/auth/authorization";

const templateRows = [
  "指标类型,指标编码,指标名称,样本数,量表均值",
  "总体,,课程总体评价,20,4.3",
  "目标,OBJ-1,课程目标一,20,4.2",
  "维度,,教学组织,20,4.5",
  "主题,,增加实践案例,6,",
];

export async function GET() {
  try {
    await requireAuthenticatedUser([Role.TEACHER]);
    return new Response(`\uFEFF${templateRows.join("\r\n")}\r\n`, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="survey-summary-template.csv"; filename*=UTF-8''${encodeURIComponent("问卷汇总模板.csv")}`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return qualityReportApiError(error);
  }
}
