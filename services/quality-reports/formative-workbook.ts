import { z } from "zod";
import type { QualityReportSourceSnapshot } from "./schemas";
import { buildGradeWorkbook } from "./xlsx-writer";

export const formativeExportSchema = z.enum(["attainment", "regular"]);
export type FormativeExport = z.output<typeof formativeExportSchema>;

export function buildFormativeWorkbook(
  source: QualityReportSourceSnapshot,
  format: FormativeExport,
) {
  return buildGradeWorkbook(source, format);
}
