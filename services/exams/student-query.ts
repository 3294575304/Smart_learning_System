import "server-only";

import type { ClassroomStatus, CourseStatus, ExamType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { TeacherExamStudentQuery } from "./schemas";
import { countedExamSwitchKinds } from "./switch-policy";

export type StudentExamAttendanceStatus =
  | "SUBMITTED"
  | "PENDING_GRADE"
  | "IN_PROGRESS"
  | "ABSENT";

export interface TeacherStudentExamRecord {
  id: string;
  examId: string;
  examTitle: string;
  examType: ExamType;
  assignmentId: string;
  courseId: string;
  courseName: string;
  courseTerm: string;
  courseStatus: CourseStatus;
  classroomId: string;
  classroomName: string;
  classroomStatus: ClassroomStatus;
  studentId: string;
  studentName: string;
  studentNo: string;
  submissionId: string | null;
  attendanceStatus: StudentExamAttendanceStatus;
  score: number | null;
  maxScore: number | null;
  published: boolean;
  switchCount: number;
  allowedSwitches: number;
  switchAlert: boolean;
  submittedAt: Date | null;
  startsAt: Date;
  endsAt: Date;
}

export interface TeacherStudentExamQueryResult {
  items: TeacherStudentExamRecord[];
  total: number;
  page: number;
  totalPages: number;
  summary: {
    total: number;
    submittedCount: number;
    pendingGradeCount: number;
    absentCount: number;
    switchAlertCount: number;
  };
  courses: Array<{
    id: string;
    name: string;
    term: string;
    status: CourseStatus;
  }>;
  classrooms: Array<{
    id: string;
    name: string;
    courseId: string | null;
    status: ClassroomStatus;
  }>;
}

export async function listTeacherStudentExamRecords(
  teacherId: string,
  query: TeacherExamStudentQuery,
  now = new Date(),
): Promise<TeacherStudentExamQueryResult> {
  const [courses, classrooms, assignments] = await Promise.all([
    prisma.course.findMany({
      where: { teacherId },
      select: { id: true, name: true, term: true, status: true },
      orderBy: [{ status: "asc" }, { term: "desc" }, { name: "asc" }],
    }),
    prisma.classroom.findMany({
      where: { teacherId, dissolvedAt: null },
      select: { id: true, name: true, courseId: true, status: true },
      orderBy: [{ status: "asc" }, { name: "asc" }],
    }),
    prisma.assignment.findMany({
      where: {
        teacherId,
        deletedAt: null,
        examSessionId: { not: null },
        examSession: {
          teacherId,
          cancelledAt: null,
          ...(query.courseId ? { courseId: query.courseId } : {}),
        },
        ...(query.classroomId ? { classroomId: query.classroomId } : {}),
      },
      select: {
        id: true,
        classroomId: true,
        examSession: {
          select: {
            id: true,
            title: true,
            type: true,
            startsAt: true,
            endsAt: true,
            allowedSwitches: true,
            courseId: true,
            course: {
              select: { name: true, term: true, status: true },
            },
          },
        },
        classroom: {
          select: {
            id: true,
            name: true,
            status: true,
            memberships: {
              where: { status: "ACTIVE" },
              orderBy: { studentId: "asc" },
              select: {
                studentId: true,
                student: {
                  select: {
                    profile: {
                      select: { displayName: true, studentNo: true },
                    },
                  },
                },
              },
            },
          },
        },
        questions: {
          select: { points: true },
        },
        submissions: {
          where: { status: { not: "WITHDRAWN" } },
          orderBy: [{ attemptNumber: "desc" }, { id: "desc" }],
          distinct: ["studentId"],
          select: {
            id: true,
            studentId: true,
            status: true,
            score: true,
            maxScore: true,
            publishedAt: true,
            submittedAt: true,
            _count: {
              select: {
                examSwitchEvents: {
                  where: { kind: { in: [...countedExamSwitchKinds] } },
                },
              },
            },
          },
        },
      },
      orderBy: { examSession: { startsAt: "desc" } },
    }),
  ]);

  const keyword = query.keyword?.trim().toLowerCase() ?? "";
  const allRows: TeacherStudentExamRecord[] = [];

  for (const assignment of assignments) {
    const exam = assignment.examSession;
    if (!exam) continue;
    // Skip exams that haven't started yet unless a submission exists
    const examStarted = exam.startsAt.getTime() <= now.getTime();
    const totalPoints = assignment.questions.reduce(
      (sum, q) => sum + Number(q.points),
      0,
    );
    const submissionByStudent = new Map(
      assignment.submissions.map((sub) => [sub.studentId, sub]),
    );

    for (const member of assignment.classroom.memberships) {
      const sub = submissionByStudent.get(member.studentId) ?? null;
      if (!examStarted && !sub) continue;

      const studentName = member.student.profile?.displayName ?? "未命名学生";
      const studentNo = member.student.profile?.studentNo ?? "";

      if (
        keyword &&
        !studentName.toLowerCase().includes(keyword) &&
        !studentNo.toLowerCase().includes(keyword) &&
        !exam.title.toLowerCase().includes(keyword)
      ) {
        continue;
      }

      let attendanceStatus: StudentExamAttendanceStatus = "ABSENT";
      if (sub) {
        if (sub.status === "IN_PROGRESS") {
          attendanceStatus = "IN_PROGRESS";
        } else if (sub.status === "PENDING_REVIEW") {
          attendanceStatus = "PENDING_GRADE";
        } else {
          attendanceStatus = "SUBMITTED";
        }
      }

      const switchCount = sub?._count.examSwitchEvents ?? 0;
      const switchAlert = switchCount > exam.allowedSwitches;

      if (query.status === "SUBMITTED" && attendanceStatus !== "SUBMITTED") {
        continue;
      }
      if (
        query.status === "PENDING_GRADE" &&
        attendanceStatus !== "PENDING_GRADE"
      ) {
        continue;
      }
      if (query.status === "ABSENT" && attendanceStatus !== "ABSENT") {
        continue;
      }
      if (query.status === "SWITCH_ALERT" && !switchAlert) {
        continue;
      }

      allRows.push({
        id: `${assignment.id}:${member.studentId}`,
        examId: exam.id,
        examTitle: exam.title,
        examType: exam.type,
        assignmentId: assignment.id,
        courseId: exam.courseId,
        courseName: exam.course.name,
        courseTerm: exam.course.term,
        courseStatus: exam.course.status,
        classroomId: assignment.classroom.id,
        classroomName: assignment.classroom.name,
        classroomStatus: assignment.classroom.status,
        studentId: member.studentId,
        studentName,
        studentNo,
        submissionId: sub?.id ?? null,
        attendanceStatus,
        score: sub?.score != null ? Number(sub.score) : null,
        maxScore:
          sub?.maxScore != null
            ? Number(sub.maxScore)
            : totalPoints > 0
              ? totalPoints
              : null,
        published: Boolean(sub?.publishedAt),
        switchCount,
        allowedSwitches: exam.allowedSwitches,
        switchAlert,
        submittedAt: sub?.submittedAt ?? null,
        startsAt: exam.startsAt,
        endsAt: exam.endsAt,
      });
    }
  }

  const summary = {
    total: allRows.length,
    submittedCount: allRows.filter(
      (r) =>
        r.attendanceStatus === "SUBMITTED" ||
        r.attendanceStatus === "PENDING_GRADE",
    ).length,
    pendingGradeCount: allRows.filter(
      (r) => r.attendanceStatus === "PENDING_GRADE",
    ).length,
    absentCount: allRows.filter((r) => r.attendanceStatus === "ABSENT").length,
    switchAlertCount: allRows.filter((r) => r.switchAlert).length,
  };

  const totalPages = Math.max(1, Math.ceil(allRows.length / query.pageSize));
  const page = Math.min(query.page, totalPages);
  const items = allRows.slice(
    (page - 1) * query.pageSize,
    page * query.pageSize,
  );

  return {
    items,
    total: allRows.length,
    page,
    totalPages,
    summary,
    courses,
    classrooms,
  };
}
