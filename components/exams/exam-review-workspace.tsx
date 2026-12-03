import { Suspense } from "react";
import { Role } from "@prisma/client";
import { notFound } from "next/navigation";

import TeacherSubmissionsPage, {
  TeacherSubmissionsContent,
} from "@/components/assignment-results/teacher-submissions-page";
import TeacherResultsPage, {
  TeacherResultsContent,
} from "@/components/assignment-results/teacher-results-page";
import { AssessmentWorkspaceHeader } from "@/components/assignments/assessment-workspace-header";
import { buildAssessmentWorkspaceHeaderProps } from "@/components/assignments/assessment-header-model";
import { TeacherAssignmentNav } from "@/components/assignments/teacher-assignment-nav";
import { ExamReviewTabs, type ExamReviewTab } from "./exam-review-tabs";
import { assignmentIdSchema } from "@/services/assignments/schemas";
import { getTeacherAssessmentHeaderSummary } from "@/services/assignments/workspace-header";
import { requirePageRole } from "@/services/auth/page-authorization";
import { ResourceNotFoundError } from "@/services/auth/policy";
import {
  examClassroomHref,
  examListContext,
  examWorkspaceHref,
} from "@/services/exams/classroom-navigation";

export interface ExamReviewPageProps {
  params: Promise<{ assignmentId: string; examId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export async function ExamReviewWorkspace({
  params,
  searchParams,
  initialTab,
}: ExamReviewPageProps & { initialTab: ExamReviewTab }) {
  const raw = await searchParams;
  const isDefaultScope = Object.entries(raw).every(
    ([key, value]) =>
      key === "examList" ||
      (key === "page" && value === "1") ||
      (key === "pageSize" && value === "20"),
  );
  // A filter, pagination or student deep link retains its server-rendered view.
  if (!isDefaultScope) {
    return initialTab === "submissions" ? (
      <TeacherSubmissionsPage params={params} searchParams={searchParams} />
    ) : (
      <TeacherResultsPage params={params} searchParams={searchParams} />
    );
  }

  const teacher = await requirePageRole(Role.TEACHER);
  const route = await params;
  if (!assignmentIdSchema.safeParse(route.assignmentId).success) notFound();
  const header = await getTeacherAssessmentHeaderSummary(
    teacher.id,
    route.assignmentId,
  ).catch((error: unknown) => {
    if (error instanceof ResourceNotFoundError) notFound();
    throw error;
  });
  if (header.examSessionId !== route.examId) notFound();

  const listContext = examListContext(raw.examList);
  const base = examClassroomHref(route.examId, route.assignmentId);
  const hrefs = {
    submissions: examWorkspaceHref(`${base}/submissions`, listContext),
    results: examWorkspaceHref(`${base}/results`, listContext),
  };
  const viewProps = { params, searchParams, examReviewHeader: header };
  const fallback = (activeTab: ExamReviewTab) => (
    <section className="w-full min-w-0 space-y-5">
      <AssessmentWorkspaceHeader
        {...buildAssessmentWorkspaceHeaderProps({
          summary: header,
          activeTab,
          listContext,
        })}
      />
      <TeacherAssignmentNav
        active={activeTab}
        assignmentId={header.assignmentId}
        classroomId={header.classroomId}
        examSessionId={route.examId}
        listContext={listContext}
        localExamReview
      />
      <p
        className="bg-card rounded-xl border p-5 text-sm text-slate-600"
        role="status"
      >
        {activeTab === "submissions"
          ? "正在加载本班答卷…"
          : "正在加载本班成绩…"}
      </p>
    </section>
  );

  return (
    <ExamReviewTabs
      initialTab={initialTab}
      hrefs={hrefs}
      renderedAt={Date.now()}
      submissions={
        <Suspense fallback={fallback("submissions")}>
          <TeacherSubmissionsContent {...viewProps} />
        </Suspense>
      }
      results={
        <Suspense fallback={fallback("results")}>
          <TeacherResultsContent {...viewProps} />
        </Suspense>
      }
    />
  );
}
