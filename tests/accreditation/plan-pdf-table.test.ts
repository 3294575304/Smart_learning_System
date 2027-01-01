import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import test from "node:test";
import { PDFDocument } from "pdf-lib";
import { readPlanPdfTable } from "@/services/accreditation/plan-pdf-table";
import {
  findCourseNameCandidates,
  applyCourseNameDecisions,
} from "@/services/accreditation/course-name-review";
import expected from "@/services/accreditation/computer.json";

test("无对应表头的 PDF 不强行识别为带权重附表", async () => {
  const doc = await PDFDocument.create();
  doc.addPage();
  assert.equal(
    await readPlanPdfTable(Buffer.from(await doc.save()), "培养方案.pdf"),
    null,
  );
  assert.equal(
    await readPlanPdfTable(Buffer.from("Not a PDF"), "培养方案.pdf"),
    null,
  );
});

// The original file stays outside the repository. Run with PLAN_PDF_TEST_FILE
// pointing at the 2026 computer science plan, AI_PROVIDER=mock, and
// node --conditions=react-server --import tsx --test tests/accreditation/plan-pdf-table.test.ts.
const file = process.env.PLAN_PDF_TEST_FILE;
test(
  "原 PDF 离线识别与逐条基准一致，跨页课名、页码和异常权重均保留",
  { skip: !file },
  async () => {
    assert.equal(process.env.AI_PROVIDER, "mock");
    const { parseTrainingPlanWithAI } =
      await import("@/services/accreditation/ai-parser");
    const parsed = await parseTrainingPlanWithAI(
      await readFile(file!),
      basename(file!),
    );
    assert.equal(parsed.usedAI, false);
    assert.equal(parsed.documentMode, "plan");
    assert.equal(parsed.name, "计算机科学与技术");
    assert.equal(parsed.version, "2026版");
    assert.deepEqual(parsed.requirements, expected.requirements);
    assert.deepEqual(
      parsed.courses.map((c) => c.name),
      expected.courses,
    );
    assert.equal(parsed.points.length, 31);
    assert.equal(parsed.points.flatMap((p) => p.supports).length, 114);
    for (const [i, p] of expected.points.entries()) {
      const actual = parsed.points[i];
      assert.deepEqual(
        [actual.id, actual.description, actual.page],
        [p.id, p.description, p.page],
      );
      assert.deepEqual(
        actual.supports.map((s) => [
          s.course,
          s.weight,
          s.originalWeight,
          s.page,
        ]),
        p.supports.map((s) => [s.course, s.weight, s.weight, s.page]),
        p.id,
      );
    }
    assert.equal(parsed.anomalies.length, 1);
    assert.match(parsed.anomalies[0], /5-3.*0\.90/u);
    const candidates = findCourseNameCandidates(parsed);
    assert.equal(candidates.length, 1);
    const result = applyCourseNameDecisions(parsed, [
      { ...candidates[0], action: "merge" },
    ]);
    assert.equal(result.courses.length, 54);
    assert.equal(result.points.flatMap((p) => p.supports).length, 114);
  },
);
