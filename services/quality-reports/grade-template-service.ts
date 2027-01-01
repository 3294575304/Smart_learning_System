import "server-only";
import { createHash } from "node:crypto";
import { AuditAction, AuditTargetType } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { aiAttemptErrorCode, getPilotAIProvider } from "@/services/ai/gateway";
import { writeGovernanceAuditLog } from "@/services/audit/repository";
import type { AuditRequestContext } from "@/services/audit/types";
import { getTeacherQualityReportPlatformSource } from "./service";
import { prepareStandaloneQualityReport } from "./standalone";
import { QualityReportOperationError } from "./errors";
import {
  describeColumns,
  locateHeader,
  mappingSchema,
  previewGrades,
  readGradeTemplate,
  suggestionSchema,
  fillTemplate,
} from "./grade-template";
import { QUALITY_REPORT_RULE_VERSION } from "./constants";

const settings = z.object({
  action: z.enum(["identify", "preview", "download"]),
  sheet: z.number().int().nonnegative().optional(),
  header: z.number().int().min(1).max(10000).optional(),
  mapping: mappingSchema.optional(),
  fingerprint: z.string().length(64).optional(),
  gradebookId: z.string().min(1).max(128).optional(),
  courseId: z.string().min(1).max(128).optional(),
});
function jsonField(form: FormData, key: string): unknown {
  try {
    return JSON.parse(String(form.get(key)));
  } catch {
    throw new QualityReportOperationError("请重新选择模板和成绩来源。");
  }
}
async function suggest(
  teacherId: string,
  description: ReturnType<typeof describeColumns>,
) {
  const fallback = {
    mapping: description.mapping,
    method: "规则识别",
    confidence: null,
    model: null,
  };
  try {
    const { provider } = await getPilotAIProvider({
      capability: "quality_report",
      actorId: teacherId,
    });
    if (!provider?.identifyGradeColumns) return fallback;
    const result = suggestionSchema.parse(
      await provider.identifyGradeColumns(
        JSON.stringify(description.features),
        { signal: AbortSignal.timeout(12000) },
      ),
    );
    const parsed = mappingSchema.safeParse({
      studentNo: result.studentNo ?? fallback.mapping.studentNo,
      name: result.name ?? fallback.mapping.name,
      score: result.score ?? fallback.mapping.score,
    });
    if (
      !parsed.success ||
      result.confidence < 0.6 ||
      Object.values(parsed.data).some((i) => !description.columns[i])
    )
      return fallback;
    return {
      method: "AI 辅助识别",
      mapping: parsed.data,
      confidence: result.confidence,
      model: provider.model,
    };
  } catch (error) {
    console.warn("grade_template_identification", aiAttemptErrorCode(error));
    return fallback;
  }
}

export async function processGradeTemplate(
  teacherId: string,
  form: FormData,
  context: AuditRequestContext,
) {
  const opts = settings.parse(jsonField(form, "settings"));
  const template = form.get("template");
  if (!(template instanceof File))
    throw new QualityReportOperationError("请选择成绩模板。");
  const { sheets, buffer } = await readGradeTemplate(template);
  const sheetIndex = opts.sheet ?? locateHeader(sheets).sheet;
  const sheet = sheets[sheetIndex];
  if (!sheet) throw new QualityReportOperationError("请重新选择工作表。");
  const header = opts.header ?? locateHeader([sheet]).header;
  const description = describeColumns(sheet, header);
  const checksum = createHash("sha256").update(buffer).digest("hex");
  const audit = async (
    summary: string,
    details: Record<string, string | number | null>,
  ) =>
    writeGovernanceAuditLog(prisma, {
      actorId: teacherId,
      action:
        opts.action === "download"
          ? AuditAction.GRADE_EXPORT_DOWNLOADED
          : AuditAction.GRADE_IMPORT_PREVIEWED,
      targetType:
        opts.gradebookId && opts.action !== "identify"
          ? AuditTargetType.GRADEBOOK
          : AuditTargetType.QUALITY_REPORT,
      targetId:
        opts.action === "identify"
          ? "template:" + checksum
          : (opts.gradebookId ?? "standalone:" + checksum),
      summary,
      beforeData: null,
      afterData: {
        ...details,
        checksum,
        sheet: sheetIndex,
        header,
        ruleVersion: QUALITY_REPORT_RULE_VERSION,
      },
      context,
    });
  if (opts.action === "identify") {
    const suggestion = await suggest(teacherId, description);
    await audit("识别成绩模板列", {
      ...suggestion.mapping,
      method: suggestion.method,
      confidence: suggestion.confidence,
      model: suggestion.model,
      promptVersion: "grade_columns_v1",
    });
    return {
      data: {
        ...suggestion,
        sheet: sheetIndex,
        header,
        sheets: sheets.map((s) => s.name),
        columns: description.columns,
      },
    };
  }
  const mapping = mappingSchema.parse(opts.mapping);
  if (Object.values(mapping).some((i) => !description.columns[i]))
    throw new QualityReportOperationError("请核对模板列。");
  const grade = form.get("grade"),
    survey = form.get("survey");
  const source = opts.gradebookId
    ? await getTeacherQualityReportPlatformSource(
        teacherId,
        z.string().min(1).parse(opts.courseId),
        { sourceType: "PLATFORM", gradebookId: opts.gradebookId },
      )
    : (
        await prepareStandaloneQualityReport(
          teacherId,
          jsonField(form, "input"),
          grade instanceof File ? grade : null,
          survey instanceof File ? survey : null,
        )
      ).source;
  const rows = previewGrades(sheet, header, mapping, source.students);
  const filled = rows.filter((r) => r.score !== null).length;
  const fingerprint = createHash("sha256")
    .update(
      JSON.stringify({
        teacherId,
        checksum,
        sheetIndex,
        header,
        mapping,
        rows,
        source:
          source.sourceReference.gradebookPublicationId ?? opts.gradebookId,
      }),
    )
    .digest("hex");
  if (opts.action === "preview") {
    await audit("预览成绩模板回填", {
      ...mapping,
      filled,
      skipped: rows.length - filled,
    });
    return { data: { rows, filled, fingerprint } };
  }
  if (!filled || opts.fingerprint !== fingerprint)
    throw new QualityReportOperationError(
      "成绩或模板已变化，请返回上一步重新预览。",
      409,
    );
  const file = fillTemplate(buffer, sheet, header, mapping, rows);
  await audit("导出已填总评成绩模板", {
    ...mapping,
    filled,
    skipped: rows.length - filled,
  });
  return { file, extension: buffer[0] === 0x50 ? "xlsx" : "xls" };
}
