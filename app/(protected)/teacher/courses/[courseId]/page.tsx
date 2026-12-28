import { CourseContribution } from "@/components/accreditation/course-contribution";
import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { CourseStatus, Role } from "@prisma/client";
import { BookOpen, Calendar, School, Users } from "lucide-react";
import { notFound } from "next/navigation";

import { CourseEmptyOnboarding } from "@/components/courses/course-empty-onboarding";
import { CourseLaunchCeremony } from "@/components/courses/course-launch-ceremony";
import { CourseEntryKindSync } from "@/components/courses/course-setup-guide-controls";
import { CourseSettingsDialog } from "@/components/courses/course-settings-dialog";
import { CourseSetupChecklist } from "@/components/courses/course-setup-checklist";
import { CourseWorkspaceNavigation } from "@/components/courses/course-workspace-navigation";
import { PageHeader } from "@/components/dashboard/page-header";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import { resolveTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import { ResourceNotFoundError } from "@/services/auth/authorization";
import { requirePageRole } from "@/services/auth/page-authorization";
import { courseIdSchema } from "@/services/courses/schemas";
import {
  getTeacherCourse,
  listTeacherCourseTemplates,
  listTeacherQuestionCourseCategories,
} from "@/services/courses/service";
import { getTeacherCourseSetupProgress } from "@/services/courses/setup-service";

interface PageProps {
  params: Promise<{ courseId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

const COURSE_STATUS_LABELS: Record<CourseStatus, string> = {
  DRAFT: "草稿",
  ACTIVE: "启用",
  ARCHIVED: "归档",
};

const COURSE_STATUS_TONES: Record<CourseStatus, StatusTone> = {
  DRAFT: "info",
  ACTIVE: "success",
  ARCHIVED: "neutral",
};

export default async function TeacherCourseDetailPage({
  params,
  searchParams,
}: PageProps) {
  const teacher = await requirePageRole(Role.TEACHER);
  const { courseId } = await params;
  const parsedId = courseIdSchema.safeParse(courseId);
  if (!parsedId.success) {
    notFound();
  }

  let course;
  let setupProgress;
  let categories;
  let templates;
  try {
    [course, setupProgress, categories, templates] = await Promise.all([
      getTeacherCourse(teacher.id, parsedId.data),
      getTeacherCourseSetupProgress(teacher.id, parsedId.data),
      listTeacherQuestionCourseCategories(teacher.id),
      listTeacherCourseTemplates(teacher.id),
    ]);
  } catch (error: unknown) {
    if (error instanceof ResourceNotFoundError) {
      notFound();
    }
    throw error;
  }

  const query = await searchParams;
  const returnOrigin = resolveTeacherReturnOrigin(query);
  const backHref = returnOrigin?.href ?? "/teacher/courses";
  const backLabel = returnOrigin?.label ?? "返回课程列表";
  const requestedClassroomId = query.classroomId;
  if (
    requestedClassroomId !== undefined &&
    (typeof requestedClassroomId !== "string" ||
      !course.linkedClassrooms.some(
        (item) => item.id === requestedClassroomId && item.status === "ACTIVE",
      ))
  )
    notFound();

  const settingsTrigger = (
    <CourseSettingsDialog
      activeClassroomCount={course.activeClassroomCount}
      categories={categories}
      courseId={course.id}
      courseNo={course.courseNo}
      defaultValues={{
        templateId: course.template.id,
        courseNo: course.courseNo,
        questionCategoryId: course.questionCategoryId,
        term: course.term,
        name: course.name,
        description: course.description ?? "",
      }}
      isArchived={course.status === CourseStatus.ARCHIVED}
      statusLabel={COURSE_STATUS_LABELS[course.status]}
      statusTone={COURSE_STATUS_TONES[course.status]}
      template={course.template}
      templates={templates}
      term={course.term}
    />
  );

  const activeClassrooms = course.linkedClassrooms
    .filter((classroom) => classroom.status === "ACTIVE")
    .map(({ id, name, studentCount, joinCode }) => ({
      id,
      name,
      studentCount,
      joinCode,
    }));

  return (
    <section className="tc-course-workspace w-full min-w-0 space-y-4">
      {setupProgress.needsInitialOnboarding ? (
        <>
          <PageHeader
            actions={
              <div className="flex flex-wrap items-center gap-2">
                {settingsTrigger}
                <TeacherBackLink href={backHref}>{backLabel}</TeacherBackLink>
              </div>
            }
            description={`${course.courseNo} · ${course.term}`}
            title={course.name}
          />
          <CourseEntryKindSync courseId={course.id} kind="onboarding" />
          <CourseEmptyOnboarding
            courseId={course.id}
            courseName={course.name}
            progress={setupProgress}
          />
        </>
      ) : (
        <>
          <CourseLaunchCeremony courseId={course.id} courseName={course.name} />
          <header className="tt-hero-card tt-hero-assignment tt-ws-expand overflow-hidden">
            <div className="px-5 py-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0 flex-1 basis-64">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h1 className="min-w-0 text-xl font-semibold tracking-tight [overflow-wrap:anywhere] text-slate-900 sm:text-2xl">
                      {course.name}
                    </h1>
                    <StatusBadge tone={COURSE_STATUS_TONES[course.status]}>
                      {COURSE_STATUS_LABELS[course.status]}
                    </StatusBadge>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-600">
                    <span className="inline-flex items-center gap-1.5 tabular-nums">
                      <Calendar
                        aria-hidden="true"
                        className="size-3.5 text-slate-400"
                      />
                      {course.courseNo} · {course.term}
                    </span>
                    <span
                      aria-hidden="true"
                      className="h-3 w-px shrink-0 bg-slate-200"
                    />
                    <span className="inline-flex items-center gap-1.5 tabular-nums">
                      <School
                        aria-hidden="true"
                        className="size-3.5 text-slate-400"
                      />
                      开课班级{" "}
                      <strong className="font-semibold text-slate-900">
                        {course.activeClassroomCount}
                      </strong>
                    </span>
                    <span
                      aria-hidden="true"
                      className="h-3 w-px shrink-0 bg-slate-200"
                    />
                    <span className="inline-flex items-center gap-1.5 tabular-nums">
                      <Users
                        aria-hidden="true"
                        className="size-3.5 text-slate-400"
                      />
                      在读学生（去重）{" "}
                      <strong className="font-semibold text-slate-900">
                        {setupProgress.activeStudentCount}
                      </strong>
                    </span>
                    <span
                      aria-hidden="true"
                      className="h-3 w-px shrink-0 bg-slate-200"
                    />
                    <span className="inline-flex items-center gap-1.5">
                      <BookOpen
                        aria-hidden="true"
                        className="size-3.5 text-slate-400"
                      />
                      {course.template.name}
                    </span>
                  </div>
                </div>
                <div className="ms-auto flex shrink-0 flex-wrap items-center justify-end gap-2">
                  {settingsTrigger}
                  <TeacherBackLink href={backHref}>{backLabel}</TeacherBackLink>
                </div>
              </div>
            </div>
            <CourseSetupChecklist
              courseId={course.id}
              embedded
              hideClassroomChip
              progress={setupProgress}
              section="construction"
            />
          </header>

          <CourseWorkspaceNavigation
            classrooms={activeClassrooms}
            courseId={course.id}
            initialClassroomId={requestedClassroomId}
            totalStudentCount={setupProgress.activeStudentCount}
          />
        </>
      )}
      <CourseContribution courseId={course.id} />
    </section>
  );
}
