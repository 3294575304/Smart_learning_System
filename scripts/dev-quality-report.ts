/**
 * 本地快速生成一份质量报告，不启动 Next / 不排队 / 不走 worker。
 *
 * 走的是正式链路：解析成绩与问卷 → 计算统计 → 确定性叙述 → 生成 DOCX，
 * 只是省掉了建服务、prisma migrate、前端点击这些环节，通常 2 秒内出文件。
 *
 * 用法（在项目根目录）：
 *   npm run report:dev -- --grade "E:/edge/成绩.xlsx" --survey "E:/edge/问卷.xlsx" --out "E:/edge/out.docx"
 *
 * 常用参数：
 *   --components "平时成绩:0.3,期末成绩:0.7"   不填则自动识别总评列
 *   --outcomes   "1.1:知识,2.1:能力,3.1:素养" 不填则只用 1 个目标
 *   --template   latest                        复用最近一次上传的模板（需数据库里有记录）
 *   --template   <模板文件版本 ID>              指定某个模板
 *   --no-figure-ai                             关闭模板图位的 AI 识图，只按关键词判断
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

import { CourseFileKind } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import {
  buildDeterministicNarrative,
  calculateQualityReportStatistics,
} from "@/services/quality-reports/calculation";
import { buildQualityReportDocx } from "@/services/quality-reports/docx-writer";
import { prepareStandaloneQualityReport } from "@/services/quality-reports/standalone";
import { templateManifestSchema } from "@/services/quality-reports/template-schema";
import {
  getTemplateSelection,
  suggestTemplateMappings,
} from "@/services/quality-reports/template-matching";
import type { ReportUploadFile } from "@/services/quality-reports/service";
import {
  parseSpreadsheetWorkbook,
  parsedRowValues,
} from "@/services/student-imports/spreadsheet-parser";

const { values: options } = parseArgs({
  options: {
    grade: { type: "string" },
    survey: { type: "string" },
    out: { type: "string" },
    course: { type: "string", default: "Python程序设计1班" },
    class: { type: "string", default: "2024级软件工程1班" },
    term: { type: "string", default: "2026 秋" },
    "teacher-name": { type: "string", default: "任课教师" },
    components: { type: "string" },
    outcomes: { type: "string" },
    template: { type: "string" },
    teacher: { type: "string" },
    threshold: { type: "string", default: "0.6" },
    responses: { type: "string" },
    eligible: { type: "string" },
    "no-figure-ai": { type: "boolean", default: false },
  },
});

if (!options.grade || !options.survey || !options.out) {
  console.error(
    "用法：npm run report:dev -- --grade <成绩文件> --survey <问卷文件> --out <输出 docx>",
  );
  process.exit(1);
}
if (options["no-figure-ai"]) process.env.QUALITY_REPORT_FIGURE_AI = "false";

function extension(name: string) {
  const value = path.extname(name).toLowerCase().slice(1);
  if (value !== "xlsx" && value !== "xls" && value !== "csv")
    throw new Error(`只支持 xlsx/xls/csv：${name}`);
  return value;
}

async function uploadFile(filePath: string): Promise<ReportUploadFile> {
  const data = await fs.readFile(filePath);
  const name = path.basename(filePath);
  return {
    name,
    type: "application/octet-stream",
    size: data.length,
    arrayBuffer: async () =>
      data.buffer.slice(
        data.byteOffset,
        data.byteOffset + data.byteLength,
      ) as ArrayBuffer,
  };
}

async function headerOf(filePath: string) {
  const data = await fs.readFile(filePath);
  const workbook = parseSpreadsheetWorkbook(extension(filePath), data);
  const sheet = workbook.sheets[0];
  if (!sheet?.rows.length) throw new Error(`${filePath} 是空文件。`);
  return {
    sheet,
    header: parsedRowValues(sheet.rows[0]!),
    body: sheet.rows
      .slice(1)
      .filter((row) => row.cells.some((cell) => cell.value.trim())),
  };
}

const NON_SCORE = /学号|姓名|序号|特殊|教学班|班级|备注|绩点|等级/;

/** `名称:权重,名称:权重`，权重可以是 0.3 或 30。 */
function parseWeights(raw: string | undefined) {
  if (!raw) return null;
  const items = raw
    .split(/[,，]/u)
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => {
      const [name, weight] = item.split(/[:：]/u);
      const parsed = Number(weight);
      return {
        name: (name ?? "").trim(),
        weight: Number.isFinite(parsed)
          ? parsed > 1
            ? parsed / 100
            : parsed
          : Number.NaN,
      };
    });
  if (items.some((item) => !item.name || !Number.isFinite(item.weight)))
    throw new Error(`无法解析权重参数：${raw}`);
  return items;
}

function normalizeShares(weights: number[]) {
  const total = weights.reduce((sum, item) => sum + item, 0);
  if (!(total > 0)) throw new Error("权重合计必须大于 0。");
  const shares = weights.map((item) => item / total);
  const fixed = shares.slice(0, -1).map((item) => Number(item.toFixed(6)));
  fixed.push(
    Number((1 - fixed.reduce((sum, item) => sum + item, 0)).toFixed(6)),
  );
  return fixed;
}

async function resolveTemplate(selection: string) {
  const file = await prisma.courseFileVersion.findFirst({
    where: {
      fileKind: CourseFileKind.REPORT_TEMPLATE,
      ...(selection === "latest"
        ? options.teacher
          ? { uploadedById: options.teacher }
          : {}
        : { id: selection }),
    },
    orderBy: { createdAt: "desc" },
  });
  if (!file)
    throw new Error(
      "数据库里没有找到该模板记录；先在页面里上传一次模板，或去掉 --template 用系统默认版式。",
    );
  const manifest = templateManifestSchema.parse(file.metadata);
  const proposed = suggestTemplateMappings(manifest);
  const picked = getTemplateSelection(file.id, manifest, proposed);
  if (!picked.templateMappingConfirmed) {
    const pending = manifest.slots.filter(
      (slot) => slot.kind === "TOKEN" && !proposed[slot.id],
    );
    throw new Error(
      `模板还有 ${pending.length} 个位置没有自动匹配（${pending
        .slice(0, 5)
        .map((slot) => slot.label)
        .join("、")}），请在页面里确认后再试。`,
    );
  }
  return { file, selection: picked };
}

async function main() {
  const startedAt = Date.now();
  const gradeHeader = await headerOf(options.grade!);
  const surveyHeader = await headerOf(options.survey!);

  const componentSpec = parseWeights(options.components);
  const detected = gradeHeader.header.filter(
    (name) => name && !NON_SCORE.test(name),
  );
  const totalColumn = detected.find((name) => /总评/u.test(name));
  const components = componentSpec
    ? componentSpec.map((item, index) => ({
        code: `C${index + 1}`,
        name: item.name,
        column: item.name,
        weight: item.weight,
      }))
    : totalColumn
      ? [{ code: "C1", name: "总评", column: totalColumn, weight: 1 }]
      : (() => {
          if (!detected.length)
            throw new Error(
              "成绩文件里找不到可用成绩列，请用 --components 指定。",
            );
          const shares = normalizeShares(detected.map(() => 1));
          return detected.map((name, index) => ({
            code: `C${index + 1}`,
            name,
            column: name,
            weight: shares[index]!,
          }));
        })();
  const weightTotal = components.reduce((sum, item) => sum + item.weight, 0);
  if (Math.abs(weightTotal - 1) > 0.000001) {
    const shares = normalizeShares(components.map((item) => item.weight));
    components.forEach((item, index) => {
      item.weight = shares[index]!;
    });
  }

  const outcomeSpec = (options.outcomes ?? "")
    .split(/[,，]/u)
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => {
      const parts = item.split(/[:：]/u);
      return {
        code: (parts[0] ?? "").trim(),
        title: (parts[1] ?? parts[0] ?? "").trim(),
        weight: parts[2] ? Number(parts[2]) : 1,
      };
    });
  const outcomes = (
    outcomeSpec.length
      ? outcomeSpec
      : [{ code: "1.1", title: "课程目标 1.1", weight: 1 }]
  ).map((item) => ({
    ...item,
    weight: Number.isFinite(item.weight) ? item.weight : 1,
  }));
  const shares = normalizeShares(outcomes.map((item) => item.weight));
  const threshold = Number(options.threshold);
  if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1)
    throw new Error("--threshold 需在 0–1 之间。");

  const pick = (candidates: string[], required = true) => {
    const found = gradeHeader.header.find((name) =>
      candidates.some((candidate) => name.includes(candidate)),
    );
    if (!found && required) return undefined;
    return found;
  };
  const surveyColumn = (candidates: string[], label: string) => {
    const found = surveyHeader.header.find((name) =>
      candidates.some((candidate) => name.includes(candidate)),
    );
    if (!found)
      throw new Error(
        `问卷文件缺少「${label}」列（可识别名称：${candidates.join(" / ")}）。`,
      );
    return found;
  };

  const maxCount = surveyHeader.body.reduce((max, row) => {
    const values = parsedRowValues(row);
    const index = surveyHeader.header.findIndex((name) =>
      ["样本数", "人数", "有效样本"].some((key) => name.includes(key)),
    );
    const count = Number(values[index] ?? 0);
    return Number.isFinite(count) ? Math.max(max, count) : max;
  }, 0);
  const responseCount = Number(options.responses ?? maxCount);
  const eligibleCount = Number(options.eligible ?? Math.max(responseCount, 1));
  if (!Number.isInteger(responseCount) || responseCount <= 0)
    throw new Error("无法确定问卷有效回答数，请用 --responses 指定。");

  const template = options.template
    ? await resolveTemplate(options.template)
    : null;
  const teacherId =
    template?.file.uploadedById ?? options.teacher ?? "dev-local";

  const input = {
    courseName: options.course,
    term: options.term,
    teacherName: options["teacher-name"],
    classroomName: options.class,
    grade: {
      studentNoColumn: pick(["学号"]),
      nameColumn: pick(["姓名"]),
      statusColumn: pick(["特殊状态", "特殊原因", "成绩标识"]),
      components,
    },
    outcomes: outcomes.map((item, index) => ({
      code: item.code,
      title: item.title,
      threshold,
      allocations: components.map((component) => ({
        componentCode: component.code,
        rate: shares[index]!,
      })),
    })),
    survey: {
      responseCount,
      eligibleCount,
      kindColumn: surveyColumn(["指标类型", "类型"], "指标类型"),
      codeColumn: surveyHeader.header.find((name) => name.includes("编码")),
      titleColumn: surveyColumn(["指标名称", "指标", "名称"], "指标名称"),
      countColumn: surveyColumn(["样本数", "人数"], "样本数"),
      meanColumn: surveyColumn(["量表均值", "均值"], "量表均值"),
    },
    ...(template ? template.selection : {}),
  };

  const { source } = await prepareStandaloneQualityReport(
    teacherId,
    input,
    await uploadFile(options.grade!),
    await uploadFile(options.survey!),
    template?.file.courseId ?? null,
  );
  const statistics = calculateQualityReportStatistics(source);
  const narrative = buildDeterministicNarrative(source, statistics);
  const buffer = await buildQualityReportDocx(source, statistics, narrative);
  await fs.mkdir(path.dirname(options.out!), { recursive: true });
  await fs.writeFile(options.out!, buffer);

  const percent = (value: number | null | undefined) =>
    value === null || value === undefined
      ? "暂无"
      : `${(value * 100).toFixed(2)}%`;
  console.log(`模板：${source.reportTemplate?.name ?? "系统默认 · 2024 版"}`);
  console.log(
    `学生：${statistics.participantCount} 人（排除 ${statistics.excludedCount}），均分 ${
      statistics.mean?.toFixed(2) ?? "暂无"
    }，及格率 ${percent(statistics.passRate)}，优秀率 ${percent(statistics.excellentRate)}`,
  );
  console.log(
    `目标：${statistics.outcomes
      .map((item) => {
        const value = item.computedAttainmentIndex ?? item.attainmentIndex;
        return `${item.code}=${value === null ? "暂无" : `${(value * 100).toFixed(1)}%`}`;
      })
      .join("，")}`,
  );
  if (source.survey)
    console.log(
      `问卷：${source.survey.responseCount}/${source.survey.eligibleCount} 份，总体均值 ${
        source.survey.overallMean?.toFixed(2) ?? "暂无"
      }，目标 ${source.survey.outcomes.length} 项、维度 ${source.survey.dimensions.length} 项`,
    );
  console.log(`输出：${path.resolve(options.out!)}`);
  console.log(`耗时：${Date.now() - startedAt} ms`);
}

main()
  .catch((error: unknown) => {
    console.error(
      `生成失败：${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
