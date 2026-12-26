import { AssignmentStatus } from "@prisma/client";
import {
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  Clock3,
  Eye,
  FileText,
  Pencil,
  School,
  Users,
} from "lucide-react";
import Link from "next/link";
import React from "react";

import { formatAssessmentDateTime } from "@/components/assignments/assessment-header-model";
import { AssignmentCategoryBadge } from "@/components/assignments/category-badge";
import { DraftManagementMenu } from "@/components/assignments/draft-management-menu";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import { ClickableCard } from "@/components/ui/clickable-card";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { assignmentDraftAction } from "@/services/assignments/draft-action";
import {
  ASSIGNMENT_FILTER_LABELS,
  assignmentDisplayStatus,
  type AssignmentFilterStatus,
} from "@/services/assignments/presentation";
import type { TeacherAssignmentView } from "@/services/assignments/types";
import { CLASSROOM_STATUS_LABELS } from "@/services/classrooms/presentation";

const STATUS_LABELS: Record<AssignmentStatus, string> = {
  DRAFT: "草稿",
  PUBLISHED: "已发布",
  CLOSED: "已关闭",
  ARCHIVED: "已归档",
  REVOKED: "已撤销",
};

const STATUS_TONES: Record<AssignmentFilterStatus, StatusTone> = {
  DRAFT: "neutral",
  PUBLISHED: "success",
  CLOSED: "warning",
  ARCHIVED: "neutral",
  REVOKED: "danger",
  UPCOMING: "info",
  IN_PROGRESS: "success",
  EXPIRED: "warning",
};

const actionLinkClassName =
  "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900";

const primaryActionLinkClassName =
  "tt-btn inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold";

export interface AssignmentListMetrics {
  expectedCount: number;
  submittedCount: number;
  pendingGradingCount: number;
  gradedCount: number;
  publishedCount: number;
}

export interface AssignmentListCardItem extends TeacherAssignmentView {
  revocableSubmissionCount?: number;
  batchTotalCount?: number;
  metrics?: AssignmentListMetrics;
}

function displayStatus(input: {
  status: AssignmentStatus;
  publishedAt: Date | null;
  dueAt: Date | null;
}): string {
  if (input.status !== AssignmentStatus.PUBLISHED) {
    return STATUS_LABELS[input.status];
  }
  return ASSIGNMENT_FILTER_LABELS[assignmentDisplayStatus(input)];
}

export function AssignmentListCard({
  assignment,
  section,
}: {
  assignment: AssignmentListCardItem;
  section: "CURRENT" | "HISTORY";
}) {
  const batchSize = assignment.batchTotalCount ?? 0;
  const draftAction =
    assignmentDraftAction(assignment) ??
    (assignment.revocableSubmissionCount !== undefined
      ? "REVOKE"
      : assignment.status === "REVOKED" &&
          assignment.classroom.status === "ACTIVE"
        ? "COPY_REVOKED"
        : null);
  const displayTone = STATUS_TONES[assignmentDisplayStatus(assignment)];
  const metrics = assignment.metrics;
  const showProgressMetrics =
    Boolean(metrics) &&
    assignment.status !== AssignmentStatus.DRAFT &&
    assignment.status !== AssignmentStatus.REVOKED;

  return (
    <ClickableCard
      as="article"
      href={`/teacher/assignments/${assignment.id}`}
      className="bg-card relative rounded-[14px] border border-slate-200/90 px-5 py-4 transition duration-200 hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-[0_10px_24px_-14px_rgb(15_23_42/0.12)]"
    >
      {draftAction ? (
        <div className="absolute top-px right-[5px] z-10">
          <DraftManagementMenu
            id={assignment.id}
            title={assignment.title}
            classroom={assignment.classroom.name}
            action={draftAction}
            submissionCount={assignment.revocableSubmissionCount}
            updatedAt={assignment.updatedAt.toISOString()}
          />
        </div>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0 flex-1 basis-64">
          <h2 className="flex min-w-0 flex-wrap items-center gap-2 pr-9 font-semibold">
            <Link
              prefetch={false}
              className="max-w-full min-w-0 text-[15px] font-bold [overflow-wrap:anywhere] text-slate-900 transition-colors hover:text-slate-700"
              href={`/teacher/assignments/${assignment.id}`}
            >
              {assignment.title}
            </Link>
            <AssignmentCategoryBadge
              category={assignment.category ?? "PRACTICE"}
            />
            {batchSize > 1 ? (
              <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 ring-1 ring-slate-200 ring-inset">
                同批 {batchSize} 个班级
              </span>
            ) : null}
          </h2>

          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
              <School aria-hidden="true" className="size-3.5 text-slate-400" />
              {assignment.classroom.name}
              {assignment.classroom.status !== "ACTIVE"
                ? `（${CLASSROOM_STATUS_LABELS[assignment.classroom.status]}）`
                : ""}
            </span>
            <span
              aria-hidden="true"
              className="h-3 w-px shrink-0 bg-slate-200"
            />
            <span className="inline-flex items-center gap-1.5 tabular-nums">
              <FileText
                aria-hidden="true"
                className="size-3.5 text-slate-400"
              />
              {assignment.submissionTask
                ? "直接任务"
                : `${assignment.questions.length} 题`}{" "}
              · 满分 {assignment.totalPoints} 分
            </span>

            {showProgressMetrics && metrics ? (
              <>
                <span
                  aria-hidden="true"
                  className="h-3 w-px shrink-0 bg-slate-200"
                />
                <span className="inline-flex items-center gap-1.5 tabular-nums">
                  <Users
                    aria-hidden="true"
                    className="size-3.5 text-slate-400"
                  />
                  已交 {metrics.submittedCount} / {metrics.expectedCount} 人
                </span>
                {metrics.pendingGradingCount > 0 ? (
                  <Link
                    prefetch={false}
                    href={`/teacher/assignments/${assignment.id}/submissions?status=PENDING_REVIEW`}
                    className="inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-50 px-2 py-0.5 font-semibold text-amber-800 tabular-nums transition-colors hover:border-amber-400 hover:bg-amber-100/80"
                  >
                    待批改 {metrics.pendingGradingCount} 份
                  </Link>
                ) : metrics.submittedCount > 0 ? (
                  metrics.publishedCount >= metrics.submittedCount ? (
                    <span className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700">
                      <CheckCircle2 aria-hidden="true" className="size-3" />
                      成绩已公布
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-100 px-2 py-0.5 font-medium text-slate-700 tabular-nums">
                      {metrics.publishedCount > 0
                        ? `已公布 ${metrics.publishedCount}/${metrics.submittedCount}`
                        : "已批改 · 待公布"}
                    </span>
                  )
                ) : null}
              </>
            ) : null}
          </div>

          <p className="text-muted-foreground mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs tabular-nums">
            <Clock3
              aria-hidden="true"
              className="size-3.5 shrink-0 text-slate-400"
            />
            {assignment.status === AssignmentStatus.REVOKED ? (
              <span>已撤销 · 学生无法继续作答，可在右上角菜单复制重发</span>
            ) : assignment.status === AssignmentStatus.DRAFT ? (
              <span>草稿 · 尚未发布给学生</span>
            ) : (
              <>
                <span>
                  发布 {formatAssessmentDateTime(assignment.publishedAt)}
                </span>
                <span aria-hidden="true">·</span>
                <span>截止 {formatAssessmentDateTime(assignment.dueAt)}</span>
              </>
            )}
          </p>
        </div>

        <div className="ms-auto flex max-w-full shrink-0 flex-wrap items-center justify-end gap-3">
          {showProgressMetrics && metrics
            ? (() => {
                const rate =
                  metrics.expectedCount > 0
                    ? Math.min(
                        100,
                        Math.round(
                          (metrics.submittedCount / metrics.expectedCount) *
                            100,
                        ),
                      )
                    : 0;
                return (
                  <div className="hidden w-40 shrink-0 sm:block">
                    <div className="mb-1 flex items-center justify-between text-[11.5px] tabular-nums">
                      <span className="text-slate-500">提交进度</span>
                      <strong className="font-semibold text-slate-900">
                        <AnimatedNumber value={metrics.submittedCount} />/
                        {metrics.expectedCount} (
                        <AnimatedNumber suffix="%" value={rate} />)
                      </strong>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-slate-200">
                      <div
                        data-chart-motion="true"
                        className={`h-full rounded-full transition-all duration-300 ${
                          rate >= 90 ? "bg-emerald-500" : "bg-[#0369a1]"
                        }`}
                        style={{
                          width: `${rate}%`,
                          transformOrigin: "left",
                          animation:
                            "chartGrowX 650ms cubic-bezier(0.22, 1, 0.36, 1) both",
                        }}
                      />
                    </div>
                  </div>
                );
              })()
            : null}
          <StatusBadge tone={displayTone}>
            {section === "HISTORY"
              ? STATUS_LABELS[assignment.status]
              : displayStatus(assignment)}
          </StatusBadge>
          <Link
            prefetch={false}
            className={actionLinkClassName}
            href={`/teacher/assignments/${assignment.id}`}
            aria-label={`查看作业：${assignment.title}`}
          >
            <Eye aria-hidden="true" className="size-4" />
            详情
          </Link>
          {assignment.status === AssignmentStatus.DRAFT &&
          assignment.classroom.status === "ACTIVE" ? (
            <Link
              prefetch={false}
              aria-label={
                batchSize > 1
                  ? `编辑作业（同时作用于 ${batchSize} 个班级）`
                  : "编辑作业"
              }
              className={actionLinkClassName}
              href={`/teacher/assignments/${assignment.id}/edit`}
              title={
                batchSize > 1
                  ? `一次编辑 ${batchSize} 个班级的草稿`
                  : "编辑作业"
              }
            >
              <Pencil aria-hidden="true" className="size-4" />
              <span>编辑</span>
            </Link>
          ) : assignment.status !== AssignmentStatus.DRAFT ? (
            <>
              <Link
                prefetch={false}
                aria-label="成绩统计"
                className={actionLinkClassName}
                href={`/teacher/assignments/${assignment.id}/results`}
                title="成绩统计"
              >
                <BarChart3 aria-hidden="true" className="size-3.5" />
                <span>成绩</span>
              </Link>
              <Link
                prefetch={false}
                aria-label={
                  assignment.status === "REVOKED" ? "查看提交" : "批改提交"
                }
                className={primaryActionLinkClassName}
                href={`/teacher/assignments/${assignment.id}/submissions`}
                title="批改提交"
              >
                <ClipboardCheck aria-hidden="true" className="size-3.5" />
                <span>
                  {assignment.status === "REVOKED" ? "提交记录" : "批改"}
                </span>
              </Link>
            </>
          ) : null}
        </div>
      </div>
    </ClickableCard>
  );
}
