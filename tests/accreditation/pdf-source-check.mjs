import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { extractDocument } from "../../services/accreditation/pdf-import.mjs";
import fs from "node:fs";
import assert from "node:assert/strict";
if (!process.argv[2]) throw Error("请传入培养方案PDF的绝对路径");
const task = getDocument({
  data: new Uint8Array(fs.readFileSync(process.argv[2])),
});
const doc = await task.promise;
try {
  const output = await extractDocument(doc, "测试培养方案");
  const seed = JSON.parse(
    fs.readFileSync("services/accreditation/seed.json", "utf8"),
  );
  assert.equal(output.points.length, 31);
  assert.deepEqual(output.requirements, seed.requirements);
  for (const p of output.points) {
    const expected = seed.points.find((x) => x.id === p.id);
    assert.equal(p.description, expected.description);
    assert.deepEqual(
      p.supports.map((s) => [s.course, s.weight]),
      expected.supports.map((s) => [s.course, s.weight]),
    );
  }
  console.log(
    "PASS: 31个观测点描述、114条课程权重及11项毕业要求与核对基准完全一致",
  );
} finally {
  await task.destroy();
}
