import { Prisma } from "@prisma/client";
import type { StudentImportField } from "@/services/student-imports/types";

export const MAX_STORED_FIELD_LENGTHS: Record<
  "academicTerm" | "className" | "courseNo" | "studentName" | "studentNo",
  number
> = {
  academicTerm: 50,
  courseNo: 50,
  studentNo: 50,
  studentName: 100,
  className: 100,
};

export const fieldMaxLengths: Partial<Record<StudentImportField, number>> = {
  academicTerm: 50,
  courseNo: 50,
  studentNo: 50,
  studentName: 100,
  className: 100,
  email: 254,
  phone: 30,
  gradeMark: 50,
  finalGrade: 50,
  specialReason: 100,
  gradeType: 100,
  remark: 500,
};

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;
export const PHONE_PATTERN = /^\+?[\d\s\-()（）]{5,30}$/u;
export const SCIENTIFIC_NOTATION_PATTERN = /^[+-]?\d+(?:\.\d+)?e[+-]?\d+$/iu;

export const batchSelect = Prisma.validator<Prisma.StudentImportBatchSelect>()({
  id: true,
  courseId: true,
  classroomId: true,
  createdById: true,
  sourceFileVersionId: true,
  status: true,
  idempotencyKey: true,
  sourceFileName: true,
  sourceFileChecksum: true,
  sourceFileMimeType: true,
  sourceFileSizeBytes: true,
  sourceSheetName: true,
  mappingConfig: true,
  previewSummary: true,
  totalRows: true,
  previewRows: true,
  newUserRows: true,
  existingUserRows: true,
  alreadyEnrolledRows: true,
  courseMismatchRows: true,
  invalidRows: true,
  duplicateRows: true,
  importedRows: true,
  failedRows: true,
  previewedAt: true,
  confirmedAt: true,
  startedAt: true,
  completedAt: true,
  createdAt: true,
  updatedAt: true,
});
