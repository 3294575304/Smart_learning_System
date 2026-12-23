import { Role } from "@prisma/client";
import { notFound, redirect } from "next/navigation";
import { SubmissionGradingWorkspace } from "@/components/assignment-results/submission-grading-workspace";
import { prisma } from "@/lib/prisma";
import { requirePageRole } from "@/services/auth/page-authorization";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { getTeacherSubmissionForGrading } from "@/services/assignments/manual-grading";
import { resolveTeacherAssessmentPage } from "@/services/exams/classroom-page-scope";
import {
  assignmentIdSchema,
  submissionIdSchema,
} from "@/services/assignments/schemas";
import {
  personalWorkHref,
  personalWorkQuerySchema,
  personalWorkReturn,
} from "@/services/assignments/personal-work-navigation";

interface Props {
  params: Promise<{
    assignmentId: string;
    submissionId: string;
    examId?: string;
  }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}
export default async function SubmissionGradingPage({
  params,
  searchParams,
}: Props) {
  const teacher = await requirePageRole(Role.TEACHER);
  const raw = await params;
  const assignmentId = assignmentIdSchema.safeParse(raw.assignmentId);
  const submissionId = submissionIdSchema.safeParse(raw.submissionId);
  const rawQuery = await searchParams;
  const query = personalWorkQuerySchema.safeParse({
    filter: rawQuery.filter,
    returnTo: rawQuery.returnTo,
    questionType: rawQuery.questionType,
    answerStatus: rawQuery.answerStatus,
  });
  if (!assignmentId.success || !submissionId.success || !query.success)
    notFound();
  const examId = await resolveTeacherAssessmentPage(
    teacher.id,
    assignmentId.data,
    raw.examId,
    `/submissions/${submissionId.data}`,
    rawQuery,
  );
  try {
    const submission = await getTeacherSubmissionForGrading(
      teacher.id,
      assignmentId.data,
      submissionId.data,
    );
    const back = personalWorkReturn(
      query.data.returnTo,
      assignmentId.data,
      submission.student.id,
      submission.assignment.classroomId,
      examId,
    );
    if (rawQuery.filter === "PENDING_REVIEW")
      redirect(
        personalWorkHref(
          assignmentId.data,
          submissionId.data,
          back.href,
          "ALL",
          examId,
          query.data,
        ),
      );
    const pendingPeers =
      submission.status === "PENDING_REVIEW" && submission.canManageGrading
        ? await prisma.submission.findMany({
            where: {
              assignmentId: assignmentId.data,
              status: "PENDING_REVIEW",
              id: { not: submission.id },
            },
            orderBy: [{ submittedAt: "asc" }, { id: "asc" }],
            select: { id: true },
          })
        : [];
    const nextPending = pendingPeers[0]
      ? {
          href: personalWorkHref(
            assignmentId.data,
            pendingPeers[0].id,
            back.href,
            query.data.filter,
            examId,
            query.data,
          ),
          remainingCount: pendingPeers.length,
        }
      : null;
    return (
      <SubmissionGradingWorkspace
        key={submission.id}
        initialSubmission={submission}
        filters={query.data}
        back={back}
        examId={examId}
        nextPending={nextPending}
      />
    );
  } catch (error) {
    if (error instanceof ResourceNotFoundError) notFound();
    throw error;
  }
}
