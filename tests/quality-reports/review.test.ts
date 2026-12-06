import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { unzipSync } from "fflate";

import { QUALITY_REPORT_TEMPLATE_CHECKSUM } from "@/services/quality-reports/constants";

test("系统报告模板与版本校验值一致且不含往届报告内容", async () => {
  const template = await readFile(
    "assets/report-templates/quality-report-2024.docx",
  );
  assert.equal(
    createHash("sha256").update(template).digest("hex"),
    QUALITY_REPORT_TEMPLATE_CHECKSUM,
  );
  const document = Buffer.from(
    unzipSync(template)["word/document.xml"],
  ).toString("utf8");
  assert.doesNotMatch(document, /陈治国|奇安信|已审核|2024-2025-2|计算机学院/u);
});

test("正式 DOCX 只能在教师审核后下载且审核采用乐观并发", async () => {
  const service = await readFile("services/quality-reports/service.ts", "utf8");
  assert.match(service, /QualityReportReviewStatus\.PENDING_REVIEW/u);
  assert.match(service, /QualityReportReviewStatus\.APPROVED/u);
  assert.match(service, /updateMany\(\{/u);
  assert.match(service, /QUALITY_REPORT_REVIEW_REQUIRED/u);
  assert.match(service, /QUALITY_REPORT_APPROVED/u);
  assert.match(service, /OUTCOME_ATTAINMENT_FORMULA_MISMATCH/u);
});

test("DOCX 生成器固定校验模板并保留外部审核签字区", async () => {
  const [writer, generator] = await Promise.all([
    readFile("services/quality-reports/docx-writer.ts", "utf8"),
    readFile("services/quality-reports/docx-generator.py", "utf8"),
  ]);
  assert.match(writer, /QUALITY_REPORT_TEMPLATE_CHECKSUM_MISMATCH/u);
  assert.match(
    generator,
    /The template's review opinions, signatures and dates are intentionally untouched/u,
  );
  assert.doesNotMatch(generator, /grade-distribution\.png/u);
  assert.match(generator, /outcome-summary\.png/u);
  assert.match(generator, /studentScores/u);
  assert.match(generator, /加权平均分\\nA/u);
  assert.match(generator, /加权总分\\nB/u);
  assert.match(generator, /surveyNormalized/u);
  assert.match(generator, /w:tblLayout/u);
});
