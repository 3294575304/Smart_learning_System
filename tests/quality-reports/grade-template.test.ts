import test from "node:test";
import * as CFB from "cfb";
import { unzipSync } from "fflate";
import { buildXlsFixture } from "../helpers/student-import-fixtures";
import assert from "node:assert/strict";
import {
  parseSpreadsheetWorkbook,
  workbookStreamFromXls,
  parsedRowValues,
} from "@/services/student-imports/spreadsheet-parser";
import {
  locateHeader,
  describeColumns,
  previewGrades,
  fillTemplate,
  mappingSchema,
  readGradeTemplate,
} from "@/services/quality-reports/grade-template";
import {
  reportStudents,
  gradeDistribution,
} from "@/services/quality-reports/grade-summary";
import { writeWorkbook } from "@/services/quality-reports/xlsx-writer";

const student = (
  studentNo: string,
  totalScore: number | null,
  displayName = "甲",
) => ({ studentNo, displayName, status: "SCORED" as const, totalScore });
test("模板按学号与姓名核对，保留前导零、行序、原值与真实零分", async () => {
  const rows = [
    ["录入成绩模板"],
    [
      "成绩标识(文本)",
      "姓名(文本)",
      "学号(文本)",
      "期末成绩(100.0%)(文本)",
      "特殊原因",
    ],
    ["正常", "乙", "002", "", ""],
    ["正常", "甲", "001", "", ""],
    ["正常", "甲", "003", "88", ""],
    ["正常", "甲", "004", "", ""],
    ["正常", "甲", "005", "", ""],
    ["正常", "甲", "005", "", ""],
    ["正常", "甲", "006", "", ""],
    ["正常", "甲", "007", "", ""],
    ["正常", "甲", "008", "", ""],
    ["正常", "甲", "009", "", ""],
  ];
  const file = writeWorkbook([
    {
      name: "成绩录入",
      widths: [14, 14, 14, 14, 14],
      rows: rows.map((r) => r.map((value) => ({ value }))),
    },
  ]);
  const { sheets } = await readGradeTemplate(
    new File([new Uint8Array(file)], "test.xlsx"),
  );
  const sheet = sheets[0];
  assert.ok(sheet);
  const { header } = locateHeader(sheets);
  assert.equal(header, 2);
  const { mapping, features } = describeColumns(sheet, header);
  assert.deepEqual(mapping, { studentNo: 2, name: 1, score: 3 });
  assert.doesNotMatch(JSON.stringify(features), /甲|乙|002/);
  const preview = previewGrades(sheet, header, mapping, [
    student("001", 0),
    student("002", 89.5, "乙"),
    student("003", 50),
    student("004", 77, "丙"),
    student("005", 50),
    { ...student("006", 0), status: "ABSENT" },
    student("007", null),
    student("008", 65),
    student("008", 67),
  ]);
  assert.deepEqual(
    preview.map((r) => r.score),
    [90, 0, null, null, null, null, null, null, null, null],
  );
  assert.deepEqual(
    preview.slice(2).map((r) => r.reason),
    [
      "已有内容",
      "姓名不符",
      "重复学号",
      "重复学号",
      "特殊状态或缺分",
      "特殊状态或缺分",
      "重复学号",
      "未匹配学号",
    ],
  );
  const out = parseSpreadsheetWorkbook(
    "xlsx",
    fillTemplate(file, sheet, header, mapping, preview),
  ).sheets[0];
  assert.ok(out);
  assert.equal(
    out.rows[2]?.cells.find((c) => c.columnIndex === 3)?.type,
    "string",
  );
  assert.deepEqual(out.rows.slice(2, 5).map(parsedRowValues), [
    ["正常", "乙", "002", "90", ""],
    ["正常", "甲", "001", "0", ""],
    rows[4],
  ]);
});
test("存在已填总评列时优先识别空成绩列", () => {
  const sheet = parseSpreadsheetWorkbook(
    "xlsx",
    writeWorkbook([
      {
        name: "录入",
        widths: [12, 12, 12, 12],
        rows: [
          ["学号", "姓名", "总评", "成绩"],
          ["001", "甲", "88", ""],
        ].map((row) => row.map((value) => ({ value }))),
      },
    ]),
  ).sheets[0];
  assert.ok(sheet);
  assert.equal(describeColumns(sheet, 1).mapping.score, 3);
});
test("原格式回填保留其他工作表、样式、列宽和公式", () => {
  const original = writeWorkbook([
    { name: "说明", widths: [18], rows: [[{ value: "保留本表" }]] },
    {
      name: "成绩",
      widths: [21, 12, 15, 23],
      rows: [
        ["学号", "姓名", "成绩", "公式"].map((value) => ({ value })),
        [
          { value: "001" },
          { value: "甲" },
          { value: null, style: 3 },
          { value: 2, formula: "1+1" },
        ],
      ],
    },
  ]);
  const sheet = parseSpreadsheetWorkbook("xlsx", original).sheets[1];
  assert.ok(sheet);
  const mapping = { studentNo: 0, name: 1, score: 2 };
  const result = fillTemplate(
    original,
    sheet,
    1,
    mapping,
    previewGrades(sheet, 1, mapping, [student("001", 89.5)]),
  );
  const before = unzipSync(original),
    after = unzipSync(result);
  const path = "xl/worksheets/sheet2.xml";
  for (const key of Object.keys(before))
    if (key !== path) assert.deepEqual(after[key], before[key]);
  const normalize = (bytes: Uint8Array) =>
    Buffer.from(bytes)
      .toString()
      .replace(/<c r="C2"[^>]*?(?:\/>|>[\s\S]*?<\/c>)/, "");
  assert.equal(normalize(after[path]!), normalize(before[path]!));
  assert.match(
    Buffer.from(after[path]!).toString(),
    /<c r="C2" s="\d+"><v>90<\/v>/,
  );
});

test("XLS 模板仅写空分数，保留既有成绩和文本学号", () => {
  const fixture = buildXlsFixture({
    name: "录入",
    headers: ["学号", "姓名", "成绩"],
    rows: [
      ["001", "甲", ""],
      ["002", "乙", "78"],
    ],
  });
  // 解析器的最小夹具没有完整目录树，按 BIFF8 常规扇区大小构建可编辑的 OLE 文件。
  const book = CFB.utils.cfb_new();
  const stream = Buffer.alloc(4096);
  workbookStreamFromXls(fixture).copy(stream);
  CFB.utils.cfb_add(book, "Workbook", stream);
  const original = Buffer.from(CFB.write(book, { type: "buffer" }));
  const sheet = parseSpreadsheetWorkbook("xls", original).sheets[0];
  assert.ok(sheet);
  const mapping = { studentNo: 0, name: 1, score: 2 };
  const result = fillTemplate(
    original,
    sheet,
    1,
    mapping,
    previewGrades(sheet, 1, mapping, [
      student("001", 80.5),
      student("002", 60, "乙"),
    ]),
  );
  assert.deepEqual(
    parseSpreadsheetWorkbook("xls", result)
      .sheets[0]?.rows.slice(1)
      .map(parsedRowValues),
    [
      ["001", "甲", "81"],
      ["002", "乙", "78"],
    ],
  );
});

test("成绩列可手选，禁止重叠，错误文件受控拒绝", async () => {
  assert.equal(
    mappingSchema.safeParse({ studentNo: 0, name: 1, score: 1 }).success,
    false,
  );
  await assert.rejects(
    readGradeTemplate(new File(["not excel"], "a.xls")),
    /无法读取/,
  );
  await assert.rejects(
    readGradeTemplate(new File(["a"], "a.xlsx", { type: "text/html" })),
    /上传/,
  );
});
test("报告只取整总评，再按整数分段，原始台账不变", () => {
  const raw = [59.49, 59.5, 69.5, 79.5, 89.5, 92.8, null].map((totalScore) => ({
    totalScore,
  }));
  const totals = reportStudents(raw).map((r) => r.totalScore);
  assert.deepEqual(totals, [59, 60, 70, 80, 90, 93, null]);
  assert.deepEqual(
    gradeDistribution(totals.filter((x) => x !== null)).map((x) => x.count),
    [2, 1, 1, 1, 1],
  );
  assert.equal(raw[0]?.totalScore, 59.49);
});
