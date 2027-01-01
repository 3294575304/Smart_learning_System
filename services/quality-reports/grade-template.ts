import { z } from "zod";
import {
  columnNameFromIndex,
  parseSpreadsheetWorkbook,
  parsedRowValues,
  type ParsedSpreadsheetSheet,
} from "@/services/student-imports/spreadsheet-parser";
import { QualityReportOperationError } from "./errors";
import { reportTotal } from "./grade-summary";
import { writeWorkbook } from "./xlsx-writer";
import type { QualityReportSourceSnapshot } from "./schemas";
import { studentRosterMimeTypes } from "@/services/course-files/config";

const index = z.number().int().min(0).max(255);
export const mappingSchema = z
  .object({ studentNo: index, name: index, score: index })
  .refine((m) => new Set(Object.values(m)).size === 3, "请选择三个不同的列。");
export const suggestionSchema = z.object({
  studentNo: index.nullable(),
  name: index.nullable(),
  score: index.nullable(),
  confidence: z.number().min(0).max(1),
});
export type GradeColumns = z.infer<typeof mappingSchema>;
type Student = Pick<
  QualityReportSourceSnapshot["students"][number],
  "studentNo" | "displayName" | "status" | "totalScore"
>;

export async function readGradeTemplate(file: File) {
  const ext = file.name.split(".").pop()?.toLowerCase();
  if (
    (ext !== "xls" && ext !== "xlsx") ||
    !file.size ||
    file.size > 5 * 1024 * 1024 ||
    (file.type &&
      file.type !== "application/octet-stream" &&
      !studentRosterMimeTypes[ext].has(file.type.split(";")[0] ?? ""))
  )
    throw new QualityReportOperationError(
      "请上传 5 MB 以内的 XLS 或 XLSX 成绩模板。",
    );
  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    const sheets = parseSpreadsheetWorkbook(ext, buffer).sheets.filter(
      (s) => !s.hidden && s.rows.length >= 2,
    );
    if (!sheets.length) throw new Error();
    return { buffer, sheets };
  } catch {
    throw new QualityReportOperationError(
      "无法读取成绩模板，请检查格式、加密状态或重新另存为 Excel。",
    );
  }
}

const idPattern =
  /学号|学生编号|学生代码|考号|学籍号|student(?:id|no|number)|^id$/i;
const namePattern = /姓名|学生名字|名字|(?:student)?name/i;
const scorePattern =
  /总评|最终|综合成绩|总成绩|总分|期末成绩|百分制|成绩|得分|分数|score|grade|mark/i;
const excluded = /类型|标识|等级|备注|状态|原因|说明|类别/;
const clean = (s: string) =>
  s.normalize("NFKC").replace(/\s/g, "").toLowerCase();
function rank(s: string) {
  if (excluded.test(s) || !scorePattern.test(s)) return 0;
  return /总评|最终|总成绩|总分|finalscore|overall/.test(s)
    ? 4
    : /100%|100\.0+%|^成绩$/.test(s)
      ? 3
      : 1;
}
export function locateHeader(sheets: ParsedSpreadsheetSheet[]) {
  let best = -1,
    sheet = 0,
    header = 1;
  sheets.forEach((s, i) =>
    s.rows.slice(0, 50).forEach((r) => {
      const cells = r.cells.map((c) => clean(c.value));
      const points =
        Number(cells.some((x) => idPattern.test(x))) * 5 +
        Number(cells.some((x) => namePattern.test(x))) * 5 +
        Number(cells.some((x) => rank(x))) +
        Number(cells.length >= 3);
      if (points > best) {
        best = points;
        sheet = i;
        header = r.rowNumber;
      }
    }),
  );
  return { sheet, header };
}
export function describeColumns(sheet: ParsedSpreadsheetSheet, header: number) {
  const row = sheet.rows.find((r) => r.rowNumber === header);
  if (!row || !sheet.rows.some((r) => r.rowNumber > header))
    throw new QualityReportOperationError("请选择有学生数据的表头行。");
  let width = 0;
  const counts = new Map<number, number>();
  for (const r of sheet.rows) {
    if (r.rowNumber > 10000)
      throw new QualityReportOperationError("模板行数过多，请清理多余行。");
    for (const c of r.cells) {
      if (c.value || c.hasFormula || r === row)
        width = Math.max(width, c.columnIndex + 1);
      if (r.rowNumber > header && (c.value.trim() || c.hasFormula))
        counts.set(c.columnIndex, (counts.get(c.columnIndex) ?? 0) + 1);
    }
  }
  if (
    width > 256 ||
    width < 3 ||
    width * (sheet.rows.at(-1)?.rowNumber ?? 0) > 300000
  )
    throw new QualityReportOperationError(
      "请使用包含学号、姓名及成绩列的精简工作表。",
    );
  const values = parsedRowValues(row);
  const columns = Array.from({ length: width }, (_, i) => ({
    label: columnNameFromIndex(i) + " · " + (values[i]?.slice(0, 60) || "空列"),
    filled: counts.get(i) ?? 0,
  }));
  const headers = columns.map((_, i) => clean(values[i] ?? ""));
  const studentNo = headers.findIndex((x) => idPattern.test(x)),
    name = headers.findIndex((x) => namePattern.test(x));
  const candidates = headers
    .map((x, i) => ({ i, rank: rank(x), count: columns[i]?.filled ?? 0 }))
    .filter((c) => c.rank > 0 && c.i !== studentNo && c.i !== name)
    .sort((a, b) => a.count - b.count || b.rank - a.rank);
  const score =
    candidates.length > 1 &&
    candidates[0]?.rank === candidates[1]?.rank &&
    candidates[0]?.count === candidates[1]?.count
      ? -1
      : (candidates[0]?.i ?? -1);
  // 只发送白名单中的表头词和列级计数，即使误选数据行为表头也不外发原文。
  const features = headers.map((s, index) => ({
    index,
    terms:
      s.match(
        /学号|学籍号|学生编号|学生代码|考号|姓名|名字|总评|最终|总分|总成绩|百分制|期末|平时|成绩|得分|分数|标识|类型|等级|备注|原因|状态|100(?:\.0+)?%|student|number|name|score|grade|mark|final|overall|id/gi,
      ) ?? [],
    filled: columns[index]?.filled,
  }));
  return { columns, features, mapping: { studentNo, name, score } };
}
export function previewGrades(
  sheet: ParsedSpreadsheetSheet,
  header: number,
  mapping: GradeColumns,
  students: Student[],
) {
  const { studentNo, name, score } = mapping;
  const roster = new Map<string, Student | null>();
  for (const s of students) {
    const no = s.studentNo.trim();
    roster.set(no, roster.has(no) ? null : s);
  }
  const rows = sheet.rows
    .filter((r) => r.rowNumber > header)
    .map((r) => {
      const cells = new Map(r.cells.map((c) => [c.columnIndex, c]));
      return {
        row: r.rowNumber,
        no: cells.get(studentNo)?.value.trim() ?? "",
        name: cells.get(name)?.value.trim() ?? "",
        target: cells.get(score),
        unsafe: [cells.get(studentNo), cells.get(name)].some(
          (c) => c?.hasFormula || c?.type === "error",
        ),
      };
    })
    .filter((r) => r.no || r.name);
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.no, (counts.get(r.no) ?? 0) + 1);
  return rows.map((r) => {
    const s = roster.get(r.no);
    const blocked = sheet.mergedRanges.some(
      (m) =>
        r.row >= m.startRow &&
        r.row <= m.endRow &&
        score >= m.startColumnIndex &&
        score <= m.endColumnIndex,
    );
    let reason = "";
    if (r.target?.hasFormula || r.target?.value.trim()) reason = "已有内容";
    else if (blocked) reason = "合并单元格";
    else if (
      !r.no ||
      !r.name ||
      r.unsafe ||
      /^\d+(\.\d+)?e[+-]?\d+$/i.test(r.no)
    )
      reason = "身份信息不完整";
    else if (counts.get(r.no) !== 1 || s === null) reason = "重复学号";
    else if (!s) reason = "未匹配学号";
    else if (clean(s.displayName) !== clean(r.name)) reason = "姓名不符";
    else if (s.status !== "SCORED" || s.totalScore === null)
      reason = "特殊状态或缺分";
    return {
      row: r.row,
      studentNo: r.no,
      name: r.name,
      existing: r.target?.value ?? "",
      reason,
      score:
        !reason && s?.totalScore != null ? reportTotal(s.totalScore) : null,
    };
  });
}
export function fillTemplate(
  sheet: ParsedSpreadsheetSheet,
  header: number,
  mapping: GradeColumns,
  preview: ReturnType<typeof previewGrades>,
) {
  const updates = new Map(
    preview.filter((r) => r.score !== null).map((r) => [r.row, r.score]),
  );
  const { columns } = describeColumns(sheet, header);
  const textScore = /文本|\btext\b/i.test(columns[mapping.score]?.label ?? "");
  const rows = Array.from({ length: sheet.rows.at(-1)?.rowNumber ?? 0 }, () =>
    Array.from(
      { length: columns.length },
      (): { value: string | number | null } => ({ value: null }),
    ),
  );
  for (const r of sheet.rows) {
    const target = rows[r.rowNumber - 1];
    if (!target) continue;
    for (const c of r.cells) {
      if (c.columnIndex >= columns.length) continue;
      target[c.columnIndex] = {
        value:
          c.type === "number" &&
          c.columnIndex !== mapping.studentNo &&
          c.value !== "" &&
          Number.isFinite(Number(c.value))
            ? Number(c.value)
            : c.value,
      };
    }
    const value = updates.get(r.rowNumber);
    if (value != null)
      target[mapping.score] = { value: textScore ? String(value) : value };
  }
  return writeWorkbook([
    {
      name: sheet.name,
      rows,
      widths: columns.map(() => 20),
      headerRows: header,
      merges: sheet.mergedRanges.map((m) => m.ref),
    },
  ]);
}
