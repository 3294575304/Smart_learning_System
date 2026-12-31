import { AssessmentComponentType, Prisma } from "@prisma/client";

import { GradebookOperationError } from "@/services/gradebook/errors";
import { normalizeExportedGradeSheet } from "./exported-grade-sheet";
import type {
  ParsedSpreadsheetCell,
  ParsedSpreadsheetRow,
  ParsedSpreadsheetSheet,
  ParsedSpreadsheetWorkbook,
} from "@/services/student-imports/spreadsheet-parser";

const HEADER_SEARCH_LIMIT = 30;
const STUDENT_NO_HEADERS = new Set([
  "学号",
  "学生学号",
  "学生编号",
  "studentid",
  "studentnumber",
  "studentno",
]);
const STUDENT_NAME_HEADERS = new Set([
  "姓名",
  "学生姓名",
  "学生名称",
  "studentname",
  "name",
]);
const FINAL_GRADE_HEADERS = new Set([
  "总评",
  "总评成绩",
  "总评得分",
  "课程总评",
  "课程总评成绩",
  "综合成绩",
  "课程总成绩",
  "finalgrade",
  "overallgrade",
  "overallscore",
]);
const GENERAL_GRADE_HEADERS = new Set([
  "成绩",
  "得分",
  "分数",
  "总成绩",
  "总分",
  "score",
  "grade",
  "totalscore",
]);
const COMPONENT_SHEET =
  /作业|期中|期末|实验|签到|考勤|平时|考试|测验|练习|assignment|midterm|attendance|quiz/iu;
const REFERENCE_SHEET = /参考|示例|样例|说明|sample|example|instructions/iu;
const FOOTER_LABEL =
  /^(?:平均分|合计|总计|汇总|制表人|制表日期|说明)(?:\s*:.*)?$/u;

export const IMPORT_COMPONENT_COLUMNS = [
  {
    type: AssessmentComponentType.REGULAR_PERFORMANCE,
    name: "平时表现",
    aliases: ["平时表现", "平时成绩", "平时分"],
  },
  {
    type: AssessmentComponentType.COURSE_ASSIGNMENT,
    name: "课程作业",
    aliases: ["课程作业", "作业成绩", "作业分"],
  },
  {
    type: AssessmentComponentType.MIDTERM_EXAM,
    name: "期中考试",
    aliases: ["期中考试", "期中成绩", "期中考试成绩"],
  },
  {
    type: AssessmentComponentType.COURSE_EXPERIMENT,
    name: "课程实验",
    aliases: ["课程实验", "实验成绩", "课程实验成绩"],
  },
  {
    type: AssessmentComponentType.FINAL_EXAM,
    name: "期末考试",
    aliases: ["期末考试", "期末成绩", "期末考试成绩"],
  },
] as const;

export interface GradeImportComponentCell {
  componentId?: string;
  type: AssessmentComponentType;
  label: string;
  scoreText: string;
  statusText: string;
  sourceError?: { code: string; message: string };
}

export interface GradeImportRow {
  rowNumber: number;
  values: string[];
  studentNoCell: ParsedSpreadsheetCell | undefined;
  term: string;
  courseNo: string;
  studentNo: string;
  studentName: string;
  className: string;
  scoreText: string;
  specialText: string;
  specialReason: string | null;
  gradeType: string;
  sourceError?: { code: string; message: string };
  components?: GradeImportComponentCell[];
}

export function normalizeGradeImportValue(value: string): string {
  return value
    .normalize("NFKC")
    .replace(/\uFEFF/gu, "")
    .trim();
}

function headerKey(cell: Pick<ParsedSpreadsheetCell, "value">): string {
  return normalizeGradeImportValue(cell.value)
    .replace(
      /\((?:文本|百分制|100分|\d+(?:\.\d+)?%|0\s*[-–~至]\s*100(?:分)?)\)$/u,
      "",
    )
    .replace(/[\s_-]+/gu, "")
    .toLowerCase();
}

type SchemeComponent = {
  weight?: Prisma.Decimal | number;
  id: string;
  name: string;
  type: AssessmentComponentType;
};

function matchColumn(
  cell: ParsedSpreadsheetCell,
  scheme: readonly SchemeComponent[],
) {
  const key = headerKey(cell);
  if (
    !key ||
    STUDENT_NO_HEADERS.has(key) ||
    STUDENT_NAME_HEADERS.has(key) ||
    FINAL_GRADE_HEADERS.has(key) ||
    GENERAL_GRADE_HEADERS.has(key) ||
    [
      "学期",
      "学年学期",
      "课程号",
      "课程编号",
      "课程代码",
      "教学班",
      "教学班名称",
      "班级",
      "班级名称",
      "特殊状态",
      "特殊原因",
      "特殊成绩状态",
      "总评说明",
      "特殊状态说明",
      "备注",
    ].includes(key)
  )
    return;
  const exact = scheme.filter(
    (part) => headerKey({ value: part.name }) === key,
  );
  const legacy = IMPORT_COMPONENT_COLUMNS.find((part) =>
    part.aliases.some((alias) => alias === key),
  );
  // Several independent assessments can share one type. Never pick the first by type.
  const matches = exact.length
    ? exact
    : scheme.filter((part) => part.type === legacy?.type);
  const target = matches[0];
  const type = target?.type ?? legacy?.type;
  if (!type) return;
  return {
    type,
    componentId: target?.id,
    ambiguous: matches.length > 1,
    label: cell.value.trim(),
    index: cell.columnIndex,
  };
}

function identifyHeader(
  sheet: ParsedSpreadsheetSheet,
  row: ParsedSpreadsheetRow,
  scheme: readonly SchemeComponent[],
) {
  const cells = row.cells.filter(
    (cell) => cell.type === "string" && !cell.hasFormula,
  );
  const matching = (names: ReadonlySet<string>) =>
    cells.filter((cell) => names.has(headerKey(cell)));
  const studentNos = matching(STUDENT_NO_HEADERS);
  const studentNames = matching(STUDENT_NAME_HEADERS);
  if (studentNos.length === 0 || studentNames.length === 0) return [];

  const totals = matching(FINAL_GRADE_HEADERS);
  const scores =
    totals.length > 0
      ? totals
      : COMPONENT_SHEET.test(sheet.name)
        ? []
        : matching(GENERAL_GRADE_HEADERS);
  const componentHeaders = cells.filter((cell) => matchColumn(cell, scheme));
  const component = componentHeaders[0];
  // Component detail sheets may also contain a total for that single activity.
  // Prefer the workbook's summary, then sheets covering multiple components.
  const priority = component
    ? /^(?:总评(?:成绩)?|成绩汇总|课程成绩汇总)$/u.test(sheet.name.trim())
      ? 5
      : componentHeaders.length > 1
        ? 4
        : 3
    : totals.length > 0
      ? 2
      : 1;
  return (component ? [component] : scores).map((score) => ({
    sheet,
    row,
    score,
    priority,
    studentNo: studentNos.length === 1 ? studentNos[0] : undefined,
    studentName: studentNames.length === 1 ? studentNames[0] : undefined,
  }));
}

function externalScore(
  cell: ParsedSpreadsheetCell | undefined,
  acceptFormulaText = false,
) {
  const value = normalizeGradeImportValue(cell?.value ?? "");
  if (cell?.hasFormula && cell.type === "blank") {
    return {
      scoreText: "",
      sourceError: {
        code: "SCORE_FORMULA_NO_VALUE",
        message:
          "成绩公式没有已保存的数值结果。请在 Excel 或 WPS 中重新计算并保存。",
      },
    };
  }
  if (
    cell?.type === "error" ||
    cell?.type === "boolean" ||
    (cell?.hasFormula &&
      cell.type !== "number" &&
      !(acceptFormulaText && cell.type === "string"))
  ) {
    return {
      scoreText: value,
      sourceError: {
        code: "SCORE_CELL_INVALID",
        message: "成绩单元格必须为有效的数值，或保存了数值结果的公式。",
      },
    };
  }
  if (!value) return { scoreText: "" };
  const textPercentage = cell?.type === "string" && value.endsWith("%");
  const numberText = textPercentage ? value.slice(0, -1).trim() : value;
  const numeric =
    cell?.type === "number"
      ? /^[+-]?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/iu
      : /^[+-]?\d+(?:\.\d+)?$/u;
  if (!numeric.test(numberText)) return { scoreText: value };
  // Validate the original value before applying the ledger's four-place precision.
  const decimal = new Prisma.Decimal(numberText);
  const score = cell?.isPercentage ? decimal.mul(100) : decimal;
  if (!score.isFinite() || score.lt(0) || score.gt(100)) {
    return {
      scoreText: value,
      sourceError: {
        code: "SCORE_OUT_OF_RANGE",
        message: "成绩必须在 0 到 100 之间。",
      },
    };
  }
  return {
    scoreText: score
      .toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP)
      .toString(),
  };
}

export function readImportComponentCell(
  type: AssessmentComponentType,
  label: string,
  cell: ParsedSpreadsheetCell | undefined,
  statusText = "",
): GradeImportComponentCell | null {
  const parsed = externalScore(cell, true);
  if (!parsed.scoreText && !parsed.sourceError && !statusText) return null;
  return { type, label, statusText, ...parsed };
}

export function readExternalGradeWorkbook(
  workbook: ParsedSpreadsheetWorkbook,
  scheme: readonly SchemeComponent[] = [],
) {
  const visible = workbook.sheets
    .filter((sheet) => !sheet.hidden && !REFERENCE_SHEET.test(sheet.name))
    .map(normalizeExportedGradeSheet);
  const candidates = visible.flatMap((sheet) =>
    sheet.rows
      .filter((row) => row.rowNumber <= HEADER_SEARCH_LIMIT)
      .flatMap((row) => identifyHeader(sheet, row, scheme)),
  );
  const priority = Math.max(
    ...candidates.map((candidate) => candidate.priority),
  );
  const preferred = candidates.filter(
    (candidate) => candidate.priority === priority,
  );
  const header = preferred[0];
  if (!header) {
    const names = visible
      .slice(0, 8)
      .map((sheet) => `「${sheet.name}」`)
      .join("、");
    throw new GradebookOperationError(
      `找不到成绩表。请在可见工作表的前 ${HEADER_SEARCH_LIMIT} 行使用同一行的「学号」「姓名」和分项成绩表头。${names ? `已检查 ${names}。` : ""}`,
      422,
      "EXTERNAL_GRADE_HEADER_MISSING",
    );
  }
  if (preferred.length !== 1 || !header.studentNo || !header.studentName) {
    const sources = [
      ...new Set(
        preferred.map(
          ({ sheet, row, score }) =>
            `「${sheet.name}」${score.columnName}${row.rowNumber}`,
        ),
      ),
    ];
    throw new GradebookOperationError(
      `识别到多处成绩来源或重复的学号、姓名列（${sources.slice(0, 8).join("、")}）。请保留一张分项成绩汇总表，学号和姓名各占一列。`,
      422,
      "EXTERNAL_GRADE_HEADER_AMBIGUOUS",
    );
  }

  const { sheet, row: headerRow, studentNo, studentName, score } = header;
  const optional = (...aliases: string[]) =>
    headerRow.cells.find(
      (cell) =>
        cell.type === "string" &&
        !cell.hasFormula &&
        aliases.includes(headerKey(cell)),
    )?.columnIndex;
  const termIndex = optional("学期", "学年学期");
  const courseNoIndex = optional("课程号", "课程编号", "课程代码");
  const classIndex = optional("教学班", "教学班名称", "班级", "班级名称");
  const statusIndex = optional("特殊状态", "特殊原因", "特殊成绩状态");
  const reasonIndex = optional("总评说明", "特殊状态说明", "备注");
  const componentColumns = headerRow.cells.flatMap((cell) => {
    if (cell.hasFormula || cell.type !== "string") return [];
    const column = matchColumn(cell, scheme);
    const percent = normalizeGradeImportValue(cell.value).match(
      /\(\s*(\d+(?:\.\d+)?)\s*%\s*\)$/u,
    );
    const target = column?.componentId
      ? scheme.find((s) => s.id === column.componentId)
      : undefined;
    if (
      percent &&
      target?.weight != null &&
      Math.abs(Number(percent[1]) - Number(target.weight)) > 0.000001
    )
      throw new GradebookOperationError(
        `“${target.name}”表头权重为${percent[1]}%，当前方案为${target.weight}%，请核对。`,
        422,
      );
    if (column?.ambiguous)
      throw new GradebookOperationError(
        "成绩列「" +
          column.label +
          "」匹配多个考核分项，请使用方案中唯一的分项名称。",
        422,
        "GRADE_IMPORT_COMPONENT_COLUMN_AMBIGUOUS",
      );
    return column ? [column] : [];
  });
  if (
    new Set(
      componentColumns.map(({ type, componentId }) => componentId ?? type),
    ).size !== componentColumns.length
  ) {
    throw new GradebookOperationError(
      "同一个考核分项有多个成绩列，请保留要导入的一列。",
      422,
      "GRADE_IMPORT_COMPONENT_COLUMN_AMBIGUOUS",
    );
  }
  const importRows: GradeImportRow[] = [];

  for (const row of sheet.rows) {
    if (row.rowNumber <= headerRow.rowNumber) continue;
    const cells = new Map(row.cells.map((cell) => [cell.columnIndex, cell]));
    const valueAt = (index?: number) =>
      index === undefined
        ? ""
        : normalizeGradeImportValue(cells.get(index)?.value ?? "");
    const noCell = cells.get(studentNo.columnIndex);
    const nameCell = cells.get(studentName.columnIndex);
    const scoreCell = cells.get(score.columnIndex);
    const no = valueAt(studentNo.columnIndex);
    const name = valueAt(studentName.columnIndex);
    const status = valueAt(statusIndex);
    if (!no && !name && !status && row.cells.every((c) => !c.value.trim()))
      continue;
    const components = componentColumns.flatMap(
      ({ type, label, index, componentId }) => {
        const component = readImportComponentCell(
          type,
          label,
          cells.get(index),
        );
        if (component && componentId) component.componentId = componentId;
        return component ? [component] : [];
      },
    );
    if (
      !no &&
      !name &&
      !scoreCell?.value &&
      !scoreCell?.hasFormula &&
      !status &&
      components.length === 0
    )
      continue;
    if ((!name && FOOTER_LABEL.test(no)) || (!no && FOOTER_LABEL.test(name)))
      continue;

    const invalidIdentity =
      noCell?.hasFormula ||
      nameCell?.hasFormula ||
      (nameCell && nameCell.type !== "string");
    importRows.push({
      rowNumber: row.rowNumber,
      values: row.cells.map((cell) => cell.value),
      studentNoCell: noCell,
      studentNo: no,
      studentName: name,
      term: valueAt(termIndex),
      courseNo: valueAt(courseNoIndex),
      className: valueAt(classIndex),
      specialText: status,
      specialReason: valueAt(reasonIndex) || status || null,
      gradeType: "百分制",
      components,
      // The workbook's overall score is deliberately ignored; the ledger
      // calculates it from the imported assessment components.
      scoreText: "",
      sourceError: invalidIdentity
        ? {
            code: "STUDENT_IDENTITY_CELL_INVALID",
            message: "学号和姓名需填写原始内容，姓名应为文本。",
          }
        : undefined,
    });
  }

  return {
    sheetName: sheet.name,
    scoreHeader: "分项成绩（平台计算总评）",
    importRows,
  };
}
