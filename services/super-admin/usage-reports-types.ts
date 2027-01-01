export type UsageReportSource = "PLATFORM" | "UPLOAD" | "STANDALONE";
export type UsageReportMode = "records" | "course" | "sender";
export type UsageReportOption = {
  id: string;
  name: string;
  code: string | null;
  schoolName: string;
  count: number;
};

export type UsageReportSummary = {
  total: number;
  succeeded: number;
  failed: number;
  pending: number;
  fallback: number;
  approved: number;
  downloaded: number;
  audited: number;
  ready: number;
  senders: number;
  courses: number;
};

export type UsageReportGroup = UsageReportOption & UsageReportSummary;

export type UsageReportAttempt = {
  createdAt: string;
  model: string;
  outcome: "RETURNED" | "FAILED" | "REJECTED";
  latencyMs: number;
  totalTokens: number | null;
  estimatedCost: number | null;
};

export type UsageReportRecord = {
  id: string;
  schoolName: string;
  courseId: string | null;
  courseName: string | null;
  courseNo: string | null;
  classroom: string | null;
  teacherName: string | null;
  senderId: string;
  senderName: string;
  teacherNo: string | null; // 发起人工号
  source: UsageReportSource;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  reviewedAt: string | null;
  version: number;
  status: "QUEUED" | "PROCESSING" | "SUCCEEDED" | "FAILED";
  approved: boolean;
  downloaded: boolean;
  audit: "READY" | "NEEDS_REVIEW" | "INCOMPLETE" | null;
  aiStatus: "SUCCEEDED" | "FALLBACK" | null;
  model: string | null;
  templateVersion: string;
  promptVersion: string;
  attempts: UsageReportAttempt[];
};

export type UsageReports = {
  summary: UsageReportSummary;
  records: UsageReportRecord[];
  groups: UsageReportGroup[];
  page: number;
  pageSize: number;
  total: number;
};

export type UsageReportOptions = {
  items: UsageReportOption[];
  page: number;
  pageSize: number;
  total: number;
};
export type { UsageReportQuery } from "./usage-reports-schema";
