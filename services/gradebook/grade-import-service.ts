import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  AuditAction,
  AuditTargetType,
  CourseFileKind,
  GradeImportBatchStatus,
  GradeImportExecutionStatus,
  GradeImportPreviewStatus,
  GradeSourceType,
  GradeValueStatus,
  MembershipStatus,
  Prisma,
} from "@prisma/client";

import { prisma } from "@/lib/prisma";
import type { CourseFileUploadFile } from "@/services/course-files/types";
import {
  GRADEBOOK_COMPONENT_HEADERS,
  GRADEBOOK_TEMPLATE_SHEETS,
  GRADEBOOK_TEMPLATE_VERSION,
  GRADEBOOK_TOTAL_HEADERS,
  GRADE_TEMPLATE_HEADERS,
  GRADE_TEMPLATE_MAX_BYTES,
  GRADE_TEMPLATE_VERSION,
} from "@/services/gradebook/constants";
import { GradebookOperationError } from "@/services/gradebook/errors";
import {
  appendGradeRevision,
  appendFinalGradeOverrideRevision,
  calculateStudentGradeInTransaction,
  gradeFingerprint,
} from "@/services/gradebook/service";
import {
  parseSpreadsheetWorkbook,
  type ParsedSpreadsheetCell,
  type ParsedSpreadsheetRow,
  type ParsedSpreadsheetWorkbook,
} from "@/services/student-imports/spreadsheet-parser";
import { getStorageService } from "@/services/storage";
import type { StorageService } from "@/services/storage/types";
import { ResourceNotFoundError } from "@/services/auth/policy";
import type { AuditRequestContext } from "@/services/audit/types";
import { writeGovernanceAuditLog } from "@/services/audit/repository";
import { createHash } from "node:crypto";

interface GradeImportDependencies {
  storage?: StorageService;
  storageKeyFactory?: (gradebookId: string, extension: string) => string;
}

function normalize(value: string): string {
  return value
    .normalize("NFKC")
    .replace(/\uFEFF/gu, "")
    .trim();
}

function checksum(data: Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

function extensionOf(fileName: string): "xls" | "xlsx" {
  const extension = path.extname(fileName).toLowerCase();
  if (extension === ".xls") return "xls";
  if (extension === ".xlsx") return "xlsx";
  throw new GradebookOperationError(
    "成绩模板只支持 .xls 或 .xlsx 文件。",
    400,
    "GRADE_TEMPLATE_EXTENSION_INVALID",
  );
}

function specialStatus(value: string): GradeValueStatus | null | undefined {
  const normalized = normalize(value);
  if (!normalized) return null;
  const mapping: Record<string, GradeValueStatus> = {
    缺考: GradeValueStatus.ABSENT,
    缓考: GradeValueStatus.DEFERRED,
    请假: GradeValueStatus.LEAVE,
    免修: GradeValueStatus.EXEMPT,
    不参与计算: GradeValueStatus.EXEMPT,
    作弊: GradeValueStatus.CHEATING,
    其他: GradeValueStatus.OTHER,
  };
  return mapping[normalized];
}

async function ownedGradebookOrThrow(teacherId: string, gradebookId: string) {
  const gradebook = await prisma.courseGradebook.findFirst({
    where: {
      id: gradebookId,
      course: { teacherId },
      classroom: { teacherId },
    },
    include: {
      course: { select: { id: true, name: true, courseNo: true, term: true } },
      classroom: { select: { id: true, name: true, courseId: true } },
    },
  });
  if (!gradebook) throw new ResourceNotFoundError("成绩台账不存在。");
  return gradebook;
}

export async function getSystemGradeImportTemplateDownload() {
  const templatePath = path.join(
    process.cwd(),
    "assets",
    "gradebook-templates",
    "成绩导入系统通用模板.xlsx",
  );
  let data: Buffer;
  try {
    data = await readFile(templatePath);
  } catch {
    throw new GradebookOperationError(
      "系统成绩模板暂不可用，请稍后重试。",
      503,
      "GRADEBOOK_TEMPLATE_UNAVAILABLE",
    );
  }
  return {
    data,
    fileName: "成绩导入系统通用模板.xlsx",
  };
}

function rowValues(row: {
  cells: Array<{ columnIndex: number; value: string }>;
}): string[] {
  const byColumn = new Map(
    row.cells.map((cell) => [cell.columnIndex, normalize(cell.value)]),
  );
  return Array.from({ length: GRADE_TEMPLATE_HEADERS.length }, (_, index) =>
    normalize(byColumn.get(index) ?? ""),
  );
}

/**
 * 把工作表结构错误翻译成老师能照着做的说明。
 *
 * 最常见的情况是误把「导出完整成绩单」得到的多工作表文件当作导入模板，
 * 因此这里显式识别并给出替代路径。
 */
export function describeWorkbookShapeProblem(
  sheets: Array<{
    name: string;
    hidden: boolean;
    rows: Array<{ rowNumber: number; cells: Array<{ value: string }> }>;
  }>,
): string {
  const names = sheets.map((sheet) => `「${sheet.name}」`).join("、");
  const firstHeader = (sheet: (typeof sheets)[number]) =>
    (sheet.rows.find((row) => row.rowNumber === 1)?.cells ?? [])
      .slice(0, 2)
      .map((cell) => normalize(cell.value))
      .join("|");
  const looksLikeTranscript =
    sheets.length > 1 &&
    (sheets.some((sheet) => /总评|成绩单/u.test(normalize(sheet.name))) ||
      sheets.every((sheet) => firstHeader(sheet).includes("学号")));
  if (looksLikeTranscript) {
    return `成绩工作簿包含 ${sheets.length} 个工作表（${names}）。支持首个工作表包含“学号、姓名、总评成绩”列的外部成绩表；也可下载系统 7 工作表成绩模板后重新上传。`;
  }
  if (sheets.length !== 1) {
    return `成绩模板工作表结构不匹配，当前有 ${sheets.length} 个工作表（${names}）。请下载系统通用模板后重新上传。`;
  }
  const only = sheets[0]!;
  return `旧版单表模板工作表必须命名为 sheet 且保持可见，当前为「${only.name}」${only.hidden ? "（已隐藏）" : ""}。请下载系统通用模板后重新上传。`;
}

interface NormalizedGradeImportRow {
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
  allowNumericStudentNo?: boolean;
  allowHighPrecisionScore?: boolean;
}

function valuesByColumn(row: ParsedSpreadsheetRow | undefined, count: number) {
  const cells = new Map(row?.cells.map((cell) => [cell.columnIndex, cell]));
  return Array.from({ length: count }, (_, index) =>
    normalize(cells.get(index)?.value ?? ""),
  );
}

function isGradebookTemplate(workbook: ParsedSpreadsheetWorkbook) {
  return (
    workbook.sheets.length === GRADEBOOK_TEMPLATE_SHEETS.length &&
    GRADEBOOK_TEMPLATE_SHEETS.every(
      (name, index) => workbook.sheets[index]?.name === name,
    )
  );
}

function validateGradebookTemplate(workbook: ParsedSpreadsheetWorkbook) {
  if (!isGradebookTemplate(workbook)) return false;
  if (workbook.sheets.some((sheet) => sheet.hidden)) {
    throw new GradebookOperationError("系统成绩模板工作表不能隐藏。", 422);
  }
  if (workbook.sheets.some((sheet) => sheet.mergedRanges.length > 0)) {
    throw new GradebookOperationError("系统成绩模板不能包含合并单元格。", 422);
  }
  const total = workbook.sheets[0]!;
  const totalHeader = total.rows.find((row) => row.rowNumber === 1);
  if (
    !totalHeader ||
    valuesByColumn(totalHeader, GRADEBOOK_TOTAL_HEADERS.length).some(
      (value, index) => value !== normalize(GRADEBOOK_TOTAL_HEADERS[index]!),
    )
  ) {
    throw new GradebookOperationError("总评工作表表头与系统模板不一致。", 422);
  }
  for (const [index, sheetName] of GRADEBOOK_TEMPLATE_SHEETS.entries()) {
    if (index === 0 || sheetName === "导出说明") continue;
    const sheet = workbook.sheets[index]!;
    const header = sheet.rows.find((row) => row.rowNumber === 1);
    const expected =
      GRADEBOOK_COMPONENT_HEADERS[
        sheetName as keyof typeof GRADEBOOK_COMPONENT_HEADERS
      ];
    if (
      !header ||
      valuesByColumn(header, expected.length).some(
        (value, columnIndex) => value !== normalize(expected[columnIndex]!),
      )
    ) {
      throw new GradebookOperationError(
        `“${sheetName}”工作表表头与系统模板不一致。`,
        422,
      );
    }
  }
  const notes = workbook.sheets[6]!;
  const notesHeader = notes.rows.find((row) => row.rowNumber === 1);
  if (
    !notesHeader ||
    valuesByColumn(notesHeader, 2).some(
      (value, index) => value !== ["项目", "内容"][index],
    )
  ) {
    throw new GradebookOperationError(
      "导出说明工作表表头与系统模板不一致。",
      422,
    );
  }
  const allowedFormulaColumns = new Map<string, Set<number>>([
    ["总评", new Set([2, 3, 4, 5, 6, 9])],
    ...GRADEBOOK_TEMPLATE_SHEETS.slice(1, 6).map(
      (name) => [name, new Set([0, 1])] as const,
    ),
  ]);
  for (const sheet of workbook.sheets) {
    const allowed = allowedFormulaColumns.get(sheet.name) ?? new Set<number>();
    for (const row of sheet.rows) {
      for (const cell of row.cells) {
        if (cell.hasFormula && !allowed.has(cell.columnIndex)) {
          throw new GradebookOperationError(
            "模板中的学号、姓名、成绩和特殊状态必须填写具体内容，不能使用公式。",
            422,
            "GRADEBOOK_TEMPLATE_INPUT_FORMULA",
          );
        }
      }
    }
  }
  return true;
}

function transcriptImportRows(
  workbook: ParsedSpreadsheetWorkbook,
  gradebook: Awaited<ReturnType<typeof ownedGradebookOrThrow>>,
): NormalizedGradeImportRow[] {
  const [total, ...components] = workbook.sheets;
  if (!total) return [];
  const totalRows = new Map(total.rows.map((row) => [row.rowNumber, row]));
  const componentRows = components
    .slice(0, 5)
    .map((sheet) => new Map(sheet.rows.map((row) => [row.rowNumber, row])));
  const rowNumbers = new Set<number>();
  for (const row of total.rows) {
    if (
      row.rowNumber > 1 &&
      [0, 1, 7, 8, 10].some((index) => valuesByColumn(row, 11)[index])
    ) {
      rowNumbers.add(row.rowNumber);
    }
  }
  for (const rows of componentRows) {
    for (const [rowNumber, row] of rows) {
      if (
        rowNumber > 1 &&
        [2, 3].some((index) => valuesByColumn(row, 4)[index])
      ) {
        rowNumbers.add(rowNumber);
      }
    }
  }
  return [...rowNumbers]
    .sort((left, right) => left - right)
    .map((rowNumber) => {
      const values = valuesByColumn(totalRows.get(rowNumber), 11);
      const studentNoCell = totalRows
        .get(rowNumber)
        ?.cells.find((cell) => cell.columnIndex === 0);
      return {
        rowNumber,
        values,
        studentNoCell,
        term: normalize(gradebook.course.term),
        courseNo: normalize(gradebook.course.courseNo),
        studentNo: values[0] ?? "",
        studentName: values[1] ?? "",
        className: normalize(gradebook.classroom.name),
        scoreText: values[7] ?? "",
        specialText: values[8] ?? "",
        specialReason: values[10] || values[8] || null,
        gradeType: "百分制",
      };
    });
}

function externalTranscriptImportRows(
  sheet: ParsedSpreadsheetWorkbook["sheets"][number] | undefined,
  gradebook: Awaited<ReturnType<typeof ownedGradebookOrThrow>>,
): NormalizedGradeImportRow[] | null {
  if (!sheet || sheet.hidden) return null;
  const normalizeHeader = (value: string) =>
    normalize(value).replace(/[\s/／()（）:：·_-]/gu, "");
  const aliases = {
    studentNo: ["学号", "学号工号", "学生学号", "学生编号"],
    studentName: ["姓名", "学生姓名", "学生名称"],
    score: [
      "总评成绩",
      "课程总评",
      "课程总成绩",
      "总评",
      "总成绩",
      "最终成绩",
      "总分",
    ],
    special: ["特殊状态", "特殊原因", "成绩状态"],
  } as const;
  const findColumn = (
    columns: Map<string, number>,
    names: readonly string[],
  ) => {
    for (const name of names) {
      const index = columns.get(normalizeHeader(name));
      if (index !== undefined) return index;
    }
    return undefined;
  };
  const detected = sheet.rows
    .filter((row) => row.rowNumber <= 20)
    .map((row) => {
      const columns = new Map(
        row.cells.map((cell) => [
          normalizeHeader(cell.value),
          cell.columnIndex,
        ]),
      );
      return {
        row,
        studentNo: findColumn(columns, aliases.studentNo),
        studentName: findColumn(columns, aliases.studentName),
        score: findColumn(columns, aliases.score),
        special: findColumn(columns, aliases.special),
      };
    })
    .find(
      (columns) =>
        columns.studentNo !== undefined &&
        columns.studentName !== undefined &&
        columns.score !== undefined,
    );
  if (!detected) return null;
  const componentColumns = externalComponents.map(({ headers }) =>
    findColumn(
      new Map(
        detected.row.cells.map((cell) => [
          normalizeHeader(cell.value),
          cell.columnIndex,
        ]),
      ),
      headers,
    ),
  );

  const getCell = (row: ParsedSpreadsheetRow, column: number | undefined) =>
    column === undefined
      ? undefined
      : row.cells.find((cell) => cell.columnIndex === column);
  const importRows: NormalizedGradeImportRow[] = [];
  for (const row of sheet.rows) {
    if (row.rowNumber <= detected.row.rowNumber) continue;
    const studentNoCell = getCell(row, detected.studentNo);
    const studentNameCell = getCell(row, detected.studentName);
    const scoreCell = getCell(row, detected.score);
    const specialCell = getCell(row, detected.special);
    const studentNo = normalize(
      studentNoCell?.type === "number"
        ? studentNoCell.rawValue
        : (studentNoCell?.value ?? ""),
    );
    const studentName = normalize(studentNameCell?.value ?? "");
    const scoreText = normalize(scoreCell?.value ?? "");
    const specialText = normalize(specialCell?.value ?? "");
    if (!studentNo && !studentName) continue;
    const values = [
      normalize(gradebook.course.term),
      normalize(gradebook.course.courseNo),
      studentNo,
      studentName,
      normalize(gradebook.classroom.name),
      "外部总评",
      scoreText,
      specialText,
      "百分制",
      "",
      specialText || "",
      ...componentColumns.map((column) =>
        normalize(getCell(row, column)?.value ?? ""),
      ),
    ];
    importRows.push({
      rowNumber: row.rowNumber,
      values,
      studentNoCell,
      term: values[0] ?? "",
      courseNo: values[1] ?? "",
      studentNo,
      studentName,
      className: values[4] ?? "",
      scoreText,
      specialText,
      specialReason: specialText || null,
      gradeType: "百分制",
      allowNumericStudentNo: true,
      allowHighPrecisionScore: true,
    });
  }
  return importRows;
}

const externalComponents = [
  { type: "REGULAR_PERFORMANCE", headers: ["平时表现", "平时成绩"] },
  { type: "COURSE_ASSIGNMENT", headers: ["课程作业"] },
  { type: "MIDTERM_EXAM", headers: ["期中考试", "期中成绩"] },
  { type: "COURSE_EXPERIMENT", headers: ["课程实验"] },
  { type: "FINAL_EXAM", headers: ["期末考试", "期末成绩"] },
] as const;

export async function getLegacyImportedComponentScores(
  teacherId: string,
  gradebookId: string,
  overrideIds: string[],
) {
  if (!overrideIds.length) return {};
  const gradebook = await ownedGradebookOrThrow(teacherId, gradebookId);
  const batches = await prisma.gradeImportBatch.findMany({
    where: {
      gradebookId,
      status: GradeImportBatchStatus.SUCCEEDED,
      templateVersion: "external-total-grade-v1",
      rows: { some: { overrideRevision: { id: { in: overrideIds } } } },
    },
    select: {
      sourceFileName: true,
      sourceFileChecksum: true,
      sourceSheetName: true,
      sourceFileVersion: { select: { storageKey: true } },
      rows: {
        where: { overrideRevision: { id: { in: overrideIds } } },
        select: {
          matchedStudentId: true,
          rowNumber: true,
          studentNo: true,
          studentName: true,
        },
      },
    },
  });
  const scores: Record<string, Record<string, string>> = {};
  for (const batch of batches) {
    try {
      const data = await getStorageService().read(
        batch.sourceFileVersion.storageKey,
      );
      if (checksum(data) !== batch.sourceFileChecksum) continue;
      const workbook = parseSpreadsheetWorkbook(
        extensionOf(batch.sourceFileName),
        data,
      );
      const sheet = workbook.sheets.find(
        ({ name }) => name === batch.sourceSheetName,
      );
      const parsed = externalTranscriptImportRows(sheet, gradebook) ?? [];
      const byRow = new Map(parsed.map((row) => [row.rowNumber, row]));
      for (const row of batch.rows) {
        const source = byRow.get(row.rowNumber);
        if (
          !row.matchedStudentId ||
          !source ||
          source.studentNo !== row.studentNo ||
          source.studentName !== row.studentName
        )
          continue;
        const components: Record<string, string> = {};
        for (const [index, definition] of externalComponents.entries()) {
          const value = source.values[11 + index];
          if (!value || !/^\d+(?:\.\d{1,30})?$/u.test(value)) continue;
          const score = new Prisma.Decimal(value);
          if (score.lte(100)) components[definition.type] = score.toFixed(4);
        }
        scores[row.matchedStudentId] = components;
      }
    } catch {
      // A missing historical workbook must not block access to the gradebook.
    }
  }
  return scores;
}

export async function previewTeacherGradeImport(
  teacherId: string,
  gradebookId: string,
  file: CourseFileUploadFile | null | undefined,
  idempotencyKey: string,
  context: AuditRequestContext,
  dependencies: GradeImportDependencies = {},
) {
  if (!file) throw new GradebookOperationError("请选择成绩模板文件。", 400);
  if (file.size <= 0 || file.size > GRADE_TEMPLATE_MAX_BYTES) {
    throw new GradebookOperationError(
      "成绩模板大小必须在 0 到 5MB 之间。",
      413,
    );
  }
  if (idempotencyKey.trim().length < 8 || idempotencyKey.length > 191) {
    throw new GradebookOperationError("导入幂等键格式无效。", 400);
  }
  const gradebook = await ownedGradebookOrThrow(teacherId, gradebookId);
  const extension = extensionOf(file.name);
  const data = Buffer.from(await file.arrayBuffer());
  if (data.length !== file.size) {
    throw new GradebookOperationError("成绩模板文件大小不一致。", 400);
  }
  let workbook;
  try {
    workbook = parseSpreadsheetWorkbook(extension, data);
  } catch {
    throw new GradebookOperationError(
      "成绩模板已损坏或实际格式与扩展名不一致。",
      400,
      "GRADE_TEMPLATE_DAMAGED",
    );
  }
  const isSystemTemplate = validateGradebookTemplate(workbook);
  const externalTranscriptRows = isSystemTemplate
    ? null
    : externalTranscriptImportRows(workbook.sheets[0], gradebook);
  const usesGradebookRosterForMatching =
    isSystemTemplate || externalTranscriptRows !== null;
  let sourceSheetName: string;
  let templateVersion: string;
  let importRows: NormalizedGradeImportRow[];
  if (isSystemTemplate) {
    sourceSheetName = "总评";
    templateVersion = GRADEBOOK_TEMPLATE_VERSION;
    importRows = transcriptImportRows(workbook, gradebook);
  } else if (externalTranscriptRows) {
    sourceSheetName = workbook.sheets[0]?.name ?? "总评";
    templateVersion = "external-total-grade-v2";
    importRows = externalTranscriptRows;
  } else {
    const sheet = workbook.sheets[0];
    if (
      workbook.sheets.length !== 1 ||
      sheet?.name !== "sheet" ||
      sheet.hidden
    ) {
      throw new GradebookOperationError(
        describeWorkbookShapeProblem(workbook.sheets),
        422,
        "GRADE_TEMPLATE_SHEET_INVALID",
      );
    }
    if (sheet.mergedRanges.length > 0) {
      throw new GradebookOperationError(
        "固定成绩模板不能包含合并单元格。",
        422,
      );
    }
    const header = sheet.rows.find((row) => row.rowNumber === 1);
    if (!header) throw new GradebookOperationError("成绩模板缺少表头。", 422);
    const headers = rowValues(header);
    if (
      headers.length !== GRADE_TEMPLATE_HEADERS.length ||
      headers.some((value, index) => value !== GRADE_TEMPLATE_HEADERS[index])
    ) {
      throw new GradebookOperationError(
        "成绩模板表头或列顺序与固定模板不一致。",
        422,
        "GRADE_TEMPLATE_HEADER_INVALID",
      );
    }
    if (sheet.rows.some((row) => row.cells.some((cell) => cell.hasFormula))) {
      throw new GradebookOperationError("固定成绩模板不能包含公式。", 422);
    }
    sourceSheetName = sheet.name;
    templateVersion = GRADE_TEMPLATE_VERSION;
    importRows = sheet.rows
      .filter((row) => row.rowNumber > 1 && rowValues(row).some(Boolean))
      .map((row) => {
        const values = rowValues(row);
        return {
          rowNumber: row.rowNumber,
          values,
          studentNoCell: row.cells.find((cell) => cell.columnIndex === 2),
          term: values[0] ?? "",
          courseNo: values[1] ?? "",
          studentNo: values[2] ?? "",
          studentName: values[3] ?? "",
          className: values[4] ?? "",
          scoreText: values[6] ?? "",
          specialText: values[7] ?? "",
          specialReason: values[9] || values[7] || null,
          gradeType: values[8] ?? "",
        };
      });
  }
  const memberships = await prisma.classMembership.findMany({
    where: {
      classroomId: gradebook.classroomId,
      status: MembershipStatus.ACTIVE,
    },
    select: {
      studentId: true,
      student: {
        select: {
          profile: { select: { studentNo: true, displayName: true } },
        },
      },
    },
  });
  const studentsByNo = new Map(
    memberships
      .filter((item) => item.student.profile?.studentNo)
      .map(
        (item) => [normalize(item.student.profile!.studentNo!), item] as const,
      ),
  );
  const studentNos = importRows.map((row) => row.studentNo);
  const duplicateNos = new Set(
    studentNos.filter(
      (studentNo, index) =>
        studentNo && studentNos.indexOf(studentNo) !== index,
    ),
  );
  const parsedRows = importRows.map((row) => {
    const {
      rowNumber,
      values,
      studentNoCell,
      term,
      courseNo,
      studentNo,
      studentName,
      className,
      scoreText,
      specialText,
      specialReason,
      gradeType,
      allowNumericStudentNo,
      allowHighPrecisionScore,
    } = row;
    let previewStatus: GradeImportPreviewStatus =
      GradeImportPreviewStatus.VALID;
    let errorCode: string | null = null;
    let errorMessage: string | null = null;
    let finalScore: number | null = null;
    let status: GradeValueStatus = GradeValueStatus.NOT_ENTERED;
    const parsedSpecial = specialStatus(specialText);
    const matched = studentsByNo.get(studentNo);
    const fail = (
      nextStatus: GradeImportPreviewStatus,
      code: string,
      message: string,
    ) => {
      previewStatus = nextStatus;
      errorCode = code;
      errorMessage = message;
    };
    if (
      !usesGradebookRosterForMatching &&
      (term !== normalize(gradebook.course.term) ||
        courseNo.toUpperCase() !==
          normalize(gradebook.course.courseNo).toUpperCase() ||
        className !== normalize(gradebook.classroom.name))
    ) {
      fail(
        GradeImportPreviewStatus.COURSE_MISMATCH,
        "COURSE_MISMATCH",
        "学期、课程号或班级与当前台账不一致",
      );
    } else if (
      !studentNo ||
      (studentNoCell?.type === "number" &&
        (!allowNumericStudentNo ||
          !/^\d{1,15}$/u.test(studentNoCell.rawValue) ||
          !Number.isSafeInteger(Number(studentNoCell.rawValue))))
    ) {
      fail(
        GradeImportPreviewStatus.INVALID,
        "STUDENT_NO_INVALID",
        "学号格式无效：系统模板请使用文本；外部成绩表只接受可准确还原的 15 位以内整数，科学计数法或前导零可能丢失。",
      );
    } else if (duplicateNos.has(studentNo)) {
      fail(
        GradeImportPreviewStatus.DUPLICATE_STUDENT,
        "DUPLICATE_STUDENT",
        "同一文件中学号重复",
      );
    } else if (!matched) {
      fail(
        GradeImportPreviewStatus.UNKNOWN_STUDENT,
        "UNKNOWN_STUDENT",
        "学号不属于当前班级的在读学生",
      );
    } else if (
      normalize(matched.student.profile?.displayName ?? "") !== studentName
    ) {
      fail(
        GradeImportPreviewStatus.INVALID,
        "STUDENT_NAME_MISMATCH",
        "学号对应姓名与当前班级名单不一致",
      );
    } else if (gradeType !== "百分制") {
      fail(
        GradeImportPreviewStatus.INVALID,
        "GRADE_TYPE_INVALID",
        "等级成绩类型必须为百分制",
      );
    } else if (parsedSpecial === undefined) {
      fail(
        GradeImportPreviewStatus.INVALID,
        "SPECIAL_STATUS_UNKNOWN",
        "特殊原因不是系统支持的固定状态",
      );
    } else if (scoreText && parsedSpecial) {
      fail(
        GradeImportPreviewStatus.INVALID,
        "SCORE_STATUS_CONFLICT",
        "数值成绩与特殊原因不能同时填写",
      );
    } else if (!scoreText && !parsedSpecial) {
      fail(
        GradeImportPreviewStatus.INVALID,
        "GRADE_EMPTY",
        "期末成绩和特殊原因不能同时为空",
      );
    } else if (scoreText) {
      const scorePattern = allowHighPrecisionScore
        ? /^\d+(?:\.\d{1,30})?$/u
        : /^\d+(?:\.\d{1,4})?$/u;
      if (!scorePattern.test(scoreText)) {
        fail(
          GradeImportPreviewStatus.INVALID,
          "SCORE_INVALID",
          "期末成绩必须是 0 到 100 的数值",
        );
      } else {
        const parsedScore = new Prisma.Decimal(scoreText);
        if (parsedScore.lt(0) || parsedScore.gt(100)) {
          fail(
            GradeImportPreviewStatus.INVALID,
            "SCORE_OUT_OF_RANGE",
            "期末成绩必须在 0 到 100 之间",
          );
        } else {
          finalScore = Number(
            allowHighPrecisionScore
              ? parsedScore.toDecimalPlaces(4).toFixed(4)
              : parsedScore.toString(),
          );
          status = GradeValueStatus.SCORED;
        }
      }
    } else {
      status = parsedSpecial!;
    }
    if (
      allowHighPrecisionScore &&
      previewStatus === GradeImportPreviewStatus.VALID
    ) {
      const invalidComponent = values
        .slice(11)
        .findIndex(
          (value) =>
            value &&
            (!/^\d+(?:\.\d{1,30})?$/u.test(value) ||
              new Prisma.Decimal(value).gt(100)),
        );
      if (invalidComponent >= 0) {
        fail(
          GradeImportPreviewStatus.INVALID,
          "COMPONENT_SCORE_INVALID",
          `${externalComponents[invalidComponent]?.headers[0]}必须是 0 到 100 的数值`,
        );
      }
    }
    return {
      rowNumber,
      values,
      studentNo,
      studentName,
      finalScore,
      specialStatus: status,
      specialReason,
      matchedStudentId: matched?.studentId ?? null,
      previewStatus,
      errorCode,
      errorMessage,
    };
  });
  const sourceChecksum = checksum(data);
  const existing = await prisma.gradeImportBatch.findUnique({
    where: { gradebookId_idempotencyKey: { gradebookId, idempotencyKey } },
    include: { rows: { orderBy: { rowNumber: "asc" } } },
  });
  if (existing) {
    if (existing.sourceFileChecksum !== sourceChecksum) {
      throw new GradebookOperationError(
        "相同幂等键已用于其他文件，请刷新后重新选择文件。",
        409,
        "GRADE_IMPORT_IDEMPOTENCY_CONFLICT",
      );
    }
    return existing;
  }
  const storage = dependencies.storage ?? getStorageService();
  const storageKey = dependencies.storageKeyFactory
    ? dependencies.storageKeyFactory(gradebookId, extension)
    : `course-files/course/${gradebook.courseId}/import-source/grade-template/${randomUUID()}.${extension}`;
  await storage.save(storageKey, data);
  try {
    return await prisma.$transaction(
      async (transaction) => {
        const latestFile = await transaction.courseFileVersion.findFirst({
          where: {
            courseId: gradebook.courseId,
            fileKind: CourseFileKind.IMPORT_SOURCE,
            fileKey: `grade-template-${gradebookId}`,
          },
          orderBy: { versionNumber: "desc" },
          select: { versionNumber: true },
        });
        const fileVersion = await transaction.courseFileVersion.create({
          data: {
            courseId: gradebook.courseId,
            uploadedById: teacherId,
            fileKind: CourseFileKind.IMPORT_SOURCE,
            fileKey: `grade-template-${gradebookId}`,
            title: "课程成绩导入模板",
            versionNumber: (latestFile?.versionNumber ?? 0) + 1,
            originalFileName: file.name,
            storageKey,
            mimeType:
              extension === "xls"
                ? "application/vnd.ms-excel"
                : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            sizeBytes: data.length,
            checksumSha256: sourceChecksum,
            metadata: {
              templateVersion,
              sheetName: sourceSheetName,
              rowCount: parsedRows.length,
            },
          },
        });
        const validRows = parsedRows.filter(
          (row) => row.previewStatus === GradeImportPreviewStatus.VALID,
        ).length;
        const batch = await transaction.gradeImportBatch.create({
          data: {
            courseId: gradebook.courseId,
            classroomId: gradebook.classroomId,
            gradebookId,
            sourceFileVersionId: fileVersion.id,
            createdById: teacherId,
            idempotencyKey,
            sourceFileName: file.name,
            sourceFileChecksum: sourceChecksum,
            sourceSheetName,
            templateVersion,
            totalRows: parsedRows.length,
            validRows,
            invalidRows: parsedRows.length - validRows,
            rows: {
              create: parsedRows.map((row) => ({
                rowNumber: row.rowNumber,
                rawRow: row.values,
                studentNo: row.studentNo,
                studentName: row.studentName,
                finalScore:
                  row.finalScore === null
                    ? null
                    : new Prisma.Decimal(row.finalScore),
                specialStatus: row.specialStatus,
                specialReason: row.specialReason,
                matchedStudentId: row.matchedStudentId,
                previewStatus: row.previewStatus,
                errorCode: row.errorCode,
                errorDetail: row.errorMessage
                  ? { message: row.errorMessage }
                  : Prisma.JsonNull,
              })),
            },
          },
          include: { rows: { orderBy: { rowNumber: "asc" } } },
        });
        await writeGovernanceAuditLog(transaction, {
          actorId: teacherId,
          action: AuditAction.GRADE_IMPORT_PREVIEWED,
          targetType: AuditTargetType.GRADE_IMPORT_BATCH,
          targetId: batch.id,
          summary: "预览系统成绩模板导入",
          beforeData: null,
          afterData: {
            gradebookId,
            sourceFileVersionId: fileVersion.id,
            templateVersion,
            totalRows: parsedRows.length,
            validRows,
            invalidRows: parsedRows.length - validRows,
          },
          context,
        });
        return batch;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  } catch (error: unknown) {
    await storage.delete(storageKey).catch(() => undefined);
    throw error;
  }
}

async function ownedBatchOrThrow(teacherId: string, batchId: string) {
  const batch = await prisma.gradeImportBatch.findFirst({
    where: {
      id: batchId,
      course: { teacherId },
      classroom: { teacherId },
    },
    include: { rows: { orderBy: { rowNumber: "asc" } } },
  });
  if (!batch) throw new ResourceNotFoundError("成绩导入批次不存在。");
  return batch;
}

export async function getTeacherGradeImportBatch(
  teacherId: string,
  batchId: string,
) {
  return ownedBatchOrThrow(teacherId, batchId);
}

export async function executeTeacherGradeImport(
  teacherId: string,
  batchId: string,
  context: AuditRequestContext,
) {
  const owned = await ownedBatchOrThrow(teacherId, batchId);
  if (owned.status === GradeImportBatchStatus.SUCCEEDED) return owned;
  if (owned.invalidRows > 0) {
    throw new GradebookOperationError(
      "导入预览仍有错误行，修正文件后重新预览。",
      409,
      "GRADE_IMPORT_PREVIEW_HAS_ERRORS",
    );
  }
  try {
    return await prisma.$transaction(
      async (transaction) => {
        await transaction.$queryRaw<Array<{ id: string }>>`
          SELECT "id" FROM "GradeImportBatch"
          WHERE "id" = ${batchId}
          FOR UPDATE
        `;
        const batch = await transaction.gradeImportBatch.findUniqueOrThrow({
          where: { id: batchId },
          include: { rows: { orderBy: { rowNumber: "asc" } } },
        });
        if (batch.status === GradeImportBatchStatus.SUCCEEDED) return batch;
        if (
          batch.status !== GradeImportBatchStatus.PREVIEW_READY &&
          batch.status !== GradeImportBatchStatus.FAILED
        ) {
          throw new GradebookOperationError(
            "成绩导入批次状态不允许执行。",
            409,
          );
        }
        await transaction.gradeImportBatch.update({
          where: { id: batchId },
          data: {
            status: GradeImportBatchStatus.PROCESSING,
            startedAt: new Date(),
          },
        });
        let appliedRows = 0;
        const componentItems = new Map<number, string>();
        if (batch.templateVersion === "external-total-grade-v2") {
          const gradebook = await transaction.courseGradebook.findUniqueOrThrow(
            {
              where: { id: batch.gradebookId },
              include: { scheme: { include: { components: true } } },
            },
          );
          for (const [index, definition] of externalComponents.entries()) {
            if (
              !batch.rows.some(
                ({ rawRow }) => Array.isArray(rawRow) && rawRow[11 + index],
              )
            )
              continue;
            const component = gradebook.scheme.components.find(
              (item) => item.enabled && item.type === definition.type,
            );
            if (!component) continue;
            const sourceKey = `component:${component.id}:external-import`;
            const existing = await transaction.gradeItem.findUnique({
              where: {
                gradebookId_sourceKey: { gradebookId: gradebook.id, sourceKey },
              },
            });
            await transaction.gradeItem.updateMany({
              where: {
                gradebookId: gradebook.id,
                componentId: component.id,
                enabled: true,
                sourceKey: { not: sourceKey },
              },
              data: { enabled: false },
            });
            const data = {
              sourceKey,
              name: component.name,
              maxScore: new Prisma.Decimal(100),
              sourceType: GradeSourceType.TEMPLATE_IMPORT,
              enabled: true,
            };
            const item = existing
              ? await transaction.gradeItem.update({
                  where: { id: existing.id },
                  data,
                })
              : await transaction.gradeItem.create({
                  data: {
                    ...data,
                    gradebookId: gradebook.id,
                    componentId: component.id,
                    sortOrder: index + 1,
                  },
                });
            componentItems.set(index, item.id);
          }
        }
        for (const row of batch.rows) {
          if (
            row.previewStatus !== GradeImportPreviewStatus.VALID ||
            !row.matchedStudentId
          ) {
            throw new GradebookOperationError(
              "导入批次包含未通过预览的行。",
              409,
            );
          }
          for (const [index, gradeItemId] of componentItems) {
            const value = Array.isArray(row.rawRow)
              ? row.rawRow[11 + index]
              : null;
            if (typeof value !== "string" || !value) continue;
            const score = new Prisma.Decimal(value).toDecimalPlaces(4);
            await appendGradeRevision(transaction, {
              gradebookId: batch.gradebookId,
              gradeItemId,
              studentId: row.matchedStudentId,
              status: GradeValueStatus.SCORED,
              score,
              sourceType: GradeSourceType.TEMPLATE_IMPORT,
              sourceFingerprint: gradeFingerprint({
                source: "EXTERNAL_COMPONENT_IMPORT",
                batchId,
                rowId: row.id,
                gradeItemId,
              }),
              changedById: teacherId,
              reason: "外部成绩表分项导入",
            });
          }
          const result = await appendFinalGradeOverrideRevision(transaction, {
            gradebookId: batch.gradebookId,
            studentId: row.matchedStudentId,
            status: row.specialStatus,
            score: row.finalScore,
            sourceType: GradeSourceType.TEMPLATE_IMPORT,
            sourceFingerprint: gradeFingerprint({
              source: "GRADE_TEMPLATE_IMPORT",
              batchId,
              sourceChecksum: batch.sourceFileChecksum,
              rowNumber: row.rowNumber,
              studentId: row.matchedStudentId,
              status: row.specialStatus,
              score: row.finalScore?.toFixed(4) ?? null,
            }),
            sourceImportRowId: row.id,
            changedById: teacherId,
            reason: row.specialReason || "固定模板导入课程总评",
          });
          await transaction.gradeImportRow.update({
            where: { id: row.id },
            data: {
              executionStatus: GradeImportExecutionStatus.APPLIED,
              processedAt: new Date(),
            },
          });
          await calculateStudentGradeInTransaction(
            transaction,
            batch.gradebookId,
            row.matchedStudentId,
            teacherId,
          );
          if (!result.reused) appliedRows += 1;
        }
        const completed = await transaction.gradeImportBatch.update({
          where: { id: batchId },
          data: {
            status: GradeImportBatchStatus.SUCCEEDED,
            appliedRows: batch.rows.length,
            failedRows: 0,
            completedAt: new Date(),
          },
          include: { rows: { orderBy: { rowNumber: "asc" } } },
        });
        await writeGovernanceAuditLog(transaction, {
          actorId: teacherId,
          action: AuditAction.GRADE_IMPORT_EXECUTED,
          targetType: AuditTargetType.GRADE_IMPORT_BATCH,
          targetId: batchId,
          summary: "执行固定模板课程总评导入",
          beforeData: { status: batch.status },
          afterData: {
            status: completed.status,
            appliedRows: completed.appliedRows,
            createdRevisionRows: appliedRows,
            sourceFileChecksum: batch.sourceFileChecksum,
          },
          context,
        });
        return completed;
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        timeout: 60_000,
      },
    );
  } catch (error: unknown) {
    await prisma.gradeImportBatch.updateMany({
      where: { id: batchId, status: { not: GradeImportBatchStatus.SUCCEEDED } },
      data: {
        status: GradeImportBatchStatus.FAILED,
        failedRows: owned.totalRows,
        completedAt: new Date(),
      },
    });
    throw error;
  }
}

/** 导出所有课程与班级共用的系统成绩工作簿模板。 */
export async function exportTeacherGradeTemplate(
  teacherId: string,
  gradebookId: string,
  context: AuditRequestContext,
) {
  await ownedGradebookOrThrow(teacherId, gradebookId);
  const file = await getSystemGradeImportTemplateDownload();
  await prisma.$transaction(async (transaction) => {
    await writeGovernanceAuditLog(transaction, {
      actorId: teacherId,
      action: AuditAction.GRADE_EXPORT_DOWNLOADED,
      targetType: AuditTargetType.GRADEBOOK,
      targetId: gradebookId,
      summary: "下载系统通用成绩导入模板",
      beforeData: null,
      afterData: {
        rowCount: 0,
        templateVersion: GRADEBOOK_TEMPLATE_VERSION,
      },
      context,
    });
  });
  return {
    ...file,
    rowCount: 0,
  };
}
