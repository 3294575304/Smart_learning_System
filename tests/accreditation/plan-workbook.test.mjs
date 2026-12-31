import test from "node:test";
import assert from "node:assert/strict";
import { unzipSync, strFromU8 } from "fflate";
import {
  planColumns,
  planRows,
  planWorkbook,
  syllabusWorkbook,
} from "../../services/accreditation/plan-workbook.ts";

const sheet = (bytes) =>
  strFromU8(unzipSync(bytes)["xl/worksheets/sheet1.xml"]);
test("培养方案四列，按要求和指标点合并，保留数字权重和特殊字符", () => {
  const plan = {
    requirements: ["工程知识", "分析"],
    points: [
      {
        id: "1-1",
        description: "数学",
        supports: [
          { course: "A&B", weight: 0.3 },
          { course: "C++", weight: 0.7 },
        ],
      },
      {
        id: "1-2",
        description: "实验",
        supports: [{ course: "=1+1", weight: 1 }],
      },
      {
        id: "2-1",
        description: "分析",
        supports: [{ course: "建模", weight: 1 }],
      },
    ],
  };
  assert.deepEqual(planColumns, [
    "毕业要求",
    "指标点",
    "支撑课程及教学环节",
    "权重",
  ]);
  assert.deepEqual(
    planRows(plan).map((r) => [r.requirementSpan, r.pointSpan]),
    [
      [3, 2],
      [0, 0],
      [0, 1],
      [1, 1],
    ],
  );
  const xml = sheet(planWorkbook(plan));
  assert.ok(xml.includes("<rPr><b/></rPr><t>1-1</t></r><r><t"));
  assert.ok(xml.includes("<rPr><b/></rPr><t>1. 工程知识</t>"));
  for (const part of [
    'ref="A2:A4"',
    'ref="B2:B3"',
    "<v>0.3</v>",
    "A&amp;B",
    "=1+1",
  ])
    assert.ok(xml.includes(part));
  assert.doesNotMatch(xml, /备注|<f>|<c r="E/);
});
test("教学大纲工作表保留八列和课程目标明细", () => {
  const xml = sheet(
    syllabusWorkbook([
      ["建模", "核心", "1-1", "大纲", 1, "OBJ-1:分析", "教师", "待同步"],
    ]),
  );
  assert.match(xml, /支撑指标点/);
  assert.match(xml, /课程目标数/);
  assert.match(xml, /r="E2"[^>]*><v>1<\/v>/);
  assert.match(xml, /OBJ-1:分析/);
  assert.match(xml, /r="H2"/);
});
