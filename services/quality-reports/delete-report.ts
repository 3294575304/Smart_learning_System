import "server-only";
import {
  AuditAction,
  AuditTargetType,
  QualityReportStatus,
} from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { writeGovernanceAuditLog } from "@/services/audit/repository";
import type { AuditRequestContext } from "@/services/audit/types";
import { getStorageService } from "@/services/storage";
import { QualityReportOperationError } from "./errors";

export async function deleteTeacherQualityReport(
  teacherId: string,
  courseId: string | null,
  reportId: string,
  context: AuditRequestContext,
) {
  const keys = await prisma.$transaction(async (tx) => {
    const scope = courseId
      ? { id: reportId, courseId, course: { teacherId } }
      : {
          id: reportId,
          courseId: null,
          requestedById: teacherId,
          standaloneKey: { not: null },
        };
    const report = await tx.courseQualityReport.findFirst({ where: scope });
    if (!report)
      throw new QualityReportOperationError("报告不存在或无权访问。", 404);
    if (
      report.status !== QualityReportStatus.SUCCEEDED &&
      report.status !== QualityReportStatus.FAILED
    )
      throw new QualityReportOperationError(
        "报告正在生成，请等待任务结束后删除。",
        409,
      );
    const removed = await tx.courseQualityReport.deleteMany({
      where: {
        ...scope,
        status: {
          in: [QualityReportStatus.SUCCEEDED, QualityReportStatus.FAILED],
        },
        updatedAt: report.updatedAt,
      },
    });
    if (removed.count !== 1)
      throw new QualityReportOperationError(
        "报告状态已变化，请刷新后重试。",
        409,
      );
    await writeGovernanceAuditLog(tx, {
      actorId: teacherId,
      action: AuditAction.QUALITY_REPORT_DELETED,
      targetType: AuditTargetType.QUALITY_REPORT,
      targetId: reportId,
      summary: `删除教学质量报告 v${report.versionNumber}`,
      beforeData: {
        versionNumber: report.versionNumber,
        status: report.status,
        reviewStatus: report.reviewStatus,
        courseId,
      },
      afterData: null,
      context,
    });
    return [
      report.docxStorageKey,
      report.approvedDocxStorageKey,
      report.workbookStorageKey,
    ].filter((key): key is string => Boolean(key));
  });
  const storage = getStorageService();
  // 数据库删除后再清理文件，避免存储失败导致仍可见的报告丢失附件。
  await Promise.all(
    [...new Set(keys)].map(async (key) => {
      try {
        await storage.delete(key);
      } catch {
        console.warn("quality_report_artifact_cleanup_failed", { reportId });
      }
    }),
  );
  return { deleted: true };
}
