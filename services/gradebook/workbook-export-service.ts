import "server-only";

import {
  AuditAction,
  AuditTargetType,
  QualityReportSourceType,
} from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { writeGovernanceAuditLog } from "@/services/audit/repository";
import type { AuditRequestContext } from "@/services/audit/types";
import { getTeacherQualityReportPlatformSource } from "@/services/quality-reports/service";
import { buildGradeWorkbook } from "@/services/quality-reports/xlsx-writer";

export async function exportTeacherGradeWorkbook(
  teacherId: string,
  gradebookId: string,
  context: AuditRequestContext,
  format: "workbook" | "basic" = "workbook",
) {
  const gradebook = await prisma.courseGradebook.findFirst({
    where: { id: gradebookId, course: { teacherId }, classroom: { teacherId } },
    select: { courseId: true, currentPublicationId: true },
  });
  if (!gradebook) throw new ResourceNotFoundError("形成性评价数据不存在。");
  const isDraft = !gradebook.currentPublicationId;
  // 已发布形成性评价数据读取正式发布快照；草稿形成性评价数据直接读取当前核对成绩与实时目标达成度。
  const source = await getTeacherQualityReportPlatformSource(
    teacherId,
    gradebook.courseId,
    {
      sourceType: QualityReportSourceType.PLATFORM,
      gradebookId,
      ...(isDraft
        ? { useDraftSnapshot: true }
        : { expectedPublicationId: gradebook.currentPublicationId! }),
    },
    true,
  );
  const data = buildGradeWorkbook(source, format === "basic" ? "basic" : "attainment");
  await prisma.$transaction(async (transaction) => {
    await writeGovernanceAuditLog(transaction, {
      actorId: teacherId,
      action: AuditAction.GRADE_EXPORT_DOWNLOADED,
      targetType: AuditTargetType.GRADEBOOK,
      targetId: gradebookId,
      summary: isDraft
        ? "导出草稿核对版课程成绩工作簿"
        : "导出完整课程成绩工作簿",
      beforeData: null,
      afterData: {
        publicationId:
          typeof source.sourceReference.gradebookPublicationId === "string"
            ? source.sourceReference.gradebookPublicationId
            : null,
        publicationVersion:
          typeof source.sourceReference.publicationVersion === "number" ||
          typeof source.sourceReference.publicationVersion === "string"
            ? source.sourceReference.publicationVersion
            : "草稿核对版",
        isDraftSnapshot: isDraft,
        includeAttainment: format === "workbook",
        rowCount: source.students.length,
        componentCount: source.components.length,
        format: "gradebook-workbook-v3",
        outcomeAttainmentRunId:
          typeof source.sourceReference.outcomeAttainmentRunId === "string"
            ? source.sourceReference.outcomeAttainmentRunId
            : null,
      },
      context,
    });
  });
  const versionSuffix = isDraft
    ? "草稿核对版"
    : `v${source.sourceReference.publicationVersion}`;
  return {
    data,
    fileName: `${source.course.courseNo}-${source.classroom.name}-${format === "basic" ? "成绩单（不含课程目标达成度）" : "完整成绩单"}-${versionSuffix}.xlsx`,
    rowCount: source.students.length,
  };
}
