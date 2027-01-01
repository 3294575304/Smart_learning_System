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
  for (const row of [a, b, c, batch("2022")]) {
    assert.equal(batchReview(state, row).key, "DRAFT");
    assert.equal(batchReview(state, row).reason, undefined);
  }
  assert.deepEqual([state, a, b, c], original);
});
test("旧版已通过方案不视作已发布，专业可直接继续评价", () => {
  for (const submittedBy of ["major", undefined]) {
    const current = batch("2026", {
      plan,
      planApproval: {
        status: "已通过",
        by: "college",
        reason: "历史记录",
        submittedBy,
      },
    });
    assert.equal(batchReview(state, current).key, "DRAFT");
  }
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
  assert.equal(batchReview(state, b).key, "PENDING");
  const r = batchReview(state, {
    ...b,
    phase: "已退回",
    reportReturnReason: "核对成绩",
  });
  assert.equal(r.reason, "核对成绩");
  assert.equal(r.key, "RETURNED");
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
  assert.equal(batchReview(state, c).key, "APPROVED");
  assert.equal(batchReview(state, { ...c, locked: true }).key, "LOCKED");
  assert.equal(
    batchReview(state, batch("2020", { phase: "历史补录" })).key,
    "LOCKED",
  );
});
