import assert from "node:assert/strict";
import test from "node:test";
import { inflateRawSync } from "node:zlib";

import { buildGradeWorkbook, buildQualityReportWorkbook } from "@/services/quality-reports/xlsx-writer";
import { readExternalGradeWorkbook } from "@/services/gradebook/external-grade-workbook";
import { parseUploadedGradeWorkbook } from "@/services/quality-reports/upload-parser";
import { calculateUploadedOutcomeAttainment } from "@/services/quality-reports/outcome-calculation";
import type { QualityReportSourceSnapshot } from "@/services/quality-reports/schemas";
import { GradeValueStatus, QualityReportSourceType } from "@prisma/client";

function fixture(): QualityReportSourceSnapshot {
  return {
    course: {
      id: "cm0000000000000000000000",
      name: "Python",
      courseNo: "PY",
      term: "2025-1",
      teacherName: "教师",
      courseNature: "专业(必)",
      credits: 4,
      majorClass: "一班",
      college: "学院",
      major: "专业",
      teachingMethodDetails: "",
      scoringCriteria: "",
    },
    classroom: { id: null, name: "一班" },
    sourceType: QualityReportSourceType.UPLOAD,
    components: [
      { code: "regular", name: "平时表现", weight: 0.1 },
      { code: "assignment", name: "课程作业", weight: 0.05 },
      { code: "midterm", name: "期中考试", weight: 0.05 },
      { code: "experiment", name: "课程实验", weight: 0.2 },
      { code: "final", name: "期末考试", weight: 0.6 },
    ],
    students: [
      {
        studentId: null,
        studentNo: "001234567890123456",
        displayName: "学生",
        status: GradeValueStatus.SCORED,
        componentScores: {
          regular: 100,
          assignment: 90,
          midterm: 80,
          experiment: 70,
          final: 60,
        },
        totalScore: 68.5,
      },
    ],
    outcomes: [],
    attendance: { sessionCount: 0, presentRate: null },
    survey: null,
    sourceReference: {},
  };
}

test("生成的成绩计算工作簿保留文本学号、分项工作表和总评公式", () => {
  const workbook = buildQualityReportWorkbook(fixture());
  const parsed = parseUploadedGradeWorkbook("xlsx", workbook);
  assert.equal(parsed.students[0]?.studentNo, "001234567890123456");
  assert.equal(parsed.students[0]?.totalScore, 68.5);
  assert.equal(parsed.components.length, 5);
});
import { parseSpreadsheetWorkbook } from "@/services/student-imports/spreadsheet-parser";
import { gradeExportFormatSchema } from "@/services/gradebook/schemas";
import { validateGradebookTemplate } from "@/services/gradebook/grade-import-service";

test("正式成绩导出在总评后按目标排列加权得分和达成度，空值可原样重导入", () => {
  const source = fixture();
  source.sourceType = QualityReportSourceType.PLATFORM;
  source.students[0]!.studentId = "student-1";
  source.students[0]!.componentScores.assignment = 96.25;
  source.outcomes = [
    {
      code: "OBJ-1.1",
      title: "目标一",
      threshold: 0.6,
      attainmentIndex: 0.825,
      participantCount: 1,
      componentAllocations: [{ componentCode: "final", allocationRate: 1 }],
      studentScoresById: { "student-1": 92.42 },
    },
    {
      code: "OBJ-2.1",
      title: "目标二",
      threshold: 0.6,
      attainmentIndex: null,
      participantCount: 0,
    },
  ];
  const workbook = buildQualityReportWorkbook(source, {
    includeAttainment: true,
  });
  const basicWorkbook = buildGradeWorkbook(source, "basic");
  const basic = xmlEntry(basicWorkbook, "xl/worksheets/sheet1.xml");
  assert.doesNotMatch(basic, /课程目标|加权得分|达成度|加权计算参考/u);
  assert.match(basic, /总评成绩/u);
  assert.match(basic, /特殊状态/u);
  assert.match(basic, /<c r="D3"[^>]*>.*?<v>96\.25<\/v>/u);
  assert.match(basic, /<c r="H3"[^>]*><v>68\.5<\/v>/u);
  assert.match(basic, /平均分/u);
  assert.equal(parseUploadedGradeWorkbook("xlsx", basicWorkbook).students.length, source.students.length);
  const sheet = xmlEntry(workbook, "xl/worksheets/sheet1.xml");
  assert.match(sheet, /<col min="3" max="3" width="11" customWidth="1"\/>/u);
  assert.match(sheet, /<c r="C1"[^>]*><is><t[^>]*>平时表现<\/t>/u);
  assert.match(sheet, /<c r="C2"[^>]*><is><t[^>]*>（10%）<\/t>/u);
  assert.match(sheet, /<c r="G2"[^>]*><is><t[^>]*>（60%）<\/t>/u);
  assert.match(sheet, /<mergeCell ref="I1:J1"\/>/u);
  assert.match(
    sheet,
    /<c r="M2" t="inlineStr" s="1"><is><t xml:space="preserve"><\/t>/u,
  );
  assert.doesNotMatch(sheet, /加权计算参考|总评说明/u);
  assert.match(sheet, /<c r="D3" s="6"><f>[^<]+<\/f><v>96\.25<\/v>/u);
  assert.match(sheet, /<c r="H3" s="7"><v>68\.5<\/v>/u);
  assert.match(sheet, /<c r="I3" s="9"><v>55\.45<\/v>/u);
  assert.match(sheet, /<c r="J3" s="6"><v>0\.9242<\/v>/u);
  assert.match(
    sheet,
    /<c r="L3" t="inlineStr" s="6"><is><t xml:space="preserve"><\/t>/u,
  );
  const parsed = parseUploadedGradeWorkbook("xlsx", workbook);
  assert.equal(parsed.students.length, 1);
  assert.equal(parsed.students[0]?.totalScore, 68.5);
  assert.equal(parsed.students[0]?.componentScores.assignment, 96.25);
  const changed = fixture().components;
  changed[0].weight = 0.15;
  changed[4].weight = 0.55;
  assert.throws(
    () => parseUploadedGradeWorkbook("xlsx", workbook, { components: changed }),
    /表头权重与正式方案不一致/u,
  );
  const external = readExternalGradeWorkbook(
    parseSpreadsheetWorkbook("xlsx", workbook),
  );
  assert.equal(external.importRows.length, 1);
  assert.equal(external.importRows[0].rowNumber, 3);
});

test("上传成绩工作簿使用正式版式，保留小数并按学号填入达成度", () => {
  const source = fixture();
  source.students[0]!.componentScores.final = 96.25;
  source.students[0]!.componentScores.assignment = 76.6666667;
  source.outcomes = calculateUploadedOutcomeAttainment(
    source.components,
    source.students,
    [
      {
        code: "OBJ-1",
        title: "目标一",
        threshold: 0.68,
        attainmentIndex: null,
        participantCount: 0,
        componentAllocations: [{ componentCode: "final", allocationRate: 1 }],
      },
    ],
  );
  const workbook = buildQualityReportWorkbook(source, {
    includeAttainment: true,
  });
  const sheet = xmlEntry(workbook, "xl/worksheets/sheet1.xml");
  assert.match(sheet, /<mergeCell ref="I1:J1"\/>/u);
  assert.doesNotMatch(sheet, /加权计算参考|总评说明/u);
  assert.match(sheet, /<c r="J3" s="6"><v>0\.9625<\/v>/u);
  const parsed = parseUploadedGradeWorkbook("xlsx", workbook);
  assert.equal(parsed.students[0]?.componentScores.final, 96.25);
  assert.equal(parsed.students[0]?.componentScores.assignment, 76.6667);
  assert.equal(parsed.students[0]?.totalScore, 68.5);
  const external = parseSpreadsheetWorkbook("xlsx", workbook);
  assert.equal(validateGradebookTemplate(external), false);
  const { importRows } = readExternalGradeWorkbook(external);
  assert.equal(importRows[0]?.scoreText, "");
  assert.equal(importRows[0]?.components?.[1]?.scoreText, "76.6667");
});

test("上传使用正式自定义项目和权重，表头冲突与重复列在解析时拦截", () => {
  const components = [
    { code: "project", name: "项目展示", weight: 0.3 },
    { code: "exam", name: "期末考试", weight: 0.7 },
  ];
  const csv = "学号,姓名,项目展示(30%),期末考试(70%)\n001,测试甲,100,0\n";
  const result = parseUploadedGradeWorkbook("csv", Buffer.from(csv), {
    components,
  });
  assert.equal(result.students[0]?.totalScore, 30);
  assert.equal(result.students[0]?.studentNo, "001");
  assert.deepEqual(result.components, components);
  assert.throws(
    () =>
      parseUploadedGradeWorkbook(
        "csv",
        Buffer.from(csv.replace("30%", "20%")),
        { components },
      ),
    /权重与正式方案不一致/u,
  );
  assert.throws(
    () =>
      parseUploadedGradeWorkbook(
        "csv",
        Buffer.from("学号,姓名,项目展示,项目展示,期末考试\n001,甲,10,20,30"),
        { components },
      ),
    /重复成绩列/u,
  );
});

test("关联教学班逐行核对文本学号和姓名，拒绝外班学生与错误姓名", () => {
  const components = [{ code: "exam", name: "期末考试", weight: 1 }];
  const csv =
    "学号,姓名,班级,期末考试\n001,测试甲,行政一班,80\n002,测试乙,行政二班,90\n";
  const roster = [
    { studentNo: "001", displayName: "测试甲", studentId: "student-a" },
  ];
  assert.throws(
    () =>
      parseUploadedGradeWorkbook("csv", Buffer.from(csv), {
        components,
        roster,
      }),
    /所选班级名单不符/u,
  );
  assert.throws(
    () => parseUploadedGradeWorkbook("csv", Buffer.from(csv), { components }),
    /多个班级/u,
  );
  assert.throws(
    () =>
      parseUploadedGradeWorkbook(
        "csv",
        Buffer.from(
          csv.split("\n").slice(0, 2).join("\n").replace("测试甲", "错误姓名"),
        ),
        { components, roster },
      ),
    /所选班级名单不符/u,
  );
  const result = parseUploadedGradeWorkbook(
    "csv",
    Buffer.from(csv.split("\n").slice(0, 2).join("\n")),
    { components, roster },
  );
  assert.equal(result.students[0]?.studentId, "student-a");
  assert.throws(
    () =>
      parseUploadedGradeWorkbook(
        "csv",
        Buffer.from("学号,姓名,教学班,期末考试\n001,测试甲,其他教学班,80"),
        { components, roster, classroomName: "目标教学班" },
      ),
    /教学班与所选班级不一致/u,
  );
});

test("上传分项免修重新分配有效权重，真实零分及未录入分别保留", () => {
  const components = [
    { code: "a", name: "项目A", weight: 0.5 },
    { code: "b", name: "项目B", weight: 0.5 },
  ];
  const result = parseUploadedGradeWorkbook(
    "csv",
    Buffer.from(
      "学号,姓名,项目A,项目B\n001,甲,免修,80\n002,乙,0,0\n003,丙,,80",
    ),
    { components },
  );
  assert.equal(result.students[0]?.totalScore, 80);
  assert.equal(result.students[0]?.componentStatuses?.a, "EXEMPT");
  assert.equal(result.students[1]?.totalScore, 0);
  assert.equal(result.students[2]?.status, "NOT_ENTERED");
});

test("完整成绩单不漏学生，保留零分、前导零学号和特殊状态，并显示正式权重", () => {
  const source = fixture();
  const base = source.students[0]!;
  source.students = Array.from({ length: 96 }, (_, index) => ({
    ...base,
    studentNo: `000${index}`,
    displayName: `验收学生${index}`,
  }));
  source.students[0] = {
    ...base,
    studentNo: "0000",
    totalScore: 0,
    totalScoreOverridden: true,
  };
  source.students[1] = {
    ...base,
    studentNo: "0001",
    status: GradeValueStatus.DEFERRED,
    totalScore: null,
  };
  source.students[2] = {
    ...base,
    studentNo: "0002",
    status: GradeValueStatus.NOT_ENTERED,
    totalScore: null,
    componentScores: { ...base.componentScores, final: null },
  };
  const parsed = parseSpreadsheetWorkbook(
    "xlsx",
    buildQualityReportWorkbook(source),
  );
  assert.deepEqual(
    parsed.sheets.map((sheet) => sheet.name),
    [
      "总评",
      "平时表现",
      "课程作业",
      "期中考试",
      "课程实验",
      "期末考试",
      "导出说明",
    ],
  );
  for (const sheet of parsed.sheets.slice(0, 6))
    assert.equal(sheet.rows.length, 97);
  const total = parsed.sheets[0]!;
  assert.match(total.rows[0]!.cells[2]!.value, /10%/);
  assert.match(total.rows[0]!.cells[6]!.value, /60%/);
  assert.equal(total.rows[1]!.cells[0]!.value, "0000");
  assert.equal(total.rows[1]!.cells[7]!.value, "0");
  assert.equal(total.rows[1]!.cells[7]!.hasFormula, false);
  assert.equal(total.rows[1]!.cells[9]!.hasFormula, true);
  assert.equal(total.rows[1]!.cells[10]!.value, "采用已确认总评");
  assert.equal(total.rows[2]!.cells[8]!.value, "缓考");
  assert.equal(total.rows[3]!.cells[7]!.value, "");
  assert.equal(total.rows[3]!.cells[9]!.value, "");
  assert.equal(total.rows[3]!.cells[6]!.hasFormula, true);
});

test("免修分项不当零分，计算参考重分配其余权重且不改写正式总评", () => {
  const source = fixture();
  source.students[0] = {
    ...source.students[0]!,
    componentScores: {
      regular: 100,
      assignment: 100,
      midterm: 100,
      experiment: 100,
      final: null,
    },
    componentStatuses: { final: "EXEMPT" },
    totalScore: 100,
  };
  const parsed = parseSpreadsheetWorkbook(
    "xlsx",
    buildQualityReportWorkbook(source),
  );
  assert.equal(parsed.sheets[0]!.rows[1]!.cells[9]!.value, "100");
  assert.equal(parsed.sheets[5]!.rows[1]!.cells[3]!.value, "免修");
  assert.equal(parsed.sheets[0]!.rows[1]!.cells[7]!.hasFormula, false);
});

test("导出仅支持完整成绩单，拒绝旧模板和未知格式", () => {
  assert.equal(gradeExportFormatSchema.parse("workbook"), "workbook");
  assert.equal(gradeExportFormatSchema.parse("basic"), "basic");
  assert.equal(gradeExportFormatSchema.safeParse("template").success, false);
  assert.equal(gradeExportFormatSchema.safeParse("csv").success, false);
});

function xmlEntry(data: Buffer, name: string): string {
  let offset = 0;
  while (data.readUInt32LE(offset) === 0x04034b50) {
    const length = data.readUInt32LE(offset + 18);
    const nameLength = data.readUInt16LE(offset + 26);
    const extraLength = data.readUInt16LE(offset + 28);
    const fileName = data
      .subarray(offset + 30, offset + 30 + nameLength)
      .toString("utf8");
    const start = offset + 30 + nameLength + extraLength;
    if (fileName === name)
      return inflateRawSync(data.subarray(start, start + length)).toString(
        "utf8",
      );
    offset = start + length;
  }
  throw new Error(`Missing workbook entry: ${name}`);
}
test("成绩工作簿正文居中，冻结身份列，打印重复表头且保留数字格式", () => {
  const source = fixture();
  source.students.push({
    ...source.students[0]!,
    studentNo: "00002",
    displayName: "较长姓名用于排版核验",
  });
  const workbook = buildQualityReportWorkbook(source);
  const styles = xmlEntry(workbook, "xl/styles.xml");
  const cellStyles =
    styles.match(/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/u)?.[1] ?? "";
  assert.equal(
    [...cellStyles.matchAll(/horizontal="center" vertical="center"/gu)].length,
    11,
  );
  assert.match(styles, /numFmtId="2"/u);
  assert.match(styles, /numFmtId="49"/u);
  const sheet = xmlEntry(workbook, "xl/worksheets/sheet1.xml");
  assert.match(sheet, /xSplit="2" ySplit="1" topLeftCell="C2"/u);
  // 与常规成绩表一致的紧凑版式：竖版 A4、不缩放、行高随内容自适应。
  assert.match(sheet, /orientation="portrait"/u);
  assert.doesNotMatch(sheet, /fitToPage|fitToWidth/u);
  assert.match(sheet, /<row r="2" ht="[\d.]+" customHeight="1">/u);
  // 列宽收窄到常规成绩表尺寸（学号 15、总评 12）。
  assert.match(sheet, /<col min="1" max="1" width="15" customWidth="1"\/>/u);
  assert.match(sheet, /<col min="8" max="8" width="12" customWidth="1"\/>/u);
  assert.match(sheet, /<c r="H2" s="4"><v>68.5<\/v>/u);
  assert.match(sheet, /<c r="H3" s="7"><v>68.5<\/v>/u);
  assert.match(xmlEntry(workbook, "xl/workbook.xml"), /_xlnm.Print_Titles/u);
  assert.doesNotMatch(
    xmlEntry(workbook, "xl/worksheets/sheet7.xml"),
    /<autoFilter/u,
  );
});

test("正式成绩册的长姓名行与其他数据行使用相同行高", () => {
  const source = fixture();
  source.students.push({
    ...source.students[0]!,
    studentNo: "00002",
    displayName: "用于验证成绩册行高的较长学生姓名".repeat(2),
  });
  const workbook = buildQualityReportWorkbook(source, {
    includeAttainment: true,
  });
  for (const file of ["sheet1.xml", "sheet2.xml"]) {
    const sheet = xmlEntry(workbook, `xl/worksheets/${file}`);
    const heights = [...sheet.matchAll(/<row r="[23]" ht="([\d.]+)"/gu)].map(
      (match) => Number(match[1]),
    );
    assert.equal(heights.length, 2);
    assert.equal(heights[0], heights[1]);
    // 行高按紧凑排版自适应，但仍需容纳长姓名换行后的内容。
    assert.ok(heights[0]! > 17);
  }
});
