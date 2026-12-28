import { withClassroomVersions } from "@/services/quality-reports/classroom-versions";
import assert from "node:assert/strict";
import test from "node:test";

import { normalizeQualityReportNarrative } from "@/services/quality-reports/presentation";

test("正文目标编号按冻结顺序展示，保留关联 code 和数值且兼容教师旧稿", () => {
  const text = "OBJ-10达成度0.80，课程目标 OBJ-1 为0.75；目标OBJ－2、obj–2。";
  const narrative = {
    gradeAnalysis: text,
    outcomeAnalysis: text,
    outcomeDetails: [{ code: "OBJ-10", analysis: text }],
    studentEvaluation: text,
    courseSummary: text,
    improvementMeasures: text,
  };
  const result = normalizeQualityReportNarrative(narrative, [
    { code: "OBJ-10" },
    { code: "OBJ-1" },
    { code: "OBJ-2" },
  ]);
  const expected =
    "课程目标1达成度0.80，课程目标2 为0.75；课程目标3、课程目标3。";
  for (const [key, value] of Object.entries(result)) {
    if (key !== "outcomeDetails") assert.equal(value, expected);
  }
  assert.equal(result.outcomeDetails[0]?.code, "OBJ-10");
  assert.equal(result.outcomeDetails[0]?.analysis, expected);
  assert.equal(narrative.outcomeDetails[0]?.analysis, text);
  assert.deepEqual(
    normalizeQualityReportNarrative(result, [{ code: "OBJ-10" }]),
    result,
  );
});

test("统一生成正文用词，保留表达标准、关联编号和教师审定稿", () => {
  const text = "整体达标并不意味着每个人都达标，部分学生未达标。说明表达标准。";
  const narrative = {
    gradeAnalysis: text,
    outcomeAnalysis: text,
    outcomeDetails: [{ code: "OBJ-1", analysis: text }],
    studentEvaluation: text,
    courseSummary: text,
    improvementMeasures: text,
  };
  const result = normalizeQualityReportNarrative(narrative, []);
  const expected =
    "整体达成并不表明每个人都达成，部分学生未达成。说明表达标准。";
  for (const [key, value] of Object.entries(result)) {
    if (key !== "outcomeDetails") assert.equal(value, expected);
  }
  assert.deepEqual(result.outcomeDetails, [
    { code: "OBJ-1", analysis: expected },
  ]);
  assert.deepEqual(
    normalizeQualityReportNarrative(narrative, [], { reviewed: true }),
    narrative,
  );
});

test("待办与审核按班级独立编号，课程第九份可为本班第七份", () => {
  const reports = [9, 8, 7, 6, 5, 4, 3, 2, 1].map((versionNumber) => ({
    id: String(versionNumber),
    versionNumber,
    classroom: { id: [3, 8].includes(versionNumber) ? "B" : "A" },
  }));
  const result = withClassroomVersions(reports);
  assert.deepEqual(
    result.map((item) => item.classroomVersionNumber),
    [7, 2, 6, 5, 4, 3, 1, 2, 1],
  );
  assert.equal(result[0].versionNumber, 9);
  assert.equal(
    withClassroomVersions(reports.filter((r) => r.classroom.id === "A"))[0]
      .classroomVersionNumber,
    7,
  );
});
