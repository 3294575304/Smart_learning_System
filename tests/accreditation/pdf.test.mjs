import test from "node:test";
import assert from "node:assert/strict";
import { extractDocument } from "../../services/accreditation/pdf-import.mjs";

const row = (str, x, y) => ({ str, transform: [1, 0, 0, 1, x, y] });
const table = [
  row("支撑课程及教学环节", 420, 10),
  row("权重", 540, 10),
  row("1. 工程知识：", 30, 25),
  row("1-1. 理解", 150, 30),
  row("数学", 165, 42),
  row("高等", 420, 31),
  row("数学", 420, 40),
  row("0.6", 540, 42),
  row("大学物理", 420, 54),
  row("0.4", 540, 54),
];
function doc(...pages) {
  return {
    numPages: pages.length,
    getPage: async (page) => ({
      getViewport: () => ({ convertToViewportPoint: (x, y) => [x, y] }),
      getTextContent: async () => ({ items: pages[page - 1] }),
    }),
  };
}
test("文本附表跨行合并，保留原始权重与页码，导入后必须复核", async () => {
  const progress = [];
  const output = await extractDocument(
    doc([], table),
    "培养方案.pdf",
    (n, total) => progress.push([n, total]),
  );
  assert.deepEqual(progress, [
    [1, 2],
    [2, 2],
  ]);
  assert.deepEqual(output.requirements, ["工程知识"]);
  assert.deepEqual(
    output.courses.map((c) => c.name),
    ["高等数学", "大学物理"],
  );
  assert.equal(output.points[0].description, "1-1. 理解数学");
  assert.deepEqual(
    output.points[0].supports.map((s) => [s.weight, s.originalWeight, s.page]),
    [
      [0.6, 0.6, 2],
      [0.4, 0.4, 2],
    ],
  );
  assert.equal(output.confirmed, false);
});
test("空白扫描件、重复指标和超出范围的编号给出提示", async () => {
  await assert.rejects(extractDocument(doc([]), "扫描件.pdf"), /扫描版/);
  await assert.rejects(extractDocument(doc(table, table), "重复.pdf"), /重复/);
  await assert.rejects(
    extractDocument(
      doc([...table, row("100000-1. 错误", 150, 70)]),
      "无效.pdf",
    ),
    /核对原表/,
  );
});
