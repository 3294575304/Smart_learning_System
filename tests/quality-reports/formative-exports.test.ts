import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FormativeExports } from "@/components/quality-reports/formative-exports";
import { exportedGradeComponents } from "@/components/quality-reports/standalone-workspace-types";

Object.assign(globalThis, { React });

test("重新上传系统表格可识别完整权重，无权重的普通表格仍手动映射", () => {
  const preview = {
    sheetName: "总评",
    rowCount: 1,
    headers: [
      "学号",
      "姓名",
      "平时表现（15%）",
      "实验（25%）",
      "期末（60%）",
      "总评成绩",
      "特殊状态",
    ],
  };
  assert.deepEqual(
    exportedGradeComponents(preview)?.map((p) => [p.name, p.weight]),
    [
      ["平时表现", 15],
      ["实验", 25],
      ["期末", 60],
    ],
  );
  assert.deepEqual(
    exportedGradeComponents({ ...preview, sheetName: "Sheet1" }),
    exportedGradeComponents(preview),
  );
  const parts = exportedGradeComponents(
    {
      ...preview,
      headers: [
        "学号",
        "姓名",
        "期末考试（40%）",
        "课程设计(40%)",
        "期中考试（10%）",
        "平时表现及考勤（10%）",
      ],
    },
    [{ code: "A2", name: "课程设计", column: "", weight: 5 }],
  );
  assert.deepEqual(
    parts?.map((p) => p.weight),
    [40, 40, 10, 10],
  );
  assert.equal(parts?.[1]?.code, "A2");
  assert.deepEqual(
    exportedGradeComponents({
      ...preview,
      headers: ["学号", "姓名", "实验预习", "实验报告"],
    })?.map((p) => p.weight),
    [0, 0],
  );
});

function render(synced: boolean) {
  return renderToStaticMarkup(
    React.createElement(FormativeExports, {
      totalCount: 32,
      busy: false,
      synced,
      onBusyChange: () => {},
      createBody: () => new FormData(),
    }),
  );
}

test("一键生成的两张表均导出全班，平时成绩无分项筛选", () => {
  const html = render(true);
  assert.match(html, /全班 Excel（32 人）/u);
  assert.match(html, /导出课程目标达成度表/u);
  assert.match(html, /导出总评成绩表/u);
  assert.match(html, /上传模板并填充最终成绩/u);
  assert.match(html, /全部考核分项的原权重/u);
  assert.doesNotMatch(html, /checkbox|<button[^>]* disabled=/u);
});

test("试算失效时两张表均禁用", () => {
  const stale = render(false);
  assert.equal(stale.match(/<button[^>]* disabled=/gu)?.length, 3);
  assert.match(stale, /请重新试算后导出/u);
});
