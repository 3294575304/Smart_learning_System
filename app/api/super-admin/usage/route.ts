import { usageEndpoint } from "@/lib/usage-api";
import { usageRangeSchema } from "@/services/super-admin/usage-range";
import { getUsageOverview } from "@/services/super-admin/usage-overview";

export const GET = usageEndpoint(usageRangeSchema, getUsageOverview);
