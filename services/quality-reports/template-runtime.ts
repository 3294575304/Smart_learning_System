import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { QualityReportOperationError } from "./errors";
import { reportFigureProbeSchema, type ReportFigureProbe } from "./figure-spec";
import { templateManifestSchema } from "./template-schema";

const execute = promisify(execFile);

function pythonCandidates() {
  return [
    process.env.QUALITY_REPORT_PYTHON,
    path.join(
      process.env.USERPROFILE ?? "",
      ".cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe",
    ),
    "python",
  ].filter((value): value is string => Boolean(value));
}

/**
 * 读取模板里的图位（图注 + 原图缩略图）。只用于让模型判断图表类型，
 * 任何失败都返回空数组：图位探测失败不能连累整份报告的生成。
 */
export async function probeReportTemplateFigures(
  data: Buffer,
): Promise<ReportFigureProbe[]> {
  const root = path.resolve(process.cwd(), ".data", "tmp");
  await fs.mkdir(root, { recursive: true });
  const temp = path.join(root, `report-figures-${randomUUID()}`);
  await fs.mkdir(temp, { mode: 0o700 });
  try {
    const input = path.join(temp, "template.docx");
    const output = path.join(temp, "figures.json");
    await fs.writeFile(input, data);
    for (const python of pythonCandidates()) {
      try {
        await execute(
          python,
          [
            path.join(
              process.cwd(),
              "services/quality-reports/custom-template.py",
            ),
            "figures",
            input,
            output,
          ],
          { windowsHide: true, timeout: 30_000, maxBuffer: 8_000_000 },
        );
        const parsed = reportFigureProbeSchema.safeParse(
          JSON.parse(await fs.readFile(output, "utf8")),
        );
        return parsed.success ? parsed.data.figures : [];
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
        console.error(
          JSON.stringify({
            event: "report_template_figures_failed",
            stderr: String(
              (error as { stderr?: string | Buffer }).stderr ?? "",
            ).slice(-400),
          }),
        );
        return [];
      }
    }
    return [];
  } finally {
    if (path.dirname(temp) === root)
      await fs.rm(temp, { recursive: true, force: true });
  }
}
export async function runTemplateTool(
  data: Buffer,
  payload?: unknown,
): Promise<Buffer> {
  const root = path.resolve(process.cwd(), ".data", "tmp");
  await fs.mkdir(root, { recursive: true });
  const temp = path.join(root, `report-template-${randomUUID()}`);
  await fs.mkdir(temp, { mode: 0o700 });
  try {
    const input = path.join(temp, "template.docx"),
      output = path.join(temp, payload ? "report.docx" : "manifest.json"),
      params = path.join(temp, "payload.json");
    await fs.writeFile(input, data);
    if (payload) await fs.writeFile(params, JSON.stringify(payload));
    for (const python of pythonCandidates()) {
      try {
        await execute(
          python,
          [
            path.join(
              process.cwd(),
              "services/quality-reports/custom-template.py",
            ),
            payload ? "render" : "inspect",
            input,
            output,
            ...(payload ? [params] : []),
          ],
          // 自定义模板现在也要画图（Pillow 渲染 5 张左右），比纯文字填充慢，
          // 超时按渲染模式放宽，避免大模板在慢机器上被误判成失败。
          {
            windowsHide: true,
            timeout: payload ? 60_000 : 20_000,
            maxBuffer: 200_000,
            env: { ...process.env, PYTHONIOENCODING: "utf-8" },
          },
        );
        return await fs.readFile(output);
      } catch (error) {
        const failure = error as NodeJS.ErrnoException & {
          stderr?: string | Buffer;
        };
        if (failure.code === "ENOENT") continue;
        // 保留 Python 的 stderr：缺 lxml/python-docx、字段映射不符都会在这里体现，
        // 否则只剩一句「模板格式不对」，无法定位。
        const stderr = String(failure.stderr ?? "")
          .trim()
          .split(/\r?\n/)
          .filter(Boolean)
          .slice(-6)
          .join(" | ");
        console.error(
          JSON.stringify({
            event: "report_template_tool_failed",
            mode: payload ? "render" : "inspect",
            code: failure.code ?? null,
            stderr: stderr.slice(-800),
          }),
        );
        if (/ModuleNotFoundError|No module named/iu.test(stderr))
          throw new QualityReportOperationError(
            "模板解析依赖缺失（Python lxml），请联系管理员安装后重试。",
            503,
            "REPORT_TEMPLATE_DEPENDENCY_MISSING",
          );
        const reported = /ValueError:\s*([^|\n]+)/u.exec(stderr)?.[1]?.trim();
        throw new QualityReportOperationError(
          reported
            ? `${payload ? "模板无法按当前对应关系填充" : "模板无法通过上传检查"}：${reported}`
            : "模板无法解析或含不支持的内容。请使用无宏、无外部链接的 DOCX，保留 {{字段名}} 占位符或空白表格填写位置。",
          400,
          "REPORT_TEMPLATE_INVALID",
        );
      }
    }
    throw new QualityReportOperationError(
      "模板解析服务暂不可用，请联系管理员检查 Python 环境。",
      503,
    );
  } finally {
    if (path.dirname(temp) === root)
      await fs.rm(temp, { recursive: true, force: true });
  }
}
export async function inspectReportTemplate(data: Buffer) {
  return templateManifestSchema.parse(
    JSON.parse((await runTemplateTool(data)).toString("utf8")),
  );
}
