import { usageEndpoint } from "@/lib/usage-api";
import { usageReportSchema } from "@/services/super-admin/usage-reports-schema";
import { getUsageReports } from "@/services/super-admin/usage-reports";

export const GET = usageEndpoint(usageReportSchema, getUsageReports);
