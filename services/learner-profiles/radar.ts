import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  assignmentReportingWhere,
  EFFECTIVE_SUBMISSION_STATUSES,
} from "@/services/assignments/reporting";
import {
  aggregateProcessEvidence,
  type ProcessEvidenceUnit,
} from "@/services/course-analytics/objective-calculations";

export type RadarMetrics = Awaited<ReturnType<typeof readRadarMetrics>>;
export async function readRadarMetrics(
  teacherId: string,
  courseId: string,
  studentId: string,
) {
  const now = new Date();
  const [tasks, questions, concepts] = await Promise.all([
    prisma.assignment.findMany({
      where: {
        teacherId,
        deletedAt: null,
        ...assignmentReportingWhere("ALL", now),
        classroom: {
          teacherId,
          courseId,
          memberships: { some: { studentId, status: "ACTIVE" } },
        },
        OR: [
          { category: { not: "PRACTICE" } },
          { examSessionId: { not: null } },
          { courseObjectives: { some: { courseId } } },
        ],
      },
      select: {
        id: true,
        title: true,
        classroomId: true,
        publishedAt: true,
        category: true,
        examSessionId: true,
        dueAt: true,
        totalPoints: true,
        courseObjectives: {
          where: { courseId },
          select: { objectiveCode: true, weight: true },
        },
        submissions: {
          where: { studentId, status: { in: EFFECTIVE_SUBMISSION_STATUSES } },
          orderBy: { attemptNumber: "desc" },
          select: {
            id: true,
            status: true,
            submittedAt: true,
            score: true,
            maxScore: true,
            answers: {
              where: { gradingStatus: { in: ["AUTO_GRADED", "GRADED"] } },
              select: {
                id: true,
                score: true,
                maxScore: true,
                assignmentQuestion: {
                  select: {
                    questionId: true,
                    conceptSnapshots: { select: { conceptId: true } },
                  },
                },
              },
            },
          },
        },
      },
    }),
    prisma.questionCourseObjective.findMany({
      where: { courseId },
      select: { questionId: true, objectiveCode: true },
    }),
    prisma.conceptObjectiveLink.findMany({
      where: { courseId },
      select: { conceptId: true, objectiveCode: true },
    }),
  ]);
  const mapping = new Map<string, Set<string>>();
  for (const item of [...questions, ...concepts]) {
    const key =
      "questionId" in item ? "q" + item.questionId : "c" + item.conceptId;
    const set = mapping.get(key) ?? new Set<string>();
    set.add(item.objectiveCode);
    mapping.set(key, set);
  }
  const units: ProcessEvidenceUnit[] = [];
  for (const task of tasks) {
    const sub = task.submissions[0];
    if (!sub || sub.status !== "PUBLISHED" || sub.score === null) continue;
    const max = Number(sub.maxScore ?? task.totalPoints);
    const base = {
      studentId,
      classroomId: task.classroomId,
      assignmentId: task.id,
      assignmentTitle: task.title,
      assignmentDate: task.publishedAt?.toISOString() ?? "",
      objectives: task.courseObjectives.map((o) => ({
        code: o.objectiveCode,
        weight: Number(o.weight) || 1,
      })),
    };
    if (!sub.answers.length && max > 0)
      units.push({
        ...base,
        evidenceKey: "sub:" + sub.id,
        earnedScore: Number(sub.score),
        maxScore: max,
      });
    for (const a of sub.answers) {
      if (a.score === null || Number(a.maxScore) <= 0) continue;
      const q = a.assignmentQuestion;
      const codes = new Set([
        ...(mapping.get("q" + q.questionId) ?? []),
        ...q.conceptSnapshots.flatMap((c) =>
          Array.from(mapping.get("c" + c.conceptId) ?? []),
        ),
      ]);
      units.push({
        ...base,
        evidenceKey: "ans:" + a.id,
        earnedScore: Number(a.score),
        maxScore: Number(a.maxScore),
        objectives: codes.size
          ? Array.from(codes, (code) => ({ code, weight: 1 }))
          : base.objectives,
      });
    }
  }
  const objectives = Array.from(
    aggregateProcessEvidence(units).studentIndex.get(studentId) ?? [],
    ([code, index]) => ({ code, value: Math.round(index * 10000) / 100 }),
  );
  return homeworkRadar(tasks, now, objectives);
}

const homeworkFields = {
  category: true,
  examSessionId: true,
  dueAt: true,
  totalPoints: true,
  submissions: {
    select: { status: true, submittedAt: true, score: true, maxScore: true },
  },
} as const;

export async function readStudentRadarMetrics(
  studentId: string,
  courseId: string,
  classroomId: string,
) {
  const now = new Date();
  const tasks = await prisma.assignment.findMany({
    where: {
      classroomId,
      classroom: {
        courseId,
        memberships: { some: { studentId, status: "ACTIVE" } },
      },
      deletedAt: null,
      category: "COURSE_ASSIGNMENT",
      examSessionId: null,
      ...assignmentReportingWhere("ALL", now),
    },
    select: {
      ...homeworkFields,
      submissions: {
        ...homeworkFields.submissions,
        where: { studentId, status: { in: EFFECTIVE_SUBMISSION_STATUSES } },
        orderBy: { attemptNumber: "desc" },
      },
    },
  });
  return homeworkRadar(tasks, now, []);
}

function homeworkRadar(
  tasks: Prisma.AssignmentGetPayload<{ select: typeof homeworkFields }>[],
  now: Date,
  objectives: { code: string; value: number }[],
) {
  const scores: { earned: number; max: number }[] = [];
  let due = 0,
    onTime = 0;
  for (const task of tasks) {
    const sub = task.submissions[0];
    if (task.category !== "COURSE_ASSIGNMENT" || task.examSessionId) continue;
    if (task.dueAt && task.dueAt <= now) {
      const deadline = task.dueAt;
      due++;
      if (
        task.submissions.some((s) => s.submittedAt && s.submittedAt <= deadline)
      )
        onTime++;
    }
    if (!sub || sub.status !== "PUBLISHED" || sub.score === null) continue;
    const max = Number(sub.maxScore ?? task.totalPoints);
    if (max > 0) scores.push({ earned: Number(sub.score), max });
  }
  return summarizeRadar(scores, due, onTime, objectives);
}
export function summarizeRadar(
  scores: { earned: number; max: number }[],
  due: number,
  onTime: number,
  objectives: { code: string; value: number }[],
) {
  const sum = (values: number[]) =>
    Math.round(values.reduce((a, b) => a + b, 0) * 100) / 100;
  const earned = sum(scores.map((s) => s.earned)),
    max = sum(scores.map((s) => s.max));
  return {
    earned,
    max,
    count: scores.length,
    due,
    onTime,
    objectives,
    score: max ? Math.round((earned * 10000) / max) / 100 : null,
    timely: due ? Math.round((onTime * 10000) / due) / 100 : null,
    obj: objectives.length
      ? Math.round(
          (sum(objectives.map((o) => o.value)) * 100) / objectives.length,
        ) / 100
      : null,
  };
}
