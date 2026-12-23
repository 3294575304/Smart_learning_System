import assert from "node:assert/strict";
import test from "node:test";

import {
  buildTeacherDashboardCacheKey,
  clearTeacherDashboardCache,
  getCachedTeacherDashboard,
  setCachedTeacherDashboard,
} from "@/services/dashboard/teacher-dashboard-cache";
import { notifyWorkspace } from "@/services/dashboard/workspace-events";

test("教师工作台缓存支持命中、TTL 过期与 notifyWorkspace 按教师精确失效", () => {
  clearTeacherDashboardCache();

  const keyA = buildTeacherDashboardCacheKey("teacher-a", { courseId: "c1" });
  const keyB = buildTeacherDashboardCacheKey("teacher-b", { courseId: "c2" });

  setCachedTeacherDashboard("teacher-a", keyA, { ok: "A" }, 1_000, 15_000);
  setCachedTeacherDashboard("teacher-b", keyB, { ok: "B" }, 1_000, 15_000);

  assert.deepEqual(getCachedTeacherDashboard(keyA, 5_000), { ok: "A" });
  assert.deepEqual(getCachedTeacherDashboard(keyB, 5_000), { ok: "B" });

  // notifyWorkspace 仅清除 teacher-a 的缓存，不影响 teacher-b
  notifyWorkspace("teacher-a");
  assert.equal(getCachedTeacherDashboard(keyA, 5_000), null);
  assert.deepEqual(getCachedTeacherDashboard(keyB, 5_000), { ok: "B" });

  // 超过 TTL 后自动失效
  assert.equal(getCachedTeacherDashboard(keyB, 17_000), null);
});
