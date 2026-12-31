import assert from "node:assert/strict";
import test from "node:test";
import {
  findMissingComponentStudents,
  transcriptImportRows,
  validateGradebookTemplate,
} from "@/services/gradebook/grade-import-service";
import { readFile } from "node:fs/promises";

import { GradebookOperationError } from "@/services/gradebook/errors";
import { readExternalGradeWorkbook } from "@/services/gradebook/external-grade-workbook";
import {
  columnNameFromIndex,
  parseSpreadsheetWorkbook,
  type ParsedSpreadsheetCell,
  type ParsedSpreadsheetSheet,
} from "@/services/student-imports/spreadsheet-parser";

function sheet(
  name: string,
  rows: Array<Array<string | Partial<ParsedSpreadsheetCell>>>,
  hidden = false,
): ParsedSpreadsheetSheet {
  return {
    name,
    index: 0,
    hidden,
    mergedRanges: [],
    rows: rows.map((row, index) => ({
      rowNumber: index + 1,
      cells: row.map((entry, columnIndex) => {
        const data = typeof entry === "string" ? { value: entry } : entry;
        return {
          rowNumber: index + 1,
          columnIndex,
          columnName: columnNameFromIndex(columnIndex),
          value: data.value ?? "",
          rawValue: data.value ?? "",
          type: data.value ? "string" : "blank",
          hasFormula: false,
          ...data,
        };
      }),
    })),
  };
}

test("按方案名称区分同类型分项，保留乱序、权重表头和零分", () => {
  const scheme = [
    { id: "prep", name: "实验预习", type: "REGULAR_PERFORMANCE" },
    { id: "lab", name: "上机实验", type: "REGULAR_PERFORMANCE" },
    { id: "report", name: "实验报告", type: "REGULAR_PERFORMANCE" },
    { id: "exam", name: "期末考试", type: "FINAL_EXAM" },
  ] as const;
  const read = (...headers: string[]) =>
    readExternalGradeWorkbook(
      {
        format: "xlsx",
        sheets: [
          sheet("模拟成绩", [
            ["学号", "姓名", ...headers],
            ["001", "学生甲", "0", "82", "93", "79"].slice(
              0,
              headers.length + 2,
            ),
          ]),
        ],
      },
      scheme,
    ).importRows[0]?.components?.map((part) => [
      part.componentId,
      part.scoreText,
    ]);
  assert.deepEqual(
    read(
      "上机实验（15%）",
      "实验预习(15%)",
      "实验报告（20%）",
      "期末考试（50%）",
    ),
    [
      ["lab", "0"],
      ["prep", "82"],
      ["report", "93"],
      ["exam", "79"],
    ],
  );
  assert.deepEqual(read("实验报告"), [["report", "0"]]);
  assert.deepEqual(read("期末成绩"), [["exam", "0"]]);
  assert.throws(() => read("平时表现"), /多个考核分项/u);
  assert.throws(() => read("期末考试", "期末成绩"), /多个成绩列/u);
});

test("含分项的外部工作簿忽略总评并保留分项成绩", () => {
  const { sheetName, scoreHeader, importRows } = readExternalGradeWorkbook({
    format: "xlsx",
    sheets: [
      sheet("课程实验", [
        ["学号", "姓名", "课程实验", "总评成绩"],
        ["00123", "学生甲", "20", "20"],
      ]),
      sheet("期中考试", [
        ["学号", "姓名", "总成绩"],
        ["00123", "学生甲", "20"],
      ]),
      sheet("成绩汇总", [
        ["课程成绩报表"],
        ["学生姓名", "学生学号", "平时成绩", "总评成绩", "备注"],
        [
          "学生甲",
          "00123",
          "90",
          { value: "87.12345", type: "number", hasFormula: true },
          "",
        ],
        ["学生乙", { value: "124", type: "number" }, "0", "0", ""],
        ["平均分", "", "", "43.5617"],
      ]),
      sheet("期末成绩", [["学号", "姓名", "总成绩"]]),
      sheet("参考", [["学号", "姓名", "总评成绩"]]),
    ],
  });
  assert.equal(sheetName, "成绩汇总");
  assert.equal(scoreHeader, "分项成绩（平台计算总评）");
  assert.deepEqual(
    importRows.map(({ rowNumber, studentNo, scoreText }) => [
      rowNumber,
      studentNo,
      scoreText,
    ]),
    [
      [3, "00123", ""],
      [4, "124", ""],
    ],
  );
  assert.deepEqual(
    importRows.map((row) => row.components?.[0]?.scoreText),
    ["90", "0"],
  );
});

test("普通单表保留特殊状态和班级信息，但不读取总评分数", () => {
  const { importRows } = readExternalGradeWorkbook({
    format: "xls",
    sheets: [
      sheet("Sheet1", [
        ["成绩（百分制）", "姓名", "学号", "教学班", "特殊状态"],
        ["", "学生甲", "00123", "一班", "缺考"],
        [
          { value: "0.854321", type: "number", isPercentage: true },
          "学生乙",
          "00124",
          "一班",
          "",
        ],
        ["70%", "学生丙", "00125", "一班", ""],
      ]),
    ],
  });
  assert.equal(importRows[0]?.specialText, "缺考");
  assert.equal(importRows[0]?.className, "一班");
  assert.equal(importRows[1]?.scoreText, "");
  assert.equal(importRows[2]?.scoreText, "");
});

test("忽略总评公式错误和越界值，只读取分项成绩", () => {
  const { importRows } = readExternalGradeWorkbook({
    format: "xlsx",
    sheets: [
      sheet("Sheet1", [
        ["Student ID", "Student Name", "Final Grade"],
        ["001", "学生甲", { hasFormula: true }],
        [
          "002",
          "学生乙",
          { value: "#DIV/0!", type: "error", hasFormula: true },
        ],
        ["003", "学生丙", { value: "100.00001", type: "number" }],
      ]),
    ],
  });
  assert.deepEqual(
    importRows.map((row) => row.scoreText),
    ["", "", ""],
  );
  assert.deepEqual(
    importRows.map((row) => row.sourceError),
    [undefined, undefined, undefined],
  );
});

test("总评列旁的五项汇总按考核类型读取，保留零分与公式文本数值", () => {
  const { importRows } = readExternalGradeWorkbook({
    format: "xlsx",
    sheets: [
      sheet("总评", [
        [
          "学号",
          "姓名",
          "平时表现（10%）",
          "课程作业",
          "期中考试",
          "课程实验",
          "期末成绩",
          "总评成绩",
        ],
        [
          "001",
          "学生甲",
          "0",
          "87",
          "80",
          "88",
          { value: "95.375", type: "string", hasFormula: true },
          "86",
        ],
        ["002", "学生乙", "", "93", "", "", "", "90"],
      ]),
    ],
  });
  assert.equal(importRows[0]?.scoreText, "");
  assert.deepEqual(
    importRows[0]?.components?.map(({ type, scoreText }) => [type, scoreText]),
    [
      ["REGULAR_PERFORMANCE", "0"],
      ["COURSE_ASSIGNMENT", "87"],
      ["MIDTERM_EXAM", "80"],
      ["COURSE_EXPERIMENT", "88"],
      ["FINAL_EXAM", "95.375"],
    ],
  );
  assert.deepEqual(
    importRows[1]?.components?.map(({ type }) => type),
    ["COURSE_ASSIGNMENT"],
  );
});

test("单项筛选使用所选分项汇总，只有考核总览展示课程总评", async () => {
  const component = await readFile(
    new URL(
      "../../components/courses/gradebook-workspace.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(component, /selectedComponent\.name\}汇总/u);
  assert.match(component, /selectedComponent && visibleItems\.length === 0/u);
  assert.match(component, /!itemFilter &&\s*\(\s*<th[^>]*>\s*总评/u);
  assert.match(
    component,
    /!itemFilter &&\s*\(\s*<td[^>]*>\s*\{student\.latestGrade/u,
  );
});

test("无课程总评、隐藏工作表和多个同等成绩来源不会被猜测导入", () => {
  const headers = ["学号", "姓名", "成绩"];
  assert.throws(
    () =>
      readExternalGradeWorkbook({
        format: "xlsx",
        sheets: [
          sheet("期中考试", [headers]),
          sheet("隐藏汇总", [headers], true),
        ],
      }),
    (error) =>
      error instanceof GradebookOperationError &&
      error.code === "EXTERNAL_GRADE_HEADER_MISSING",
  );
  assert.throws(
    () =>
      readExternalGradeWorkbook({
        format: "xlsx",
        sheets: [sheet("成绩甲", [headers]), sheet("成绩乙", [headers])],
      }),
    (error) =>
      error instanceof GradebookOperationError &&
      error.code === "EXTERNAL_GRADE_HEADER_AMBIGUOUS",
  );
});

test("系统模板的空白单元格不会吞掉下一列的计算公式", async () => {
  const data = await readFile(
    new URL(
      "../../assets/gradebook-templates/成绩导入系统通用模板.xlsx",
      import.meta.url,
    ),
  );
  const workbook = parseSpreadsheetWorkbook("xlsx", data);
  assert.equal(validateGradebookTemplate(workbook), true);
  const { sheets } = workbook;
  const total = sheets.find(({ name }) => name === "总评");
  assert.ok(total);
  const firstDataRow = total.rows.find(({ rowNumber }) => rowNumber === 2);
  assert.ok(firstDataRow);
  assert.deepEqual(
    firstDataRow.cells
      .filter(({ hasFormula }) => hasFormula)
      .map(({ columnName }) => columnName),
    ["C", "D", "E", "F", "G"],
  );
  assert.equal(
    firstDataRow.cells.find(({ columnName }) => columnName === "A")?.value,
    "",
  );
  assert.equal(
    total.rows[0]?.cells.find(({ columnName }) => columnName === "H")?.value,
    "特殊状态",
  );
  const filled = sheet("分项示例", [
    ["学号", "姓名", "平时表现"],
    ["00123", "示例学生", "96.25"],
  ]).rows[1];
  assert.ok(filled);
  firstDataRow.cells = filled.cells;
  const rows = transcriptImportRows(workbook, {
    course: { id: "course", name: "课程", term: "2026", courseNo: "01" },
    classroom: { id: "classroom", name: "一班", courseId: "course" },
  });
  assert.equal(rows[0]?.studentNo, "00123");
  assert.equal(rows[0]?.scoreText, "");
  assert.equal(rows[0]?.components?.[0]?.scoreText, "96.25");
});

test("旧通用模板改成当前方案表头后按名称导入，拒绝权重冲突和错位公式", async () => {
  const workbook = parseSpreadsheetWorkbook(
    "xlsx",
    await readFile(
      new URL(
        "../../assets/gradebook-templates/成绩导入系统通用模板.xlsx",
        import.meta.url,
      ),
    ),
  );
  const scheme = [
    { id: "lab", name: "课程设计", type: "OTHER", weight: 40 },
    { id: "exam", name: "期末考试", type: "FINAL_EXAM", weight: 60 },
  ] as const;
  workbook.sheets[0] = sheet("总评", [
    ["学号", "姓名", "期末考试（60%）", "课程设计（40%）"],
    ["001", "示例", "0", "88"],
    ["", "", { hasFormula: true }],
  ]);
  assert.equal(validateGradebookTemplate(workbook, scheme), false);
  const result = readExternalGradeWorkbook(workbook, scheme);
  assert.equal(result.importRows.length, 1);
  assert.deepEqual(
    result.importRows[0]?.components?.map((c) => [c.componentId, c.scoreText]),
    [
      ["exam", "0"],
      ["lab", "88"],
    ],
  );
  assert.throws(
    () =>
      readExternalGradeWorkbook(workbook, [
        scheme[0],
        { ...scheme[1], weight: 50 },
      ]),
    /权重/,
  );
  workbook.sheets[0].rows[1]!.cells[2]!.hasFormula = true;
  assert.throws(
    () => validateGradebookTemplate(workbook, scheme),
    /旧分表或公式/,
  );
});

test("部分导入时预览列出缺少成绩的在读学生", () => {
  const roster = Array.from({ length: 97 }, (_, i) => ({
    studentId: String(i),
    studentNo: String(i).padStart(5, "0"),
    studentName: "学生 " + i,
  }));
  const component = {
    componentId: "practice",
    name: "平时表现",
    score: "0",
    status: "SCORED" as const,
  };
  const rows = roster.map(({ studentId }) => ({
    matchedStudentId: studentId,
    components: [component],
  }));
  assert.deepEqual(findMissingComponentStudents(roster, rows.slice(0, 96)), [
    {
      name: "平时表现",
      missing: [{ studentNo: "00096", studentName: "学生 96" }],
    },
  ]);
  assert.deepEqual(findMissingComponentStudents(roster, rows), []);
  assert.deepEqual(findMissingComponentStudents(roster, []), []);
});

test("部分导入只覆盖对应学生，未导入者沿用原成绩，无原成绩时保持未录入", async () => {
  const { studentGradeItems } =
    await import("../../services/gradebook/student-grade-items");
  const { importedComponentSourceKey } =
    await import("../../services/gradebook/constants");
  const original = { sourceKey: "platform", entries: [] };
  const summary = {
    sourceKey: importedComponentSourceKey("exam"),
    entries: [
      { studentId: "a", revisions: [{ status: "SCORED" }] },
      { studentId: "b", revisions: [{ status: "NOT_ENTERED" }] },
      { studentId: "c", revisions: [{ status: "ABSENT" }] },
    ],
  };
  const items = [original, summary];
  assert.deepEqual(studentGradeItems(items, "exam", "a"), [summary]);
  assert.deepEqual(studentGradeItems(items, "exam", "b"), [original]);
  assert.deepEqual(studentGradeItems(items, "exam", "c"), [summary]);
  assert.deepEqual(studentGradeItems(items, "exam", "d"), [original]);
  assert.deepEqual(studentGradeItems([summary], "exam", "d"), []);
});
