import assert from "node:assert/strict";
import test from "node:test";

import {
  STUDENT_RATE_LIMIT_POLICIES,
  checkStudentRateLimit,
  enforceStudentRateLimit,
  resetStudentRateLimitBuckets,
} from "../../lib/student-rate-limit";

test("学生端滑动窗口限流按学生与策略隔离并在窗口过期后自动放行", () => {
  resetStudentRateLimitBuckets();
  const base = 1_700_000_000_000;
  const { limit, windowMs } = STUDENT_RATE_LIMIT_POLICIES.growth_export;

  for (let i = 0; i < limit; i += 1) {
    const res = checkStudentRateLimit("stu-1", "growth_export", base + i * 100);
    assert.equal(res.allowed, true);
    assert.equal(res.remaining, limit - i - 1);
  }

  // 第 limit+1 次被拦截
  const blocked = checkStudentRateLimit("stu-1", "growth_export", base + 2_000);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.ok(blocked.retryAfterSec >= 1);

  // 不同学生不受影响
  const otherStudent = checkStudentRateLimit(
    "stu-2",
    "growth_export",
    base + 2_000,
  );
  assert.equal(otherStudent.allowed, true);

  // 同一学生不同策略不受影响
  const otherPolicy = checkStudentRateLimit(
    "stu-1",
    "programming_run",
    base + 2_000,
  );
  assert.equal(otherPolicy.allowed, true);

  // 窗口过期后恢复放行
  const recovered = checkStudentRateLimit(
    "stu-1",
    "growth_export",
    base + windowMs + 500,
  );
  assert.equal(recovered.allowed, true);
});

test("enforceStudentRateLimit 超限时返回 429 与 Retry-After 响应头", async () => {
  resetStudentRateLimitBuckets();
  const { limit } = STUDENT_RATE_LIMIT_POLICIES.programming_run;

  for (let i = 0; i < limit; i += 1) {
    assert.equal(enforceStudentRateLimit("stu-3", "programming_run"), null);
  }

  const denied = enforceStudentRateLimit("stu-3", "programming_run");
  assert.ok(denied !== null);
  assert.equal(denied.status, 429);
  assert.ok(Number(denied.headers.get("Retry-After")) >= 1);
  assert.equal(denied.headers.get("Cache-Control"), "private, no-store");
  const payload = (await denied.json()) as {
    success: boolean;
    code: string;
    error: string;
  };
  assert.equal(payload.success, false);
  assert.equal(payload.code, "RATE_LIMITED");
  assert.match(payload.error, /编程样例运行/);
});
