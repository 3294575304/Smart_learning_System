import "server-only";

import { AuditAction, AuditTargetType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { writeGovernanceAuditLog } from "@/services/audit/repository";
import type { AuditRequestContext } from "@/services/audit/types";
import { studentRosterMimeTypes } from "@/services/course-files/config";
import { QUALITY_REPORT_RULE_VERSION } from "./constants";
import { QualityReportOperationError } from "./errors";
import {
  buildFormativeWorkbook,
  type FormativeExport,
} from "./formative-workbook";
import type { ReportUploadFile } from "./service";
import { prepareStandaloneQualityReport } from "./standalone";

function checkSpreadsheetType(file: ReportUploadFile) {
  const extension = file.name.split(".").pop()?.toLowerCase();
  const mime = file.type.split(";")[0]?.trim().toLowerCase();
  if (extension !== "csv" && extension !== "xls" && extension !== "xlsx")
    throw new QualityReportOperationError("数据文件仅支持 XLS、XLSX 或 CSV。");
  // Windows 可能将 CSV 标为 Excel，未知类型仍需通过试算流程的文件解析校验。
  if (
    mime &&
    mime !== "application/octet-stream" &&
    !studentRosterMimeTypes[extension].has(mime) &&
    !(extension === "csv" && studentRosterMimeTypes.xls.has(mime))
  )
    throw new QualityReportOperationError("数据文件类型与扩展名不匹配。");
}

export async function exportStandaloneGrades(
  teacherId: string,
  input: unknown,
  grade: ReportUploadFile,
  survey: ReportUploadFile | null,
  format: FormativeExport,
  context: AuditRequestContext,
) {
  checkSpreadsheetType(grade);
  if (survey) checkSpreadsheetType(survey);
  const { source, upload } = await prepareStandaloneQualityReport(
    teacherId,
    input,
    grade,
    survey,
  );
  const data = buildFormativeWorkbook(source, format);
  const label = format === "attainment" ? "课程目标达成度表" : "总评成绩表";
  const prefix = [source.course.name, source.classroom.name]
    .map((part) =>
      Array.from(part.replace(/[\\/:*?"<>|\p{Cc}]/gu, "_"))
        .slice(0, 36)
        .join(""),
    )
    .join("-");

  // 试算阶段没有报告记录，以本次上传的摘要关联审计，不留存原表或学生信息。
  await writeGovernanceAuditLog(prisma, {
    actorId: teacherId,
    action: AuditAction.GRADE_EXPORT_DOWNLOADED,
    targetType: AuditTargetType.QUALITY_REPORT,
    targetId: `standalone:${upload.checksum}`,
    summary: `独立报告试算导出${label}`,
    beforeData: null,
    afterData: {
      format,
      rowCount: source.students.length,
      componentCount: source.components.length,
      ruleVersion: QUALITY_REPORT_RULE_VERSION,
    },
    context,
  });
  return { data, fileName: `${prefix}-${label}.xlsx` };
}
