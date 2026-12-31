import test from "node:test";
import assert from "node:assert/strict";
import { planStatusLabel } from "../../services/accreditation/plan-status.ts";

test("培养方案送审、退回、重新送审、通过及撤回的显示状态", () => {
  assert.deepEqual(
    [undefined, "草稿", "待审核", "已退回", "待审核", "已通过", undefined].map(
      (value) => planStatusLabel(value),
    ),
    ["待报送", "待报送", "待复核", "已退回", "待复核", "已通过", "待报送"],
  );
});

test("归档记录优先展示实际审批结果，缺失时保留归档标识", () => {
  assert.equal(planStatusLabel("已通过", true), "已通过");
  assert.equal(planStatusLabel(undefined, true), "历史归档");
  assert.equal(planStatusLabel("已退回", true), "已退回");
});
