import assert from "node:assert/strict";
import test from "node:test";

import {
  deriveDeliveryOverallStatus,
  formatDeliveryReportMarkdown,
  type DeliveryCheckItem,
} from "@/services/system-health/delivery-check";

test("deriveDeliveryOverallStatus 正确推导 READY / WARNING / BLOCKED", () => {
  const passOnly: DeliveryCheckItem[] = [
    { id: "db", name: "数据库", status: "PASS", detail: "OK" },
  ];
  assert.equal(deriveDeliveryOverallStatus(passOnly), "READY");

  const withWarn: DeliveryCheckItem[] = [
    ...passOnly,
    { id: "backup", name: "备份", status: "WARN", detail: "无备份" },
  ];
  assert.equal(deriveDeliveryOverallStatus(withWarn), "WARNING");

  const withBlock: DeliveryCheckItem[] = [
    ...withWarn,
    { id: "admin", name: "管理员", status: "BLOCK", detail: "无活跃管理员" },
  ];
  assert.equal(deriveDeliveryOverallStatus(withBlock), "BLOCKED");
});

test("formatDeliveryReportMarkdown 生成包含结论与明细表的完整 Markdown 验收单", () => {
  const md = formatDeliveryReportMarkdown({
    overallStatus: "WARNING",
    checkedAt: "2026-12-23T06:00:00.000Z",
    platformName: "智学课堂",
    summary: { total: 2, passed: 1, warnings: 1, blocked: 0 },
    checks: [
      { id: "db", name: "数据库连通", status: "PASS", detail: "响应 5ms" },
      {
        id: "backup",
        name: "备份基线",
        status: "WARN",
        detail: "未检测到近期备份",
        remediation: "执行自动备份脚本",
      },
    ],
  });
  assert.match(md, /# 智学课堂 · 校级交付验收体检报告/u);
  assert.match(md, /WARNING（基本就绪/u);
  assert.match(md, /\| 数据库连通 \| 通过 \| 响应 5ms \| — \|/u);
  assert.match(md, /\| 备份基线 \| 告警 \| 未检测到近期备份 \| 执行自动备份脚本 \|/u);
});
