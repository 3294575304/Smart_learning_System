import test from "node:test";
import assert from "node:assert/strict";
import { planStatusLabel } from "../../services/accreditation/plan-status.ts";

test("只按方案资料显示状态，报告审核和历史审批均不影响配置", () => {
  const ready = { planUploaded: true, planReady: true, invalidMappings: [] };
  assert.equal(planStatusLabel({ ...ready, planUploaded: false }), "待上传");
  assert.equal(planStatusLabel({ ...ready, planReady: false }), "待核对");
  assert.equal(planStatusLabel({ ...ready, invalidMappings: [{}] }), "待核对");
  for (const phase of [undefined, "院级审核", "已退回", "已发布"])
    assert.equal(planStatusLabel(ready, phase), "已配置");
  assert.equal(planStatusLabel(ready, "历史补录"), "历史补录");
});
