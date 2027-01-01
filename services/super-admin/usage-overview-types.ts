/** 已发送请求单独计数，拦截不计入 calls、计量缺失和耗时。 */
export interface UsageMetrics {
  calls: number;
  returned: number;
  failed: number;
  rejected: number;
  quotaHits: number;
  tokens: number;
  unmetered: number;
  /** 全部已发请求缺少用量时为 null。 */
  cost: number | null;
  p95Ms: number | null;
  avgLatencyMs?: number | null;
}
export interface UsageFeature extends UsageMetrics {
  capability: string;
  label: string;
}
export interface UsageBreakdown extends UsageMetrics {
  /** 北京时间，补齐空档。 */
  daily: { date: string; calls: number; failed: number }[];
  hourly: { hour: number; calls: number; failed: number }[];
  errors: { code: string; label: string; count: number }[];
}
export interface UsageSchool extends UsageMetrics {
  /** null 表示未绑定或学校已不存在，单列统计。 */
  schoolId: string | null;
  name: string;
  /** 统计期内有审计记录的不同账号，按账号当前归属。 */
  activeUsers: number;
  reports: number;
  drafted: number;
  fallback: number;
  features: UsageFeature[];
}
export interface UsageOverview {
  generatedAt: string;
  costPerMillion: number;
  quotaMode: "off" | "shadow" | "enforce";
  totals: UsageBreakdown;
  schools: UsageSchool[];
  features: (UsageFeature & UsageBreakdown)[];
}
