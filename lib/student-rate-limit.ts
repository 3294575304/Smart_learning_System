import { NextResponse } from "next/server";

export type StudentRateLimitPolicyKey =
  | "ai_learning_assistant"
  | "ai_study_assistant"
  | "programming_run"
  | "growth_export";

export interface StudentRateLimitPolicy {
  limit: number;
  windowMs: number;
  label: string;
}

export const STUDENT_RATE_LIMIT_POLICIES: Record<
  StudentRateLimitPolicyKey,
  StudentRateLimitPolicy
> = {
  ai_learning_assistant: {
    limit: 20,
    windowMs: 60_000,
    label: "课程 AI 答疑",
  },
  ai_study_assistant: {
    limit: 25,
    windowMs: 60_000,
    label: "学习助手",
  },
  programming_run: {
    limit: 15,
    windowMs: 60_000,
    label: "编程样例运行",
  },
  growth_export: {
    limit: 10,
    windowMs: 60_000,
    label: "成长记录导出",
  },
};

export interface StudentRateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
}

const MAX_TRACKED_BUCKETS = 2_000;
const globalBuckets = globalThis as typeof globalThis & {
  __zhixueStudentRateLimitBuckets?: Map<string, number[]>;
};

function getBuckets(): Map<string, number[]> {
  if (!globalBuckets.__zhixueStudentRateLimitBuckets) {
    globalBuckets.__zhixueStudentRateLimitBuckets = new Map();
  }
  return globalBuckets.__zhixueStudentRateLimitBuckets;
}

function pruneBuckets(buckets: Map<string, number[]>, now: number) {
  if (buckets.size <= MAX_TRACKED_BUCKETS) return;
  for (const [key, timestamps] of buckets) {
    if (
      timestamps.length === 0 ||
      now - timestamps[timestamps.length - 1]! > 300_000
    ) {
      buckets.delete(key);
    }
  }
}

export function checkStudentRateLimit(
  studentId: string,
  policyKey: StudentRateLimitPolicyKey,
  now = Date.now(),
): StudentRateLimitResult {
  const policy = STUDENT_RATE_LIMIT_POLICIES[policyKey];
  const buckets = getBuckets();
  pruneBuckets(buckets, now);

  const key = `${policyKey}:${studentId}`;
  const cutoff = now - policy.windowMs;
  const recent = (buckets.get(key) ?? []).filter((ts) => ts > cutoff);

  if (recent.length >= policy.limit) {
    const oldest = recent[0] ?? now;
    const retryAfterSec = Math.max(
      1,
      Math.ceil((oldest + policy.windowMs - now) / 1000),
    );
    buckets.set(key, recent);
    return { allowed: false, remaining: 0, retryAfterSec };
  }

  recent.push(now);
  buckets.set(key, recent);
  return {
    allowed: true,
    remaining: Math.max(0, policy.limit - recent.length),
    retryAfterSec: 0,
  };
}

export function enforceStudentRateLimit(
  studentId: string,
  policyKey: StudentRateLimitPolicyKey,
): NextResponse | null {
  const result = checkStudentRateLimit(studentId, policyKey);
  if (result.allowed) return null;

  const policy = STUDENT_RATE_LIMIT_POLICIES[policyKey];
  return NextResponse.json(
    {
      success: false,
      code: "RATE_LIMITED",
      error: `${policy.label}请求过于频繁，请 ${result.retryAfterSec} 秒后再试。`,
    },
    {
      status: 429,
      headers: {
        "Retry-After": String(result.retryAfterSec),
        "Cache-Control": "private, no-store",
      },
    },
  );
}

export function resetStudentRateLimitBuckets() {
  getBuckets().clear();
}
