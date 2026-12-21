import "dotenv/config";
import { randomUUID } from "node:crypto";
import {
  Prisma,
  AttendanceStatus,
  AttendanceRecordSource,
  AttendanceSessionStatus,
  AuditAction,
  AuditTargetType,
  GradeValueStatus,
} from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { assertSafeSeedDatabase } from "@/prisma/seed-safety";
import {
  gradeFingerprint,
  publishTeacherGradebook,
} from "@/services/gradebook/service";
import { calculateAttendanceRate } from "@/services/attendance/calculation";
import { freezeAssignmentQuestionConcepts } from "@/services/concept-mastery/assignment-snapshot";
import { appendAssessmentLearningEventsAndProjectEvidence } from "@/services/learning-events/assessment";
import { freezeAssignmentProgrammingConfigs } from "@/services/programming-questions/assignment-snapshot";
import { programmingConfigFingerprints } from "@/services/programming-questions/fingerprint";
import { judgeRule } from "@/services/programming-questions/constants";
import {
  studentTestData,
  testDataId,
  TEST_DATA_LABEL,
  classDates,
} from "./course-test-data";
const TEST_DATA_VERSION = "python-demo-1",
  courseId = "cmxe0ronu000jnh4k7a5dmcg7",
  classroomId = "cmxmnym700001q8sc3q9c8wy1",
  teacherId = "cmxe0mso30000nhv8bjci6e92",
  gradebookId = "cmxwtgpei0003q8h81hj2eitu",
  batchKey = TEST_DATA_VERSION + classroomId;
async function main() {
  assertSafeSeedDatabase();
  const now = Date.now(),
    day = 86400000;
  await prisma.$transaction(
    async (tx) => {
      const course = await tx.course.findFirstOrThrow({
        where: { id: courseId, teacherId, name: "python", status: "ACTIVE" },
      });
      const questionCategoryId = course.questionCategoryId;
      const book = await tx.courseGradebook.findFirstOrThrow({
        where: {
          id: gradebookId,
          schemeId: course.currentPublishedAssessmentSchemeId!,
          classroomId,
          courseId,
          classroom: { status: "ACTIVE", name: "python1班" },
        },
        include: { gradeItems: true },
      });
      const fixtures = (
        await tx.classMembership.findMany({
          where: { classroomId, status: "ACTIVE" },
          orderBy: { studentId: "asc" },
        })
      ).map(({ studentId }) => ({
        studentId,
        ...studentTestData(studentId),
        scores: new Map<string, number>(),
      }));
      if (
        fixtures.length !== 96 ||
        book.currentPublicationId ||
        book.gradeItems.length !== 5 ||
        (await tx.studentGradeEntry.count({ where: { gradebookId } })) ||
        (await tx.assignment.count({ where: { classroomId } })) ||
        (await tx.attendanceSession.count({ where: { classroomId } }))
      )
        throw Error("仅允许在指定空班级首次生成");
      const dates = classDates(
        new Date(now - 85 * day).toISOString().slice(0, 10),
      );
      for (const [index, startsAt] of dates.entries()) {
        const sessionId = testDataId(`${batchKey}:session:${index}`);
        const endsAt = new Date(startsAt.getTime() + 90 * 60000);
        await tx.attendanceSession.create({
          data: {
            id: sessionId,
            courseId,
            classroomId,
            teacherId: course.teacherId,
            title: "签到" + (index + 1),
            status: AttendanceSessionStatus.CLOSED,
            startsAt,
            signInOpensAt: new Date(startsAt.getTime() - 10 * 60000),
            lateAfter: new Date(startsAt.getTime() + 10 * 60000),
            signInClosesAt: endsAt,
            endedAt: endsAt,
            revision: 1,
          },
        });
        const records = fixtures.map((student) => ({
          id: testDataId(`${sessionId}:${student.studentId}`),
          sessionId,
          studentId: student.studentId,
          currentStatus: student.attendance[index],
          currentRevisionNumber: 1,
        }));
        await tx.attendanceRecord.createMany({ data: records });
        await tx.attendanceRecordRevision.createMany({
          data: records.map((record) => ({
            recordId: record.id,
            revisionNumber: 1,
            previousStatus: AttendanceStatus.PENDING,
            newStatus: record.currentStatus,
            source: AttendanceRecordSource.TEACHER_CORRECTION,
            actorId: course.teacherId,
            reason: `${TEST_DATA_LABEL}${TEST_DATA_VERSION} 模拟考勤，非真实签到`,
            occurredAt: endsAt,
          })),
        });
        await tx.auditLog.create({
          data: {
            actorId: course.teacherId,
            action: AuditAction.ATTENDANCE_SESSION_CREATED,
            targetType: AuditTargetType.ATTENDANCE_SESSION,
            targetId: sessionId,
            summary: `${TEST_DATA_LABEL}生成第 ${index + 1} 次课及 ${fixtures.length} 条模拟考勤`,
            afterData: {
              batchKey,
              version: TEST_DATA_VERSION,
              sessionId,
              recordCount: records.length,
            },
          },
        });
      }
      const native = [];
      for (const language of ["C", "CPP"] as const) {
        const cpp = language === "CPP";
        const q = await tx.question.create({
          data: {
            creatorId: teacherId,
            questionCategoryId,
            categoryCourseId: courseId,
            type: "PYTHON_PROGRAMMING",
            status: "ACTIVE",
            title: cpp ? "C++ 拓展：最高气温" : "C 拓展：两次测量值求和",
            content:
              "输入两个以空格分隔的整数，范围为 -100 至 100。输出" +
              (cpp ? "较大的数。" : "两个数的和。"),
            explanation: cpp
              ? "用 std::max 比较两个读数。"
              : "使用 scanf 读入后相加。",
            tags: [language, "跨语言练习"],
          },
        });
        const config = {
          language,
          standardCode: cpp
            ? "#include <iostream>\n#include <algorithm>\nint main(){int a,b;std::cin>>a>>b;std::cout<<std::max(a,b);}"
            : '#include <stdio.h>\nint main(void){int a,b;scanf("%d%d",&a,&b);printf("%d",a+b);}',
          starterCode: cpp ? "#include <iostream>\n" : "#include <stdio.h>\n",
          totalPoints: 10,
          limits: {
            cpuTimeMs: 1000,
            wallTimeMs: 2000,
            memoryBytes: 67108864,
            outputBytes: 65536,
            processCount: 1,
          },
          testCases: [
            [3, 5],
            [-3, 1],
            [0, 0],
            [100, -100],
            [-9, -3],
          ].map(([a, b], i) => ({
            visibility: i < 2 ? ("PUBLIC" as const) : ("HIDDEN" as const),
            name: ["正数", "异号", "相等", "边界", "负数"][i],
            stdin: a + " " + b + "\n",
            expectedOutput: String(cpp ? Math.max(a, b) : a + b),
            points: 2,
            sortOrder: i + 1,
          })),
        };
        await tx.programmingQuestionConfigRevision.create({
          data: {
            questionId: q.id,
            createdById: teacherId,
            revisionNumber: 1,
            standardCode: config.standardCode,
            starterCode: config.starterCode,
            totalPoints: 10,
            ...config.limits,
            ...programmingConfigFingerprints(config),
            executorRuleVersion: judgeRule(language),
            testCases: { create: config.testCases },
          },
        });
        native.push({ ...q, options: [] });
      }
      const pool = await tx.question.findMany({
        where: {
          questionCategoryId,
          status: "ACTIVE",
          deletedAt: null,
          type: "SINGLE_CHOICE",
        },
        include: { options: true },
        orderBy: { id: "asc" },
      });
      const py = await tx.question.findMany({
        where: {
          questionCategoryId,
          type: "PYTHON_PROGRAMMING",
          status: "ACTIVE",
          id: { notIn: native.map((q) => q.id) },
        },
        include: { options: true },
      });
      if (pool.length < 30 || !py.length) throw Error("题库不足");
      const titles = [
        "作业1",
        "课程实验1",
        "月考1",
        "期中考试",
        "期末考试",
        "练习1",
        "作业2",
        "课程实验2",
        "练习2",
      ];
      for (const [k, title] of titles.entries()) {
        const type = ([null, null, "REGULAR", "MIDTERM", "FINAL"] as const)[k];
        const open = k >= 5,
          startsAt = new Date(now - [79, 70, 56, 38, 5, 4, 3, 2, 1][k] * day),
          endsAt = new Date(
            +startsAt + (type ? 5400000 : open ? 15 * day : 6 * day),
          );
        const exam = type
          ? await tx.examSession.create({
              data: {
                type,
                title,
                teacherId,
                courseId,
                questionCategoryId,
                startsAt,
                endsAt,
                requestId: randomUUID(),
                requestFingerprint: gradeFingerprint({ title, batchKey }),
                createdAt: startsAt,
              },
            })
          : null;
        const questions =
          k === 7
            ? py
            : k === 8
              ? native
              : Array.from(
                  { length: 10 },
                  (_, i) => pool[((k + 3) * 10 + i) % pool.length],
                );
        const totalPoints = k >= 7 ? questions.length * 10 : 100;
        const a = await tx.assignment.create({
          data: {
            title,
            description: [
              "字符串切片与序列遍历",
              "二维列表与数据统计",
              "序列操作与循环结构",
              "Python 基础与数据处理",
              "综合应用与程序阅读",
              "列表索引与边界判断",
              "嵌套循环与列表推导",
              "Python 编程实训，运行样例后提交代码",
              "跨语言拓展，分别使用 C 和 C++ 完成两题",
            ][k],
            classroomId,
            teacherId,
            category: title.startsWith("作业")
              ? "COURSE_ASSIGNMENT"
              : title.startsWith("课程")
                ? "COURSE_EXPERIMENT"
                : "PRACTICE",
            examSessionId: exam?.id,
            status: "PUBLISHED",
            totalPoints,
            allowResubmission: open,
            publishedAt: startsAt,
            dueAt: endsAt,
            createdAt: startsAt,
          },
        });
        if (exam) {
          await tx.examResultPublication.create({
            data: {
              assignmentId: a.id,
              mode: "WHEN_READY",
              completedAt: endsAt,
              checkedAt: endsAt,
              revision: randomUUID(),
            },
          });
          await tx.examQuestionUse.createMany({
            data: questions.map((q) => ({
              examSessionId: exam.id,
              questionId: q.id,
              questionCategoryId,
              contentHash: gradeFingerprint(q.content),
              startsAt,
            })),
          });
        }
        const qs = [];
        for (const [i, q] of questions.entries()) {
          qs.push(
            await tx.assignmentQuestion.create({
              data: {
                assignmentId: a.id,
                questionId: q.id,
                sortOrder: i + 1,
                points: 10,
                titleSnapshot: q.title,
                contentSnapshot: q.content,
                typeSnapshot: q.type,
                explanationSnapshot: q.explanation,
                optionSnapshots: {
                  create: q.options.map((o) => ({
                    sourceOptionId: o.id,
                    labelSnapshot: o.label,
                    contentSnapshot: o.content,
                    isCorrectSnapshot: o.isCorrect,
                    sortOrder: o.sortOrder,
                  })),
                },
              },
              include: { optionSnapshots: true },
            }),
          );
        }
        await freezeAssignmentQuestionConcepts(tx, a.id, courseId);
        if (k >= 7) {
          await freezeAssignmentProgrammingConfigs(tx, a.id);
          continue;
        }
        const subs: Prisma.SubmissionCreateManyInput[] = [],
          answers: Prisma.StudentAnswerCreateManyInput[] = [],
          choices: Prisma.StudentAnswerOptionCreateManyInput[] = [];
        for (const [j, s] of fixtures.entries()) {
          const { studentId } = s;
          const n = (j * 37 + 13 * k) % 96;
          if (open && n < 20) continue;
          const draft = open && n < 46;
          const startedAt = new Date(
            +startsAt + (type ? n * 9000 : n * 1200000),
          );
          const done = new Date(
            +startedAt + (type ? 35 + (n % 31) : 9 + (n % 22)) * 60000,
          );
          const id = testDataId(a.id + studentId);
          const correct = Math.min(
            10,
            Math.round(
              [
                s.assignments[0],
                s.experiments[0],
                s.assignments[3],
                s.midterm,
                s.final,
                s.assignments[2],
                s.assignments[4],
              ][k] / 10,
            ),
          );
          const score = correct * 10;
          s.scores.set(title, score);
          subs.push({
            id,
            assignmentId: a.id,
            studentId,
            idempotencyKey: randomUUID(),
            status: draft
              ? "IN_PROGRESS"
              : open && n < 60
                ? "GRADED"
                : "PUBLISHED",
            startedAt,
            createdAt: startedAt,
            lastSavedAt: done,
            saveVersion: 1,
            maxScore: draft ? null : 100,
            ...(draft
              ? {}
              : {
                  submittedAt: done,
                  gradedAt: done,
                  publishedAt: open && n < 60 ? null : open ? done : endsAt,
                  score,
                  percentage: score,
                  examSubmissionReason: type ? "MANUAL" : null,
                }),
          });
          for (const [i, q] of qs
            .slice(0, draft ? 1 + (n % 8) : 10)
            .entries()) {
            const ok = (i * 7 + n) % 10 < correct;
            const option = q.optionSnapshots.filter(
              (o) => o.isCorrectSnapshot === ok,
            );
            const aid = testDataId(id + q.id);
            answers.push({
              id: aid,
              submissionId: id,
              assignmentQuestionId: q.id,
              maxScore: 10,
              createdAt: startedAt,
              ...(draft
                ? {}
                : {
                    score: ok ? 10 : 0,
                    isCorrect: ok,
                    gradingStatus: "AUTO_GRADED" as const,
                    gradedAt: done,
                  }),
            });
            choices.push({
              studentAnswerId: aid,
              assignmentQuestionOptionId: option[(i + n) % option.length].id,
            });
          }
        }
        await tx.submission.createMany({ data: subs });
        await tx.studentAnswer.createMany({ data: answers });
        await tx.studentAnswerOption.createMany({ data: choices });
      }
      for (const item of book.gradeItems) {
        const entries = fixtures.map((s) => ({
          id: testDataId(item.id + s.studentId),
          gradebookId,
          gradeItemId: item.id,
          studentId: s.studentId,
          currentRevisionNumber: 1,
        }));
        await tx.studentGradeEntry.createMany({ data: entries });
        await tx.studentGradeEntryRevision.createMany({
          data: fixtures.map((s, i) => {
            const key =
              item.name === "课程作业"
                ? "作业1"
                : item.name === "课程实验"
                  ? "课程实验1"
                  : item.name;
            const score =
              key === "平时表现"
                ? Math.round(
                    Number(calculateAttendanceRate(s.attendance).rate) * 0.6 +
                      s.scores.get("月考1")! * 0.4,
                  )
                : s.scores.get(key)!;
            return {
              entryId: entries[i].id,
              gradebookId,
              gradeItemId: item.id,
              studentId: s.studentId,
              revisionNumber: 1,
              status: GradeValueStatus.SCORED,
              score,
              sourceType: item.sourceType,
              sourceFingerprint: gradeFingerprint({
                batchKey,
                score,
                id: entries[i].id,
              }),
              changedById: teacherId,
              reason:
                "教学演示 · " +
                (key === "平时表现" ? "考勤 60% + 月考1 40%" : key),
            };
          }),
        });
      }
    },
    { timeout: 120000, isolationLevel: "Serializable" },
  );
  await publishTeacherGradebook(teacherId, gradebookId, {
    ipAddress: null,
    userAgent: "python-showcase",
  });
  const gradedAnswers = await prisma.studentAnswer.findMany({
    where: {
      score: { not: null },
      submission: { assignment: { classroomId } },
    },
    select: { id: true, submission: { select: { studentId: true } } },
  });
  const answerIdsByStudent = new Map<string, string[]>();
  for (const row of gradedAnswers) {
    const list = answerIdsByStudent.get(row.submission.studentId) ?? [];
    list.push(row.id);
    answerIdsByStudent.set(row.submission.studentId, list);
  }
  for (const answerIds of answerIdsByStudent.values()) {
    await prisma.$transaction(
      (tx) => appendAssessmentLearningEventsAndProjectEvidence(tx, answerIds),
      { timeout: 60000 },
    );
  }
}
main()
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
