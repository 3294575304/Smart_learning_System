import { previousValues } from "./history";
import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

import type { z } from "zod";
import { GradeValueStatus, QualityReportSourceType } from "@prisma/client";

import type { QualityReportStatistics } from "@/services/quality-reports/calculation";
import { QUALITY_REPORT_TEMPLATE_CHECKSUM } from "@/services/quality-reports/constants";
import { normalizeQualityReportNarrative } from "@/services/quality-reports/presentation";
import { runTemplateTool } from "./template-runtime";
import {
  qualityReportNarrativeSchema,
  type QualityReportSourceSnapshot,
} from "@/services/quality-reports/schemas";

const execFileAsync = promisify(execFile);

export interface QualityReportNarrative extends z.infer<
  typeof qualityReportNarrativeSchema
> {
  gradeComposition: string;
}

function pythonCandidates(): string[] {
  return [
    process.env.QUALITY_REPORT_PYTHON?.trim() ?? "",
    path.join(
      process.env.USERPROFILE ?? "",
      ".cache",
      "codex-runtimes",
      "codex-primary-runtime",
      "dependencies",
      "python",
      "python.exe",
    ),
    "python",
  ].filter(Boolean);
}

/** 课程目标编号：OBJ-2 → 2，取不到数字时按顺序编号。 */
function displayNumber(code: string, index: number) {
  const digits = String(code ?? "").replace(/\D/gu, "");
  return digits ? String(Number(digits)) : String(index + 1);
}

/** 图表的轴标签保留小数：OBJ-1.1 → 1.1（displayNumber 会压成 11）。 */
function objectiveCodeText(code: string, index: number) {
  const match = /(\d+(?:\.\d+)?)/u.exec(String(code ?? ""));
  return match ? match[1] : String(index + 1);
}

/** 与默认生成器一致：标题够短就用作「1.知识：…」的条目名。 */
function objectiveLabelText(title: string | null | undefined) {
  const compact = String(title ?? "")
    .replace(/课程目标\s*/gu, "")
    .replace(/^[\s：:、.]+/u, "")
    .trim();
  return compact && compact.length <= 8 ? compact : "课程目标";
}

/** 年级没有独立字段：优先取「专业年级班级」里的年份，其次取学期年份。 */
function firstYear(...values: Array<string | null | undefined>) {
  for (const value of values) {
    const match = /20\d{2}/u.exec(String(value ?? ""));
    if (match) return match[0];
  }
  return "";
}

export async function buildQualityReportDocx(
  source: QualityReportSourceSnapshot,
  statistics: QualityReportStatistics,
  narrative: QualityReportNarrative,
  options: { reviewed: boolean } = { reviewed: false },
): Promise<Buffer> {
  // Match the frozen averages used by the improvement narrative, including zeroes.
  const history = source.history;
  const comparison = history && {
    previousTerm: history.term,
    currentTerm: source.course.term,
    rows: previousValues(source).flatMap(({ code, average }) => {
      const prior = history.values.find((item) => item.code === code);
      if (!prior) return [];
      const index = source.outcomes.findIndex((item) => item.code === code);
      return [
        {
          label: source.reportTemplate
            ? objectiveCodeText(code, index)
            : String(index + 1),
          previousSurvey: prior.survey,
          currentSurvey:
            source.survey && !source.survey.isSuppressed
              ? statistics.outcomes.find((item) => item.code === code)
                  ?.surveyNormalized
              : null,
          previous: prior.average,
          current: average,
        },
      ];
    }),
  };
  if (source.reportTemplate) {
    const { readFrozenReportTemplate } = await import("./template-service");
    const template = await readFrozenReportTemplate(
      source.course.id,
      source.reportTemplate,
      typeof source.sourceReference.ownerId === "string"
        ? source.sourceReference.ownerId
        : undefined,
    );
    const percent = (value: number | null) =>
      value === null ? "暂无数据" : `${(value * 100).toFixed(2)}%`;
    const normalized = normalizeQualityReportNarrative(
      narrative,
      source.outcomes,
      options,
    );
    const calculatedCodes = new Set(
      statistics.outcomes
        .filter(
          (outcome) =>
            outcome.attainmentIndex !== null ||
            outcome.computedAttainmentIndex !== null,
        )
        .map((outcome) => outcome.code),
    );
    const ownerId =
      typeof source.sourceReference.ownerId === "string"
        ? source.sourceReference.ownerId
        : "system";
    // 上传的模板往往是上一届的成品报告：先看它每个图位画的是柱状、饼图还是散点，
    // 再用本次数据按同样的形式重画。识图失败只会退回关键词规则，不影响出报告。
    const figureTypes =
      process.env.QUALITY_REPORT_FIGURE_AI === "false"
        ? {}
        : await (async () => {
            const { probeReportTemplateFigures } =
              await import("./template-runtime");
            const { inferReportFigureTypes } = await import("./figure-ai");
            const probes = await probeReportTemplateFigures(template);
            if (probes.length === 0) return {};
            const result = await inferReportFigureTypes(probes, {
              teacherId: ownerId,
            });
            return result.types;
          })();
    const fields = {
      ...source.course,
      courseName: source.course.name,
      classroomName: source.classroom.name,
      gradeYear: firstYear(source.course.majorClass, source.course.term),
      participantCount: statistics.participantCount,
      excludedCount: statistics.excludedCount,
      mean: statistics.mean?.toFixed(2) ?? "暂无数据",
      passRate: percent(statistics.passRate),
      excellentRate: percent(statistics.excellentRate),
      ...normalized,
      outcomeAnalysis: calculatedCodes.size ? normalized.outcomeAnalysis : "",
      gradeComposition: narrative.gradeComposition,
      gradeDistribution: statistics.distribution
        .map(
          (item) => `${item.label}：${item.count} 人（${percent(item.ratio)}）`,
        )
        .join("\n"),
      outcomeSummary: statistics.outcomes
        .filter((item) => calculatedCodes.has(item.code))
        .map(
          (item) =>
            `${item.code} ${item.title}：${(item.attainmentIndex ?? item.computedAttainmentIndex)?.toFixed(4)}`,
        )
        .join("\n"),
      outcomeDetails: normalized.outcomeDetails
        .filter((item) => calculatedCodes.has(item.code))
        .map((item) => `${item.code}：${item.analysis}`)
        .join("\n"),
      objectiveLabels: statistics.outcomes.map(
        (outcome, index) =>
          `${index + 1}.${objectiveLabelText(outcome.title)}：${outcome.description || outcome.title || ""}`,
      ),
      attendanceSummary: `签到 ${statistics.attendance.sessionCount} 次；出勤率 ${percent(statistics.attendance.presentRate)}`,
      surveySummary: !source.survey
        ? source.sourceType === QualityReportSourceType.UPLOAD
          ? "本次未纳入问卷数据"
          : "本班暂无已关闭问卷，本次未纳入问卷数据"
        : source.survey.isSuppressed
          ? "样本不足，问卷细分结果受保护"
          : source.survey.responseRate === null
            ? source.survey.outcomes
                .map((item) => item.code + " 问卷达成度 " + item.attainment)
                .join("；")
            : `参与 ${source.survey.responseCount} 人；响应率 ${percent(source.survey.responseRate)}；${source.survey.themeNarrative}`,
    };
    // 结构化表格与逐目标分析单独传：模板版式差异（竖排/横排、单行/成对行）
    // 由 custom-template.py 按表头与合并结构自行判断。
    const included = source.students.filter(
      (student) =>
        student.status === GradeValueStatus.SCORED &&
        student.totalScore !== null,
    );
    const average = (values: number[]) =>
      values.length
        ? Number(
            (
              values.reduce((sum, value) => sum + value, 0) / values.length
            ).toFixed(2),
          )
        : null;
    const attainmentRows = statistics.outcomes.map((outcome, index) => {
      const allocations: Record<string, string> = {};
      const componentMeans: Record<string, string> = {};
      const componentMaximums: Record<string, string> = {};
      for (const allocation of outcome.componentAllocations ?? []) {
        allocations[allocation.componentCode] =
          `${(allocation.allocationRate * 100).toFixed(1)}%`;
        const values = included
          .map((student) => student.componentScores[allocation.componentCode])
          .filter((value): value is number => typeof value === "number");
        const value = average(values);
        componentMeans[allocation.componentCode] =
          value === null ? "—" : value.toFixed(2);
        componentMaximums[allocation.componentCode] = "100";
      }
      const attainment =
        outcome.computedAttainmentIndex ?? outcome.attainmentIndex;
      return {
        objective: displayNumber(outcome.code, index),
        allocations,
        componentMeans,
        componentMaximums,
        average:
          outcome.weightedAverage === null
            ? ""
            : outcome.weightedAverage.toFixed(2),
        total:
          outcome.weightedMaximum === null
            ? ""
            : outcome.weightedMaximum.toFixed(2),
        attainment: attainment === null ? "" : attainment.toFixed(2),
      };
    });
    return runTemplateTool(template, {
      comparison,
      fields,
      mappings: source.reportTemplate.mappings,
      tables: {
        gradeDistribution: {
          labels: statistics.distribution.map((item) => item.label),
          counts: statistics.distribution.map((item) => item.count),
          ratios: statistics.distribution.map((item) => percent(item.ratio)),
        },
        outcomeSummary: {
          columns: statistics.componentMeans.map((item) => ({
            code: item.code,
            name: item.name,
            weight: item.weight,
          })),
          rows: attainmentRows,
        },
      },
      outcomeAnalysis: normalized.outcomeDetails.map((item, index) => ({
        code: displayNumber(item.code, index),
        analysis: calculatedCodes.has(item.code) ? item.analysis : "",
      })),
      // 模板里的图是上一届的旧图，必须按本次数据重画；这里只给数据，
      // 图位识别与尺寸沿用模板由 custom-template.py 处理。
      charts: {
        distribution: statistics.distribution.map((item) => ({
          label: item.label,
          count: item.count,
          ratio: percent(item.ratio),
        })),
        outcomes: statistics.outcomes.map((outcome, index) => ({
          code: outcome.code,
          label: objectiveCodeText(outcome.code, index),
          match: objectiveCodeText(outcome.code, index),
          attainment:
            outcome.computedAttainmentIndex ?? outcome.attainmentIndex,
          survey: outcome.surveyNormalized,
          scores: outcome.studentScores ?? [],
          threshold: outcome.threshold,
        })),
        figures: Object.entries(figureTypes).map(([index, type]) => ({
          index: Number(index),
          type,
        })),
      },
    });
  }
  const tempRoot = path.resolve(process.cwd(), ".data", "tmp");
  await fs.mkdir(tempRoot, { recursive: true });
  // Keep the path rooted for Next.js file tracing, even when the suffix is dynamic.
  const temp = path.join(tempRoot, `quality-report-${randomUUID()}`);
  await fs.mkdir(temp, { mode: 0o700 });
  const payloadPath = path.join(temp, "payload.json");
  const outputPath = path.join(temp, "report.docx");
  const templatePath = path.join(
    process.cwd(),
    "assets",
    "report-templates",
    "quality-report-2024.docx",
  );
  const scriptPath = path.join(
    process.cwd(),
    "services",
    "quality-reports",
    "docx-generator.py",
  );
  try {
    const template = await fs.readFile(templatePath);
    const checksum = createHash("sha256").update(template).digest("hex");
    if (checksum !== QUALITY_REPORT_TEMPLATE_CHECKSUM)
      throw new Error("QUALITY_REPORT_TEMPLATE_CHECKSUM_MISMATCH");
    await fs.writeFile(
      payloadPath,
      JSON.stringify({
        source,
        comparison,
        statistics,
        narrative: normalizeQualityReportNarrative(
          narrative,
          source.outcomes,
          options,
        ),
        reviewed: options.reviewed,
      }),
      "utf8",
    );
    let firstExecutionError: unknown = null;
    for (const python of pythonCandidates()) {
      try {
        await execFileAsync(
          python,
          [scriptPath, payloadPath, templatePath, outputPath],
          { timeout: 60_000, windowsHide: true },
        );
        return await fs.readFile(outputPath);
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code === "ENOENT") continue;
        // 保留 Python 的 stderr：字体缺失、缺 python-docx/Pillow 都在这里体现，
        // 否则只会得到一个无法定位的 “报告生成失败”。
        const stderr = String(
          (error as { stderr?: string | Buffer }).stderr ?? "",
        )
          .trim()
          .split(/\r?\n/)
          .filter(Boolean)
          .slice(-3)
          .join(" | ");
        firstExecutionError ??=
          stderr.length > 0
            ? new Error(`QUALITY_REPORT_DOCX_FAILED: ${stderr.slice(-500)}`)
            : error;
      }
    }
    throw firstExecutionError ?? new Error("QUALITY_REPORT_PYTHON_UNAVAILABLE");
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
}
