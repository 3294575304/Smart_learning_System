import { strFromU8, unzipSync } from "fflate";

export interface ApplicationFormSupport {
  course: string;
  weight: number;
  originalWeight: number;
  level?: "H" | "M" | "L" | "待核对";
  page?: number;
  goals: Array<{ id: string; weight: number }>;
}

export interface ApplicationFormPoint {
  id: string;
  description: string;
  page?: number;
  supports: ApplicationFormSupport[];
}

export interface ApplicationFormCourse {
  name: string;
  teacher: string;
  teacherId: string;
  goals: Array<{ id: string; name: string }>;
}

export interface ApplicationFormCourseScore {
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

export interface ApplicationFormReferenceReq {
  id: number;
  name: string;
  value: number;
}

export interface ParsedApplicationFormResult {
  documentMode: "plan" | "application_weighted" | "application_unweighted";
  usedAI: boolean;
  source: string;
  schoolName?: string;
  name?: string;
  version?: string;
  threshold?: number;
  requirements: string[];
  points: ApplicationFormPoint[];
  courses: ApplicationFormCourse[];
  extractedCourseScores: ApplicationFormCourseScore[];
  referenceReport?: ApplicationFormReferenceReq[];
  anomalies: string[];
  diagnosticNote: string;
}

interface XmlTableCell {
  text: string;
  vMergeCont: boolean;
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/gu, "&")
    .replace(/&lt;/gu, "<")
    .replace(/&gt;/gu, ">")
    .replace(/&quot;/gu, '"')
    .replace(/&apos;/gu, "'");
}

function extractCellText(tcXml: string): string {
  const paras = [...tcXml.matchAll(/<w:p\b[\s\S]*?<\/w:p>/gu)].map((p) =>
    [...p[0].matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/gu)]
      .map((t) => decodeXmlEntities(t[1]))
      .join(""),
  );
  return paras
    .join("\n")
    .replace(/\r/gu, "")
    .replace(/\u00A0/gu, " ")
    .trim();
}

export function parseDocxTables(buffer: Buffer): {
  fullText: string;
  tables: XmlTableCell[][][];
} | null {
  try {
    const files = unzipSync(new Uint8Array(buffer),{filter: entry=>entry.name==="word/document.xml" && entry.originalSize<=64*1024*1024});
    const docEntry = files["word/document.xml"];
    if (!docEntry) return null;
    const xml = strFromU8(docEntry);
    const fullText = [...xml.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/gu)]
      .map((m) => decodeXmlEntities(m[1]))
      .join("");

    const tables: XmlTableCell[][][] = [];
    for (const tblMatch of xml.matchAll(/<w:tbl\b[\s\S]*?<\/w:tbl>/gu)) {
      const rows: XmlTableCell[][] = [];
      for (const trMatch of tblMatch[0].matchAll(/<w:tr\b[\s\S]*?<\/w:tr>/gu)) {
        const cells: XmlTableCell[] = [];
        for (const tcMatch of trMatch[0].matchAll(
          /<w:tc\b[\s\S]*?<\/w:tc>/gu,
        )) {
          const tcXml = tcMatch[0];
          const vMerge = /<w:vMerge\b([^>]*)\/?>/u.exec(tcXml);
          const isRestart = Boolean(vMerge && /val="restart"/u.test(vMerge[1]));
          const vMergeCont = Boolean(vMerge && !isRestart);
          cells.push({
            text: extractCellText(tcXml),
            vMergeCont,
          });
        }
        if (cells.length > 0) rows.push(cells);
      }
      if (rows.length > 0) tables.push(rows);
    }
    return { fullText, tables };
  } catch {
    return null;
  }
}

function cleanRequirementTitle(raw: string, fallbackIndex: number): string {
  const flat = raw.replace(/\s+/gu, " ").trim();
  const stripped = flat
    .replace(/^毕业要求\s*\d{1,2}\s*[-－.．、:：]?\s*/u, "")
    .replace(/^\d{1,2}\s*[.．、\-－]\s*/u, "")
    .trim();
  if (!stripped) return `毕业要求 ${fallbackIndex}`;
  return stripped.slice(0, 260);
}

function normalizeCourseName(raw: string): string {
  return raw
    .replace(/\s+/gu, "")
    .replace(/^[\d.．、]+/u, "")
    .replace(/[/／:：]+$/u, "")
    .trim()
    .slice(0, 120);
}

function parseCourseAndGoalEntry(rawBlock: string): {
  courseName: string;
  goalId: string;
  goalName: string;
} | null {
  const text = rawBlock.replace(/\s+/gu, " ").trim();
  if (!text) return null;

  // 格式 1（金陵科技学院）：「线性代数与空间解析几何/课程目标1：...」或「电子技术基础/针对课程目标1：...」
  const slashMatch = text.match(
    /^(.{2,70}?)\s*[/／]\s*(?:针对)?课程目标\s*(\d{1,2})\s*[:：“"（(]?\s*(.*)$/u,
  );
  if (slashMatch) {
    const courseName = normalizeCourseName(slashMatch[1]);
    const goalNum = slashMatch[2];
    const desc = slashMatch[3].replace(/[”"）)]$/u, "").trim();
    return {
      courseName,
      goalId: `OBJ-${goalNum}`,
      goalName: (desc || `课程目标 ${goalNum}`).slice(0, 240),
    };
  }

  // 格式 2（南京工程学院）：「数值计算方法课程目标1：...」
  const inlineMatch = text.match(
    /^(.{2,60}?)\s*(?:针对)?课程目标\s*(\d{1,2})\s*[:：]?\s*(.*)$/u,
  );
  if (inlineMatch) {
    const courseName = normalizeCourseName(inlineMatch[1]);
    const goalNum = inlineMatch[2];
    const desc = inlineMatch[3].trim();
    return {
      courseName,
      goalId: `OBJ-${goalNum}`,
      goalName: (desc || `课程目标 ${goalNum}`).slice(0, 240),
    };
  }

  // 格式 3：仅课程名（无分目标描述，如「大学物理AⅠ,AⅡ」「中国近现代史纲要」）
  const courseOnly = normalizeCourseName(text.split(/[：:]/u)[0] ?? text);
  if (courseOnly.length >= 2) {
    return {
      courseName: courseOnly,
      goalId: "OBJ-1",
      goalName: `${courseOnly} 课程综合目标`,
    };
  }
  return null;
}

/**
 * 拆分单个单元格中合并写入的多门课程（例如南京工程学院表 4 中偶见两门课程同处一格）
 */
function splitCourseEntries(sourceText: string): Array<{
  courseName: string;
  goalId: string;
  goalName: string;
}> {
  const cleaned = sourceText.trim();
  if (!cleaned) return [];

  // 检测单元格内是否存在多处「课程名 + 课程目标N」
  const markerMatches = [
    ...cleaned.matchAll(
      /(?:^|\n)\s*[^\n]{2,55}?(?:[/／]\s*)?(?:针对)?课程目标\s*\d{1,2}\s*[:：“"]/gu,
    ),
  ];

  if (markerMatches.length >= 2) {
    const entries: Array<{
      courseName: string;
      goalId: string;
      goalName: string;
    }> = [];
    for (let i = 0; i < markerMatches.length; i++) {
      const start = markerMatches[i].index ?? 0;
      const end =
        i + 1 < markerMatches.length
          ? (markerMatches[i + 1].index ?? cleaned.length)
          : cleaned.length;
      const parsed = parseCourseAndGoalEntry(cleaned.slice(start, end));
      if (parsed) entries.push(parsed);
    }
    if (entries.length > 0) return entries;
  }

  const single = parseCourseAndGoalEntry(cleaned);
  return single ? [single] : [];
}

function extractWeightFromFormula(evalText: string): number | null {
  const compact = evalText.replace(/\s+/gu, "");
  // 匹配公式末尾的 *0.1（权重） / *0.2(权重) / ×0.3（权重）
  const matches = [
    ...compact.matchAll(
      /[*×](0(?:\.\d{1,4})?|1(?:\.0{1,4})?)[（(]权重[)）]/gu,
    ),
  ];
  if (matches.length > 0) {
    const val = Number(matches[matches.length - 1][1]);
    if (Number.isFinite(val) && val > 0 && val <= 1) {
      return Number(val.toFixed(4));
    }
  }
  return null;
}

function extractScoresFromEval(
  evalText: string,
  resultText: string,
): number[] {
  const combined = `${evalText}\n${resultText}`;
  const found: number[] = [];
  for (const m of combined.matchAll(
    /(?:定量评价|评价值)\s*[:：]\s*(0\.\d{1,6}|1(?:\.0{1,6})?)/gu,
  )) {
    const v = Number(m[1]);
    if (Number.isFinite(v) && v >= 0 && v <= 1) {
      found.push(v);
    }
  }
  return found;
}

function extractReferenceTable(
  tables: XmlTableCell[][][],
): ApplicationFormReferenceReq[] | undefined {
  const refTbl = tables.find((rows) => {
    const header = rows[0]?.map((c) => c.text.replace(/\s+/gu, "")) ?? [];
    return (
      header.some((h) => h.includes("毕业要求")) &&
      header.some((h) => h.includes("达成值") || h.includes("评价值")) &&
      !header.some((h) => h.includes("观测点")) &&
      !header.some((h) => h.includes("问题序号"))
    );
  });
  if (!refTbl) return undefined;

  const list: ApplicationFormReferenceReq[] = [];
  for (let r = 1; r < refTbl.length; r++) {
    const cells = refTbl[r];
    if (!cells || cells.length < 2) continue;
    const label = cells[0].text.replace(/\s+/gu, " ").trim();
    const numMatch = label.match(/^(\d{1,2})\s*[.．、\-－]?\s*(.*)$/u);
    const raw = cells[1].text.replace(/\s+/gu, "");
    if (!raw) continue;
    const val = Number(raw);
    if (numMatch && Number.isFinite(val) && val >= 0 && val <= 1) {
      list.push({
        id: Number(numMatch[1]),
        name: numMatch[2].trim() || label,
        value: val,
      });
    }
  }
  return list.length > 0 ? list : undefined;
}

/**
 * 专门解析《工程教育认证申请书》（2025/2026版）中的「学生毕业要求达成情况评价依据表」（表 4 / 表 5）：
 * - 自动兼容「带权重完整版」（如金陵科技学院表 5：公式末尾含 `*W（权重）` 且定量评价为加权贡献值 W×A，自动反算原始 A = 定量评价 / W）；
 * - 自动兼容「无权重原值版」（如南京工程学院表 4：评价数据为原始评价值 A，支撑权重保留 0% 待核对）；
 * - 同时提取学校、专业、版本、达标阈值、全部毕业要求、观测点、课程 OBJ 精确映射、课程得分与表 6 验算对照表。
 */
export function parseApplicationFormDocx(
  buffer: Buffer,
  fileName: string,
): ParsedApplicationFormResult | null {
  if (!/\.docx$/iu.test(fileName)) return null;
  const parsed = parseDocxTables(buffer);
  if (!parsed) return null;

  const { fullText, tables } = parsed;

  // 1. 定位「学生毕业要求达成情况评价依据表」（表 4 / 表 5）
  const evalTable = tables.find((rows) => {
    if (rows.length < 2) return false;
    const header = rows[0].map((c) => c.text.replace(/\s+/gu, ""));
    return (
      header.some((h) => h.includes("毕业要求")) &&
      header.some((h) => h.includes("观测点")) &&
      header.length >= 4
    );
  });
  if (!evalTable) return null;

  // 2. 提取基本信息（学校、专业、年份版本、达标阈值）
  let schoolName: string | undefined;
  let majorName: string | undefined;
  const infoTable = tables.find((rows) =>
    rows[0]?.some((c) => c.text.includes("申请学校")),
  );
  if (infoTable) {
    for (const row of infoTable) {
      for (let i = 0; i < row.length - 1; i++) {
        const key = row[i].text.replace(/\s+/gu, "");
        const val = row[i + 1].text.replace(/\s+/gu, " ").trim();
        if (key === "申请学校" && val) schoolName = val;
        if (key === "申请专业" && val) majorName = val;
      }
    }
  }

  const versionMatch =
    fileName.match(/(20\d{2})\s*版/u) ??
    fullText.match(/（(20\d{2})\s*版）/u) ??
    fullText.match(/(20\d{2})\s*届/u);
  const version = versionMatch ? `${versionMatch[1]}版` : "2026版";

  const thresholdMatch = fullText.match(
    /(?:达成|达标|评价)?阈值\s*(?:为|是|:|：)?\s*(0\.\d{1,3})/u,
  );
  const threshold = thresholdMatch ? Number(thresholdMatch[1]) : undefined;

  // 3. 逐行扫描评价依据表，处理垂直合并单元格与续表表头
  const reqMap = new Map<number, string>();
  const pointMap = new Map<
    string,
    {
      id: string;
      description: string;
      supports: Array<{
        course: string;
        weight: number;
        goalId: string;
        goalName: string;
        teacher: string;
        rawScore: number | null;
        hasExplicitWeight: boolean;
      }>;
    }
  >();

  let currentReqNo = 0;
  let currentPointId = "";
  let explicitWeightRows = 0;
  let totalSupportRows = 0;

  for (let r = 1; r < evalTable.length; r++) {
    const row = evalTable[r];
    if (!row || row.length < 4) continue;

    const c0 = row[0];
    const c1 = row[1];
    const c2 = row[2];
    const c3 = row[3];
    const c4 = row[4];
    const c5 = row[5];

    const col0Text = c0.text.replace(/\s+/gu, " ").trim();
    const col1Text = c1.text.replace(/\s+/gu, " ").trim();
    const col2Text = c2.text.trim();
    const col3Text = c3.text.trim();
    const col4Text = c4?.text.trim() ?? "";
    const col5Text = c5?.text.replace(/\s+/gu, " ").trim() ?? "";

    // 跳过跨页「续表」重复表头与空行
    if (
      col0Text.includes("专业毕业要求") ||
      col1Text === "观测点" ||
      col2Text.includes("课程名称") ||
      col2Text.includes("数据来源")
    ) {
      continue;
    }
    if (!col2Text && !col3Text && !col4Text) continue;

    // 解析毕业要求列
    if (!c0.vMergeCont && col0Text) {
      const reqMatch = col0Text.match(
        /^(?:毕业要求\s*)?(\d{1,2})\s*[-－.．、:：]?\s*(.*)$/u,
      );
      if (reqMatch) {
        currentReqNo = Number(reqMatch[1]);
        if (!reqMap.has(currentReqNo)) {
          reqMap.set(
            currentReqNo,
            cleanRequirementTitle(col0Text, currentReqNo),
          );
        }
      }
    }

    // 解析观测点列
    if (!c1.vMergeCont && col1Text) {
      const ptMatch = col1Text.match(/^(\d{1,2})\s*[-－.]\s*(\d{1,2})\s*(.*)$/u);
      if (ptMatch) {
        const reqNum = Number(ptMatch[1]);
        const pid = `${reqNum}-${Number(ptMatch[2])}`;
        currentReqNo = reqNum;
        currentPointId = pid;
        if (!reqMap.has(reqNum)) {
          reqMap.set(reqNum, `毕业要求 ${reqNum}`);
        }
        if (!pointMap.has(pid)) {
          pointMap.set(pid, {
            id: pid,
            description: ptMatch[3].trim() || `观测点 ${pid}`,
            supports: [],
          });
        }
      }
    }

    if (!currentPointId) continue;
    const ptBucket = pointMap.get(currentPointId);
    if (!ptBucket) continue;

    const entries = splitCourseEntries(col2Text);
    if (entries.length === 0) continue;

    const weight = extractWeightFromFormula(col3Text);
    const scores = extractScoresFromEval(col3Text, col4Text);

    for (let idx = 0; idx < entries.length; idx++) {
      const entry = entries[idx];
      const extractedVal = scores[idx] ?? scores[0] ?? null;
      const hasExplicitWeight = weight !== null && weight > 0;
      if (hasExplicitWeight) explicitWeightRows += 1;
      totalSupportRows += 1;

      // 关键区分：
      // 1) 若公式含 `*W（权重）` 且定量评价数值 <= W + 0.005，则定量评价为加权贡献 W×A，需反算 A = 定量评价 / W
      // 2) 否则（如表 4 无权重），评价值本身就是原始达成度 A
      let rawScore: number | null = extractedVal;
      if (hasExplicitWeight && extractedVal !== null) {
        if (extractedVal <= weight + 0.005) {
          rawScore = Math.min(1, Math.max(0, Number((extractedVal / weight).toFixed(4))));
        } else {
          rawScore = Math.min(1, Math.max(0, Number(extractedVal.toFixed(4))));
        }
      }

      ptBucket.supports.push({
        course: entry.courseName,
        weight: hasExplicitWeight ? weight : 0,
        goalId: entry.goalId,
        goalName: entry.goalName,
        teacher: col5Text,
        rawScore,
        hasExplicitWeight,
      });
    }
  }

  if (pointMap.size === 0 || totalSupportRows === 0) return null;

  const isWeighted = explicitWeightRows >= Math.ceil(totalSupportRows * 0.5);
  const documentMode = isWeighted
    ? "application_weighted"
    : "application_unweighted";

  // 4. 汇总毕业要求、观测点、课程目标库与课程得分库
  const maxReq = Math.max(...reqMap.keys(), 1);
  const requirements: string[] = [];
  for (let i = 1; i <= maxReq; i++) {
    requirements.push(reqMap.get(i) ?? `毕业要求 ${i}`);
  }

  const courseRegistry = new Map<
    string,
    {
      name: string;
      teacher: string;
      goals: Map<string, string>;
      scores: Map<string, number[]>;
    }
  >();

  const anomalies: string[] = [];
  const points: ApplicationFormPoint[] = [];

  for (const pt of pointMap.values()) {
    // 合并同一观测点下偶发的同名课程（若同一门课的多个 OBJ 同时支撑同一观测点，则合并其权重与 goals）
    const byCourse = new Map<
      string,
      {
        course: string;
        weight: number;
        hasExplicitWeight: boolean;
        goals: Array<{ id: string; weight: number }>;
      }
    >();

    for (const sup of pt.supports) {
      let cEntry = courseRegistry.get(sup.course);
      if (!cEntry) {
        cEntry = {
          name: sup.course,
          teacher: sup.teacher,
          goals: new Map(),
          scores: new Map(),
        };
        courseRegistry.set(sup.course, cEntry);
      } else if (!cEntry.teacher && sup.teacher) {
        cEntry.teacher = sup.teacher;
      }
      if (!cEntry.goals.has(sup.goalId)) {
        cEntry.goals.set(sup.goalId, sup.goalName);
      }
      if (sup.rawScore !== null) {
        const arr = cEntry.scores.get(sup.goalId) ?? [];
        arr.push(sup.rawScore);
        cEntry.scores.set(sup.goalId, arr);
      }

      const existing = byCourse.get(sup.course);
      if (!existing) {
        byCourse.set(sup.course, {
          course: sup.course,
          weight: sup.weight,
          hasExplicitWeight: sup.hasExplicitWeight,
          goals: [{ id: sup.goalId, weight: 1 }],
        });
      } else {
        existing.weight = Number((existing.weight + sup.weight).toFixed(4));
        if (!existing.goals.some((g) => g.id === sup.goalId)) {
          existing.goals.push({ id: sup.goalId, weight: 1 });
        }
      }
    }

    const supports: ApplicationFormSupport[] = [...byCourse.values()].map(
      (item) => {
        // 若同一课程多个 OBJ 共同支撑该观测点，默认等分内部 α（总和严格为 1）
        const count = item.goals.length;
        const base = Math.floor(100 / count) / 100;
        const rem = Number((1 - base * count).toFixed(2));
        const normalizedGoals =
          count === 1
            ? [{ id: item.goals[0].id, weight: 1 }]
            : item.goals.map((g, gi) => ({
                id: g.id,
                weight: Number((gi === 0 ? base + rem : base).toFixed(2)),
              }));

        return {
          course: item.course,
          weight: item.weight,
          originalWeight: item.weight,
          level: item.hasExplicitWeight ? undefined : "待核对",
          goals: normalizedGoals,
        };
      },
    );

    const sum = supports.reduce((acc, s) => acc + s.weight, 0);
    if (Math.abs(sum - 1) > 1e-6) {
      anomalies.push(
        `观测点 ${pt.id} 原文档支撑权重合计为 ${sum.toFixed(2)}（≠ 1.00），请核对并微调。`,
      );
    }

      points.push({
        id: pt.id,
        description: pt.description.slice(0, 2900),
        supports,
      });
  }

  // 5. 构建课程列表与步骤 3 预载的 OBJ 得分列表
  const courses: ApplicationFormCourse[] = [];
  const extractedCourseScores: ApplicationFormCourseScore[] = [];

  for (const cEntry of courseRegistry.values()) {
    const sortedGoals = [...cEntry.goals.entries()]
      .sort(([a], [b]) => {
        const na = Number(a.replace(/\D/gu, "")) || 0;
        const nb = Number(b.replace(/\D/gu, "")) || 0;
        return na - nb;
      })
      .map(([id, name]) => ({ id, name }));

      courses.push({
        name: cEntry.name,
        teacher: cEntry.teacher.slice(0, 100),
        teacherId: "",
        goals: sortedGoals,
      });

    const objectives = sortedGoals
      .map((g) => {
        const vals = cEntry.scores.get(g.id);
        if (!vals || vals.length === 0) return null;
        const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
        return {
          id: g.id,
          name: g.name,
          score: Number(avg.toFixed(4)),
          alpha: 0,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    if (objectives.length === sortedGoals.length && objectives.length > 0) {
      extractedCourseScores.push({
        usedAI: false,
        courseName: cEntry.name,
        summary: isWeighted
          ? `从《${fileName}》表 5 自动反算 ${objectives.length} 项 OBJ 原始达成度（A = 定量评价 ÷ 权重）。`
          : `从《${fileName}》表 4 提取 ${objectives.length} 项 OBJ 原始评价值。`,
        objectives,
      });
    }
  }

  const referenceReport = extractReferenceTable(tables);

  // 培养方案也可附带评价依据表。权重只决定计算方式，不能标识文档类型。
  const title = fullText.slice(0, 500).replace(/\s+/gu, "");
  const explicitForm = /申请书/u.test(fileName) || /认证申请书/u.test(title) || Boolean(infoTable);
  const isPlan = !/申请书/u.test(fileName) && (
    /培养方案/u.test(fileName) ||
    (!explicitForm && (/培养方案/u.test(title) || (!extractedCourseScores.length && !referenceReport?.length)))
  );
  if (isPlan) {
    return {
      documentMode: "plan",
      usedAI: false,
      source: fileName.slice(0, 500),
      name: majorName?.slice(0, 100),
      version,
      threshold,
      requirements,
      points: points.map(point => ({
        ...point,
        supports: point.supports.map(s => ({ ...s, goals: [] })),
      })),
      courses: courses.map(course => ({ ...course, goals: [] })),
      extractedCourseScores: [],
      anomalies,
      diagnosticNote: "已识别培养方案，请继续上传教学大纲和课程质量报告。",
    };
  }
  const diagnosticNote = isWeighted
    ? `已识别为《工程教育认证申请书（带权重完整版）》，精准提取 ${requirements.length} 项毕业要求、${points.length} 个观测点、${courses.length} 门支撑课程（含全部 OBJ 精确映射）并自动反算 ${extractedCourseScores.length} 门课程原始达成度预载至步骤 3${threshold ? `，同步识别达标阈值 ${threshold.toFixed(2)}` : ""}${anomalies.length > 0 ? `；同时检出原文 ${anomalies.length} 处权重合计偏差，请在步骤 4 定位微调` : "，全部权重校验通过"}。`
    : `已识别为《工程教育认证申请书（表 4 无权重原值版）》，精准提取 ${requirements.length} 项毕业要求、${points.length} 个观测点、${courses.length} 门课程（含 OBJ 映射），并将 ${extractedCourseScores.length} 门课程评价值预载至步骤 3。因表 4 原文未提供跨课程支撑权重 W，系统按防编造原则保留 0%，您可在步骤 4 使用「一键均分初值」或逐项微调补齐权重。`;

  return {
    documentMode,
    usedAI: false,
    source: `${fileName}（认证申请书表格结构化解析）`.slice(0, 500),
    schoolName,
    name: majorName?.slice(0, 100),
    version: version.slice(0, 100),
    threshold,
    requirements,
    points,
    courses,
    extractedCourseScores,
    referenceReport,
    anomalies,
    diagnosticNote,
  };
}
