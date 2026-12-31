import assert from "node:assert/strict";
import test from "node:test";
import { strToU8, zipSync } from "fflate";
import { evaluate } from "../../services/accreditation/calculation.mjs";
import { planSchema } from "../../services/accreditation/schemas";
function buildMockDocx(documentXml: string): Buffer {
  const zipped = zipSync({
    "word/document.xml": strToU8(documentXml),
  });
  return Buffer.from(zipped);
}

function cell(text: string, vMerge?: "restart" | "cont"): string {
  const vm =
    vMerge === "restart"
      ? `<w:tcPr><w:vMerge w:val="restart"/></w:tcPr>`
      : vMerge === "cont"
        ? `<w:tcPr><w:vMerge/></w:tcPr>`
        : "";
  const paras = text
    .split("\n")
    .map((line) => `<w:p><w:r><w:t>${line}</w:t></w:r></w:p>`)
    .join("");
  return `<w:tc>${vm}${paras}</w:tc>`;
}

import {
  readGradeMatrix,
  readSyllabi,
} from "../../services/accreditation/syllabus-tables";
import { fillCertainMappings } from "../../services/accreditation/goal-matching";
import type { Cycle } from "../../services/accreditation/schemas";

function table(...rows: string[][]) {
  return (
    "<w:tbl>" +
    rows
      .map(
        (row) =>
          "<w:tr>" +
          row.map((x) => (x.startsWith("<w:tc>") ? x : cell(x))).join("") +
          "</w:tr>",
      )
      .join("") +
    "</w:tbl>"
  );
}
const doc = (content: string) =>
  buildMockDocx("<w:document><w:body>" + content + "</w:body></w:document>");
const matrix = (level: string) =>
  table(["毕业要求", "工程知识"], ["课程", "1.2"], ["程序设计基础", level]);
test("纯等级矩阵不编造权重，数值矩阵交给原解析器", () => {
  const result = readGradeMatrix(doc(matrix("H")), "方案.docx");
  assert.equal(result?.points[0]?.supports[0]?.weight, 0);
  assert.equal(result?.points[0]?.supports[0]?.level, "H");
  assert.equal(readGradeMatrix(doc(matrix("0.5")), "方案.docx"), null);
});
const entries = readSyllabi(
  doc(
    table(["课程名称", "程序设计基础"]) +
      table(
        ["序号", "课程目标", "指标点"],
        ["1.1", "目标说明甲", cell("指标点1.2", "restart")],
        ["2.1", "目标说明乙", cell("", "cont")],
        ["3.1", "目标说明丙", "2.1、3.2"],
        ["", "思政目标", "支撑专业思政指标点"],
        ["1", "其他", "4.1"],
      ),
  ),
  "大纲.docx",
);
test("大纲保留分级编号、纵向合并与一对多关系，隔离思政表", () => {
  assert.equal(entries[0]?.course, "程序设计基础");
  assert.deepEqual(
    entries[0]?.targets.map((t) => [t.id, t.points]),
    [
      ["OBJ-1.1", ["1-2"]],
      ["OBJ-2.1", ["1-2"]],
      ["OBJ-3.1", ["2-1", "3-2"]],
    ],
  );
});
function sample() {
  const parsed = readGradeMatrix(doc(matrix("H")), "方案.docx")!;
  const plan = planSchema.parse({
    ...parsed,
    threshold: 0.7,
    name: "测试",
    version: "2026",
    confirmed: false,
  });
  plan.points[0]!.supports[0]!.weight = 1;
  plan.courses[0]!.goals = entries[0]!.targets.map(({ id, name }) => ({
    id,
    name,
  }));
  return plan;
}
const cycle = {
  id: "test",
  scores: {
    程序设计基础: { "OBJ-1.1": 0.82, "OBJ-2.1": 0.78, "OBJ-3.1": 0.2 },
  },
  submitted: { 程序设计基础: "test" },
} as unknown as Cycle;
test("仅使用当前指标下的目标，保留人工比例和方案阈值", () => {
  const plan = sample();
  plan.courses[0]!.syllabusTargets = entries[0]!.targets;
  fillCertainMappings(plan);
  assert.equal(
    evaluate({ ...plan, cycles: [cycle] }, "test").points[0]?.value,
    0.8,
  );
  const support = plan.points[0]!.supports[0]!;
  support.goals = [
    { id: "OBJ-1.1", weight: 0.75 },
    { id: "OBJ-2.1", weight: 0.25 },
  ];
  fillCertainMappings(plan);
  assert.equal(support.goals[0]?.weight, 0.75);
  assert.equal(plan.threshold, 0.7);
});
test("大纲缺失或部分目标未找到时留空，历史方案仍可均分", () => {
  const plan = sample();
  const c = plan.courses[0]!;
  c.syllabusTargets = [];
  fillCertainMappings(plan);
  assert.equal(
    evaluate({ ...plan, cycles: [cycle] }, "test").points[0]?.value,
    null,
  );
  c.syllabusTargets = entries[0]!.targets;
  c.goals.splice(1, 1);
  fillCertainMappings(plan);
  assert.equal(
    evaluate({ ...plan, cycles: [cycle] }, "test").points[0]?.value,
    null,
  );
  delete c.syllabusTargets;
  fillCertainMappings(plan);
  assert.equal(plan.points[0]?.supports[0]?.equalObjFallback, true);
});
