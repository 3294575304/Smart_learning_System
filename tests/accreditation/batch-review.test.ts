import assert from "node:assert/strict";
import test from "node:test";
import { batchReview } from "@/services/accreditation/batch-review";
import type { Plan, State, Cycle } from "@/services/accreditation/schemas";

const plan: Plan = {
  name: "软件工程",
  version: "2023版",
  confirmed: true,
  source: "方案.pdf",
  threshold: 0.68,
  points: [],
  courses: [],
  requirements: [],
};
const pending: State["approval"] = {
  by: "major",
  status: "待审核",
  reason: "待学院审核",
};
const state: State = { ...plan, approval: pending, cycles: [], audit: [] };
function batch(id: string, custom: Partial<Cycle> = {}): Cycle {
  return {
    id,
    name: id + "级",
    submitted: {},
    scores: {},
    bindings: {},
    locked: false,
    ...custom,
  };
}

test("同一版本的两个独立批次不继承当前批次的送审或退回意见", () => {
  const a = batch("2026", { plan, planApproval: pending });
  const b = batch("2025", {
    plan: { ...plan, version: "2026版", confirmed: false },
  });
  const c = batch("2024", {
    plan: b.plan,
    planApproval: { by: "college", status: "已退回", reason: "修订 2-1" },
  });
  const original = structuredClone([state, a, b, c]);
  assert.equal(
    batchReview(state, a).identity,
    "2026级 · 软件工程 · 2023版培养方案",
  );
  assert.equal(batchReview(state, a).canUnlock, true);
  assert.equal(batchReview(state, b).key, "DRAFT");
  assert.equal(batchReview(state, b).reason, undefined);
  assert.equal(batchReview(state, b).canUnlock, false);
  assert.equal(batchReview(state, c).key, "RETURNED");
  assert.equal(batchReview(state, c).reason, "修订 2-1");
  assert.deepEqual([state, a, b, c], original);
});
test("共享旧方案仅在没有独立方案时继承审批，旧定版缺少送审凭据时提示核对", () => {
  assert.equal(batchReview(state, batch("2022")).key, "PENDING");
  const approved: State["approval"] = {
    by: "college",
    status: "已通过",
    reason: "通过",
  };
  assert.equal(
    batchReview(state, batch("2022", { plan, planApproval: approved })).key,
    "RETURNED",
  );
  assert.equal(
    batchReview(
      state,
      batch("2022", {
        plan,
        planApproval: { ...approved, submittedBy: "major" },
      }),
    ).key,
    "APPROVED",
  );
});
test("达成度审核及退回与方案审批分别处理，禁止用方案入口撤回报告", () => {
  const b = batch("2026", {
    plan,
    phase: "院级审核",
    attainment: {
      version: 1,
      submittedAt: "2026-02-01",
      sourceStamp: "v",
      confirmed: [],
    },
  });
  assert.equal(batchReview(state, b).label, "待学院受理");
  assert.equal(batchReview(state, b).canUnlock, false);
  assert.equal(batchReview(state, b).report, true);
  const r = batchReview(state, {
    ...b,
    phase: "已退回",
    reportReturnReason: "核对成绩",
  });
  assert.equal(r.reason, "核对成绩");
  assert.equal(r.key, "RETURNED");
  assert.equal(r.canUnlock, false);
});
test("历史批次使用发布时的快照和版本，始终只读", () => {
  const c = batch("2021", {
    plan,
    snapshot: {
      plan: { ...plan, version: "2019版" },
      approval: undefined,
      included: {},
      publishedAt: "2025-05-03",
      publishedBy: "college",
      formula: "test",
    },
  });
  assert.equal(batchReview(state, c).plan.version, "2019版");
  assert.equal(batchReview(state, c).approval, undefined);
  assert.equal(batchReview(state, c).key, "APPROVED");
  assert.equal(batchReview(state, { ...c, locked: true }).key, "LOCKED");
  assert.equal(batchReview(state, { ...c, locked: true }).canUnlock, false);
  assert.equal(
    batchReview(state, batch("2020", { phase: "历史补录" })).canUnlock,
    false,
  );
});
