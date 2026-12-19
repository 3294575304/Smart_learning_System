import assert from "node:assert/strict";
import test from "node:test";
import {
  prepareStandaloneQualityReport,
  previewStandaloneQualityReport,
  previewStandaloneWorkbook,
  standaloneInputSchema,
} from "@/services/quality-reports/standalone";
import { qualityReportSourceSnapshotSchema } from "@/services/quality-reports/schemas";

const valid = {
  courseName: "Python 程序设计",
  term: "2026 秋",
  teacherName: "教师",
  classroomName: "一班",
  grade: {
    components: [{ code: "C1", name: "考试", column: "考试成绩", weight: 1 }],
  },
  outcomes: [
    {
      code: "1",
      title: "目标 1",
      threshold: 0.6,
      allocations: [{ componentCode: "C1", rate: 1 }],
    },
  ],
  survey: {
    responseCount: 8,
    eligibleCount: 10,
    kindColumn: "类型",
    titleColumn: "指标",
    countColumn: "人数",
    meanColumn: "均值",
  },
};

test("一键生成按目标直接采用问卷达成度，试算和生成快照一致", async () => {
  const grade = new File(["学号,考试成绩\n001,80\n"], "grades.csv", {
    type: "text/csv",
  });
  const input = {
    ...valid,
    grade: { ...valid.grade, studentNoColumn: "学号" },
    survey: undefined,
    manualSurvey: { outcomes: [{ code: "1", attainment: 0.85 }] },
  };
  const preview = await previewStandaloneQualityReport("test", input, grade, null);
  assert.equal(preview.outcomes[0]?.surveyNormalized, 0.85);
  assert.equal(preview.survey?.responseCount, null);
  const { source } = await prepareStandaloneQualityReport("test", input, grade, null);
  assert.deepEqual(source.survey?.outcomes[0], {
    code: "1",
    title: "目标 1",
    attainment: 0.85,
    count: null,
    mean: null,
  });
  const skipped = await previewStandaloneQualityReport(
    "test",
    { ...input, manualSurvey: undefined },
    grade,
    null,
  );
  assert.equal(skipped.survey, null);
  assert.equal(skipped.outcomes[0]?.attainmentIndex, preview.outcomes[0]?.attainmentIndex);
  assert.equal(standaloneInputSchema.safeParse({ ...input, survey: valid.survey }).success, false);
  await assert.rejects(
    () => prepareStandaloneQualityReport("test", input, grade, grade),
    /问卷汇总文件/u,
  );
  await assert.rejects(
    () => previewStandaloneQualityReport("test", {
      ...input,
      manualSurvey: { outcomes: [{ code: "2", attainment: 0.85 }] },
    }, grade, null),
    /目标编码/u,
  );
});

test("独立报告要求总评权重和目标分配各为 100%", () => {
  assert.equal(standaloneInputSchema.safeParse(valid).success, true);
  assert.equal(
    standaloneInputSchema.safeParse({ ...valid, courseName: "其他课程" })
      .success,
    false,
  );
  assert.equal(
    standaloneInputSchema.safeParse({
      ...valid,
      grade: { components: [{ ...valid.grade.components[0], weight: 0.8 }] },
    }).success,
    false,
  );
  assert.equal(
    standaloneInputSchema.safeParse({
      ...valid,
      outcomes: [
        {
          ...valid.outcomes[0],
          allocations: [{ componentCode: "C1", rate: 0.5 }],
        },
      ],
    }).success,
    false,
  );
  assert.equal(
    standaloneInputSchema.safeParse({
      ...valid,
      survey: { ...valid.survey, responseCount: 11 },
    }).success,
    false,
  );
  assert.equal(
    standaloneInputSchema.safeParse({
      ...valid,
      outcomes: [
        {
          ...valid.outcomes[0],
          allocations: [
            { componentCode: "C1", rate: 0.5 },
            { componentCode: "C1", rate: 0.5 },
          ],
        },
      ],
    }).success,
    false,
  );
});

test("独立报告允许教师手写大纲信息，并校验 AI 来源引用", () => {
  const manual = standaloneInputSchema.parse({
    ...valid,
    teachingContent: "第一章 Python 基础\n第二章 函数",
    scoringCriteria: "期末考试占 100%",
    outcomes: [{ ...valid.outcomes[0], description: "掌握 Python 基础语法" }],
  });
  assert.equal(manual.syllabusReference, undefined);
  assert.equal(manual.teachingContent.includes("函数"), true);
  assert.equal(manual.outcomes[0].description, "掌握 Python 基础语法");
  assert.equal(standaloneInputSchema.parse(valid).outcomes[0].description, "");
  const reference = {
    jobId: "cm12345678901234567890123",
    fileVersionId: "cm12345678901234567890124",
    checksumSha256: "a".repeat(64),
  };
  assert.equal(
    standaloneInputSchema.safeParse({ ...valid, syllabusReference: reference })
      .success,
    true,
  );
  assert.equal(
    standaloneInputSchema.safeParse({
      ...valid,
      syllabusReference: { ...reference, checksumSha256: "bad" },
    }).success,
    false,
  );
  const source = qualityReportSourceSnapshotSchema.shape.syllabus.parse({
    publishedStructureId: null,
    versionNumber: 1,
    courseName: valid.courseName,
    courseCategory: null,
    courseNature: null,
    credits: null,
    teachingCollege: null,
    applicableMajors: null,
    objectiveCount: 1,
    assessmentCount: 1,
    assessments: [{ code: "C1", name: "考试", weight: 1 }],
    teachingContent: ["第一章 Python 基础"],
    assessmentDescriptions: ["期末考试占 100%"],
  });
  assert.equal(source?.publishedStructureId, null);
});

test("文件预览返回表头、行数及前三行样例，拒绝重复表头", async () => {
  const file = (value: string) => {
    const data = Buffer.from(value);
    return {
      name: "sample.csv",
      type: "text/csv",
      size: data.length,
      arrayBuffer: async () => Uint8Array.from(data).buffer,
    };
  };
  const preview = await previewStandaloneWorkbook(
    file("学号,考试成绩\n001,90\n002,80\n"),
  );
  assert.deepEqual(preview.headers, ["学号", "考试成绩"]);
  assert.equal(preview.rowCount, 2);
  assert.deepEqual(preview.sampleRows[0], {
    rowNumber: 2,
    values: ["001", "90"],
  });
  await assert.rejects(
    () => previewStandaloneWorkbook(file("学号,学号\n001,90\n")),
    /表头不能留空或重复/u,
  );
});

test("逐人对照原表总评，按空行后的物理行号修正", async () => {
  const grade = new File(
    ["学号,考试成绩,总评成绩\n001,70,70.001\n,,\n002,80,81.1375\n003,90,90\n"],
    "grades.csv",
    { type: "text/csv" },
  );
  const input = {
    ...valid,
    survey: undefined,
    grade: { ...valid.grade, studentNoColumn: "学号" },
  };
  const preview = await previewStandaloneQualityReport(
    "test",
    input,
    grade,
    null,
  );
  assert.deepEqual(
    preview.ledger.rows.map((row) => [
      row.rowNumber,
      row.originalTotal,
      row.totalDelta,
    ]),
    [
      [2, "70.001", 0],
      [4, "81.1375", -1.14],
      [5, "90", 0],
    ],
  );
  assert.equal(preview.ledger.issueCount, 0);
  const corrected = await previewStandaloneQualityReport(
    "test",
    {
      ...input,
      grade: {
        ...input.grade,
        rowOverrides: [{ rowNumber: 4, componentScores: { C1: 50 } }],
      },
    },
    grade,
    null,
  );
  assert.deepEqual(
    corrected.ledger.rows.map((row) => row.totalScore),
    [70, 50, 90],
  );
  assert.deepEqual(
    corrected.distribution.map((bucket) => bucket.count),
    [1, 0, 1, 0, 1],
  );
});

test("原表总评仅供参考，旧客户端选用原表也始终按加权结果生成", async () => {
  const input = {
    ...valid, survey: undefined,
    grade: { ...valid.grade, totalBasis: "original", studentNoColumn: "学号" },
  };
  for (const total of ["90", "", "无效"]) {
    const file = new File(["学号,考试成绩,总评成绩\n001,59," + total + "\n"], "sample.csv", { type: "text/csv" });
    const result = await previewStandaloneQualityReport("test", input, file, null);
    assert.deepEqual(result.distribution.map(b => b.count), [0, 0, 0, 0, 1]);
    assert.equal(result.ledger.rows[0]?.totalDelta, total === "90" ? -31 : null);
    assert.equal(result.ledger.issueCount, 0);
    assert.equal(result.ledger.rows[0]?.totalScore, 59);
  }
});
