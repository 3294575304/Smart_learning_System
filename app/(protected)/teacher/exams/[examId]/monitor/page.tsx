import {
  examListContext,
  examMonitorHref,
  examWorkspaceHref,
} from "@/services/exams/classroom-navigation";
import { Role } from "@prisma/client";
import { notFound } from "next/navigation";
import { AssessmentWorkspaceHeader } from "@/components/assignments/assessment-workspace-header";
import { buildAssessmentWorkspaceHeaderProps } from "@/components/assignments/assessment-header-model";
import { TeacherAssignmentNav } from "@/components/assignments/teacher-assignment-nav";
import { ExamMonitorPanel } from "@/components/exams/exam-monitor-panel";
import { ExamResultManagement } from "@/components/exams/exam-result-management";
import { getTeacherAssessmentHeaderSummary } from "@/services/assignments/workspace-header";
import { requirePageRole } from "@/services/auth/page-authorization";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { getExamMonitor } from "@/services/exams/monitor";
import { getExamResultManagement } from "@/services/exams/result-management";
import { examMonitorScope } from "@/services/exams/result-schemas";

export default async function ExamMonitorPage({
  params,
  searchParams,
}: {
  params: Promise<{ examId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const teacher = await requirePageRole(Role.TEACHER);
  const query = await searchParams;
  const listContext = examListContext(query.examList);
  const scope = examMonitorScope.safeParse({
    ...(await params),
    classroomId: query.classroomId,
  });
  if (!scope.success) notFound();
  const { examId, classroomId } = scope.data;
  const endpoint = `/api/teacher/exams/${examId}/monitor?classroomId=${classroomId}`;
  const monitorHref = examWorkspaceHref(
    examMonitorHref(examId, classroomId),
    listContext,
  );
  try {
    const initial = await getExamMonitor(teacher.id, examId, classroomId);
    const [management, headerSummary] = await Promise.all([
      getExamResultManagement(teacher.id, initial.assignmentId),
      getTeacherAssessmentHeaderSummary(
        teacher.id,
        initial.assignmentId,
        examId,
      ),
    ]);
    const headerProps = buildAssessmentWorkspaceHeaderProps({
      summary: headerSummary,
      activeTab: "monitor",
      listContext,
    });
    return (
      <section className="w-full min-w-0 space-y-5">
        <AssessmentWorkspaceHeader {...headerProps} />
        <TeacherAssignmentNav
          assignmentId={initial.assignmentId}
          examSessionId={examId}
          classroomId={classroomId}
          active="monitor"
          listContext={listContext}
          hint="实时查看本班考生作答与切屏状态，支持快捷公布成绩。"
        />
        <ExamResultManagement
          key={`pub-${initial.assignmentId}`}
          examId={examId}
          assignmentId={initial.assignmentId}
          endpoint={endpoint}
          data={management}
          canConfigure={initial.canConfigurePublication}
          monitorHref={monitorHref}
        />
        <ExamMonitorPanel
          key={initial.assignmentId}
          examId={examId}
          initial={initial}
          endpoint={endpoint}
          monitorHref={monitorHref}
        />
      </section>
    );
  } catch (error) {
    if (error instanceof ResourceNotFoundError) notFound();
    throw error;
  }
}
