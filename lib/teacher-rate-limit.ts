import { NextResponse } from "next/server";

export type TeacherRateLimitPolicyKey =
  | "ai_diagnosis"
  | "ai_assistant"
  | "ai_question_batch"
  | "question_import_preview"
  | "exam_paper_upload"
  | "gradebook_export"
  | "quality_report_generate";

export interface TeacherRateLimitPolicy {
  limit: number;
  windowMs: number;
  label: string;
}

export const TEACHER_RATE_LIMIT_POLICIES: Record<
  TeacherRateLimitPolicyKey,
  TeacherRateLimitPolicy
> = {
  ai_diagnosis: {
    limit: 8,
    windowMs: 60_000,
    label: "AI 课程诊断",
  },
  ai_assistant: {
    limit: 20,
    windowMs: 60_000,
    label: "AI 教学助手",
  },
  ai_question_batch: {
    limit: 6,
    windowMs: 60_000,
    label: "AI 批量出题",
  },
  question_import_preview: {
    limit: 12,
    windowMs: 60_000,
    label: "题库文件导入解析",
  },
  exam_paper_upload: {
    limit: 8,
    windowMs: 60_000,
    label: "试卷文件上传解析",
  },
  gradebook_export: {
    limit: 10,
    windowMs: 60_000,
    label: "形成性评价数据导出",
  },
  quality_report_generate: {
    limit: 6,
    windowMs: 60_000,
    label: "教学质量报告生成",
  },
};

export interface TeacherRateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
}

const MAX_TRACKED_BUCKETS = 1_000;
const globalBuckets = globalThis as typeof globalThis & {
  __zhixueTeacherRateLimitBuckets?: Map<string, number[]>;
};

function getBuckets(): Map<string, number[]> {
  if (!globalBuckets.__zhixueTeacherRateLimitBuckets) {
    globalBuckets.__zhixueTeacherRateLimitBuckets = new Map();
  }
  return globalBuckets.__zhixueTeacherRateLimitBuckets;
}

function pruneBuckets(buckets: Map<string, number[]>, now: number) {
  if (buckets.size <= MAX_TRACKED_BUCKETS) return;
  for (const [key, timestamps] of buckets) {
    if (timestamps.length === 0 || now - timestamps[timestamps.length - 1]! > 300_000) {
      buckets.delete(key);
    }
  }
}

export function checkTeacherRateLimit(
  teacherId: string,
  policyKey: TeacherRateLimitPolicyKey,
  now = Date.now(),
): TeacherRateLimitResult {
  const policy = TEACHER_RATE_LIMIT_POLICIES[policyKey];
  const buckets = getBuckets();
  pruneBuckets(buckets, now);

  const key = `${policyKey}:${teacherId}`;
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

export function enforceTeacherRateLimit(
  teacherId: string,
  policyKey: TeacherRateLimitPolicyKey,
): NextResponse | null {
  const result = checkTeacherRateLimit(teacherId, policyKey);
  if (result.allowed) return null;

  const policy = TEACHER_RATE_LIMIT_POLICIES[policyKey];
  return NextResponse.json(
    {
      success: false,
      code: "RATE_LIMITED",
      error: `${policy.label}操作过于频繁，请 ${result.retryAfterSec} 秒后再试。`,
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

export function resetTeacherRateLimitBuckets() {
  getBuckets().clear();
}
