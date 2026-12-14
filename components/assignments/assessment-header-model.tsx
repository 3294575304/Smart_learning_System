import Link from "next/link";
import type { ComponentProps } from "react";
import {
  CalendarClock,
  Clock3,
  FileText,
  School,
  ShieldCheck,
} from "lucide-react";
import { AssignmentCategoryBadge } from "@/components/assignments/category-badge";
import type { AssessmentWorkspaceHeader } from "@/components/assignments/assessment-workspace-header";
import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { ExamTypeBadge } from "@/components/exams/exam-type-badge";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import {
  ASSIGNMENT_FILTER_LABELS,
  assignmentDisplayStatus,
  type AssignmentFilterStatus,
} from "@/services/assignments/presentation";
import type { TeacherAssessmentHeaderSummary } from "@/services/assignments/workspace-header";
import { CLASSROOM_STATUS_LABELS } from "@/services/classrooms/presentation";
import {
  examClassroomHref,
  examMonitorHref,
  examWorkspaceHref,
} from "@/services/exams/classroom-navigation";

export type AssessmentWorkspaceTab =
  "content" | "submissions" | "results" | "monitor";

const ASSIGNMENT_STATUS_TONES: Record<AssignmentFilterStatus, StatusTone> = {
  DRAFT: "neutral",
  PUBLISHED: "success",
  CLOSED: "warning",
  ARCHIVED: "neutral",
  REVOKED: "danger",
  UPCOMING: "info",
  IN_PROGRESS: "success",
  EXPIRED: "warning",
};

export function formatAssessmentDateTime(value: Date | null): string {
  if (!value) return "未设置";
  return value.toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour12: false,
  });
}

export function resolveExamSessionStatus(
  exam: { cancelledAt: Date | null; startsAt: Date; endsAt: Date },
  now = new Date(),
): { label: string; tone: StatusTone } {
  if (exam.cancelledAt) return { label: "已取消", tone: "danger" };
  if (exam.endsAt <= now) return { label: "已结束", tone: "neutral" };
  if (exam.startsAt > now) return { label: "未开考", tone: "info" };
  return { label: "考试中", tone: "success" };
}

function examTabHref(
  examId: string,
  assignmentId: string,
  classroomId: string,
  activeTab: AssessmentWorkspaceTab,
) {
  const base = examClassroomHref(examId, assignmentId);
  if (activeTab === "submissions") return `${base}/submissions`;
  if (activeTab === "results") return `${base}/results`;
  if (activeTab === "monitor") return examMonitorHref(examId, classroomId);
  return base;
}

/**
 * 统一构造作业详情（3 Tab）与考试班级详情（4 Tab）的共享页头 Props：
 * 保证同一对象在不同 Tab 下标题、徽标、元信息胶囊、返回入口与考试切换栏高度完全一致，
 * 避免切换 Tab 时页头卡片尺寸跳动。
 */
export function buildAssessmentWorkspaceHeaderProps({
  summary,
  activeTab,
  listContext = "",
  analyticsBackHref,
}: {
  summary: TeacherAssessmentHeaderSummary;
  activeTab: AssessmentWorkspaceTab;
  listContext?: string;
  analyticsBackHref?: string | null;
}): ComponentProps<typeof AssessmentWorkspaceHeader> {
  const exam = summary.exam;
  const isExam = Boolean(summary.examSessionId);

  const assignmentState = assignmentDisplayStatus({
    status: summary.status,
    publishedAt: summary.publishedAt,
    dueAt: summary.dueAt,
  });
  const statusInfo: { label: string; tone: StatusTone } = exam
    ? resolveExamSessionStatus(exam)
    : summary.status === "REVOKED" || summary.classroomStatus === "ACTIVE"
      ? {
          label: ASSIGNMENT_FILTER_LABELS[assignmentState],
          tone: ASSIGNMENT_STATUS_TONES[assignmentState],
        }
      : {
          label: CLASSROOM_STATUS_LABELS[summary.classroomStatus],
          tone: "neutral",
        };

  const meta = [
    <span key="classroom" className="inline-flex items-center gap-1.5">
      <School aria-hidden="true" className="size-3.5 text-slate-400" />
      {summary.classroomName}
    </span>,
    <span key="scope" className="inline-flex items-center gap-1.5 tabular-nums">
      <FileText aria-hidden="true" className="size-3.5 text-slate-400" />
      {summary.isSubmissionTask
        ? "直接任务"
        : `${summary.questionCount} 道题`}{" "}
      · 满分 {summary.totalPoints} 分
    </span>,
    exam ? (
      <span
        key="window"
        className="inline-flex items-center gap-1.5 tabular-nums"
      >
        <CalendarClock aria-hidden="true" className="size-3.5 text-slate-400" />
        {formatAssessmentDateTime(exam.startsAt)} 至{" "}
        {formatAssessmentDateTime(exam.endsAt)}
      </span>
    ) : (
      <span
        key="window"
        className="inline-flex items-center gap-1.5 tabular-nums"
      >
        <Clock3 aria-hidden="true" className="size-3.5 text-slate-400" />
        发布：{formatAssessmentDateTime(summary.publishedAt)} · 截止：
        {formatAssessmentDateTime(summary.dueAt)}
      </span>
    ),
    exam ? (
      <span key="rule" className="inline-flex items-center gap-1.5">
        <ShieldCheck aria-hidden="true" className="size-3.5 text-slate-400" />
        切屏 ≤ {exam.allowedSwitches} 次 · 可考 {exam.allowedAttempts} 次 ·{" "}
        {exam.autoSubmitOnExit ? "退出自动交卷" : "退出可继续作答"}
      </span>
    ) : (
      <span key="rule">
        {summary.allowResubmission ? "允许截止前重复提交" : "仅允许提交一次"}
      </span>
    ),
  ];

  const sortedExamClassrooms = exam
    ? [...exam.assignments].sort((a, b) =>
        a.classroom.name.localeCompare(b.classroom.name, "zh-CN"),
      )
    : [];

  const footer =
    exam && sortedExamClassrooms.length > 1 ? (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav
          className="flex flex-wrap items-center gap-2"
          aria-label="考试教学班"
        >
          <span className="text-xs font-medium text-slate-500">
            切换教学班：
          </span>
          {sortedExamClassrooms.map((item) => {
            const current = item.id === summary.assignmentId;
            return (
              <Link
                prefetch={false}
                key={item.id}
                href={examWorkspaceHref(
                  examTabHref(exam.id, item.id, item.classroomId, activeTab),
                  listContext,
                )}
                aria-current={current ? "page" : undefined}
                className={`inline-flex min-h-8 min-w-0 items-center rounded-lg border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 ${
                  current
                    ? "border-sky-600 bg-sky-50 text-sky-800 shadow-xs"
                    : "border-slate-200 bg-white text-slate-700 hover:border-sky-300 hover:bg-sky-50/60 hover:text-sky-800"
                }`}
              >
                <span className="[overflow-wrap:anywhere]">
                  {item.classroom.name}
                </span>
              </Link>
            );
          })}
        </nav>
      </div>
    ) : undefined;

  const defaultAssignmentBackHref =
    summary.classroomStatus === "ACTIVE" &&
    !["ARCHIVED", "REVOKED", "CLOSED"].includes(summary.status)
      ? "/teacher/assignments"
      : "/teacher/assignments?section=HISTORY";

  const backHref =
    analyticsBackHref ??
    (summary.examSessionId
      ? examWorkspaceHref(
          `/teacher/exams/${summary.examSessionId}`,
          listContext,
        )
      : defaultAssignmentBackHref);

  const backLabel = analyticsBackHref
    ? "返回学情分析"
    : summary.examSessionId
      ? "返回考试场次"
      : "返回作业管理";

  return {
    kind: isExam ? "exam" : "assignment",
    title: summary.title,
    badges: (
      <>
        {!isExam ? (
          <AssignmentCategoryBadge category={summary.category ?? "PRACTICE"} />
        ) : exam ? (
          <ExamTypeBadge type={exam.type} />
        ) : null}
        <StatusBadge tone={statusInfo.tone}>{statusInfo.label}</StatusBadge>
      </>
    ),
    meta,
    actions: <TeacherBackLink href={backHref}>{backLabel}</TeacherBackLink>,
    footer,
  };
}
