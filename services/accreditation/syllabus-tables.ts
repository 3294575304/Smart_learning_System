import { parseDocxTables } from "./application-form-parser";
import type { SyllabusEntry } from "./schemas";
import type { ParsedTrainingPlanResult } from "./ai-parser";

const clean = (s: string) => s.normalize("NFKC").replace(/\s+/g, "");
export function readSyllabi(buffer: Buffer, file: string) {
  const tables = parseDocxTables(buffer)?.tables ?? [];
  const entries: SyllabusEntry[] = [];
  let course = file.replace(/\.docx$/i, "");
  for (const [header, ...rows] of tables) {
    const labels = header.map((c) => clean(c.text));
    if (labels[0]?.startsWith("课程名称") && header[1]?.text) {
      course = header[1].text.trim();
      continue;
    }
    const col = labels.findIndex(
      (x) => /指标点|观测点|毕业要求/.test(x) && !x.includes("课程目标"),
    );
    const desc = labels.findIndex((x) => x.includes("课程目标"));
    if (col < 0 || desc < 0) continue;
    const targets: SyllabusEntry["targets"] = [];
    let evidence = "";
    for (const row of rows) {
      if (row.some((c) => c.text.includes("支撑专业思政指标点"))) break;
      const cell = row[col];
      if (!cell?.vMergeCont) evidence = cell?.text ?? "";
      const num = clean(row[0].text).match(
        /^(?:OBJ[-_]?|课程目标|目标)?(\d+(?:\.\d+)?)/i,
      )?.[1];
      if (!num) continue;
      const id = "OBJ-" + num;
      const points = [
        ...new Set(
          Array.from(
            clean(evidence).matchAll(
              /(?:^|指标点|指标|Objective|观测点|毕业要求|[、,;:])(\d{1,2})[.－—-](\d{1,2})(?!\d)/g,
            ),
            (m) => m[1] + "-" + m[2],
          ),
        ),
      ];
      targets.push({
        id,
        name: (row[desc]?.text || id).slice(0, 300),
        points,
        evidence: evidence.slice(0, 1000),
      });
    }
    if (targets.length) entries.push({ file, course, targets });
  }
  return entries;
}

// 只处理纯等级矩阵。带数值的方案继续走既有权重提取流程。
export function readGradeMatrix(
  buffer: Buffer,
  file: string,
): ParsedTrainingPlanResult | null {
  const doc = parseDocxTables(buffer);
  if (!doc || /支撑权重|权重系数|达标阈值|达成阈值/.test(doc.fullText))
    return null;
  const matrix = doc.tables.find(
    (t) =>
      t[0]?.[0]?.text === "毕业要求" &&
      t[1]?.[0]?.text === "课程" &&
      t[1].slice(1).every((x) => /^\d+\.\d+$/.test(x.text)),
  );
  if (
    !matrix ||
    matrix.length < 3 ||
    matrix
      .slice(2)
      .some(
        (r) =>
          r.length !== matrix[1].length ||
          r.slice(1).some((c) => !/^([HML])?$/.test(c.text)),
      )
  )
    return null;
  const requirements = matrix[0]
    .slice(1)
    .map((c) => c.text.replace(/^\d+\s*[-.、]\s*/, ""));
  const descriptions = doc.tables.find((t) =>
    t[0]?.[1]?.text.includes("指标点描述"),
  );
  const names = new Set<string>();
  const points = matrix[1].slice(1).map((cell, i) => {
    const supports = matrix.slice(2).flatMap((r) => {
      const level = r[i + 1].text as "H" | "M" | "L";
      if (!level) return [];
      const course = r[0].text;
      names.add(course);
      return [{ course, level, weight: 0, originalWeight: 0, goals: [] }];
    });
    return {
      id: cell.text.replace(".", "-"),
      description:
        descriptions?.find(
          (r) => r[1]?.text.match(/^\d+\.\d+/)?.[0] === cell.text,
        )?.[1].text ?? cell.text,
      supports,
    };
  });
  if (!points.length || points.some((p) => !p.supports.length)) return null;
  return {
    source: file,
    usedAI: false,
    requirements,
    points,
    courses: [...names].map((name) => ({
      name,
      teacher: "",
      teacherId: "",
      goals: [],
    })),
    anomalies: points.map((p) => p.id + " 只有支撑等级，请核定课程权重。"),
    diagnosticNote:
      "方案仅含 H/M/L 等级，保留当前达标阈值。请在第四步补充课程权重。",
  };
}
