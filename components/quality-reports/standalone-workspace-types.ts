import type { ReportItem } from "./quality-report-workspace";

export type Preview = {
  headers: string[];
  rowCount: number;
  sheetName: string;
  sampleRows?: Array<{ rowNumber: number; values: string[] }>;
};

export type LedgerRow = {
  rowNumber: number;
  studentNo: string;
  displayName: string;
  status: string;
  componentScores: Record<string, number | null>;
  totalScore: number | null;
  originalTotal: string;
  totalDelta: number | null;
  issueKind: "normal" | "fail" | "special" | "issue";
  issueLabel: string;
  issueNote: string;
};

export type GradebookLedger = {
  totalCount: number;
  scoredCount: number;
  specialCount: number;
  issueCount: number;
  failCount: number;
  originalTotalColumn: string | null;
  duplicateStudentNos: string[];
  components: Array<{ code: string; name: string; weight: number }>;
  rows: LedgerRow[];
};

export type Component = {
  code: string;
  name: string;
  column: string;
  weight: number;
};

// 系统成绩表的分项均有明确权重。普通上传仍由教师确认映射，不推测缺失的权重。
export function exportedGradeComponents(preview: Preview): Component[] | null {
  const { headers, sheetName } = preview;
  if (
    !["总评", "平时成绩表"].includes(sheetName) ||
    headers[0] !== "学号" ||
    headers[1] !== "姓名" ||
    headers.at(-2) !== "总评成绩" ||
    headers.at(-1) !== "特殊状态"
  )
    return null;
  const parts: Component[] = [];
  for (const column of headers.slice(2, -2)) {
    const match = /^(.+)（(\d+(?:\.\d+)?)%）$/u.exec(column);
    if (!match) return null;
    parts.push({
      code: `C${parts.length + 1}`,
      name: match[1],
      column,
      weight: Number(match[2]),
    });
  }
  return Math.abs(parts.reduce((sum, part) => sum + part.weight, 0) - 100) <
    0.0001
    ? parts
    : null;
}

export type Outcome = {
  surveyValue?: string;
  code: string;
  title: string;
  description: string;
  threshold: number;
  allocations: Record<string, number>;
};

export type Report = ReportItem & { courseName: string; historyTerm?: string };
export type SourceRef = { page: number; quote?: string; verified?: boolean };

export type SyllabusResult = {
  provider?: string;
  fileVersionId: string;
  checksumSha256: string;
  fileName: string;
  courseInfo: {
    courseName: string | null;
    courseCode: string | null;
    credits: number | null;
    courseNature?: string | null;
    applicableMajors?: string | null;
    teachingCollege?: string | null;
    offeredTerm?: string | null;
    sourceRefs: SourceRef[];
  };
  assessments: Array<{
    code: string;
    name: string;
    weight: number | null;
    description: string | null;
    sourceRefs: SourceRef[];
  }>;
  objectives: Array<{
    code: string;
    title: string;
    description: string;
    sourceRefs: SourceRef[];
  }>;
  objectiveAssessmentMappings: Array<{
    objectiveCode: string;
    assessmentCode: string;
    allocationRate: number | null;
  }>;
  teachingContent: string[];
  warnings: string[];
};

export type SyllabusJob = {
  jobId: string;
  status: string;
  progress: number;
  errorCode: string | null;
  result: SyllabusResult | null;
};

export type CalculationPreview = {
  courseName: string;
  templateName: string;
  participantCount: number;
  excludedCount: number;
  mean: number | null;
  distribution: Array<{ label: string; count: number }>;
  components: Array<{ name: string; mean: number | null; weight: number }>;
  outcomes: Array<{
    code: string;
    title: string;
    attainmentIndex: number | null;
    surveyNormalized: number | null;
    threshold: number;
    participantCount: number;
  }>;
  survey: {
    responseCount: number | null;
    eligibleCount: number | null;
    responseRate: number | null;
    isSuppressed: boolean;
    overallMean: number | null;
    outcomeCount: number;
    dimensionCount: number;
  } | null;
  ledger?: GradebookLedger;
};

export type Envelope<T> = { success: boolean; data?: T; error?: string };

export type CourseInfoForm = {
  courseName: string;
  courseNo: string;
  term: string;
  teacherName: string;
  classroomName: string;
  courseNature: string;
  credits: string;
  college: string;
  major: string;
  teachingMethodDetails: string;
  scoringCriteria: string;
};

export const EMPTY_COURSE_INFO: CourseInfoForm = {
  courseName: "",
  courseNo: "",
  term: "",
  teacherName: "",
  classroomName: "",
  courseNature: "",
  credits: "",
  college: "",
  major: "",
  teachingMethodDetails: "",
  scoringCriteria: "",
};

export const STANDALONE_REPORT_BASE = "/api/teacher/quality-reports/standalone";
export const standaloneInputClass =
  "w-full h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-500/20";
export const standaloneTextareaClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-500/20";
export const standaloneSecondaryBtnClass =
  "inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 hover:border-slate-300 disabled:opacity-50";

export function sourcePages(refs: SourceRef[]): string {
  const pages = [...new Set(refs.map((ref) => ref.page))];
  return pages.length ? `第 ${pages.join("、")} 页` : "待核对";
}

export function splitEqually(count: number): number[] {
  if (count <= 0) return [];
  const baseVal = Math.floor(100 / count);
  const remainder = 100 - baseVal * count;
  return Array.from({ length: count }, (_, i) =>
    i < remainder ? baseVal + 1 : baseVal,
  );
}
