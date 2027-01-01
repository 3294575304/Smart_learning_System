import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ChangeBadge } from "@/components/accreditation/trace-dialogs";
import type { TraceRow } from "@/services/accreditation/evaluation-trace";

Object.assign(globalThis, { React });
test("变化标签以文字表达方向和缺失状态，避免用颜色区分或误报百分比", () => {
  const row: TraceRow = {
    field: "weight",
    title: "高等数学",
    context: "1-1",
    status: "已调整",
    left: { address: "", value: 0.3 },
    right: { address: "", value: 0.25 },
  };
  const render = (r: TraceRow) =>
    renderToStaticMarkup(React.createElement(ChangeBadge, { row: r }));
  assert.match(render(row), /减少.*5 个百分点/);
  assert.match(render({ ...row, status: "资料不全", right: null }), /资料不全/);
  assert.match(render({ ...row, left: null, status: "新增" }), /新增/);
});
