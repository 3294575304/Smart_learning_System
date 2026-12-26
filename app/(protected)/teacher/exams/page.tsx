import { Role } from "@prisma/client";
import { notFound, redirect } from "next/navigation";
import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { ExamListBrowser } from "@/components/exams/exam-list-browser";
import { TeacherStudentExamQueryView } from "@/components/exams/student-exam-query-view";
import { requirePageRole } from "@/services/auth/page-authorization";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { listTeacherExams } from "@/services/exams/service";
import { listPaperDrafts } from "@/services/exams/paper-drafts";
import {
  teacherExamListSchema,
  teacherExamStudentQuerySchema,
} from "@/services/exams/schemas";
import {
  filterExamItems,
  filterExamDrafts,
  isHistoricalExam,
} from "@/services/exams/list-filter";
import { listTeacherStudentExamRecords } from "@/services/exams/student-query";
import { resolveTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import { teacherCourseManagementWhere } from "@/services/courses/repository";
import { prisma } from "@/lib/prisma";

export default async function TeacherExamsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const teacher = await requirePageRole(Role.TEACHER);
  const query = await searchParams;
  const now = new Date();

  if (query.view === "STUDENTS") {
    const parsedStudentQuery = teacherExamStudentQuerySchema.safeParse({
      view: "STUDENTS",
      keyword: query.keyword === "" ? undefined : query.keyword,
      courseId: query.courseId === "" ? undefined : query.courseId,
      classroomId: query.classroomId === "" ? undefined : query.classroomId,
      status: query.status === "" ? undefined : query.status,
      page: query.page,
      pageSize: query.pageSize,
    });
    if (!parsedStudentQuery.success) notFound();
    const [result, allExams] = await Promise.all([
      listTeacherStudentExamRecords(teacher.id, parsedStudentQuery.data, now),
      listTeacherExams(teacher.id, {}, now, "CATALOG"),
    ]);
    const currentCount = allExams.filter((e) => !isHistoricalExam(e)).length;
    const historyCount = allExams.length - currentCount;
    return (
      <div className="space-y-4">
        <TeacherStudentExamQueryView
          query={parsedStudentQuery.data}
          result={result}
          currentCount={currentCount}
          historyCount={historyCount}
        />
      </div>
    );
  }

  const returnOrigin = resolveTeacherReturnOrigin(query);
  const scope = teacherExamListSchema.safeParse({
    section: query.section === "" ? undefined : query.section,
    historySource: query.historySource === "" ? undefined : query.historySource,
    fromCourseId: query.fromCourseId,
    courseId: query.courseId === "" ? undefined : query.courseId,
    classroomId: query.classroomId === "" ? undefined : query.classroomId,
    keyword: query.keyword,
    status: query.status === "" ? undefined : query.status,
    type: query.type === "" ? undefined : query.type,
    pendingOnly: query.pendingOnly,
  });
  if (!scope.success) notFound();

  const [exams, drafts, courses, allTeacherCourses] = await Promise.all([
    listTeacherExams(teacher.id, scope.data, now, "CATALOG").catch(
      (error: unknown) => {
        if (error instanceof ResourceNotFoundError) notFound();
        throw error;
      },
    ),
    listPaperDrafts(teacher.id, {}, "CATALOG"),
    prisma.course.findMany({
      where: teacherCourseManagementWhere(teacher.id),
      select: {
        id: true,
        name: true,
        term: true,
        courseNo: true,
        classrooms: {
          where: { teacherId: teacher.id, status: { not: "ARCHIVED" } },
          select: { id: true, name: true },
          orderBy: [{ name: "asc" }, { id: "asc" }],
        },
      },
      orderBy: [{ name: "asc" }, { term: "desc" }, { courseNo: "asc" }],
    }),
    prisma.course.findMany({
      where: { teacherId: teacher.id },
      select: {
        id: true,
        name: true,
        term: true,
        courseNo: true,
        status: true,
        classrooms: {
          where: { teacherId: teacher.id, dissolvedAt: null },
          select: { id: true, name: true },
          orderBy: [{ name: "asc" }, { id: "asc" }],
        },
      },
      orderBy: [
        { status: "asc" },
        { term: "desc" },
        { name: "asc" },
        { courseNo: "asc" },
      ],
    }),
  ]);

  const historyCourses = allTeacherCourses.map((course) => ({
    id: course.id,
    name: course.name,
    term: course.term,
    courseNo: course.courseNo,
    archived: course.status === "ARCHIVED",
    classrooms: course.classrooms,
  }));

  const classrooms = courses.flatMap((course) => course.classrooms);
  const archivedCourseSelected = Boolean(
    scope.data.courseId &&
    !courses.some((course) => course.id === scope.data.courseId),
  );
  const archivedClassroomSelected = Boolean(
    scope.data.classroomId &&
    !classrooms.some((classroom) => classroom.id === scope.data.classroomId),
  );
  const selectedExams = filterExamItems(exams, scope.data, now.getTime());
  const selectedDrafts = filterExamDrafts(drafts, scope.data);
  if (
    scope.data.section !== "HISTORY" &&
    (archivedCourseSelected || archivedClassroomSelected) &&
    !selectedExams.length &&
    !selectedDrafts.length
  ) {
    const hasHistoricalExam =
      filterExamItems(
        exams,
        { courseId: scope.data.courseId, classroomId: scope.data.classroomId },
        now.getTime(),
      ).length > 0;
    if (!hasHistoricalExam) {
      const params = new URLSearchParams(
        Object.entries(scope.data).filter(
          (entry): entry is [string, string] => typeof entry[1] === "string",
        ),
      );
      if (archivedCourseSelected) params.delete("courseId");
      params.delete("classroomId");
      redirect(params.size ? `/teacher/exams?${params}` : "/teacher/exams");
    }
  }
  const returnOriginParams = new URLSearchParams();
  for (const key of ["from", "fromCourseId", "fromClassroomId"] as const) {
    if (typeof query[key] === "string") returnOriginParams.set(key, query[key]);
  }
  return (
    <div className="space-y-4">
      <ExamListBrowser
        initialOverview={!Object.keys(query).length}
        initialScope={scope.data}
        initialPage={typeof query.page === "string" ? query.page : ""}
        initialNow={now.getTime()}
        courses={courses}
        historyCourses={historyCourses}
        returnOriginQuery={returnOriginParams.toString()}
        returnLink={
          returnOrigin ? (
            <TeacherBackLink href={returnOrigin.href}>
              {returnOrigin.label}
            </TeacherBackLink>
          ) : null
        }
        createdTitle={typeof query.created === "string" ? query.created : ""}
        allExams={exams.map((exam) => ({
          id: exam.id,
          title: exam.title,
          type: exam.type,
          courseId: exam.courseId,
          course: exam.course,
          startsAt: exam.startsAt,
          endsAt: exam.endsAt,
          cancelledAt: exam.cancelledAt,
          pendingWorkCount: exam.assignments.reduce(
            (sum, item) => sum + item._count.submissions,
            0,
          ),
          assignments: exam.assignments.map((item) => ({
            id: item.id,
            classroom: item.classroom,
          })),
        }))}
        allDrafts={drafts.map((draft) => ({
          id: draft.id,
          title: draft.title,
          courseId: draft.courseId,
          classroomIds: draft.classroomIds,
          status: draft.status,
          sourceFileName: draft.sourceFileName,
          _count: draft._count,
        }))}
      />
    </div>
  );
}
