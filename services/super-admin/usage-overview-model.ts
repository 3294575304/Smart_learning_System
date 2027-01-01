import { formatCapabilityLabel } from "@/services/ai/governance-metrics";
import type { AIProviderErrorCode } from "@/services/ai/provider";
import { beijingDay } from "./usage-range";
import type {
  UsageBreakdown,
  UsageFeature,
  UsageMetrics,
  UsageOverview,
  UsageSchool,
} from "./usage-overview-types";

export interface MetricRow extends Omit<UsageMetrics, "calls" | "cost"> {
  schoolId: string | null;
  allSchools: boolean;
  capability: string | null;
}
export interface BucketRow {
  capability: string;
  dayIndex: number | null;
  hour: number | null;
  code: string | null;
  calls: number;
  failed: number;
}
export type ActivityRow = Pick<
  UsageSchool,
  "schoolId" | "activeUsers" | "reports" | "drafted" | "fallback"
>;

const errors: Record<AIProviderErrorCode | "OTHER", string> = {
  PROVIDER_NOT_CONFIGURED: "模型未配置",
  PROVIDER_UNAUTHORIZED: "鉴权失败",
  PROVIDER_FORBIDDEN: "访问受限",
  PROVIDER_MODEL_NOT_FOUND: "模型不可用",
  PROVIDER_RATE_LIMITED: "服务商限流",
  PROVIDER_LOCAL_QUOTA_EXCEEDED: "本地额度不足",
  PROVIDER_TIMEOUT: "请求超时",
  PROVIDER_HTTP_ERROR: "服务响应错误",
  PROVIDER_EMPTY_RESPONSE: "响应为空",
  PROVIDER_UNREADABLE_RESPONSE: "响应无法读取",
  PROVIDER_BAD_RESPONSE: "响应格式错误",
  PROVIDER_SCHEMA_INVALID: "结构校验失败",
  PROVIDER_UNAVAILABLE: "服务不可用",
  OTHER: "其他失败",
};
function addBucket(target: UsageBreakdown, row: BucketRow) {
  if (row.code !== null) {
    // 保留可公开的稳定分类，不透传供应商原始错误。
    const code = Object.hasOwn(errors, row.code)
      ? (row.code as keyof typeof errors)
      : "OTHER";
    const current = target.errors.find((error) => error.code === code);
    if (current) current.count += row.failed;
    else target.errors.push({ code, label: errors[code], count: row.failed });
    return;
  }
  const entry =
    row.dayIndex !== null
      ? target.daily[row.dayIndex]
      : row.hour !== null
        ? target.hourly[row.hour]
        : undefined;
  if (entry) {
    entry.calls += row.calls;
    entry.failed += row.failed;
  }
}

function metrics(row: MetricRow | undefined, price: number): UsageMetrics {
  const {
    returned = 0,
    failed = 0,
    rejected = 0,
    quotaHits = 0,
    tokens = 0,
    unmetered = 0,
    p95Ms = null,
    avgLatencyMs = null,
  } = row ?? {};
  const calls = returned + failed;
  return {
    calls,
    returned,
    failed,
    rejected,
    quotaHits,
    tokens,
    unmetered,
    p95Ms,
    avgLatencyMs,
    cost: calls && calls === unmetered ? null : (tokens / 1_000_000) * price,
  };
}

const dayMs = 86_400_000;
function breakdown(
  start: Date,
  end: Date,
  values: UsageMetrics,
): UsageBreakdown {
  return {
    ...values,
    daily: Array.from(
      { length: (end.getTime() - start.getTime()) / dayMs },
      (_, i) => ({
        date: beijingDay(start, i),
        calls: 0,
        failed: 0,
      }),
    ),
    hourly: Array.from({ length: 24 }, (_, hour) => ({
      hour,
      calls: 0,
      failed: 0,
    })),
    errors: [],
  };
}

function byUsage(a: UsageFeature, b: UsageFeature) {
  return (
    b.calls - a.calls ||
    b.rejected - a.rejected ||
    a.capability.localeCompare(b.capability)
  );
}

export function buildUsageOverview(input: {
  schools: { id: string; name: string }[];
  metrics: MetricRow[];
  buckets: BucketRow[];
  activity: ActivityRow[];
  start: Date;
  end: Date;
  costPerMillion: number;
  quotaMode: UsageOverview["quotaMode"];
}): UsageOverview {
  const { start, end, costPerMillion, quotaMode } = input;
  const empty = metrics(undefined, costPerMillion);
  const totals = breakdown(start, end, empty);
  const schools = new Map<string | null, UsageSchool>();
  function register(schoolId: string | null, name: string) {
    const school: UsageSchool = {
      schoolId,
      name,
      ...empty,
      activeUsers: 0,
      reports: 0,
      drafted: 0,
      fallback: 0,
      features: [],
    };
    schools.set(schoolId, school);
    return school;
  }
  for (const s of input.schools) register(s.id, s.name);
  const schoolFor = (id: string | null) =>
    schools.get(id) ?? schools.get(null) ?? register(null, "未关联学校");
  for (const entry of input.activity) {
    const school = schoolFor(entry.schoolId);
    school.activeUsers += entry.activeUsers;
    school.reports += entry.reports;
    school.drafted += entry.drafted;
    school.fallback += entry.fallback;
  }
  const features = new Map<string, UsageFeature & UsageBreakdown>();
  for (const row of input.metrics) {
    const { capability, schoolId, allSchools } = row;
    const values = metrics(row, costPerMillion);
    if (capability === null) {
      Object.assign(allSchools ? totals : schoolFor(schoolId), values);
    } else {
      const feature = {
        capability,
        label: formatCapabilityLabel(capability),
        ...values,
      };
      if (allSchools)
        features.set(capability, {
          ...feature,
          ...breakdown(start, end, values),
        });
      else schoolFor(schoolId).features.push(feature);
    }
  }
  for (const row of input.buckets) {
    const feature = features.get(row.capability);
    if (feature) addBucket(feature, row);
    addBucket(totals, row);
  }
  for (const school of schools.values()) school.features.sort(byUsage);
  for (const b of [totals, ...features.values()])
    b.errors.sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
  return {
    generatedAt: new Date().toISOString(),
    costPerMillion,
    quotaMode,
    totals,
    schools: Array.from(schools.values()),
    features: Array.from(features.values()).sort(byUsage),
  };
}
