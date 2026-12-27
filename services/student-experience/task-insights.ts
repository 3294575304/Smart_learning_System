import "server-only";

import { prisma } from "@/lib/prisma";

export interface StudentRecentFeedbackItem {
  id: string;
  kind: "exam" | "assignment" | "attendance";
  title: string;
  subtitle: string;
  badgeText: string;
  badgeTone: "violet" | "emerald" | "amber" | "sky";
  href: string;
  at: Date;
}

export interface StudentTaskInsights {
  attendanceRate: number | null;
  attendancePresentCount: number;
  attendanceTotalCount: number;
  assignmentSubmittedCount: number;
  examAverageScore: number | null;
  examScoredCount: number;
  recentFeed: StudentRecentFeedbackItem[];
}

function formatShortDate(date: Date): string {
  return date.toLocaleDateString("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "2-digit",
    day: "2-digit",
  });
}

function formatScore(score: number): string {
  return Number.isInteger(score) ? String(score) : score.toFixed(1);
}

export async function loadStudentTaskInsights(
  studentId: string,
  scope: { courseId?: string; classroomId?: string },
): Promise<StudentTaskInsights> {
  const classroomFilter = {
    ...(scope.classroomId ? { id: scope.classroomId } : {}),
    ...(scope.courseId ? { courseId: scope.courseId } : {}),
  };

  const [attendanceRecords, submissions] = await Promise.all([
    prisma.attendanceRecord.findMany({
      where: {
        studentId,
        session: {
          cancelledAt: null,
          ...(scope.courseId ? { courseId: scope.courseId } : {}),
          ...(scope.classroomId ? { classroomId: scope.classroomId } : {}),
        },
      },
      select: {
        id: true,
        currentStatus: true,
        signedAt: true,
        updatedAt: true,
        session: {
          select: {
            id: true,
            title: true,
            startsAt: true,
            classroom: { select: { name: true } },
          },
        },
      },
      orderBy: { session: { startsAt: "desc" } },
      take: 50,
    }),
    prisma.submission.findMany({
      where: {
        studentId,
        status: { notIn: ["IN_PROGRESS", "WITHDRAWN"] },
        assignment: {
          deletedAt: null,
          ...(Object.keys(classroomFilter).length > 0
            ? { classroom: classroomFilter }
            : {}),
        },
      },
      select: {
        id: true,
        status: true,
        score: true,
        maxScore: true,
        submittedAt: true,
        gradedAt: true,
        publishedAt: true,
        assignment: {
          select: {
            id: true,
            title: true,
            examSessionId: true,
            examSession: { select: { id: true, title: true } },
            classroom: { select: { name: true, id: true, courseId: true } },
          },
        },
      },
      orderBy: [{ publishedAt: "desc" }, { submittedAt: "desc" }],
      take: 30,
    }),
  ]);

  const effectiveAttendance = attendanceRecords.filter(
    (r) => r.currentStatus !== "PENDING",
  );
  const attendancePresentCount = effectiveAttendance.filter(
    (r) => r.currentStatus === "PRESENT" || r.currentStatus === "LATE",
  ).length;
  const attendanceTotalCount = effectiveAttendance.length;
  const attendanceRate =
    attendanceTotalCount > 0
      ? Math.round((attendancePresentCount / attendanceTotalCount) * 100)
      : null;

  const examScored = submissions.filter(
    (sub) =>
      sub.assignment.examSessionId !== null &&
      sub.publishedAt !== null &&
      sub.score !== null,
  );
  const examAverageScore =
    examScored.length > 0
      ? Math.round(
          (examScored.reduce((sum, sub) => sum + Number(sub.score), 0) /
            examScored.length) *
            10,
        ) / 10
      : null;

  const assignmentSubmittedCount = submissions.filter(
    (sub) => sub.assignment.examSessionId === null,
  ).length;

  const feed: StudentRecentFeedbackItem[] = [];

  for (const sub of submissions.slice(0, 12)) {
    const isExam = Boolean(sub.assignment.examSessionId);
    const href = isExam
      ? "/student/exams/" +
        sub.assignment.examSessionId +
        "/record?" +
        new URLSearchParams({
          classroomId: sub.assignment.classroom.id,
          ...(sub.assignment.classroom.courseId
            ? { courseId: sub.assignment.classroom.courseId }
            : {}),
        })
      : "/student/submissions/" + sub.id + "/result";
    const eventTime = sub.publishedAt ?? sub.gradedAt ?? sub.submittedAt;
    if (!eventTime) continue;

    if (sub.publishedAt && sub.score !== null) {
      const scoreText = formatScore(Number(sub.score));
      const maxText =
        sub.maxScore !== null
          ? ` / ${formatScore(Number(sub.maxScore))}`
          : " 分";
      feed.push({
        id: `sub-${sub.id}`,
        kind: isExam ? "exam" : "assignment",
        title: `${sub.assignment.examSession?.title ?? sub.assignment.title}${isExam ? " 已出分" : " 批改完成"}`,
        subtitle: `${sub.assignment.classroom.name} · ${formatShortDate(eventTime)}`,
        badgeText: `${scoreText}${maxText}`,
        badgeTone: isExam ? "violet" : "emerald",
        href,
        at: eventTime,
      });
    } else if (sub.submittedAt) {
      feed.push({
        id: `sub-${sub.id}`,
        kind: isExam ? "exam" : "assignment",
        title: `已提交《${sub.assignment.examSession?.title ?? sub.assignment.title}》`,
        subtitle: `${sub.assignment.classroom.name} · ${formatShortDate(sub.submittedAt)}`,
        badgeText: "待批改",
        badgeTone: "amber",
        href,
        at: sub.submittedAt,
      });
    }
  }

  for (const rec of effectiveAttendance.slice(0, 5)) {
    const eventTime = rec.signedAt ?? rec.session.startsAt;
    const isPresent = rec.currentStatus === "PRESENT";
    const isLate = rec.currentStatus === "LATE";
    if (!isPresent && !isLate) continue;
    feed.push({
      id: `att-${rec.id}`,
      kind: "attendance",
      title: `${rec.session.title}签到${isLate ? "（迟到）" : "成功"}`,
      subtitle: `${rec.session.classroom.name} · ${formatShortDate(eventTime)}`,
      badgeText: isLate ? "迟到" : "已出勤",
      badgeTone: isLate ? "amber" : "emerald",
      href: "/student/attendance",
      at: eventTime,
    });
  }

  feed.sort((a, b) => b.at.getTime() - a.at.getTime());

  return {
    attendanceRate,
    attendancePresentCount,
    attendanceTotalCount,
    assignmentSubmittedCount,
    examAverageScore,
    examScoredCount: examScored.length,
    recentFeed: feed.slice(0, 8),
  };
}
