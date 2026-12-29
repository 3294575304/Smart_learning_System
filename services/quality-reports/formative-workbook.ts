import { z } from "zod";
import type { QualityReportSourceSnapshot } from "./schemas";
import { buildGradeWorkbook } from "./xlsx-writer";

export const formativeExportSchema = z.enum(["attainment", "regular"]);
export type FormativeExport = z.output<typeof formativeExportSchema>;

export function buildFormativeWorkbook(
  source: QualityReportSourceSnapshot,
  format: FormativeExport,
) {
  const collator = new Intl.Collator("zh-CN", { numeric: true });
  const students = [...source.students].sort((a, b) =>
    collator.compare(a.studentNo, b.studentNo),
  );
  return buildGradeWorkbook({ ...source, students }, format);
}
