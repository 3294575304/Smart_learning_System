import assert from "node:assert/strict";
import test from "node:test";

import { extractPlaceholderExample } from "../../components/ui/complete-placeholder-example";

test("extractPlaceholderExample 支持句首示例、括号示例与多选项首项提取", () => {
  assert.equal(
    extractPlaceholderExample("例如：张老师"),
    "张老师",
  );
  assert.equal(
    extractPlaceholderExample("如 PYTHON-2026（Tab 补全）"),
    "PYTHON-2026",
  );
  assert.equal(
    extractPlaceholderExample("例如：校医院病假条 / 现场补签核实（Tab 补全）"),
    "校医院病假条",
  );
  assert.equal(
    extractPlaceholderExample("选填修改备注（如：卷面复核 / 平时表现调整，Tab 补全）"),
    "卷面复核",
  );
  assert.equal(
    extractPlaceholderExample("搜索课程名称、课程号或学期"),
    null,
  );
  assert.equal(
    extractPlaceholderExample("请输入密码"),
    null,
  );
  assert.equal(
    extractPlaceholderExample("任意占位符", "自定义填充值"),
    "自定义填充值",
  );
});
