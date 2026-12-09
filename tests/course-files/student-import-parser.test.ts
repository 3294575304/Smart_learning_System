import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { StudentImportOperationError } from "@/services/student-imports/errors";
import {
  parseSpreadsheetWorkbook,
  parsedRowValues,
} from "@/services/student-imports/spreadsheet-parser";
import {
  buildCsvFixture,
  buildXlsFixture,
  buildXlsxFixture,
  buildZipFixture,
  officialStudentRosterHeaders,
} from "../helpers/student-import-fixtures";

const rosterRows = [
  [
    "2026-2027-1",
    "PYTHON-01",
    "000000000000000001",
    "学生甲",
    "软件1班",
    "",
    "",
    "",
    "",
    "",
  ],
  [
    "2026-2027-1",
    "PYTHON-01",
    "000000000000000002",
    "学生乙",
    "软件1班",
    "",
    "",
    "",
    "",
    "",
  ],
];

test("学生名单解析器读取 CSV、XLSX 和旧版 XLS，并保留学号文本", () => {
  const csv = parseSpreadsheetWorkbook(
    "csv",
    buildCsvFixture({ rows: rosterRows }),
  );
  const xlsx = parseSpreadsheetWorkbook(
    "xlsx",
    buildXlsxFixture([
      {
        name: "Roster",
        headers: officialStudentRosterHeaders,
        rows: rosterRows,
      },
    ]),
  );
  const xls = parseSpreadsheetWorkbook(
    "xls",
    buildXlsFixture({
      name: "Roster",
      headers: officialStudentRosterHeaders,
      rows: rosterRows,
    }),
  );

  for (const workbook of [csv, xlsx, xls]) {
    assert.equal(workbook.sheets.length, 1);
    const sheet = workbook.sheets[0];
    assert.ok(sheet);
    assert.equal(sheet.rows.length, 3);
    assert.equal(sheet.rows[0]?.cells[0]?.value, "学年学期(文本)");
    assert.equal(sheet.rows[0]?.cells[9]?.value, "备注(文本)");
    assert.equal(sheet.rows[1]?.cells[2]?.value, "000000000000000001");
    assert.equal(sheet.rows[1]?.cells[2]?.type, "string");
  }
});

test("XLSX 解析器标记隐藏工作表、合并单元格和公式单元格", () => {
  const workbook = parseSpreadsheetWorkbook(
    "xlsx",
    buildXlsxFixture([
      {
        name: "HiddenRoster",
        headers: officialStudentRosterHeaders,
        rows: rosterRows,
        hidden: true,
        mergedRanges: ["A1:B1"],
        formulaCells: [
          {
            rowNumber: 2,
            columnIndex: 2,
            formula: "1+1",
            value: "2",
          },
        ],
      },
    ]),
  );

  const sheet = workbook.sheets[0];
  assert.ok(sheet);
  assert.equal(sheet.hidden, true);
  assert.deepEqual(sheet.mergedRanges[0], {
    ref: "A1:B1",
    startRow: 1,
    endRow: 1,
    startColumnIndex: 0,
    endColumnIndex: 1,
  });
  assert.equal(sheet.rows[1]?.cells[2]?.hasFormula, true);
});

test("XLS 解析器标记合并单元格和公式单元格", () => {
  const workbook = parseSpreadsheetWorkbook(
    "xls",
    buildXlsFixture({
      name: "Roster",
      headers: officialStudentRosterHeaders,
      rows: rosterRows,
      mergedRanges: ["A2:B2"],
      formulaCells: [
        {
          rowNumber: 2,
          columnIndex: 2,
          formula: "1+1",
          value: "2",
        },
      ],
    }),
  );

  const sheet = workbook.sheets[0];
  assert.ok(sheet);
  assert.equal(sheet.mergedRanges[0]?.ref, "A2:B2");
  assert.equal(sheet.rows[1]?.cells[2]?.hasFormula, true);
});

test("XLSX 解析器兼容带命名空间前缀的标准 OOXML 标签", () => {
  const workbook = parseSpreadsheetWorkbook(
    "xlsx",
    readFileSync("outputs/full-system-e2e/student-roster-e2e.xlsx"),
  );
  const sheet = workbook.sheets[0];
  assert.equal(workbook.sheets.length, 1);
  assert.equal(sheet?.name, "学生名单");
  assert.equal(sheet?.rows.length, 13);
  assert.equal(sheet?.rows[0]?.cells.length, 10);
  assert.deepEqual(sheet?.rows[1]?.cells[2], {
    rowNumber: 2,
    columnIndex: 2,
    columnName: "C",
    hasFormula: false,
    value: "000202600001",
    rawValue: "000202600001",
    type: "string",
  });
});

test("解析器拒绝不可解析的工作簿内容", () => {
  assert.throws(
    () => parseSpreadsheetWorkbook("xlsx", Buffer.from("not a zip", "utf8")),
    StudentImportOperationError,
  );
  assert.throws(
    () =>
      parseSpreadsheetWorkbook("xls", Buffer.from("not an ole file", "utf8")),
    StudentImportOperationError,
  );
  assert.throws(
    () => parseSpreadsheetWorkbook("csv", Buffer.from([0x61, 0x00, 0x62])),
    StudentImportOperationError,
  );
});

test("Excel/WPS 另存产生的反斜杠目录条目不会被判成非法路径", () => {
  // 用户在 Excel 里「另存为/建立副本」后，zip 里会出现 `xl\worksheets/` 这类目录条目。
  const workbook = parseSpreadsheetWorkbook(
    "xlsx",
    buildXlsxFixture(
      [
        {
          name: "问卷汇总",
          headers: officialStudentRosterHeaders,
          rows: rosterRows,
        },
      ],
      { windowsStyleDirectories: true },
    ),
  );
  assert.equal(workbook.sheets[0]?.name, "问卷汇总");
  assert.equal(workbook.sheets[0]?.rows.length, rosterRows.length + 1);
});

test("解析器仍然拒绝越界路径（zip slip）", () => {
  const buffer = buildZipFixture([
    { name: "xl/workbook.xml", data: Buffer.from("<workbook/>", "utf8") },
    { name: "..\\evil.xml", data: Buffer.from("<evil/>", "utf8") },
  ]);
  assert.throws(
    () => parseSpreadsheetWorkbook("xlsx", buffer),
    (error: unknown) =>
      error instanceof StudentImportOperationError &&
      error.message.includes("非法路径"),
  );
});

test("Excel 省略空白单元格时列号仍然对齐", () => {
  // 真实案例：问卷「指标编码」留空，Excel 另存后直接丢掉那一格，
  // 按数组下标取值会把「量表均值」当成「样本数」。
  const buffer = buildXlsxFixture(
    [
      {
        name: "问卷汇总",
        headers: ["指标类型", "指标编码", "指标名称", "样本数", "量表均值"],
        rows: [
          ["总体", "", "课程总体满意度", "11", "4.18"],
          ["维度", "DIM-1", "教学内容", "11", "4.18"],
        ],
      },
    ],
    { omitBlankCells: true, windowsStyleDirectories: true },
  );
  const sheet = parseSpreadsheetWorkbook("xlsx", buffer).sheets[0]!;
  assert.deepEqual(parsedRowValues(sheet.rows[0]!), [
    "指标类型",
    "指标编码",
    "指标名称",
    "样本数",
    "量表均值",
  ]);
  assert.deepEqual(parsedRowValues(sheet.rows[1]!), [
    "总体",
    "",
    "课程总体满意度",
    "11",
    "4.18",
  ]);
  assert.deepEqual(parsedRowValues(sheet.rows[2]!), [
    "维度",
    "DIM-1",
    "教学内容",
    "11",
    "4.18",
  ]);
});
