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
  EXTERNAL_GRADE_WORKBOOK_VERSION,
  GRADEBOOK_COMPONENT_HEADERS,
  GRADEBOOK_TEMPLATE_SHEETS,
  GRADEBOOK_TEMPLATE_VERSION,
  GRADEBOOK_TOTAL_HEADERS,
  GRADE_TEMPLATE_HEADERS,
  GRADE_TEMPLATE_MAX_BYTES,
  GRADE_TEMPLATE_VERSION,
  externalComponentSourceKey,
  importedComponentSourceKey,
} from "@/services/gradebook/constants";
import { GradebookOperationError } from "@/services/gradebook/errors";
import { buildGradeTemplateXlsx } from "./xlsx-writer";
import {
  IMPORT_COMPONENT_COLUMNS,
  normalizeGradeImportValue as normalize,
  readImportComponentCell,
  readExternalGradeWorkbook,
  type GradeImportRow,
} from "@/services/gradebook/external-grade-workbook";
import {
  appendGradeRevision,
  appendFinalGradeOverrideRevision,
  calculateStudentGradeInTransaction,
  gradeFingerprint,
} from "@/services/gradebook/service";
import {
  parseSpreadsheetWorkbook,
  type ParsedSpreadsheetRow,
  type ParsedSpreadsheetWorkbook,
} from "@/services/student-imports/spreadsheet-parser";
import { getStorageService } from "@/services/storage";
import type { StorageService } from "@/services/storage/types";
import { ResourceNotFoundError } from "@/services/auth/policy";
import type { AuditRequestContext } from "@/services/audit/types";
import { writeGovernanceAuditLog } from "@/services/audit/repository";
import { createHash } from "node:crypto";
import { z } from "zod";

interface GradeImportDependencies {
  storage?: StorageService;
  storageKeyFactory?: (gradebookId: string, extension: string) => string;
}

function checksum(data: Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

function extensionOf(fileName: string): "xls" | "xlsx" {
  const extension = path.extname(fileName).toLowerCase();
  if (extension === ".xls") return "xls";
  if (extension === ".xlsx") return "xlsx";
  throw new GradebookOperationError(
    "成绩工作簿只支持 .xls 或 .xlsx 文件。",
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
  return Object.hasOwn(mapping, normalized) ? mapping[normalized] : undefined;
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
      scheme: {
        select: {
          components: {
            where: { enabled: true },
            orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
            select: {
              id: true,
              name: true,
              type: true,
              sortOrder: true,
              weight: true,
            },
          },
        },
      },
    },
  });
  if (!gradebook) throw new ResourceNotFoundError("形成性评价数据不存在。");
  return gradebook;
}

export async function getSystemGradeImportTemplateDownload(actor?: {
  teacherId: string;
  gradebookId: string;
}) {
  if (actor) {
    const { scheme } = await ownedGradebookOrThrow(
      actor.teacherId,
      actor.gradebookId,
    );
    const headers = [
      "学号",
      "姓名",
      ...scheme.components.map((c) => `${c.name}（${c.weight.toString()}%）`),
      "特殊状态",
    ];
    return {
      data: buildGradeTemplateXlsx([
        headers,
        ...Array.from({ length: 100 }, () => headers.map(() => "")),
      ]),
      fileName: "当前考核方案成绩导入模板.xlsx",
    };
  }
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

const componentOnlyHeaders = [
  ...GRADEBOOK_TOTAL_HEADERS.slice(0, 7),
  "特殊状态",
];

export function validateGradebookTemplate(
  workbook: ParsedSpreadsheetWorkbook,
  scheme: readonly { name: string }[] = [],
) {
  if (!isGradebookTemplate(workbook)) return false;
  const total = workbook.sheets[0]!;
  const totalHeader = total.rows.find((row) => row.rowNumber === 1);
  const exportHeader = valuesByColumn(totalHeader, 9);
  if (
    exportHeader[7] === "总评成绩" &&
    (/^课程目标\s*\S/u.test(exportHeader[8] ?? "") ||
      (exportHeader[8] === "特殊状态" &&
        valuesByColumn(total.rows[1], 7).slice(2).every(value => /^\(\d+(?:\.\d+)?%\)$/u.test(value))))
  ) {
    // Exported workbooks share the template's tabs but have grouped outcome headers.
    return false;
  }
  if (workbook.sheets.some((sheet) => sheet.hidden)) {
    throw new GradebookOperationError("系统成绩模板工作表不能隐藏。", 422);
  }
  if (workbook.sheets.some((sheet) => sheet.mergedRanges.length > 0)) {
    throw new GradebookOperationError("系统成绩模板不能包含合并单元格。", 422);
  }
  if (
    !totalHeader ||
    ![componentOnlyHeaders, GRADEBOOK_TOTAL_HEADERS].some((headers) =>
      valuesByColumn(totalHeader, headers.length).every(
        (value, index) => value === normalize(headers[index] ?? ""),
      ),
    )
  ) {
    // 旧模板换过表头后，跨表公式仍指向原来的分项，不能按列号或缓存值导入。
    const columns =
      totalHeader?.cells.filter(
        (c) =>
          c.columnIndex >= 2 &&
          c.value.trim() &&
          normalize(c.value) !== "特殊状态",
      ) ?? [];
    const key = (v: string) =>
      normalize(v)
        .replace(/\s+/gu, "")
        .replace(/\(\d+(?:\.\d+)?%\)$/u, "");
    if (
      !columns.length ||
      exportHeader[0] !== "学号" ||
      exportHeader[1] !== "姓名" ||
      columns.some(
        (c) =>
          c.hasFormula || !scheme.some((s) => key(s.name) === key(c.value)),
      )
    ) {
      throw new GradebookOperationError(
        "总评工作表表头与当前考核方案不一致，请下载当前方案模板核对分项名称。",
        422,
      );
    }
    if (
      workbook.sheets
        .slice(1, 6)
        .some((s) =>
          s.rows.some(
            (r) =>
              r.rowNumber > 1 &&
              r.cells.some((c) => c.columnIndex >= 2 && c.value.trim()),
          ),
        ) ||
      total.rows.some(
        (r) =>
          r.rowNumber > 1 &&
          r.cells.some(
            (c) => c.hasFormula && (c.columnIndex < 2 || c.value.trim()),
          ),
      )
    )
      throw new GradebookOperationError(
        "总评表头已调整，旧分表或公式可能对应错误。请将成绩粘贴为数值到当前方案模板。",
        422,
      );
    return false;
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

export function transcriptImportRows(
  workbook: ParsedSpreadsheetWorkbook,
  gradebook: Pick<
    Awaited<ReturnType<typeof ownedGradebookOrThrow>>,
    "course" | "classroom"
  >,
): GradeImportRow[] {
  const [total, ...components] = workbook.sheets;
  if (!total) return [];
  const totalRows = new Map(total.rows.map((row) => [row.rowNumber, row]));
  const componentOnly = valuesByColumn(totalRows.get(1), 8)[7] === "特殊状态";
  const statusColumn = componentOnly ? 7 : 8;
  const reasonColumn = componentOnly ? 7 : 10;
  const componentRows = components
    .slice(0, 5)
    .map((sheet) => new Map(sheet.rows.map((row) => [row.rowNumber, row])));
  const rowNumbers = new Set<number>();
  for (const row of total.rows) {
    if (
      row.rowNumber > 1 &&
      [0, 1, statusColumn, reasonColumn].some(
        (index) => valuesByColumn(row, 11)[index],
      )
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
      const parts = IMPORT_COMPONENT_COLUMNS.flatMap(
        ({ type, name }, index) => {
          const sheetRow = componentRows[index]?.get(rowNumber);
          const [partNo, partName, , statusText] = valuesByColumn(sheetRow, 4);
          const direct = totalRows
            .get(rowNumber)
            ?.cells.find(
              (cell) => cell.columnIndex === index + 2 && !cell.hasFormula,
            );
          const detail = sheetRow?.cells.find(
            (cell) => cell.columnIndex === 2 && cell.value !== "",
          );
          const part = readImportComponentCell(
            type,
            name,
            detail ?? direct,
            normalize(statusText ?? ""),
          );
          if (!part) return [];
          if (
            (partNo && partNo !== values[0]) ||
            (partName && partName !== values[1])
          ) {
            part.sourceError = {
              code: "GRADE_IMPORT_COMPONENT_IDENTITY_MISMATCH",
              message: "分项表学号或姓名与总评表同一行不一致。",
            };
          }
          return [part];
        },
      );
      return {
        rowNumber,
        values,
        studentNoCell,
        term: normalize(gradebook.course.term),
        courseNo: normalize(gradebook.course.courseNo),
        studentNo: values[0] ?? "",
        studentName: values[1] ?? "",
        className: normalize(gradebook.classroom.name),
        scoreText: "",
        specialText: values[statusColumn] ?? "",
        specialReason: values[reasonColumn] || values[statusColumn] || null,
        gradeType: "百分制",
        components: parts,
      };
    });
}

const storedComponentSchema = z.object({
  componentId: z.string(),
  name: z.string(),
  score: z.string().nullable(),
  status: z.nativeEnum(GradeValueStatus),
});
const storedComponentRowSchema = z.object({
  components: z.array(storedComponentSchema),
});
type StoredComponent = z.infer<typeof storedComponentSchema>;

const emptyComponentStatuses = new Set([
  "",
  "未录入",
  "待完善",
  "待核对",
  "已完成",
]);
const scoreFormat = /^\d+(?:\.\d{1,4})?$/u;

function storedComponents(raw: Prisma.JsonValue): StoredComponent[] {
  // Batches previewed before component import saved the original cells as an array.
  if (Array.isArray(raw)) return [];
  const data = storedComponentRowSchema.safeParse(raw);
  if (!data.success) {
    throw new GradebookOperationError(
      "导入预览数据已失效，请重新上传。",
      409,
      "GRADE_IMPORT_PREVIEW_INVALID",
    );
  }
  return data.data.components;
}

function importSummary(
  rows: {
    rawRow: Prisma.JsonValue;
    previewStatus: GradeImportPreviewStatus;
    specialStatus: GradeValueStatus;
  }[],
) {
  const counts = new Map<string, { name: string; count: number }>();
  let finalCount = 0;
  for (const row of rows) {
    if (row.previewStatus !== GradeImportPreviewStatus.VALID) continue;
    if (
      row.specialStatus !== GradeValueStatus.NOT_ENTERED &&
      row.specialStatus !== GradeValueStatus.SCORED
    )
      finalCount += 1;
    for (const { componentId, name } of storedComponents(row.rawRow)) {
      const entry = counts.get(componentId) ?? { name, count: 0 };
      entry.count += 1;
      counts.set(componentId, entry);
    }
  }
  return { finalCount, componentSummary: [...counts.values()] };
}

function externalTranscriptImportRows(
  sheet: ParsedSpreadsheetWorkbook["sheets"][number] | undefined,
  gradebook: Awaited<ReturnType<typeof ownedGradebookOrThrow>>,
): GradeImportRow[] | null {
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
  const importRows: GradeImportRow[] = [];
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

export function findMissingComponentStudents(
  roster: readonly {
    studentId: string;
    studentNo: string;
    studentName: string;
  }[],
  rows: readonly {
    matchedStudentId: string | null;
    components: readonly StoredComponent[];
  }[],
) {
  const coverage = new Map<string, { name: string; students: Set<string> }>();
  for (const row of rows) {
    for (const component of row.components) {
      const entry = coverage.get(component.componentId) ?? {
        name: component.name,
        students: new Set<string>(),
      };
      if (row.matchedStudentId) entry.students.add(row.matchedStudentId);
      coverage.set(component.componentId, entry);
    }
  }
  return [...coverage.values()].flatMap(({ name, students }) => {
    const missing = roster.filter(({ studentId }) => !students.has(studentId));
    return missing.length > 0
      ? [
          {
            name,
            missing: missing.map(({ studentNo, studentName }) => ({
              studentNo,
              studentName,
            })),
          },
        ]
      : [];
  });
}

export async function previewTeacherGradeImport(
  teacherId: string,
  gradebookId: string,
  file: CourseFileUploadFile | null | undefined,
  idempotencyKey: string,
  context: AuditRequestContext,
  dependencies: GradeImportDependencies = {},
) {
  if (!file) throw new GradebookOperationError("请选择成绩工作簿。", 400);
  if (file.size <= 0) {
    throw new GradebookOperationError("成绩文件不能为空（0 字节）。", 400);
  }
  if (file.size > GRADE_TEMPLATE_MAX_BYTES) {
    throw new GradebookOperationError("成绩文件不能超过 5 MB。", 413);
  }
  if (idempotencyKey.trim().length < 8 || idempotencyKey.length > 191) {
    throw new GradebookOperationError("导入幂等键格式无效。", 400);
  }
  const gradebook = await ownedGradebookOrThrow(teacherId, gradebookId);
  const extension = extensionOf(file.name);
  const data = Buffer.from(await file.arrayBuffer());
  if (data.length !== file.size) {
    throw new GradebookOperationError("成绩文件大小不一致。", 400);
  }
  let workbook;
  try {
    workbook = parseSpreadsheetWorkbook(extension, data);
  } catch {
    throw new GradebookOperationError(
      "成绩工作簿已损坏或实际格式与扩展名不一致。",
      400,
      "GRADE_TEMPLATE_DAMAGED",
    );
  }
  const isSystemTemplate = validateGradebookTemplate(
    workbook,
    gradebook.scheme.components,
  );
  const [firstSheet] = workbook.sheets;
  const firstRow = firstSheet?.rows.find((row) => row.rowNumber === 1);
  const isLegacyTemplate =
    workbook.sheets.length === 1 &&
    firstSheet?.name === "sheet" &&
    firstRow &&
    rowValues(firstRow).every(
      (value, index) => value === GRADE_TEMPLATE_HEADERS[index],
    );
  let scoreHeader: string;
  let sourceSheetName: string;
  let templateVersion: string;
  let importRows: GradeImportRow[];
  if (isSystemTemplate) {
    sourceSheetName = "总评";
    scoreHeader = "分项成绩（平台计算总评）";
    templateVersion = GRADEBOOK_TEMPLATE_VERSION;
    importRows = transcriptImportRows(workbook, gradebook);
  } else if (isLegacyTemplate) {
    const sheet = firstSheet;
    if (sheet.hidden) {
      throw new GradebookOperationError(
        "成绩工作表必须可见。",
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
    if (sheet.rows.some((row) => row.cells.some((cell) => cell.hasFormula))) {
      throw new GradebookOperationError("固定成绩模板不能包含公式。", 422);
    }
    sourceSheetName = sheet.name;
    scoreHeader = "分项成绩（平台计算总评）";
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
          scoreText: "",
          specialText: values[7] ?? "",
          specialReason: values[9] || values[7] || null,
          gradeType: values[8] ?? "",
        };
      });
  } else {
    // 改过表头的七表模板仅使用总评页的手填值，旧空公式不代表缺失的计算结果。
    const summary =
      firstSheet &&
      isGradebookTemplate(workbook) &&
      !firstSheet.mergedRanges.length
        ? {
            ...workbook,
            sheets: [
              {
                ...firstSheet,
                rows: firstSheet.rows.map((row) => ({
                  ...row,
                  cells: row.cells.filter(
                    (cell) => !cell.hasFormula || cell.value.trim(),
                  ),
                })),
              },
            ],
          }
        : workbook;
    const external = readExternalGradeWorkbook(
      summary,
      gradebook.scheme.components,
    );
    sourceSheetName = external.sheetName;
    scoreHeader = external.scoreHeader;
    templateVersion = EXTERNAL_GRADE_WORKBOOK_VERSION;
    importRows = external.importRows;
  }
  const isExternalWorkbook =
    templateVersion === EXTERNAL_GRADE_WORKBOOK_VERSION;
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
  const studentNos = new Set<string>();
  const duplicateNos = new Set<string>();
  for (const { studentNo } of importRows) {
    if (!studentNo) continue;
    if (studentNos.has(studentNo)) duplicateNos.add(studentNo);
    studentNos.add(studentNo);
  }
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
      sourceError,
      components: componentCells = [],
    } = row;
    let previewStatus: GradeImportPreviewStatus =
      GradeImportPreviewStatus.VALID;
    let errorCode: string | null = null;
    let errorMessage: string | null = null;
    let finalScore: number | null = null;
    let status: GradeValueStatus = GradeValueStatus.NOT_ENTERED;
    const parsedSpecial = specialStatus(
      isSystemTemplate && specialText === "未录入" ? "" : specialText,
    );
    const matched = studentsByNo.get(studentNo);
    const components: StoredComponent[] = [];
    let componentError: { code: string; message: string } | undefined;
    for (const part of componentCells) {
      const suppliedStatus = emptyComponentStatuses.has(part.statusText)
        ? ""
        : part.statusText;
      if (!part.scoreText && !part.sourceError && !suppliedStatus) continue;
      const candidates = gradebook.scheme.components.filter(
        ({ type, id }) =>
          type === part.type && (!part.componentId || id === part.componentId),
      );
      const target =
        candidates.length === 1
          ? candidates[0]
          : candidates.find(
              ({ name }) => normalize(name) === normalize(part.label),
            );
      const partSpecial = specialStatus(suppliedStatus || part.scoreText);
      const numeric =
        scoreFormat.test(part.scoreText) && Number(part.scoreText) <= 100;
      const invalid =
        part.sourceError ??
        (!target
          ? {
              code: "GRADE_IMPORT_COMPONENT_UNMATCHED",
              message: "未能唯一匹配当前考核方案中的分项。",
            }
          : (!numeric && part.scoreText && !specialStatus(part.scoreText)) ||
              (!numeric && !partSpecial)
            ? {
                code: "GRADE_IMPORT_COMPONENT_INVALID",
                message: "请填写 0 到 100 的数值或有效的特殊状态。",
              }
            : numeric &&
                suppliedStatus &&
                !(
                  part.scoreText === "0" &&
                  (partSpecial === GradeValueStatus.ABSENT ||
                    partSpecial === GradeValueStatus.CHEATING)
                )
              ? {
                  code: "GRADE_IMPORT_COMPONENT_STATUS_CONFLICT",
                  message: "分数与特殊状态冲突。",
                }
              : undefined);
      if (invalid) {
        componentError = {
          code: invalid.code,
          message: `「${part.label}」${invalid.message}`,
        };
        break;
      }
      if (target)
        components.push({
          componentId: target.id,
          name: target.name,
          score: numeric && !partSpecial ? part.scoreText : null,
          status: partSpecial || GradeValueStatus.SCORED,
        });
    }
    const fail = (
      nextStatus: GradeImportPreviewStatus,
      code: string,
      message: string,
    ) => {
      previewStatus = nextStatus;
      errorCode = code;
      errorMessage = message;
    };
    const metadataMismatch = [
      [term, normalize(gradebook.course.term)],
      [
        courseNo.toUpperCase(),
        normalize(gradebook.course.courseNo).toUpperCase(),
      ],
      [className, normalize(gradebook.classroom.name)],
    ].some(
      ([value, expected]) => (isLegacyTemplate || value) && value !== expected,
    );
    const validNumericId =
      isExternalWorkbook &&
      studentNoCell?.type === "number" &&
      !studentNoCell.isPercentage &&
      /^\d{1,15}$/u.test(studentNo);
    if (sourceError) {
      fail(
        GradeImportPreviewStatus.INVALID,
        sourceError.code,
        sourceError.message,
      );
    } else if (!isSystemTemplate && metadataMismatch) {
      fail(
        GradeImportPreviewStatus.COURSE_MISMATCH,
        "COURSE_MISMATCH",
        "学期、课程号或班级与当前形成性评价数据不一致",
      );
    } else if (
      !studentNo ||
      !studentNoCell ||
      (studentNoCell.type !== "string" && !validNumericId) ||
      /^[+-]?\d+(?:\.\d+)?e[+-]?\d+$/iu.test(studentNo)
    ) {
      fail(
        GradeImportPreviewStatus.INVALID,
        "STUDENT_NO_INVALID",
        isExternalWorkbook
          ? "学号须完整填写，带前导零或超过 15 位时请使用文本"
          : "学号必须是非空文本，不能使用数值或科学计数法",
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
    } else if (componentError) {
      fail(
        GradeImportPreviewStatus.INVALID,
        componentError.code,
        componentError.message,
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
    } else if (!scoreText && !parsedSpecial && components.length === 0) {
      fail(
        GradeImportPreviewStatus.INVALID,
        "GRADE_EMPTY",
        "成绩和特殊状态不能同时为空",
      );
    } else if (scoreText) {
      if (!scoreFormat.test(scoreText)) {
        fail(
          GradeImportPreviewStatus.INVALID,
          "SCORE_INVALID",
          "成绩必须是 0 到 100 的数值",
        );
      } else {
        finalScore = Number(scoreText);
        if (finalScore < 0 || finalScore > 100) {
          fail(
            GradeImportPreviewStatus.INVALID,
            "SCORE_OUT_OF_RANGE",
            "成绩必须在 0 到 100 之间",
          );
        } else status = GradeValueStatus.SCORED;
      }
    } else {
      status = parsedSpecial ?? GradeValueStatus.NOT_ENTERED;
    }
    return {
      rowNumber,
      values,
      components,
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
  const roster = memberships.map(({ studentId, student }) => ({
    studentId,
    studentNo: student.profile?.studentNo ?? "",
    studentName: student.profile?.displayName ?? "未登记姓名",
  }));
  const rosterIssues = findMissingComponentStudents(roster, parsedRows);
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
    return {
      ...existing,
      scoreHeader,
      ...importSummary(existing.rows),
      rosterIssues: findMissingComponentStudents(
        roster,
        existing.rows.map((row) => ({
          ...row,
          components: storedComponents(row.rawRow),
        })),
      ),
    };
  }
  const storage = dependencies.storage ?? getStorageService();
  const storageKey = dependencies.storageKeyFactory
    ? dependencies.storageKeyFactory(gradebookId, extension)
    : `course-files/course/${gradebook.courseId}/import-source/grade-template/${randomUUID()}.${extension}`;
  await storage.save(storageKey, data);
  try {
    const batch = await prisma.$transaction(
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
            title: "课程成绩导入工作簿",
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
              scoreHeader,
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
                rawRow: { cells: row.values, components: row.components },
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
          summary: "预览课程成绩导入",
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
    return {
      ...batch,
      scoreHeader,
      ...importSummary(batch.rows),
      rosterIssues,
    };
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
  if (owned.validRows === 0) {
    throw new GradebookOperationError(
      "没有可导入的成绩，请填写成绩表后重新预览。",
      409,
      "GRADE_IMPORT_EMPTY",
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
        const rows = batch.rows.map((row) => ({
          row,
          components: storedComponents(row.rawRow),
        }));
        const studentIds = rows.flatMap(({ row }) =>
          row.matchedStudentId ? [row.matchedStudentId] : [],
        );
        const enrolled = await transaction.classMembership.count({
          where: {
            classroomId: batch.classroomId,
            studentId: { in: studentIds },
            status: MembershipStatus.ACTIVE,
          },
        });
        if (enrolled !== rows.length) {
          throw new GradebookOperationError(
            "班级名单已变化，请重新上传并核对预览。",
            409,
            "GRADE_IMPORT_ROSTER_CHANGED",
          );
        }
        if (
          batch.templateVersion === "external-total-grade-v1" &&
          rows.some(({ row }) => Array.isArray(row.rawRow))
        ) {
          throw new GradebookOperationError(
            "请重新上传旧版预览，核对学生名单后确认。",
            409,
            "GRADE_IMPORT_PREVIEW_OUTDATED",
          );
        }
        const activeCount = await transaction.classMembership.count({
          where: {
            classroomId: batch.classroomId,
            status: MembershipStatus.ACTIVE,
          },
        });
        const { schemeId } =
          await transaction.courseGradebook.findUniqueOrThrow({
            where: { id: batch.gradebookId },
            select: { schemeId: true },
          });
        const componentIds = [
          ...new Set(
            rows.flatMap(({ components }) =>
              components.map(({ componentId }) => componentId),
            ),
          ),
        ];
        const componentTargets =
          await transaction.publishedAssessmentComponent.findMany({
            where: { id: { in: componentIds }, schemeId, enabled: true },
            select: { id: true, sortOrder: true },
          });
        if (componentTargets.length !== componentIds.length) {
          throw new GradebookOperationError(
            "考核分项已变化，请重新上传并核对预览。",
            409,
            "GRADE_IMPORT_COMPONENT_CHANGED",
          );
        }
        const itemIds = new Map<string, string>();
        for (const component of componentTargets) {
          const partial =
            rows.filter(({ components }) =>
              components.some((entry) => entry.componentId === component.id),
            ).length < activeCount;
          const sourceKey = partial
            ? importedComponentSourceKey(component.id)
            : externalComponentSourceKey(component.id);
          if (partial) {
            // Retain the underlying items. A previously disabled summary belongs
            // to an older source selection and must never supply omitted scores.
            await transaction.gradeItem.updateMany({
              where: {
                gradebookId: batch.gradebookId,
                componentId: component.id,
                sourceKey,
                enabled: false,
              },
              data: { sourceKey: "retired-import:" + randomUUID() },
            });
          } else {
            await transaction.gradeItem.updateMany({
              where: {
                gradebookId: batch.gradebookId,
                componentId: component.id,
                enabled: true,
                sourceKey: { not: sourceKey },
              },
              data: { enabled: false },
            });
          }
          const item = await transaction.gradeItem.upsert({
            where: {
              gradebookId_sourceKey: {
                gradebookId: batch.gradebookId,
                sourceKey,
              },
            },
            update: { enabled: true },
            create: {
              gradebookId: batch.gradebookId,
              componentId: component.id,
              sourceKey,
              name: "外部导入汇总",
              maxScore: new Prisma.Decimal(100),
              sourceType: GradeSourceType.TEMPLATE_IMPORT,
              sortOrder: component.sortOrder,
            },
            select: { id: true },
          });
          itemIds.set(component.id, item.id);
        }
        let appliedRows = 0;
        for (const { row, components } of rows) {
          if (
            row.previewStatus !== GradeImportPreviewStatus.VALID ||
            !row.matchedStudentId
          ) {
            throw new GradebookOperationError(
              "导入批次包含未通过预览的行。",
              409,
            );
          }
          const identity = {
            batchId,
            sourceChecksum: batch.sourceFileChecksum,
            rowNumber: row.rowNumber,
            studentId: row.matchedStudentId,
          };
          let changed = false;
          for (const component of components) {
            const gradeItemId = itemIds.get(component.componentId);
            if (!gradeItemId)
              throw new GradebookOperationError(
                "导入分项不存在，请重新预览。",
                409,
              );
            const result = await appendGradeRevision(transaction, {
              gradebookId: batch.gradebookId,
              gradeItemId,
              studentId: row.matchedStudentId,
              status: component.status,
              score:
                component.score === null
                  ? null
                  : new Prisma.Decimal(component.score),
              sourceType: GradeSourceType.TEMPLATE_IMPORT,
              sourceFingerprint: gradeFingerprint({
                source: "GRADE_COMPONENT_IMPORT",
                ...identity,
                ...component,
              }),
              changedById: teacherId,
              reason: `成绩导入批次 ${batchId} · 第 ${row.rowNumber} 行`,
            });
            changed ||= !result.reused;
          }
          if (
            row.specialStatus !== GradeValueStatus.NOT_ENTERED &&
            row.specialStatus !== GradeValueStatus.SCORED
          ) {
            const result = await appendFinalGradeOverrideRevision(transaction, {
              gradebookId: batch.gradebookId,
              studentId: row.matchedStudentId,
              status: row.specialStatus,
              score: row.finalScore,
              sourceType: GradeSourceType.TEMPLATE_IMPORT,
              sourceFingerprint: gradeFingerprint({
                source: "GRADE_TEMPLATE_IMPORT",
                ...identity,
                status: row.specialStatus,
                score: row.finalScore?.toFixed(4) ?? null,
              }),
              sourceImportRowId: row.id,
              changedById: teacherId,
              reason: row.specialReason || "工作簿导入课程总评",
            });
            changed ||= !result.reused;
          }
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
          if (changed) appliedRows += 1;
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
          summary: "导入课程成绩",
          beforeData: { status: batch.status },
          afterData: {
            status: completed.status,
            appliedRows: completed.appliedRows,
            createdRevisionRows: appliedRows,
            sourceFileChecksum: batch.sourceFileChecksum,
            ...importSummary(batch.rows),
          },
          context,
        });
        return completed;
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        timeout: 120_000,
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
