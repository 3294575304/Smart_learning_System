import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { strToU8, zipSync } from "fflate";
import { normalizeCourseName } from "@/services/accreditation/helpers";

export interface StoredDocumentMeta {
  kind: "plan" | "syllabus";
  workspaceId: string;
  cycleId: string;
  courseName?: string;
  fileName: string;
  mimeType: string;
  size: number;
  updatedAt: string;
  textPreview?: string;
  fromBundle?: boolean;
}

export interface CourseSyllabusInfo {
  name: string;
  category?: "CORE" | "PRACTICE" | "PUBLIC";
  teacher?: string;
  syllabusName?: string;
  syllabusSummary?: string;
  syllabusUploadedAt?: string;
  goals: Array<{ id: string; name: string }>;
  linkedPoints?: string[];
}

export interface SplitSyllabusItem {
  detectedCourseName: string;
  matchedCourse: string;
  sectionTitle: string;
  summary: string;
  content: string;
  goals: Array<{ id: string; name: string }>;
}

const DEFAULT_ROOT = path.join(process.cwd(), ".data", "accreditation-docs");

function sanitizeSegment(raw: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/gu, "_");
  return cleaned.length > 0 ? cleaned.slice(0, 80) : "default";
}

function courseKey(courseName: string): string {
  return createHash("sha256")
    .update(normalizeCourseName(courseName) || courseName.trim())
    .digest("hex")
    .slice(0, 20);
}

function safeDownloadName(name: string, fallbackExt: string): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|\r\n]+/gu, "_")
    .replace(/\s+/gu, " ")
    .trim();
  if (!cleaned) return `document${fallbackExt}`;
  return /\.[a-z0-9]{2,6}$/iu.test(cleaned) ? cleaned : `${cleaned}${fallbackExt}`;
}

function cycleDir(
  workspaceId: string,
  cycleId: string,
  rootDir = DEFAULT_ROOT,
): string {
  return path.join(
    rootDir,
    sanitizeSegment(workspaceId),
    sanitizeSegment(cycleId),
  );
}

function docPaths(
  params: {
    workspaceId: string;
    cycleId: string;
    kind: "plan" | "syllabus";
    courseName?: string;
  },
  rootDir = DEFAULT_ROOT,
) {
  const base = cycleDir(params.workspaceId, params.cycleId, rootDir);
  if (params.kind === "plan") {
    return {
      dir: base,
      binPath: path.join(base, "plan.bin"),
      metaPath: path.join(base, "plan.meta.json"),
    };
  }
  const sylDir = path.join(base, "syllabi");
  const key = courseKey(params.courseName ?? "course");
  return {
    dir: sylDir,
    binPath: path.join(sylDir, `${key}.bin`),
    metaPath: path.join(sylDir, `${key}.meta.json`),
  };
}

export function guessMimeType(fileName: string): string {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".docx"))
    return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  if (lower.endsWith(".doc")) return "application/msword";
  if (lower.endsWith(".md")) return "text/markdown; charset=utf-8";
  if (lower.endsWith(".txt")) return "text/plain; charset=utf-8";
  if (lower.endsWith(".json")) return "application/json; charset=utf-8";
  return "application/octet-stream";
}

export async function saveAccreditationDocument(
  params: {
    workspaceId: string;
    cycleId: string;
    kind: "plan" | "syllabus";
    courseName?: string;
    fileName: string;
    buffer: Buffer;
    mimeType?: string;
    textPreview?: string;
    fromBundle?: boolean;
  },
  rootDir = DEFAULT_ROOT,
): Promise<StoredDocumentMeta> {
  const paths = docPaths(params, rootDir);
  await mkdir(paths.dir, { recursive: true });
  const meta: StoredDocumentMeta = {
    kind: params.kind,
    workspaceId: params.workspaceId,
    cycleId: params.cycleId,
    courseName: params.courseName,
    fileName: params.fileName.trim() || "document.bin",
    mimeType: params.mimeType || guessMimeType(params.fileName),
    size: params.buffer.byteLength,
    updatedAt: new Date().toISOString(),
    textPreview: params.textPreview?.slice(0, 6000),
    fromBundle: params.fromBundle,
  };
  await writeFile(paths.binPath, params.buffer);
  await writeFile(paths.metaPath, JSON.stringify(meta, null, 2), "utf8");
  return meta;
}

export async function readAccreditationDocument(
  params: {
    workspaceId: string;
    cycleId: string;
    kind: "plan" | "syllabus";
    courseName?: string;
  },
  rootDir = DEFAULT_ROOT,
): Promise<{ buffer: Buffer; meta: StoredDocumentMeta } | null> {
  const paths = docPaths(params, rootDir);
  try {
    const [rawMeta, buffer] = await Promise.all([
      readFile(paths.metaPath, "utf8"),
      readFile(paths.binPath),
    ]);
    return {
      buffer,
      meta: JSON.parse(rawMeta) as StoredDocumentMeta,
    };
  } catch {
    return null;
  }
}

export async function listCycleSyllabusDocuments(
  workspaceId: string,
  cycleId: string,
  rootDir = DEFAULT_ROOT,
): Promise<StoredDocumentMeta[]> {
  const sylDir = path.join(cycleDir(workspaceId, cycleId, rootDir), "syllabi");
  try {
    const entries = await readdir(sylDir);
    const metaFiles = entries.filter((f) => f.endsWith(".meta.json"));
    const metas = await Promise.all(
      metaFiles.map(async (f) => {
        try {
          return JSON.parse(
            await readFile(path.join(sylDir, f), "utf8"),
          ) as StoredDocumentMeta;
        } catch {
          return null;
        }
      }),
    );
    return metas.filter((m): m is StoredDocumentMeta => m !== null);
  } catch {
    return [];
  }
}

export function renderCourseSyllabusMarkdown(
  course: CourseSyllabusInfo,
  meta?: StoredDocumentMeta | null,
  headerPrefix = "#",
): string {
  const lines: string[] = [
    `${headerPrefix} 《${course.name}》教学大纲`,
    "",
    `- **课程名称**：${course.name}`,
    `- **课程归类**：${course.category === "PUBLIC" ? "外院公共课" : course.category === "PRACTICE" ? "本院实践环节" : "本院核心课"}`,
    `- **授课教师**：${course.teacher || "待指定"}`,
    `- **支撑观测点**：${course.linkedPoints?.length ? course.linkedPoints.join("、") : "—"}`,
    `- **大纲来源**：${meta?.fileName || course.syllabusName || "结构化大纲"}`,
    "",
  ];
  if (course.syllabusSummary) {
    lines.push("### 课程简介与大纲摘要", "", course.syllabusSummary, "");
  }
  lines.push("### 课程目标");
  if (course.goals.length > 0) {
    for (const g of course.goals) {
      lines.push(`- **${g.id}**：${g.name}`);
    }
  } else {
    lines.push("- 暂未提取课程目标");
  }
  if (meta?.textPreview) {
    lines.push("", "### 原文内容摘录", "", meta.textPreview);
  }
  return lines.join("\n");
}

export function buildSyllabusBundleMarkdown(params: {
  majorName: string;
  cycleName: string;
  version: string;
  courses: CourseSyllabusInfo[];
  storedMap: Map<string, StoredDocumentMeta>;
}): string {
  const included = params.courses.filter(
    (c) =>
      Boolean(c.syllabusName) ||
      c.goals.length > 0 ||
      params.storedMap.has(normalizeCourseName(c.name)),
  );
  const lines: string[] = [
    `# ${params.majorName}（${params.cycleName} · ${params.version}）课程教学大纲汇总`,
    "",
    `> 共收录 ${included.length} / ${params.courses.length} 门课程教学大纲 · 生成时间：${new Date().toLocaleString("zh-CN")}`,
    "",
    "## 目录",
    "",
    ...included.map(
      (c, idx) =>
        `${idx + 1}. 《${c.name}》教学大纲（${c.goals.length} 个课程目标）`,
    ),
    "",
    "---",
    "",
  ];

  for (const c of included) {
    const meta = params.storedMap.get(normalizeCourseName(c.name)) ?? null;
    lines.push(renderCourseSyllabusMarkdown(c, meta, "##"));
    lines.push("", "---", "");
  }

  return lines.join("\n");
}

export async function buildSyllabusBundleZip(
  params: {
    workspaceId: string;
    cycleId: string;
    majorName: string;
    cycleName: string;
    version: string;
    courses: CourseSyllabusInfo[];
  },
  rootDir = DEFAULT_ROOT,
): Promise<{ buffer: Buffer; includedCount: number }> {
  const storedList = await listCycleSyllabusDocuments(
    params.workspaceId,
    params.cycleId,
    rootDir,
  );
  const storedMap = new Map<string, StoredDocumentMeta>();
  for (const m of storedList) {
    if (m.courseName) {
      storedMap.set(normalizeCourseName(m.courseName), m);
    }
  }

  const files: Record<string, Uint8Array> = {};
  const usedNames = new Set<string>();
  let includedCount = 0;

  for (let i = 0; i < params.courses.length; i++) {
    const c = params.courses[i];
    const norm = normalizeCourseName(c.name);
    const meta = storedMap.get(norm);
    const hasData = Boolean(meta || c.syllabusName || c.goals.length > 0);
    if (!hasData) continue;
    includedCount++;

    const stored = meta
      ? await readAccreditationDocument(
          {
            workspaceId: params.workspaceId,
            cycleId: params.cycleId,
            kind: "syllabus",
            courseName: c.name,
          },
          rootDir,
        )
      : null;

    const indexPrefix = String(includedCount).padStart(2, "0");
    if (stored) {
      let entryName = `${indexPrefix}_${safeDownloadName(stored.meta.fileName, ".bin")}`;
      if (usedNames.has(entryName)) {
        entryName = `${indexPrefix}_${safeDownloadName(c.name, "")}_${safeDownloadName(stored.meta.fileName, ".bin")}`;
      }
      usedNames.add(entryName);
      files[entryName] = new Uint8Array(stored.buffer);
    } else {
      const md = renderCourseSyllabusMarkdown(c, null, "#");
      const entryName = `${indexPrefix}_${safeDownloadName(`${c.name}-教学大纲`, ".md")}`;
      usedNames.add(entryName);
      files[entryName] = strToU8(md);
    }
  }

  // 同时在压缩包根目录附带一份汇总目录 Markdown，方便查阅
  const bundleMd = buildSyllabusBundleMarkdown({
    majorName: params.majorName,
    cycleName: params.cycleName,
    version: params.version,
    courses: params.courses,
    storedMap,
  });
  files[`00_${safeDownloadName(`${params.cycleName}-教学大纲汇总目录`, ".md")}`] =
    strToU8(bundleMd);

  const zipped = zipSync(files, { level: 6 });
  return { buffer: Buffer.from(zipped), includedCount };
}

function extractGoalsFromSection(
  sectionText: string,
): Array<{ id: string; name: string }> {
  const goals: Array<{ id: string; name: string }> = [];
  const seen = new Set<string>();
  const lines = sectionText.split(/\r?\n/u);
  const pattern =
    /^(?:[-*•]\s*)?(?:\*\*)?(?:课程目标|目标|OBJ|CO)\s*(\d+(?:\.\d+)?)(?:\*\*)?\s*[：:.\-、\s]+(.{3,260})$/iu;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = line.match(pattern);
    if (!match) continue;
    const rawNum = match[1].replace(/[^\d.]/gu, "");
    const id = `OBJ${rawNum}`;
    const desc = match[2].trim().replace(/\*\*$/u, "");
    if (!seen.has(id) && desc.length >= 3) {
      seen.add(id);
      goals.push({ id, name: desc.slice(0, 280) });
    }
    if (goals.length >= 12) break;
  }
  return goals;
}

/**
 * 将整本《课程教学大纲汇总》按课程章节自动切分并匹配到本年度支撑课程。
 * 既兼容系统生成的 Markdown 汇总，也兼容 Word/PDF 提取的《课程名》教学大纲、课程名称：xxx 等常见标题格式。
 */
export function splitSyllabusBundleText(
  rawText: string,
  knownCourses: string[],
): SplitSyllabusItem[] {
  const text = rawText.replace(/\r\n/gu, "\n").trim();
  if (!text) return [];

  const normalizedKnown = knownCourses.map((name) => ({
    name,
    norm: normalizeCourseName(name),
  }));

  const findBestCourse = (candidate: string): string => {
    const cleaned = candidate
      .replace(/[《》【】\[\]()（）]/gu, "")
      .replace(/(?:课程)?教学大纲.*$/u, "")
      .replace(/^(?:第?[一二三四五六七八九十\d]+[章节部分、.\s]*)/u, "")
      .trim();
    const cNorm = normalizeCourseName(cleaned);
    if (!cNorm) return "";
    const exact = normalizedKnown.find((k) => k.norm === cNorm);
    if (exact) return exact.name;
    const partial = normalizedKnown.find(
      (k) =>
        k.norm.length >= 2 &&
        (cNorm.includes(k.norm) || k.norm.includes(cNorm)),
    );
    return partial?.name ?? "";
  };

  const lines = text.split("\n");
  const boundaries: Array<{
    lineIndex: number;
    sectionTitle: string;
    detectedCourseName: string;
    matchedCourse: string;
  }> = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.length > 100) continue;

    // 跳过目录行（如 "1. 《数据结构》教学大纲（3 个课程目标）"）
    if (/^\d+\.\s*《.+》教学大纲（\d+\s*个课程目标）/u.test(line)) continue;

    let candidate = "";
    const mdHeading = line.match(/^#{1,3}\s*《?([^》\n]{2,60}?)》?\s*(?:课程)?教学大纲$/u);
    const bookHeading = line.match(/^《([^》]{2,60})》\s*(?:课程)?教学大纲/u);
    const labelHeading = line.match(/^(?:[-*]\s*)?(?:\*\*)?课程名称(?:\*\*)?\s*[：:]\s*(.{2,60})$/u);
    const numberedHeading = line.match(
      /^(?:第?[一二三四五六七八九十\d]+[、.\s]+)?(.{2,50}?)\s*(?:课程)?教学大纲$/u,
    );

    if (mdHeading) candidate = mdHeading[1];
    else if (bookHeading) candidate = bookHeading[1];
    else if (labelHeading) candidate = labelHeading[1];
    else if (numberedHeading) candidate = numberedHeading[1];

    if (!candidate) continue;
    const matched = findBestCourse(candidate);
    const detected = candidate
      .replace(/[《》*]/gu, "")
      .replace(/(?:课程)?教学大纲$/u, "")
      .trim();

    // 避免同一课程的标题行与紧随其后的「课程名称：xxx」行重复分段
    const prev = boundaries[boundaries.length - 1];
    if (
      prev &&
      i - prev.lineIndex <= 4 &&
      ((matched && prev.matchedCourse === matched) ||
        normalizeCourseName(detected) ===
          normalizeCourseName(prev.detectedCourseName))
    ) {
      continue;
    }

    boundaries.push({
      lineIndex: i,
      sectionTitle: line.replace(/^#+\s*/u, ""),
      detectedCourseName: detected,
      matchedCourse: matched,
    });
  }

  // 按匹配结果切片，同一课程如多次出现则取内容更完整的一段
  const items: SplitSyllabusItem[] = [];
  const seenMatched = new Set<string>();

  for (let b = 0; b < boundaries.length; b++) {
    const start = boundaries[b].lineIndex;
    const end = b + 1 < boundaries.length ? boundaries[b + 1].lineIndex : lines.length;
    const content = lines.slice(start, end).join("\n").trim();
    if (content.length < 15) continue;

    const matchedCourse = boundaries[b].matchedCourse;
    if (matchedCourse && seenMatched.has(matchedCourse)) continue;
    if (matchedCourse) seenMatched.add(matchedCourse);

    const goals = extractGoalsFromSection(content);
    const summaryLines = content
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("#") && !l.startsWith("---"))
      .slice(0, 3)
      .join(" ");

    items.push({
      detectedCourseName: boundaries[b].detectedCourseName,
      matchedCourse,
      sectionTitle: boundaries[b].sectionTitle,
      summary: summaryLines.slice(0, 260),
      content,
      goals,
    });
  }

  return items;
}
