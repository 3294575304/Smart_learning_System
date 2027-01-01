import assert from "node:assert/strict";
import test from "node:test";
import {
  prepareStandaloneQualityReport,
  previewStandaloneQualityReport,
  previewStandaloneWorkbook,
  standaloneInputSchema,
} from "@/services/quality-reports/standalone";
import { qualityReportSourceSnapshotSchema } from "@/services/quality-reports/schemas";
import {
  buildFormativeWorkbook,
  formativeExportSchema,
} from "@/services/quality-reports/formative-workbook";
import {
  parseSpreadsheetWorkbook,
  parsedRowValues,
} from "@/services/student-imports/spreadsheet-parser";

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

test("一键报告的总评先取整再统计，目标得分仍按分项计算", async () => {
  const input = {...valid,survey:undefined,grade:{components:[
    {code:"C1",name:"考试",column:"考试成绩",weight:0.5},
    {code:"C2",name:"实验",column:"实验",weight:0.5}
  ]},outcomes:[{...valid.outcomes[0],allocations:[{componentCode:"C1",rate:1},{componentCode:"C2",rate:1}]}]};
  const file=new File(["学号,考试成绩,实验\n001,59,60\n002,89,90\n"],"grades.csv",{type:"text/csv"});
  const preview=await previewStandaloneQualityReport("test",input,file,null);
  assert.deepEqual(preview.ledger.rows.map(r=>r.totalScore),[60,90]);
  assert.equal(preview.mean,75);
  assert.deepEqual(preview.distribution.map(r=>r.count),[1,0,0,1,0]);
  assert.equal(preview.outcomes[0]?.attainmentIndex,0.745);
});

test("一键生成的两张表复用试算修正，按学号对齐，保留零分并区分特殊状态", async () => {
  const input = {
    ...valid,
    courseName: "计算机网络",
    survey: undefined,
    manualSurvey: {
      outcomes: [
        { code: "A", attainment: 0.81 },
        { code: "B", attainment: 0.7 },
      ],
    },
    grade: {
      studentNoColumn: "学号",
      nameColumn: "姓名",
      statusColumn: "状态",
      components: [
        { code: "H", name: "作业", column: "作业", weight: 0.1 },
        { code: "L", name: "实验", column: "实验", weight: 0.3 },
        { code: "F", name: "期末", column: "期末", weight: 0.6 },
      ],
      rowOverrides: [{ rowNumber: 3, componentScores: { L: 90 } }],
    },
    outcomes: [
      {
        code: "A",
        title: "应用",
        threshold: 0.6,
        allocations: [
          { componentCode: "H", rate: 1 },
          { componentCode: "L", rate: 1 },
        ],
      },
      {
        code: "B",
        title: "理论",
        threshold: 0.6,
        allocations: [{ componentCode: "F", rate: 1 }],
      },
    ],
  };
  const grade = new File(
    [
      "学号,姓名,作业,实验,期末,状态,总评\n" +
        "002,缺考者,80,70,90,缺考,0\n" +
        "001,=1+1,80,40,70,,99\n" +
        "003,缺实验,80,,70,,\n" +
        "004,零分,0,0,0,,0\n" +
        "005,待期末,75,85,,,\n",
    ],
    "input.csv",
    { type: "text/csv" },
  );
  const { source } = await prepareStandaloneQualityReport(
    "test",
    input,
    grade,
    null,
  );
  const preview = await previewStandaloneQualityReport(
    "test",
    input,
    grade,
    null,
  );
  assert.deepEqual(
    preview.ledger.rows.map((row) => row.studentNo),
    ["002", "001", "003", "004", "005"],
  );
  const attainment = buildFormativeWorkbook(source, "attainment");
  const regular = buildFormativeWorkbook(source, "regular");
  const fullBook = parseSpreadsheetWorkbook("xlsx", attainment);
  const regularBook = parseSpreadsheetWorkbook("xlsx", regular);
  assert.deepEqual(
    fullBook.sheets.map((s) => s.name),
    ["总评", "作业", "实验", "期末", "导出说明"],
  );
  assert.deepEqual(
    regularBook.sheets.map((s) => s.name),
    ["总评成绩表"],
  );
  const full = fullBook.sheets[0].rows.map(parsedRowValues);
  const grades = regularBook.sheets[0].rows.map(parsedRowValues);
  assert.deepEqual(full[0], [
    "学号",
    "姓名",
    "作业",
    "实验",
    "期末",
    "总评成绩",
    "课程目标 A",
    "",
    "课程目标 B",
    "",
    "特殊状态",
  ]);
  assert.deepEqual(full[1], [
    "",
    "",
    "（10%）",
    "（30%）",
    "（60%）",
    "",
    "加权得分",
    "达成度",
    "加权得分",
    "达成度",
    "",
  ]);
  assert.deepEqual(full[3], [
    "001",
    "=1+1",
    "80",
    "90",
    "70",
    "77",
    "35",
    "0.875",
    "42",
    "0.7",
    "",
  ]);
  assert.deepEqual(full[2].slice(5), ["", "", "", "", "", "缺考"]);
  assert.deepEqual(
    full.slice(2, -1).map((row) => row[0]),
    ["002", "001", "003", "004", "005"],
  );
  assert.equal(full[4][10], "未录入");
  assert.deepEqual(full[5].slice(5, 10), ["0", "0", "0", "0", "0"]);
  const average = full.at(-1);
  assert.ok(average);
  assert.deepEqual(
    [Number(average[7]), Number(average[9])],
    preview.outcomes.map((o) => o.attainmentIndex),
  );
  assert.deepEqual(average.slice(0, 6), [
    "平均分",
    "",
    "40",
    "45",
    "35",
    "38.5",
  ]);

  assert.deepEqual(grades[0], [
    "学号",
    "姓名",
    "作业",
    "实验",
    "期末",
    "总评成绩",
    "特殊状态",
  ]);
  assert.deepEqual(grades[1], [
    "",
    "",
    "（10%）",
    "（30%）",
    "（60%）",
    "",
    "",
  ]);
  assert.deepEqual(
    grades.slice(2),
    full.slice(2).map((row) => [...row.slice(0, 6), row[10]]),
  );
  assert.deepEqual(
    grades.slice(2, -1).map((row) => row[5]),
    ["", "77", "", "0", ""],
  );
  assert.equal(formativeExportSchema.safeParse("other").success, false);
  for (const buffer of [attainment, regular]) {
    const reimported = await previewStandaloneWorkbook(
      new File([new Uint8Array(buffer)], "check.xlsx"),
    );
    assert.deepEqual(reimported.headers, [
      "学号",
      "姓名",
      "作业（10%）",
      "实验（30%）",
      "期末（60%）",
      "总评成绩",
      "特殊状态",
    ]);
    assert.equal(reimported.rowCount, 5);
    assert.equal(reimported.sampleRows[0].rowNumber, 3);
  }
});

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
  const preview = await previewStandaloneQualityReport(
    "test",
    input,
    grade,
    null,
  );
  assert.equal(preview.outcomes[0]?.surveyNormalized, 0.85);
  assert.equal(preview.survey?.responseCount, null);
  const { source } = await prepareStandaloneQualityReport(
    "test",
    input,
    grade,
    null,
  );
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
  assert.equal(
    skipped.outcomes[0]?.attainmentIndex,
    preview.outcomes[0]?.attainmentIndex,
  );
  assert.equal(
    standaloneInputSchema.safeParse({ ...input, survey: valid.survey }).success,
    false,
  );
  await assert.rejects(
    () => prepareStandaloneQualityReport("test", input, grade, grade),
    /问卷汇总文件/u,
  );
  await assert.rejects(
    () =>
      previewStandaloneQualityReport(
        "test",
        {
          ...input,
          manualSurvey: { outcomes: [{ code: "2", attainment: 0.85 }] },
        },
        grade,
        null,
      ),
    /目标编码/u,
  );
});

test("配置错误返回明确的 400 提示，不进入成绩读取", async () => {
  await assert.rejects(
    previewStandaloneQualityReport(
      "test",
      { ...valid, courseName: " " },
      null,
      null,
    ),
    { status: 400, message: "请填写课程名称。" },
  );
  await assert.rejects(
    previewStandaloneQualityReport(
      "test",
      {
        ...valid,
        grade: { components: [{ ...valid.grade.components[0], weight: 0.8 }] },
      },
      null,
      null,
    ),
    { status: 400, message: "成绩项目权重之和必须为 100%。" },
  );
});

test("独立报告要求总评权重和目标分配各为 100%", () => {
  assert.equal(standaloneInputSchema.safeParse(valid).success, true);
  assert.equal(
    standaloneInputSchema.safeParse({ ...valid, courseName: " " }).success,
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
    ...valid,
    survey: undefined,
    grade: { ...valid.grade, totalBasis: "original", studentNoColumn: "学号" },
  };
  for (const total of ["90", "", "无效"]) {
    const file = new File(
      ["学号,考试成绩,总评成绩\n001,59," + total + "\n"],
      "sample.csv",
      { type: "text/csv" },
    );
    const result = await previewStandaloneQualityReport(
      "test",
      input,
      file,
      null,
    );
    assert.deepEqual(
      result.distribution.map((b) => b.count),
      [0, 0, 0, 0, 1],
    );
    assert.equal(
      result.ledger.rows[0]?.totalDelta,
      total === "90" ? -31 : null,
    );
    assert.equal(result.ledger.issueCount, 0);
    assert.equal(result.ledger.rows[0]?.totalScore, 59);
  }
});
