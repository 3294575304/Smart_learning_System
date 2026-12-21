import assert from "node:assert/strict";
import test from "node:test";

import {
  checkTeacherRateLimit,
  resetTeacherRateLimitBuckets,
  TEACHER_RATE_LIMIT_POLICIES,
} from "@/lib/teacher-rate-limit";

test("checkTeacherRateLimit allows up to policy limit and blocks excess requests", () => {
  resetTeacherRateLimitBuckets();
  const limit = TEACHER_RATE_LIMIT_POLICIES.ai_question_batch.limit;
  const base = 1_700_000_000_000;

  for (let i = 0; i < limit; i++) {
    const res = checkTeacherRateLimit("teacher-1", "ai_question_batch", base + i * 100);
    assert.equal(res.allowed, true);
    assert.equal(res.remaining, limit - i - 1);
  }

  const blocked = checkTeacherRateLimit("teacher-1", "ai_question_batch", base + 1_000);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.ok(blocked.retryAfterSec >= 1);

  // Other teachers and other policies remain isolated.
  assert.equal(
    checkTeacherRateLimit("teacher-2", "ai_question_batch", base + 1_000).allowed,
    true,
  );
  assert.equal(
    checkTeacherRateLimit("teacher-1", "gradebook_export", base + 1_000).allowed,
    true,
  );
});

test("checkTeacherRateLimit resets after sliding window expires", () => {
  resetTeacherRateLimitBuckets();
  const policy = TEACHER_RATE_LIMIT_POLICIES.quality_report_generate;
  const base = 1_700_000_000_000;

  for (let i = 0; i < policy.limit; i++) {
    assert.equal(
      checkTeacherRateLimit("teacher-window", "quality_report_generate", base + i * 10).allowed,
      true,
    );
  }
  assert.equal(
    checkTeacherRateLimit("teacher-window", "quality_report_generate", base + 500).allowed,
    false,
  );

  // After window expires, requests are allowed again.
  const afterWindow = checkTeacherRateLimit(
    "teacher-window",
    "quality_report_generate",
    base + policy.windowMs + 100,
  );
  assert.equal(afterWindow.allowed, true);
  assert.equal(afterWindow.remaining, policy.limit - 1);
});
