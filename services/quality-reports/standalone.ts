import { manualSurveySchema, manualSurveySnapshot } from "./manual-survey";
import { reviewStats } from "./review-stats";
import { weightedTotal } from "./grade-summary";
import { historySelectionSchema, reportSurveyMappingSchema } from "./schemas";
import "server-only";

import { createHash } from "node:crypto";
import { GradeValueStatus } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { COURSE_SURVEY_MIN_SAMPLE_SIZE } from "@/services/course-surveys/constants";
import { normalizeExportedGradeSheet } from "@/services/gradebook/exported-grade-sheet";
import {
  parseSpreadsheetWorkbook,
  parsedRowValues,
} from "@/services/student-imports/spreadsheet-parser";
import { StudentImportOperationError } from "@/services/student-imports/errors";
import type { AuditRequestContext } from "@/services/audit/types";
import { QualityReportOperationError } from "./errors";
import {
  DEFAULT_REPORT_TEMPLATE_NAME,
  REPORT_GRADE_STATUS_LABELS,
  QUALITY_REPORT_MAX_ROWS,
  QUALITY_REPORT_MAX_SOURCE_BYTES,
} from "./constants";
import { calculateUploadedOutcomeAttainment } from "./outcome-calculation";
import { calculateQualityReportStatistics } from "./calculation";
import { freezeHistory, queueReport, type ReportUploadFile } from "./service";
import { resolveReportTemplate } from "./template-service";
import { qualityReportSourceSnapshotSchema } from "./schemas";
import { templateSelectionShape } from "./template-schema";
import {
  standaloneSyllabusReferenceSchema,
  verifyStandaloneSyllabusReference,
} from "./standalone-syllabus";

const column = z.string().trim().min(1).max(300);
const component = z
  .object({
    code: z.string().trim().min(1).max(100),
    name: z.string().trim().min(1).max(300),
    column,
    weight: z.number().min(0).max(1),
  })
  .strict();
export const standaloneInputSchema = z
  .object({
    historySelection: historySelectionSchema.optional(),
    courseName: z.string().trim().min(1, "请填写课程名称。").max(200, "课程名称不能超过 200 个字符。"),
    courseNo: z.string().trim().max(100).default(""),
    term: z.string().trim().min(1).max(100),
    teacherName: z.string().trim().min(1).max(100),
    classroomName: z.string().trim().min(1).max(200),
    courseNature: z.string().trim().max(50).default(""),
    credits: z.number().min(0).max(20).default(0),
    college: z.string().trim().max(200).default(""),
    major: z.string().trim().max(200).default(""),
    teachingMethodDetails: z.string().trim().max(2000).default(""),
    scoringCriteria: z.string().trim().max(2000).default(""),
    teachingContent: z.string().trim().max(6000).default(""),
    syllabusReference: standaloneSyllabusReferenceSchema.optional(),
    grade: z
      .object({
        totalBasis: z.enum(["weighted", "original"]).optional().transform(() => "weighted" as const),
        studentNoColumn: column.optional(),
        nameColumn: column.optional(),
        statusColumn: column.optional(),
        components: z.array(component).min(1).max(30),
        rowOverrides: z
          .array(
            z
              .object({
                rowNumber: z.number().int().min(2),
                status: z.nativeEnum(GradeValueStatus).optional(),
                componentScores: z
                  .record(z.number().min(0).max(100).nullable())
                  .optional(),
              })
              .strict(),
          )
          .max(500)
          .optional(),
      })
      .strict(),
    outcomes: z
      .array(
        z
          .object({
            code: z.string().trim().min(1).max(100),
            title: z.string().trim().min(1).max(300),
            description: z.string().trim().max(3000).default(""),
            threshold: z.number().min(0).max(1),
            allocations: z
              .array(
                z
                  .object({
                    componentCode: z.string(),
                    rate: z.number().min(0).max(1),
                  })
                  .strict(),
              )
              .min(1),
          })
          .strict(),
      )
      .min(1)
      .max(30),
    manualSurvey: manualSurveySchema.optional(),
    survey: z
      .object({
        responseCount: z.number().int().nonnegative(),
        eligibleCount: z.number().int().positive(),
        kindColumn: column,
        codeColumn: column.optional(),
        titleColumn: column,
        countColumn: column,
        meanColumn: column,
      })
      .strict()
      .optional(),
    ...templateSelectionShape,
  })
  .strict()
  .superRefine((value, ctx) => {
    if (
      Math.abs(
        value.grade.components.reduce((sum, item) => sum + item.weight, 0) - 1,
      ) > 0.000001
    )
      ctx.addIssue({
        code: "custom",
        message: "成绩项目权重之和必须为 100%。",
      });
    const codes = value.grade.components.map((item) => item.code);
    if (
      new Set(codes).size !== codes.length ||
      new Set(value.outcomes.map((item) => item.code)).size !==
        value.outcomes.length
    )
      ctx.addIssue({
        code: "custom",
        message: "成绩项目和课程目标编码不能重复。",
      });
    for (const outcome of value.outcomes) {
      if (
        new Set(outcome.allocations.map((item) => item.componentCode)).size !==
        outcome.allocations.length
      )
        ctx.addIssue({
          code: "custom",
          message: `课程目标 ${outcome.code} 的成绩项目不能重复。`,
        });
      if (
        outcome.allocations.some((item) => !codes.includes(item.componentCode))
      )
        ctx.addIssue({
          code: "custom",
          message: "课程目标映射包含不存在的成绩项目。",
        });
    }
    for (const code of codes) {
      const total = value.outcomes
        .flatMap((item) => item.allocations)
        .filter((item) => item.componentCode === code)
        .reduce((sum, item) => sum + item.rate, 0);
      if (Math.abs(total - 1) > 0.000001)
        ctx.addIssue({
          code: "custom",
          message: `成绩项目 ${code} 对各目标的分配比例必须合计 100%。`,
        });
    }
    if (value.manualSurvey && value.survey)
      ctx.addIssue({ code: "custom", message: "手填达成度和上传问卷只能选择一种。" });
    if (value.survey && value.survey.responseCount > value.survey.eligibleCount)
      ctx.addIssue({
        code: "custom",
        message: "问卷有效回答数不能超过应答人数。",
      });
  });

type Sheet = ReturnType<typeof parseSpreadsheetWorkbook>["sheets"][number];
function workbook(file: { name: string; data: Buffer }): Sheet {
  const extension = file.name.split(".").pop()?.toLowerCase();
  if (extension !== "xls" && extension !== "xlsx" && extension !== "csv")
    throw new QualityReportOperationError(
      "数据文件仅支持 XLS、XLSX 或 CSV。",
      400,
    );
  let parsed;
  try {
    parsed = parseSpreadsheetWorkbook(extension, file.data);
  } catch (error) {
    // 具体原因（加密、损坏、内容过大）要透出去，只回一句「无法解析」用户没法自查。
    if (error instanceof StudentImportOperationError)
      throw new QualityReportOperationError(
        error.message,
        400,
        "SOURCE_WORKBOOK_INVALID",
      );
    throw new QualityReportOperationError(
      "数据文件无法解析。",
      400,
      "SOURCE_WORKBOOK_INVALID",
    );
  }
  const first = parsed.sheets[0];
  if (!first?.rows.length)
    throw new QualityReportOperationError("数据文件为空。", 400);
  const sheet = normalizeExportedGradeSheet(first);
  const headers = cells(sheet.rows[0]!);
  if (headers.some((item) => !item) || new Set(headers).size !== headers.length)
    throw new QualityReportOperationError("数据文件表头不能留空或重复。", 400);
  return sheet;
}
function cells(row: Sheet["rows"][number]) {
  return parsedRowValues(row);
}
function rows(sheet: Sheet) {
  return sheet.rows
    .slice(1)
    .filter((row) => row.cells.some((cell) => cell.value.trim()));
}
function field(header: string[], name: string | undefined, required = true) {
  const index = name ? header.indexOf(name) : -1;
  if (required && index < 0)
    throw new QualityReportOperationError(
      `文件中找不到“${name ?? "未选择"}”列。`,
      400,
    );
  return index;
}
function score(raw: string, row: number, label: string) {
  if (!raw) return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || value > 100)
    throw new QualityReportOperationError(
      `第 ${row} 行“${label}”须为 0–100 的分数。`,
      400,
    );
  return value;
}
function readFile(file: ReportUploadFile | null, label: string) {
  if (!file || file.size < 1 || file.size > QUALITY_REPORT_MAX_SOURCE_BYTES)
    throw new QualityReportOperationError(
      `${label}必须为 10 MB 以内的非空文件。`,
      400,
    );
  return file.arrayBuffer().then((data) => {
    if (
      data.byteLength !== file.size ||
      data.byteLength > QUALITY_REPORT_MAX_SOURCE_BYTES
    )
      throw new QualityReportOperationError(`${label}大小无效。`, 400);
    return { name: file.name, data: Buffer.from(data), mimeType: file.type };
  });
}
export async function previewStandaloneWorkbook(file: ReportUploadFile | null) {
  const data = await readFile(file, "数据文件");
  const sheet = workbook(data);
  const dataRows = rows(sheet);
  return {
    sheetName: sheet.name,
    headers: cells(sheet.rows[0]!),
    rowCount: dataRows.length,
    sampleRows: dataRows.slice(0, 3).map((row) => ({
      rowNumber: row.rowNumber,
      values: cells(row),
    })),
  };
}

function parseStandaloneSurvey(
  surveySheet: Sheet,
  mapping: NonNullable<z.output<typeof standaloneInputSchema>["survey"]>,
  courseOutcomes: readonly { code: string }[],
) {
  const surveyHeader = cells(surveySheet.rows[0]!),
    surveyRows = rows(surveySheet);
  if (!surveyRows.length || surveyRows.length > 200)
    throw new QualityReportOperationError(
      "问卷汇总文件须包含 1–200 行指标。",
      400,
    );
  const kind = field(surveyHeader, mapping.kindColumn),
    code = field(surveyHeader, mapping.codeColumn, false),
    title = field(surveyHeader, mapping.titleColumn),
    count = field(surveyHeader, mapping.countColumn),
    mean = field(surveyHeader, mapping.meanColumn);
  const outcomes: Array<{
      code: string;
      title: string;
      count: number;
      mean: number;
    }> = [],
    dimensions: Array<{
      code: string;
      title: string;
      count: number;
      mean: number;
    }> = [],
    themes: Array<{ key: string; label: string; count: number }> = [];
  let overallMean: number | null = null;
  let hasOverall = false;
  const surveyOutcomeCodes = new Set<string>();
  const expectedOutcomeCodes = new Set(
    courseOutcomes.map((item) =>
      item.code.normalize("NFKC").replace(/\s+/gu, "").toLowerCase(),
    ),
  );
  for (const row of surveyRows) {
    const values = cells(row),
      rowKind = values[kind]?.toUpperCase(),
      rowCount = Number(values[count]);
    if (
      !Number.isInteger(rowCount) ||
      rowCount < 0 ||
      rowCount > mapping.responseCount
    )
      throw new QualityReportOperationError(
        `问卷第 ${row.rowNumber} 行样本数无效。`,
        400,
      );
    const label = values[title] ?? "",
      rowCode = code >= 0 ? values[code] || label : label;
    if (!label)
      throw new QualityReportOperationError(
        `问卷第 ${row.rowNumber} 行缺少指标名称。`,
        400,
      );
    if (rowKind === "THEME" || rowKind === "主题") {
      if (rowCount) themes.push({ key: rowCode, label, count: rowCount });
      continue;
    }
    const rowMean = Number(values[mean]);
    if (rowCount && (!Number.isFinite(rowMean) || rowMean < 1 || rowMean > 5))
      throw new QualityReportOperationError(
        `问卷第 ${row.rowNumber} 行均值须为 1–5。`,
        400,
      );
    if (rowKind === "OVERALL" || rowKind === "总体") {
      if (hasOverall)
        throw new QualityReportOperationError(
          "问卷汇总文件只能有一行总体指标。",
          400,
        );
      hasOverall = true;
      overallMean = rowCount ? rowMean : null;
    } else if (rowKind === "OUTCOME" || rowKind === "目标") {
      const normalizedCode = rowCode
        .normalize("NFKC")
        .replace(/\s+/gu, "")
        .toLowerCase();
      if (!expectedOutcomeCodes.has(normalizedCode))
        throw new QualityReportOperationError(
          `问卷第 ${row.rowNumber} 行目标编码与上方课程目标不一致。`,
          400,
        );
      if (surveyOutcomeCodes.has(normalizedCode))
        throw new QualityReportOperationError(
          `问卷第 ${row.rowNumber} 行课程目标重复。`,
          400,
        );
      surveyOutcomeCodes.add(normalizedCode);
      if (rowCount)
        outcomes.push({
          code: rowCode,
          title: label,
          count: rowCount,
          mean: rowMean,
        });
    } else if (rowKind === "DIMENSION" || rowKind === "维度") {
      if (rowCount)
        dimensions.push({
          code: rowCode,
          title: label,
          count: rowCount,
          mean: rowMean,
        });
    } else
      throw new QualityReportOperationError(
        `问卷第 ${row.rowNumber} 行类型须为总体、目标、维度或主题。`,
        400,
      );
  }
  if (
    mapping.responseCount > 0 &&
    !outcomes.length &&
    !dimensions.length &&
    overallMean === null
  )
    throw new QualityReportOperationError(
      "问卷汇总文件缺少可用的量表或目标统计。",
      400,
    );
  const suppressed = mapping.responseCount < COURSE_SURVEY_MIN_SAMPLE_SIZE;
  return {
    surveyId: null,
    title: "外部问卷汇总",
    mode: "ANONYMOUS" as const,
    summaryRevisionId: null,
    summaryRevisionNumber: 1,
    responseCount: mapping.responseCount,
    eligibleCount: mapping.eligibleCount,
    responseRate: mapping.responseCount / mapping.eligibleCount,
    minSampleSize: COURSE_SURVEY_MIN_SAMPLE_SIZE,
    isSuppressed: suppressed,
    overallMean: suppressed ? null : overallMean,
    outcomes: suppressed ? [] : outcomes,
    dimensions: suppressed ? [] : dimensions,
    themes: suppressed ? [] : themes,
    themeNarrative: suppressed
      ? "样本不足，已隐藏开放题主题。"
      : themes.length
        ? themes.map((item) => `${item.label}（${item.count}）`).join("；")
        : "暂无开放题主题。",
    ruleVersion: "standalone-survey-v1",
  };
}

export async function readUploadedReportSurvey(
  file: ReportUploadFile | null,
  mapping: z.output<typeof reportSurveyMappingSchema>,
  outcomes: readonly { code: string }[],
) {
  const data = await readFile(file, "问卷汇总文件");
  return parseStandaloneSurvey(workbook(data), mapping, outcomes);
}

export async function prepareStandaloneQualityReport(
  teacherId: string,
  rawInput: unknown,
  gradeFile: ReportUploadFile | null,
  surveyFile: ReportUploadFile | null,
  // 仅本地调试脚本使用：指向课程时可以直接复用该课程上传的模板；
  // 正式的独立报告流程不传，快照里的课程归属保持为空。
  templateCourseId: string | null = null,
) {
  const parsed = standaloneInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = issue?.path[0];
    const message =
      issue?.code === "custom" || field === "courseName" && issue?.code !== "invalid_type"
        ? issue.message
        : field === "grade"
          ? "请检查成绩分项名称、对应列和权重。"
          : field === "outcomes"
            ? "请检查课程目标、达成阈值和分配比例。"
            : field === "survey" || field === "manualSurvey"
              ? "请检查学生评价配置和问卷数据。"
              : "请检查报告设置中的必填信息和字段长度。";
    throw new QualityReportOperationError(message, 400, "INVALID_REPORT_INPUT");
  }
  const input = parsed.data;
  if (Boolean(input.survey) !== Boolean(surveyFile)) {
    throw new QualityReportOperationError(
      "请同时提供问卷汇总文件和字段映射。",
      400,
    );
  }
  const [grade, survey] = await Promise.all([
    readFile(gradeFile, "成绩文件"),
    surveyFile ? readFile(surveyFile, "问卷汇总文件") : null,
  ]);
  const gradeSheet = workbook(grade);
  const gradeHeader = cells(gradeSheet.rows[0]!);
  const gradeRows = rows(gradeSheet);
  if (!gradeRows.length || gradeRows.length > QUALITY_REPORT_MAX_ROWS)
    throw new QualityReportOperationError(
      "成绩文件须包含 1–2000 行学生数据。",
      400,
    );
  const idIndex = field(gradeHeader, input.grade.studentNoColumn, false),
    nameIndex = field(gradeHeader, input.grade.nameColumn, false),
    statusIndex = field(gradeHeader, input.grade.statusColumn, false);
  const componentIndexes = input.grade.components.map((item) =>
    field(gradeHeader, item.column),
  );
  if (new Set(componentIndexes).size !== componentIndexes.length)
    throw new QualityReportOperationError("多个成绩项目不能映射同一列。", 400);
  const totalColumn = gradeHeader.findIndex((header) =>
    /^(?:总评成绩|总评|课程总成绩|总成绩)(?:\(.*\))?$/u.test(
      header.normalize("NFKC").replace(/\s+/gu, ""),
    ),
  );
  const overrides = new Map(
    input.grade.rowOverrides?.map((override) => [override.rowNumber, override]),
  );
  const seen = new Set<string>();
  const students = gradeRows.map((row) => {
    const values = cells(row),
      studentNo =
        idIndex >= 0
          ? values[idIndex] || `ROW-${row.rowNumber}`
          : `ROW-${row.rowNumber}`;
    if (seen.has(studentNo))
      throw new QualityReportOperationError(
        `第 ${row.rowNumber} 行学生标识重复。`,
        400,
      );
    seen.add(studentNo);
    const rawStatus =
      statusIndex >= 0 ? values[statusIndex]?.toUpperCase() : "";
    const status = (
      {
        "": GradeValueStatus.SCORED,
        正常: GradeValueStatus.SCORED,
        SCORED: GradeValueStatus.SCORED,
        缺考: GradeValueStatus.ABSENT,
        ABSENT: GradeValueStatus.ABSENT,
        缓考: GradeValueStatus.DEFERRED,
        DEFERRED: GradeValueStatus.DEFERRED,
        作弊: GradeValueStatus.CHEATING,
        CHEATING: GradeValueStatus.CHEATING,
        免修: GradeValueStatus.EXEMPT,
        EXEMPT: GradeValueStatus.EXEMPT,
        未录入: GradeValueStatus.NOT_ENTERED,
        NOT_ENTERED: GradeValueStatus.NOT_ENTERED,
      } as Record<string, GradeValueStatus>
    )[rawStatus ?? ""];
    if (!status)
      throw new QualityReportOperationError(
        `第 ${row.rowNumber} 行特殊状态无效。`,
        400,
      );
    const override = overrides.get(row.rowNumber);
    const effectiveStatus = override?.status ?? status;
    const componentScores = Object.fromEntries(
      input.grade.components.map((item, index) => {
        const hasOverride =
          override?.componentScores &&
          Object.prototype.hasOwnProperty.call(
            override.componentScores,
            item.code,
          );
        return [
          item.code,
          hasOverride
            ? (override!.componentScores![item.code] ?? null)
            : score(
                values[componentIndexes[index]!] ?? "",
                row.rowNumber,
                item.name,
              ),
        ];
      }),
    );
    const complete = Object.values(componentScores).every(
      (value) => value !== null,
    );
    const weighted = effectiveStatus === GradeValueStatus.SCORED && complete
      ? weightedTotal(input.grade.components, componentScores) : null;
    const totalScore = weighted;
    return {
      studentId: null,
      studentNo,
      displayName:
        nameIndex >= 0
          ? values[nameIndex] || `第 ${row.rowNumber} 行`
          : `第 ${row.rowNumber} 行`,
      status:
        effectiveStatus === GradeValueStatus.SCORED && !complete
          ? GradeValueStatus.NOT_ENTERED
          : effectiveStatus,
      componentScores,
      totalScore,
    };
  });
  const reportSurvey = input.manualSurvey
    ? manualSurveySnapshot(input.manualSurvey, input.outcomes)
    : survey && input.survey
        ? parseStandaloneSurvey(workbook(survey), input.survey, input.outcomes)
        : null;
  const components = input.grade.components.map(
    ({ code: itemCode, name, weight }) => ({ code: itemCode, name, weight }),
  );
  const outcomeSource = input.outcomes.map((item) => ({
    code: item.code,
    title: item.title,
    description: item.description,
    threshold: item.threshold,
    attainmentIndex: null,
    participantCount: 0,
    componentAllocations: item.allocations.map((allocation) => ({
      componentCode: allocation.componentCode,
      allocationRate: allocation.rate,
    })),
    studentScores: [],
  }));
  // 不选模板就用系统默认的 2024 版（docx-writer 的默认排版），
  // 与课程内上传成绩的路径保持一致：模板只是可选增强，不是生成前提。
  const reportTemplate = await resolveReportTemplate(
    teacherId,
    templateCourseId,
    input,
  );
  const syllabusReference = input.syllabusReference
    ? await verifyStandaloneSyllabusReference(
        teacherId,
        input.syllabusReference,
      )
    : null;
  const source = qualityReportSourceSnapshotSchema.parse({
    course: {
      id: templateCourseId,
      name: input.courseName,
      courseNo: input.courseNo,
      term: input.term,
      teacherName: input.teacherName,
      courseNature: input.courseNature,
      credits: input.credits,
      majorClass: input.classroomName,
      college: input.college,
      major: input.major,
      teachingMethodDetails: input.teachingMethodDetails,
      scoringCriteria: input.scoringCriteria,
    },
    classroom: { id: null, name: input.classroomName },
    reportTemplate,
    sourceType: "UPLOAD",
    components,
    students,
    outcomes: calculateUploadedOutcomeAttainment(
      components,
      students,
      outcomeSource,
    ),
    attendance: { sessionCount: 0, presentRate: null },
    survey: reportSurvey,
    syllabus: {
      publishedStructureId: null,
      versionNumber: 1,
      courseName: input.courseName,
      courseCategory: null,
      courseNature: input.courseNature || null,
      credits: input.credits || null,
      teachingCollege: input.college || null,
      applicableMajors: input.major || null,
      objectiveCount: input.outcomes.length,
      assessmentCount: components.length,
      assessments: components,
      teachingContent: input.teachingContent
        .split(/\r?\n/u)
        .map((line) => line.trim())
        .filter(Boolean),
      assessmentDescriptions: input.scoringCriteria
        ? [input.scoringCriteria]
        : [],
    },
    sourceReference: {
      standalone: true,
      ownerId: teacherId,
      syllabusSource: syllabusReference
        ? { mode: "AI_REVIEWED", ...syllabusReference }
        : { mode: "MANUAL" },
      totalBasis: input.grade.totalBasis,
      gradeFileName: grade.name,
      gradeChecksumSha256: createHash("sha256")
        .update(grade.data)
        .digest("hex"),
      ...(survey && {
        surveyFileName: survey.name,
        surveyChecksumSha256: createHash("sha256")
          .update(survey.data)
          .digest("hex"),
      }),
    },
  });
  return {
    source,
    gradeRows: gradeRows.map((row) => ({
      rowNumber: row.rowNumber,
      originalTotal: cells(row)[totalColumn] ?? "",
    })),
    originalTotalColumn: gradeHeader[totalColumn] ?? null,
    upload: {
      data: grade.data,
      extension: grade.name.split(".").pop()!.toLowerCase() as
        "xls" | "xlsx" | "csv",
      fileName: grade.name,
      mimeType: grade.mimeType || "application/octet-stream",
      checksum: source.sourceReference.gradeChecksumSha256 as string,
    },
  };
}

export async function previewStandaloneQualityReport(
  teacherId: string,
  input: unknown,
  gradeFile: ReportUploadFile | null,
  surveyFile: ReportUploadFile | null,
) {
  const { source, gradeRows, originalTotalColumn } =
    await prepareStandaloneQualityReport(
      teacherId,
      input,
      gradeFile,
      surveyFile,
    );
  const statistics = calculateQualityReportStatistics(source);
  const studentNoCounts = new Map<string, number>();
  for (const st of source.students) {
    const key = st.studentNo.trim();
    if (key) studentNoCounts.set(key, (studentNoCounts.get(key) ?? 0) + 1);
  }
  const duplicateStudentNos = [...studentNoCounts.entries()]
    .filter(([, count]) => count > 1)
    .map(([no]) => no);
  const duplicateSet = new Set(duplicateStudentNos);
  const componentNameMap = new Map(
    source.components.map((c) => [c.code, c.name]),
  );
  const collator = new Intl.Collator("zh-CN", { numeric: true });
  const ledgerRows = source.students
    .map((st, index) => {
      const { rowNumber, originalTotal } = gradeRows[index]!;
      const originalValue = originalTotal ? Number(originalTotal) : NaN;
      const validOriginal =
        Number.isFinite(originalValue) &&
        originalValue >= 0 &&
        originalValue <= 100;
      const weighted = st.totalScore === null ? null : weightedTotal(source.components, st.componentScores);
      const totalDelta =
        validOriginal && weighted !== null
          ? weighted - originalValue
          : null;
      // Ignore differences due to rounding the recalculated total to cents.
      const totalMismatch =
        totalDelta !== null && Math.abs(totalDelta) > 0.005 + 1e-12;
      const missingComponents = source.components
        .filter((c) => st.componentScores[c.code] == null)
        .map((c) => componentNameMap.get(c.code) ?? c.code);
      const isDuplicate = duplicateSet.has(st.studentNo.trim());
      const isSpecial =
        st.status !== GradeValueStatus.SCORED &&
        st.status !== GradeValueStatus.NOT_ENTERED;
      let issueKind: "normal" | "fail" | "special" | "issue" = "normal";
      let issueLabel = "正常";
      let issueNote = "正常计入统计";
      if (isDuplicate) {
        issueKind = "issue";
        issueLabel = "学号重复";
        issueNote = `学号「${st.studentNo}」在表中出现多次，请核对是否重复录入`;
      } else if (st.status === GradeValueStatus.NOT_ENTERED) {
        issueKind = "issue";
        issueLabel = missingComponents.length ? "分项缺分" : "未录入";
        issueNote = missingComponents.length
          ? `「${missingComponents.join("、")}」为空且未标特殊状态，暂不计入均分`
          : "成绩未录入，暂不计入均分";
      } else if (isSpecial) {
        issueKind = "special";
        issueLabel = REPORT_GRADE_STATUS_LABELS[st.status] ?? st.status;
        issueNote = `特殊状态（${issueLabel}）· 不计入均分`;
      } else if (st.totalScore !== null && st.totalScore === 0) {
        issueKind = "issue";
        issueLabel = "总评 0 分";
        issueNote = "总评为 0 分但未标记缺考，请核实是否漏标特殊状态";
      } else if (st.totalScore !== null && st.totalScore < 60) {
        issueKind = "fail";
        issueLabel = "不及格";
        issueNote = "正常计入统计 · 总评低于 60 分";
      }
      return {
        rowNumber,
        originalTotal,
        totalDelta:
          totalDelta === null
            ? null
            : totalMismatch
              ? Number(totalDelta.toFixed(2))
              : 0,
        studentNo: st.studentNo,
        displayName: st.displayName,
        status: st.status,
        componentScores: st.componentScores,
        totalScore: st.totalScore,
        issueKind,
        issueLabel,
        issueNote,
      };
    })
    .sort((a, b) => collator.compare(a.studentNo, b.studentNo));
  const ledger = {
    totalCount: ledgerRows.length,
    scoredCount: statistics.participantCount,
    specialCount: ledgerRows.filter((r) => r.issueKind === "special").length,
    issueCount: ledgerRows.filter((r) => r.issueKind === "issue").length,
    failCount: ledgerRows.filter(
      (r) => r.totalScore !== null && r.totalScore < 60,
    ).length,
    originalTotalColumn,
    duplicateStudentNos,
    components: source.components.map((c) => ({
      code: c.code,
      name: c.name,
      weight: c.weight,
    })),
    rows: ledgerRows,
  };
  return {
    courseName: source.course.name,
    templateName: source.reportTemplate?.name ?? DEFAULT_REPORT_TEMPLATE_NAME,
    participantCount: statistics.participantCount,
    excludedCount: statistics.excludedCount,
    mean: statistics.mean,
    distribution: statistics.distribution,
    components: statistics.componentMeans,
    outcomes: statistics.outcomes.map((item) => ({
      code: item.code,
      title: item.title,
      attainmentIndex: item.attainmentIndex,
      surveyNormalized: item.surveyNormalized,
      threshold: item.threshold,
      participantCount: item.participantCount,
    })),
    survey: source.survey
      ? {
          responseCount: source.survey.responseCount,
          eligibleCount: source.survey.eligibleCount,
          responseRate: source.survey.responseRate,
          isSuppressed: source.survey.isSuppressed,
          overallMean: source.survey.overallMean,
          outcomeCount: source.survey.outcomes.length,
          dimensionCount: source.survey.dimensions.length,
        }
      : null,
    ledger,
  };
}

export async function queueStandaloneQualityReport(
  teacherId: string,
  input: unknown,
  gradeFile: ReportUploadFile | null,
  surveyFile: ReportUploadFile | null,
  context: AuditRequestContext,
  regenerate = false,
) {
  const { source, upload } = await prepareStandaloneQualityReport(
    teacherId,
    input,
    gradeFile,
    surveyFile,
  );
  const history = standaloneInputSchema.parse(input).historySelection;
  const frozen = await freezeHistory(teacherId, source, history, true);
  return queueReport(teacherId, null, frozen, context, upload, 0, regenerate);
}

export async function listStandaloneQualityReports(teacherId: string) {
  const reports = await prisma.courseQualityReport.findMany({
    where: {
      courseId: null,
      requestedById: teacherId,
      standaloneKey: { not: null },
    },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      versionNumber: true,
      sourceType: true,
      status: true,
      reviewStatus: true,
      aiStatus: true,
      statisticsSnapshotJson: true,
      narrativeSnapshotJson: true,
      reviewedNarrativeJson: true,
      reviewedAt: true,
      reviewComment: true,
      createdAt: true,
      backgroundJob: { select: { progress: true, errorCode: true } },
      sourceSnapshotJson: true,
    },
  });
  return reports.map(({ sourceSnapshotJson, statisticsSnapshotJson, ...report }) => {
    const source =
      qualityReportSourceSnapshotSchema.safeParse(sourceSnapshotJson);
    return {
      ...report,
      reviewStats: reviewStats(statisticsSnapshotJson),
      historyTerm: source.success ? source.data.course.term : "",
      classroom: null,
      courseName: source.success ? source.data.course.name : "独立报告",
      templateName: source.success
        ? (source.data.reportTemplate?.name ?? DEFAULT_REPORT_TEMPLATE_NAME)
        : "",
    };
  });
}
