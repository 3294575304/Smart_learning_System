import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  getDocument,
  GlobalWorkerOptions,
} from "pdfjs-dist/legacy/build/pdf.mjs";
import {
  SYLLABUS_MAX_PAGES,
  SYLLABUS_MAX_EXTRACTED_CHARACTERS,
} from "@/services/syllabus-parsing/constants";
import { extractDocument } from "./pdf-import.mjs";

// Use the same positioned table reader as the PDF import tool. In a merged
// cell the course may precede the point vertically, and a point can span pages.
export async function readPlanPdfTable(data: Buffer, fileName: string) {
  if (!data.subarray(0, 5).equals(Buffer.from("%PDF-"))) return null;
  GlobalWorkerOptions.workerSrc = pathToFileURL(
    path.join(
      process.cwd(),
      "node_modules",
      "pdfjs-dist",
      "legacy",
      "build",
      "pdf.worker.mjs",
    ),
  ).href;
  const task = getDocument({
    data: new Uint8Array(data),
    useSystemFonts: true,
    isEvalSupported: false,
  });
  try {
    const doc = await task.promise;
    if (doc.numPages > SYLLABUS_MAX_PAGES)
      throw new Error("培养方案页数不能超过 " + SYLLABUS_MAX_PAGES + " 页。");
    let title = "",
      characters = 0;
    let foundHeader = false;
    const thresholds = new Set<number>();
    const reader = {
      numPages: doc.numPages,
      async getPage(pg: number) {
        const page = await doc.getPage(pg);
        const content = await page.getTextContent();
        const text = content.items
          .map((t) => ("str" in t ? t.str : ""))
          .join("");
        characters += text.length;
        if (characters > SYLLABUS_MAX_EXTRACTED_CHARACTERS)
          throw new Error("培养方案文本过多，请精简文件后重试。");
        const compact = text.replace(/\s+/gu, "");
        if (pg === 1) title = compact.slice(0, 300);
        if (
          compact.includes("支撑课程及教学环节") &&
          compact.includes("权重") &&
          compact.includes("指标点")
        )
          foundHeader = true;
        for (const match of compact.matchAll(
          /(?:统一达标阈值|达成度阈值|达标阈值)(?:为|是|[:：=])?(0\.\d+|1(?:\.0+)?)(?![\d%％])/gu,
        ))
          thresholds.add(Number(match[1]));
        return {
          getViewport: () => page.getViewport({ scale: 1 }),
          getTextContent: () => content,
        };
      },
    };
    let parsed;
    try {
      parsed = await extractDocument(reader, fileName);
    } catch (e) {
      if (e instanceof Error && e.message.startsWith("未找到带")) return null;
      throw e;
    }
    if (!foundHeader || !parsed.points?.length || !parsed.requirements?.length)
      return null;
    // Skip unrelated/incomplete formats rather than overriding the normal parser.
    if (
      parsed.points.some((p) => !p.supports.length) ||
      parsed.requirements.some((t) => t.includes("请核对名称"))
    )
      return null;
    const name = title.match(
      /(?:大学|学院)([^，。；：]{2,60}?)专业人才培养方案/u,
    )?.[1];
    const version = title.match(/(?:19|20)\d{2}版/u)?.[0];
    return {
      name,
      version,
      threshold: thresholds.size === 1 ? [...thresholds][0] : undefined,
      requirements: parsed.requirements,
      points: parsed.points.map((p) => ({
        ...p,
        description: p.description.replace(/^(\d+-\d+[.．、])\s+/u, "$1"),
      })),
    };
  } finally {
    await task.destroy();
  }
}
