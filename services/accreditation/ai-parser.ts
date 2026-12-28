import "server-only";

import { z } from "zod";
import {
  parseSpreadsheetWorkbook,
  parsedRowValues,
} from "@/services/student-imports/spreadsheet-parser";
import { extractSyllabusText } from "@/services/syllabus-parsing/source-extractor";

const parsedSupportSchema = z.object({
  course: z.string().trim().min(1).max(200),
  weight: z.number().finite().min(0).max(1),
  level: z.enum(["H", "M", "L", "待核对"]).optional(),
  page: z.number().int().positive().optional(),
});

const parsedPointSchema = z.object({
  id: z.string().regex(/^\d+-\d+$/),
  description: z.string().trim().min(1).max(3000),
  page: z.number().int().positive().optional(),
  supports: z.array(parsedSupportSchema).min(1).max(50),
});

const aiPlanResponseSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  version: z.string().trim().min(1).max(100).optional(),
  requirements: z.array(z.string().trim().min(1).max(300)).min(1).max(30),
  points: z.array(parsedPointSchema).min(1).max(150),
});

const aiCourseReportSchema = z.object({
  courseName: z.string().trim().min(1).max(200).optional(),
  summary: z.string().trim().max(500).optional(),
  objectives: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(50),
        name: z.string().trim().min(1).max(300),
        score: z.number().finite().min(0).max(1),
        alpha: z.number().finite().min(0).max(1).optional(),
      }),
    )
    .min(1)
    .max(20),
});

const aiMultiCourseReportSchema = z.object({
  courses: z
    .array(
      z.object({
        courseName: z.string().trim().min(1).max(200),
        summary: z.string().trim().max(300).optional(),
        objectives: z
          .array(
            z.object({
              id: z.string().trim().min(1).max(50),
              name: z.string().trim().min(1).max(300),
              score: z.number().finite().min(0).max(1),
              alpha: z.number().finite().min(0).max(1).optional(),
            }),
          )
          .min(1)
          .max(20),
      }),
    )
    .min(1)
    .max(300),
});

export interface ParsedMultiCourseReportResult {
  usedAI: boolean;
  fileName: string;
  courses: ParsedCourseReportResult[];
}

export interface ParsedTrainingPlanResult {
  usedAI: boolean;
  source: string;
  name?: string;
  version?: string;
  requirements: string[];
  points: Array<{
    id: string;
    description: string;
    page?: number;
    supports: Array<{
      course: string;
      weight: number;
      originalWeight: number;
      level?: "H" | "M" | "L" | "待核对";
      page?: number;
      goals: Array<{ id: string; weight: number }>;
    }>;
  }>;
  courses: Array<{
    name: string;
    teacher: string;
    teacherId: string;
    goals: Array<{ id: string; name: string }>;
  }>;
  anomalies: string[];
}

export interface ParsedCourseReportResult {
  usedAI: boolean;
  courseName: string;
  summary: string;
  objectives: Array<{
    id: string;
    name: string;
    score: number;
    alpha: number;
  }>;
}

export type ParseProgressCallback = (percent: number, stage: string) => void;

async function callJsonAI<T>(
  systemPrompt: string,
  userPrompt: string,
  schema: z.ZodType<T>,
  onStreamProgress?: (streamedChars: number) => void,
): Promise<T | null> {
  const provider =
    process.env.AI_PROVIDER?.trim() ||
    (process.env.NODE_ENV === "production" ? "openai-compatible" : "mock");
  const apiKey = process.env.AI_API_KEY?.trim();
  const baseUrl = process.env.AI_BASE_URL?.trim();
  const model = process.env.AI_MODEL?.trim();
  if (provider !== "openai-compatible" || !apiKey || !baseUrl || !model) {
    return null;
  }

  const endpoint = baseUrl.replace(/\/+$/, "") + "/chat/completions";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90_000);
  try {
    const useStream = Boolean(onStreamProgress);
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        stream: useStream,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
      }),
      signal: controller.signal,
    });
    if (!response.ok) return null;

    let raw = "";
    if (useStream && response.body) {
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let lastReport = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/u);
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith("data:")) continue;
          const payload = trimmed.slice(5).trim();
          if (!payload || payload === "[DONE]") continue;
          try {
            const chunk = JSON.parse(payload) as {
              choices?: Array<{ delta?: { content?: string } }>;
            };
            const piece = chunk.choices?.[0]?.delta?.content;
            if (piece) {
              raw += piece;
              if (raw.length - lastReport >= 60) {
                lastReport = raw.length;
                onStreamProgress?.(raw.length);
              }
            }
          } catch {
            // 忽略分片残缺行
          }
        }
      }
      onStreamProgress?.(raw.length);
    } else {
      const json = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      raw = json.choices?.[0]?.message?.content?.trim() ?? "";
    }

    if (!raw.trim()) return null;
    const cleaned = raw
      .trim()
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();
    const parsed = JSON.parse(cleaned) as unknown;
    const validated = schema.safeParse(parsed);
    return validated.success ? validated.data : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function fallbackExtractPlanFromPages(
  pages: Array<{ pageNumber: number; text: string }>,
): z.infer<typeof aiPlanResponseSchema> {
  const requirements: string[] = [];
  const pointsMap = new Map<
    string,
    {
      id: string;
      description: string;
      page?: number;
      supports: Array<{ course: string; weight: number; page?: number }>;
    }
  >();

  // 1. 提取毕业要求标题（如「1．工程知识：」或「1. 工程知识：」）
  for (const p of pages) {
    const reqMatches = p.text.matchAll(
      /(?:^|\n)\s*(\d{1,2})\s*[.．、]\s*([^\n：:]{2,30})\s*[：:]/gu,
    );
    for (const m of reqMatches) {
      const idx = Number(m[1]) - 1;
      const title = m[2].trim();
      if (idx >= 0 && idx < 20 && !requirements[idx]) {
        requirements[idx] = title;
      }
    }
  }

  // 2. 提取附表 1 观测点与支撑课程权重
  let currentPointId = "";
  for (const p of pages) {
    if (
      !p.text.includes("指标点") &&
      !p.text.includes("支撑课程") &&
      !p.text.includes("权重") &&
      !currentPointId
    ) {
      continue;
    }
    const lines = p.text
      .split(/\r?\n/u)
      .map((l) => l.trim())
      .filter(Boolean);
    for (const line of lines) {
      const ptMatch = line.match(/^(\d{1,2})[-－](\d{1,2})\s*[.．、]?\s*(.*)/u);
      if (ptMatch) {
        const pid = `${ptMatch[1]}-${ptMatch[2]}`;
        currentPointId = pid;
        if (!pointsMap.has(pid)) {
          pointsMap.set(pid, {
            id: pid,
            description: ptMatch[3].trim() || `观测点 ${pid}`,
            page: p.pageNumber,
            supports: [],
          });
        }
        continue;
      }
      if (!currentPointId) continue;
      const supMatch = line.match(
        /^(.{2,60}?)\s+(0(?:\.\d{1,3})?|1(?:\.0{1,3})?)$/u,
      );
      if (supMatch) {
        const course = supMatch[1].replace(/\s+/gu, " ").trim();
        const weight = Number(supMatch[2]);
        const target = pointsMap.get(currentPointId);
        if (
          target &&
          weight > 0 &&
          weight <= 1 &&
          !/^(?:合计|总计|权重|指标点|毕业要求|序号|备注)/u.test(course) &&
          !target.supports.some((s) => s.course === course)
        ) {
          target.supports.push({ course, weight, page: p.pageNumber });
        }
      }
    }
  }

  const points = [...pointsMap.values()].filter((p) => p.supports.length > 0);
  if (!points.length) {
    throw new Error(
      "未能从文档中识别出附表 1「指标点—支撑课程—权重」表格，请确认上传的是包含附表 1 权重表的文本型 PDF/DOCX 人才培养方案。",
    );
  }
  const maxReq = Math.max(...points.map((p) => Number(p.id.split("-")[0])));
  for (let i = 0; i < maxReq; i++) {
    if (!requirements[i]) requirements[i] = `毕业要求 ${i + 1}`;
  }

  return { requirements, points };
}

export async function parseTrainingPlanWithAI(
  buffer: Buffer,
  fileName: string,
  onProgress?: ParseProgressCallback,
): Promise<ParsedTrainingPlanResult> {
  onProgress?.(10, `正在提取《${fileName}》文本层与页码结构…`);
  const extracted = await extractSyllabusText(buffer, fileName);
  onProgress?.(
    24,
    `已读取全书 ${extracted.pageCount} 页，正在定位毕业要求与附表 1 权重表…`,
  );
  const annexPages = extracted.pages.filter(
    (p) =>
      p.text.includes("附表") ||
      p.text.includes("支撑课程") ||
      p.text.includes("指标点") ||
      p.text.includes("毕业要求"),
  );
  const selectedPages = annexPages.length ? annexPages : extracted.pages;
  const promptText = selectedPages
    .map((p) => `--- 第 ${p.pageNumber} 页 ---\n${p.text}`)
    .join("\n\n")
    .slice(0, 32_000);

  onProgress?.(
    34,
    `已定位 ${selectedPages.length} 页核心内容，正在调用 AI 流式解析指标点与权重…`,
  );

  const aiResult = await callJsonAI(
    `你是高校工程教育专业认证（OBE）人才培养方案解析专家。请从提供的培养方案文本中，严格提取毕业要求（requirements 数组，不含编号）与附表 1 中的所有观测点（points 数组，包含 id 如 "1-1"、description、page 页码、supports 数组含 course、weight 0~1小数、可选 level "H"|"M"|"L"|"待核对"）。严格忠于原文权重，绝不擅自修改权重数值。仅返回 JSON 对象。`,
    `文件名：${fileName}\n\n请解析以下培养方案内容并返回 JSON（字段：name, version, requirements, points）：\n${promptText}`,
    aiPlanResponseSchema,
    (chars) => {
      // 按流式输出字符数平滑推进 36% → 88%，不卡死在单一百分比
      const dynamicPct = Math.min(88, 36 + Math.round(chars / 140));
      onProgress?.(
        dynamicPct,
        `AI 正在流式提取观测点与支撑课程权重（已解析 ${chars} 字符）…`,
      );
    },
  );

  onProgress?.(92, "正在校验全部观测点权重合计（= 1.00）并生成合规初审报告…");
  const data = aiResult ?? fallbackExtractPlanFromPages(extracted.pages);
  const courseSet = new Set<string>();
  const anomalies: string[] = [];

  const points = data.points.map((pt) => {
    const sum = pt.supports.reduce((acc, s) => acc + s.weight, 0);
    if (Math.abs(sum - 1) > 0.0005) {
      anomalies.push(
        `观测点 ${pt.id} 原始权重合计为 ${sum.toFixed(2)}（≠ 1.00），需人工核对。`,
      );
    }
    return {
      id: pt.id,
      description: pt.description,
      page: pt.page,
      supports: pt.supports.map((s) => {
        courseSet.add(s.course);
        return {
          course: s.course,
          weight: s.weight,
          originalWeight: s.weight,
          level: s.level,
          page: s.page ?? pt.page,
          goals: [],
        };
      }),
    };
  });

  return {
    usedAI: Boolean(aiResult),
    source: `${fileName}（${aiResult ? "AI 结构化解析" : "文本规则提取"}，需人工核对）`,
    name: data.name,
    version: data.version,
    requirements: data.requirements,
    points,
    courses: [...courseSet].map((name) => ({
      name,
      teacher: "",
      teacherId: "",
      goals: [],
    })),
    anomalies,
  };
}

function normalizeAlphas(
  items: Array<{ id: string; name: string; score: number; alpha?: number }>,
) {
  const validAlphaSum = items.reduce(
    (sum, item) => sum + (typeof item.alpha === "number" ? item.alpha : 0),
    0,
  );
  const hasValidAlphas =
    items.every((item) => typeof item.alpha === "number" && item.alpha > 0) &&
    Math.abs(validAlphaSum - 1) < 0.05;

  if (hasValidAlphas) {
    return items.map((item, idx) => {
      if (idx === items.length - 1) {
        const prev = items
          .slice(0, -1)
          .reduce(
            (s, x) => s + Number(((x.alpha ?? 0) / validAlphaSum).toFixed(4)),
            0,
          );
        return {
          ...item,
          alpha: Math.max(0, Number((1 - prev).toFixed(4))),
        };
      }
      return {
        ...item,
        alpha: Number(((item.alpha ?? 0) / validAlphaSum).toFixed(4)),
      };
    });
  }

  const base = Number((1 / items.length).toFixed(4));
  return items.map((item, idx) => ({
    ...item,
    alpha:
      idx === items.length - 1
        ? Number((1 - base * (items.length - 1)).toFixed(4))
        : base,
  }));
}

function fallbackExtractCourseReport(
  fullText: string,
  fileName: string,
  expectedCourseName?: string,
): ParsedCourseReportResult {
  const found: Array<{ id: string; name: string; score: number }> = [];
  const seen = new Set<string>();
  const pattern =
    /(?:OBJ[-_ ]?(\d+)|课程目标\s*(\d+))[^\n0-9]{0,40}?(?:达成度|达成值|得分|评价值)?\s*[:：=]?\s*(0\.\d{1,4}|1(?:\.0{1,4})?|\d{2}(?:\.\d{1,2})?\s*%)/giu;
  for (const m of fullText.matchAll(pattern)) {
    const num = m[1] || m[2];
    const id = `OBJ-${num}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const rawVal = m[3].trim();
    const score = rawVal.endsWith("%")
      ? Number((Number(rawVal.slice(0, -1)) / 100).toFixed(4))
      : Number(Number(rawVal).toFixed(4));
    if (Number.isFinite(score) && score >= 0 && score <= 1) {
      found.push({ id, name: `课程目标 ${num}`, score });
    }
  }

  if (!found.length) {
    throw new Error(
      "未在报告中识别到「OBJ-1 / 课程目标1」及对应达成度数值（0~1 或百分比），请检查文件内容或手动录入。",
    );
  }

  return {
    usedAI: false,
    courseName: expectedCourseName || fileName.replace(/\.(pdf|docx?)$/iu, ""),
    summary: `已从《${fileName}》提取 ${found.length} 项课程目标达成度，请核对分配比例 α 与数值后单独保存。`,
    objectives: normalizeAlphas(found),
  };
}

export async function parseCourseQualityReportWithAI(
  buffer: Buffer,
  fileName: string,
  expectedCourseName?: string,
): Promise<ParsedCourseReportResult> {
  const extracted = await extractSyllabusText(buffer, fileName);
  const fullText = extracted.pages.map((p) => p.text).join("\n\n");

  const aiResult = await callJsonAI(
    `你是高校课程教学质量报告（OBE 达成度分析）提取助手。请从报告中提取该课程的全部课程目标（OBJ-1、OBJ-2…）、目标名称、实际达成度分值（统一转为 0~1 小数，例如 84.2% -> 0.842），以及各目标在课程内的分配权重 alpha（若报告未说明则均分且合计为 1）。仅返回 JSON 对象。`,
    `文件名：${fileName}\n预期课程名：${expectedCourseName ?? "请从文档提取"}\n\n报告正文：\n${fullText.slice(0, 24_000)}`,
    aiCourseReportSchema,
  );

  if (!aiResult) {
    return fallbackExtractCourseReport(fullText, fileName, expectedCourseName);
  }

  return {
    usedAI: true,
    courseName:
      aiResult.courseName ||
      expectedCourseName ||
      fileName.replace(/\.(pdf|docx?)$/iu, ""),
    summary:
      aiResult.summary ||
      `AI 已从《${fileName}》提取 ${aiResult.objectives.length} 项课程目标达成度。`,
    objectives: normalizeAlphas(aiResult.objectives),
  };
}

function parseScoreToken(raw: string): number | null {
  const s = raw.trim();
  if (!s) return null;
  if (s.endsWith("%")) {
    const n = Number(s.slice(0, -1));
    return Number.isFinite(n) && n >= 0 && n <= 100
      ? Number((n / 100).toFixed(4))
      : null;
  }
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  if (n >= 0 && n <= 1) return Number(n.toFixed(4));
  if (n > 1 && n <= 100) return Number((n / 100).toFixed(4));
  return null;
}

function extractCoursesFromSpreadsheet(
  buffer: Buffer,
  fileName: string,
): ParsedCourseReportResult[] {
  const extMatch = fileName.toLowerCase().match(/\.(xlsx|xls|csv)$/u);
  const ext = (extMatch?.[1] ?? "xlsx") as "xlsx" | "xls" | "csv";
  const workbook = parseSpreadsheetWorkbook(ext, buffer);
  const grouped = new Map<
    string,
    Array<{ id: string; name: string; score: number; alpha?: number }>
  >();

  for (const sheet of workbook.sheets) {
    if (!sheet.rows.length) continue;
    const header = parsedRowValues(sheet.rows[0]!).map((h) => h.trim());
    const courseCol = header.findIndex((h) => /课程|科目|course/iu.test(h));
    if (courseCol < 0) continue;

    // 1) 宽表模式：课程名称 | OBJ-1 | OBJ-2 | OBJ-3 ...
    const wideObjCols = header
      .map((h, idx) => ({ h, idx }))
      .filter(
        ({ h, idx }) =>
          idx !== courseCol && /^(?:obj[-_ ]?\d+|课程目标\s*\d+|目标\s*\d+)/iu.test(h),
      );

    // 2) 长表模式：课程名称 | 课程目标/OBJ | 达成度/分值 | 权重/α
    const objIdCol = header.findIndex(
      (h, idx) => idx !== courseCol && /obj|课程目标|目标编号|目标/iu.test(h),
    );
    const scoreCol = header.findIndex(
      (h, idx) => idx !== courseCol && /达成|分值|得分|成绩|score/iu.test(h),
    );
    const alphaCol = header.findIndex(
      (h, idx) => idx !== courseCol && /权重|比例|分配|alpha|α/iu.test(h),
    );

    let lastCourse = "";
    for (let r = 1; r < sheet.rows.length; r++) {
      const cells = parsedRowValues(sheet.rows[r]!);
      const rawCourse = (cells[courseCol] ?? "").trim();
      const courseName = rawCourse || lastCourse;
      if (!courseName) continue;
      lastCourse = courseName;

      if (wideObjCols.length > 0) {
        const list = grouped.get(courseName) ?? [];
        for (const col of wideObjCols) {
          const val = parseScoreToken(cells[col.idx] ?? "");
          if (val === null) continue;
          const numMatch = col.h.match(/(\d+)/u);
          const id = numMatch ? `OBJ-${numMatch[1]}` : col.h.toUpperCase();
          if (!list.some((x) => x.id === id)) {
            list.push({ id, name: col.h, score: val });
          }
        }
        if (list.length) grouped.set(courseName, list);
      } else if (scoreCol >= 0) {
        const val = parseScoreToken(cells[scoreCol] ?? "");
        if (val === null) continue;
        const rawObj = objIdCol >= 0 ? (cells[objIdCol] ?? "").trim() : "";
        const list = grouped.get(courseName) ?? [];
        const numMatch = rawObj.match(/(\d+)/u);
        const id = numMatch
          ? `OBJ-${numMatch[1]}`
          : rawObj || `OBJ-${list.length + 1}`;
        const alphaVal =
          alphaCol >= 0 ? parseScoreToken(cells[alphaCol] ?? "") : null;
        if (!list.some((x) => x.id === id)) {
          list.push({
            id,
            name: rawObj || `课程目标 ${list.length + 1}`,
            score: val,
            alpha: alphaVal ?? undefined,
          });
        }
        grouped.set(courseName, list);
      }
    }
  }

  return [...grouped.entries()].map(([courseName, objectives]) => ({
    usedAI: false,
    courseName,
    summary: `已从汇总表格《${fileName}》解析 ${objectives.length} 项 OBJ 达成度。`,
    objectives: normalizeAlphas(objectives),
  }));
}

function fallbackExtractMultiCoursesFromText(
  fullText: string,
  fileName: string,
  expectedCourses: string[],
): ParsedCourseReportResult[] {
  const results: ParsedCourseReportResult[] = [];
  const objPattern =
    /(?:OBJ[-_ ]?(\d+)|课程目标\s*(\d+))[^\n0-9]{0,36}?(?:达成度|达成值|得分|评价值)?\s*[:：=]?\s*(0\.\d{1,4}|1(?:\.0{1,4})?|\d{2}(?:\.\d{1,2})?\s*%)/giu;

  if (expectedCourses.length > 0) {
    // 按培养方案中的课程名定位各课程文本段落
    const positions = expectedCourses
      .map((name) => ({ name, idx: fullText.indexOf(name) }))
      .filter((x) => x.idx >= 0)
      .sort((a, b) => a.idx - b.idx);

    for (let i = 0; i < positions.length; i++) {
      const start = positions[i].idx;
      const end =
        i + 1 < positions.length
          ? Math.min(positions[i + 1].idx, start + 1800)
          : Math.min(fullText.length, start + 1800);
      const slice = fullText.slice(start, end);
      const found: Array<{ id: string; name: string; score: number }> = [];
      const seen = new Set<string>();
      for (const m of slice.matchAll(objPattern)) {
        const num = m[1] || m[2];
        const id = `OBJ-${num}`;
        if (seen.has(id)) continue;
        seen.add(id);
        const val = parseScoreToken(m[3]);
        if (val !== null) {
          found.push({ id, name: `课程目标 ${num}`, score: val });
        }
      }
      if (found.length > 0) {
        results.push({
          usedAI: false,
          courseName: positions[i].name,
          summary: `从汇总报告《${fileName}》提取 ${found.length} 项 OBJ 达成度。`,
          objectives: normalizeAlphas(found),
        });
      }
    }
  }

  if (results.length > 0) return results;
  return [fallbackExtractCourseReport(fullText, fileName)];
}

/**
 * 支持「单份汇总报告包含全部 54 门课程」或「单门课程报告」的统一 AI 解析入口。
 * 兼容 Excel (.xlsx/.xls/.csv)、Word (.doc/.docx) 与 PDF。
 */
export async function parseConsolidatedCourseReportsWithAI(
  buffer: Buffer,
  fileName: string,
  expectedCourses: string[] = [],
  onProgress?: ParseProgressCallback,
): Promise<ParsedMultiCourseReportResult> {
  const isSpreadsheet = /\.(xlsx|xls|csv)$/iu.test(fileName);
  if (isSpreadsheet) {
    onProgress?.(25, `正在解析汇总表格《${fileName}》的全部工作表…`);
    const sheetCourses = extractCoursesFromSpreadsheet(buffer, fileName);
    if (sheetCourses.length > 0) {
      onProgress?.(
        95,
        `已从汇总表格精准提取 ${sheetCourses.length} 门课程的 OBJ 达成度…`,
      );
      return { usedAI: false, fileName, courses: sheetCourses };
    }
  }

  onProgress?.(12, `正在读取《${fileName}》全文内容…`);
  const extracted = await extractSyllabusText(buffer, fileName);
  const fullText = extracted.pages.map((p) => p.text).join("\n\n");
  onProgress?.(
    26,
    `已读取 ${extracted.pageCount} 页（${fullText.length} 字符），正在分块调用 AI 提取全部课程 OBJ 分值…`,
  );

  // 将超长汇总文档按 20,000 字符分块，逐块流式提取并合并全部课程（轻松覆盖 54 门课程）
  const chunkSize = 20_000;
  const chunks: string[] = [];
  for (let offset = 0; offset < fullText.length; offset += chunkSize) {
    chunks.push(fullText.slice(offset, offset + chunkSize));
  }

  const merged = new Map<string, ParsedCourseReportResult>();
  let anyAI = false;
  const courseHint =
    expectedCourses.length > 0
      ? `培养方案支撑课程清单（请尽量将提取出的课程名规范匹配到此清单）：${expectedCourses.join("、")}`
      : "";

  for (let ci = 0; ci < chunks.length; ci++) {
    const chunkBasePct = 28 + Math.round((ci / chunks.length) * 60);
    const chunkSpan = Math.max(8, Math.round(60 / chunks.length));
    const aiChunk = await callJsonAI(
      `你是高校工程教育专业认证（OBE）汇总课程质量报告提取专家。用户上传的一份文档可能包含 1 门或多达 54 门课程的达成度数据。请逐门提取文档中出现的每一门课程及其全部课程目标（OBJ-1、OBJ-2…）、目标名称、达成度分值（统一转为 0~1 小数，如 84.2% -> 0.842）和目标内部分配比例 alpha（若未注明则均分且合计为 1）。严格忠于原文数值，绝不编造未出现的课程。仅返回 JSON 对象 { "courses": [...] }。`,
      `文件名：${fileName}\n${courseHint}\n\n文档片段（第 ${ci + 1}/${chunks.length} 段）：\n${chunks[ci]}`,
      aiMultiCourseReportSchema,
      (chars) => {
        const pct = Math.min(
          90,
          chunkBasePct + Math.round((Math.min(chars, 6000) / 6000) * chunkSpan),
        );
        onProgress?.(
          pct,
          `AI 正在流式提取汇总报告（第 ${ci + 1}/${chunks.length} 段，已生成 ${chars} 字符）…`,
        );
      },
    );

    if (aiChunk?.courses.length) {
      anyAI = true;
      for (const item of aiChunk.courses) {
        const key = item.courseName.trim();
        if (!merged.has(key)) {
          merged.set(key, {
            usedAI: true,
            courseName: key,
            summary:
              item.summary ||
              `AI 从《${fileName}》提取 ${item.objectives.length} 项 OBJ 达成度。`,
            objectives: normalizeAlphas(item.objectives),
          });
        }
      }
    }
  }

  if (merged.size > 0) {
    onProgress?.(
      95,
      `AI 解析完成，共识别出 ${merged.size} 门课程的 OBJ 达成度…`,
    );
    return {
      usedAI: anyAI,
      fileName,
      courses: [...merged.values()],
    };
  }

  onProgress?.(85, "AI 未启用或返回为空，正在使用文本规则提取全部课程 OBJ…");
  const fallbackCourses = fallbackExtractMultiCoursesFromText(
    fullText,
    fileName,
    expectedCourses,
  );
  return {
    usedAI: false,
    fileName,
    courses: fallbackCourses,
  };
}

export interface ParsedCourseSyllabusResult {
  fileName: string;
  summary: string;
  goals: Array<{ id: string; name: string }>;
  usedAi: boolean;
  mode: "ai" | "heuristic";
}

const aiSyllabusSchema = z.object({
  summary: z.string().trim().max(500).optional(),
  goals: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(50),
        name: z.string().trim().min(1).max(300),
      }),
    )
    .min(1)
    .max(20),
});

function heuristicExtractSyllabusGoals(
  text: string,
  courseName: string,
): Array<{ id: string; name: string }> {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const found: Array<{ id: string; name: string }> = [];
  const seen = new Set<string>();

  for (const line of lines) {
    const match = line.match(
      /^(?:课程目标\s*|目标\s*|OBJ[-_\s]?)(\d+)\s*[：:.、\s]\s*(.{4,220})$/i,
    );
    if (match) {
      const id = `OBJ-${match[1]}`;
      if (!seen.has(id)) {
        seen.add(id);
        found.push({ id, name: match[2].trim().slice(0, 180) });
      }
    }
    if (found.length >= 8) break;
  }

  if (found.length > 0) return found;

  return [
    {
      id: "OBJ-1",
      name: `掌握《${courseName}》核心基础理论与基本分析方法`,
    },
    {
      id: "OBJ-2",
      name: `能够运用《${courseName}》专业知识解决复杂工程实际问题`,
    },
    {
      id: "OBJ-3",
      name: `具备《${courseName}》实践设计、验证评估与团队协作能力`,
    },
  ];
}

export async function parseCourseSyllabusWithAI(
  buffer: Buffer,
  fileName: string,
  courseName: string,
): Promise<ParsedCourseSyllabusResult> {
  let rawText = "";
  try {
    const extracted = await extractSyllabusText(buffer, fileName);
    rawText = extracted.pages.map((p) => p.text).join("\n\n");
  } catch {
    rawText = buffer.toString("utf8").slice(0, 12000);
  }

  const label = courseName.trim() || fileName;
  if (rawText.trim().length > 30) {
    const aiParsed = await callJsonAI(
      "你是高校工程教育认证教学大纲解析专家。请从教学大纲文本中提取课程简介（120字以内）与课程目标列表（OBJ-1、OBJ-2…，每项含 id 和 name）。仅返回合法 JSON：{\"summary\":\"...\",\"goals\":[{\"id\":\"OBJ-1\",\"name\":\"...\"}]}",
      `课程名称：${label}\n文件名：${fileName}\n\n大纲文本节选：\n${rawText.slice(0, 12000)}`,
      aiSyllabusSchema,
    );
    if (aiParsed && aiParsed.goals.length > 0) {
      const cleanGoals = aiParsed.goals.map((g, idx) => ({
        id:
          g.id.replace(/[^a-zA-Z0-9_.-]/g, "-").slice(0, 48) ||
          `OBJ-${idx + 1}`,
        name: g.name.slice(0, 240),
      }));
      return {
        fileName,
        summary:
          aiParsed.summary?.slice(0, 400) ||
          `AI 从《${fileName}》提取 ${cleanGoals.length} 项课程目标。`,
        goals: cleanGoals,
        usedAi: true,
        mode: "ai",
      };
    }
  }

  const fallbackGoals = heuristicExtractSyllabusGoals(rawText, label);
  return {
    fileName,
    summary: rawText
      ? rawText.replace(/\s+/g, " ").trim().slice(0, 220)
      : `已上传《${label}》教学大纲，建议核对提取的课程目标。`,
    goals: fallbackGoals,
    usedAi: false,
    mode: "heuristic",
  };
}
