import { judgeLanguage } from "@/services/programming-questions/constants";
import { assertStudentWorkAccess } from "@/services/assignments/work-access";
import {
  assertGradingWritable,
  gradingAccess,
  touchAssignmentLifecycle,
} from "@/services/assignments/lifecycle-lock";
import { assertClassroomWorkAllowed } from "@/services/assignments/classroom-work";
import "server-only";
import {
  assertPracticeGroupWritable,
  readPracticeManagement,
} from "@/services/practice-sets/management";

import {
  AuditAction,
  AuditTargetType,
  BackgroundJobStatus,
  GradingStatus,
  Prisma,
  ProgrammingAttemptKind,
  ProgrammingAttemptStatus,
  ProgrammingJudgeErrorType,
  ProgrammingTestVisibility,
  QuestionType,
  SubmissionStatus,
} from "@prisma/client";

import { needsProgrammingScoreReview } from "@/services/programming-attempts/review-policy";
import { prisma } from "@/lib/prisma";
import { AssignmentOperationError } from "@/services/assignments/errors";
import { canAutoPublishSubmission } from "@/services/assignments/grading";
import { runAssignmentSerializable } from "@/services/assignments/transactions";
import { recalculateStudentCourseConceptMastery } from "@/services/concept-mastery/service";
import { notifyAssignmentGradesPublished } from "@/services/notifications/events/assignment";
import {
  writeGovernanceAuditLog,
  writeTeachingAuditLog,
} from "@/services/audit/repository";
import type { AuditRequestContext } from "@/services/audit/types";
import { backgroundJobFingerprint } from "@/services/background-jobs/fingerprint";
import {
  completeBackgroundJob,
  failBackgroundJob,
} from "@/services/background-jobs/repository";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { appendAssessmentLearningEventsAndProjectEvidence } from "@/services/learning-events/assessment";
import { appendRecommendationPracticeLearningEvent } from "@/services/learning-events/recommendation-practice";
import { revokeRecommendationPracticeLearningEvent } from "@/services/learning-events/recommendation-practice";
import { ensureLearnerProfileSnapshot } from "@/services/learner-profiles/service";
import {
  normalizeProgramOutput,
  programmingAttemptFingerprint,
} from "@/services/programming-attempts/fingerprint";
import { sandboxResourceUsageSchema } from "@/services/sandbox-executor/schemas";
import {
  createPublicProgrammingRunSchema,
  createRecommendationProgrammingAttemptSchema,
  programmingCompleteEnvelopeSchema,
  programmingJobInputSchema,
  type ProgrammingJudgeResult,
} from "@/services/programming-attempts/schemas";

const MAX_ATTEMPTS = 3;

function judgeError(errorType: string, passed: boolean) {
  if (errorType === "NONE") {
    return passed
      ? ProgrammingJudgeErrorType.NONE
      : ProgrammingJudgeErrorType.WRONG_ANSWER;
  }
  if (errorType === "INTERNAL_ERROR") {
    return ProgrammingJudgeErrorType.SYSTEM_ERROR;
  }
  return errorType as ProgrammingJudgeErrorType;
}

function safeSummary(errorType: ProgrammingJudgeErrorType) {
  const labels: Record<ProgrammingJudgeErrorType, string> = {
    NONE: "通过",
    WRONG_ANSWER: "输出不匹配",
    SYNTAX_ERROR: "语法错误",
    RUNTIME_ERROR: "运行错误",
    TIME_LIMIT: "运行超时",
    MEMORY_LIMIT: "内存超限",
    OUTPUT_LIMIT: "输出超限",
    PROCESS_LIMIT: "进程数量超限",
    SECURITY_VIOLATION: "触发安全限制",
    SYSTEM_ERROR: "判题服务暂时不可用",
    CANCELLED: "运行已取消",
  };
  return labels[errorType];
}

function safePublicStderr(value: string) {
  return value
    .replaceAll("/workspace/main.py", "main.py")
    .replace(/File "[^"]+"/gu, 'File "main.py"')
    .slice(0, 16_384);
}

async function createAttemptAndJob(
  transaction: Prisma.TransactionClient,
  input: {
    studentAnswerId?: string;
    assignmentQuestionId?: string;
    recommendationId?: string;
    questionId?: string;
    configRevisionId?: string;
    studentId: string;
    createdById: string;
    sourceCode: string;
    kind: ProgrammingAttemptKind;
    courseId: string | null;
    idempotencyKey: string;
  },
) {
  const jobType =
    input.kind === ProgrammingAttemptKind.PUBLIC_RUN
      ? "PYTHON_PUBLIC_RUN"
      : "PYTHON_JUDGE";
  const snapshot = input.assignmentQuestionId
    ? await transaction.assignmentProgrammingConfigSnapshot.findUnique({
        where: { assignmentQuestionId: input.assignmentQuestionId },
        include: { configRevision: true },
      })
    : null;
  const configRevision = input.configRevisionId
    ? await transaction.programmingQuestionConfigRevision.findUnique({
        where: { id: input.configRevisionId },
      })
    : (snapshot?.configRevision ?? null);
  if (!configRevision) {
    throw new AssignmentOperationError("该 编程题缺少已冻结判题配置");
  }
  const inputFingerprint = programmingAttemptFingerprint({
    sourceCode: input.sourceCode,
    kind: input.kind,
    configurationHash:
      snapshot?.configurationHash ?? configRevision.configurationHash,
    testCasesHash: snapshot?.testCasesHash ?? configRevision.testCasesHash,
    ruleVersion:
      snapshot?.executorRuleVersion ?? configRevision.executorRuleVersion,
  });
  const existingJob = await transaction.backgroundJob.findUnique({
    where: {
      type_idempotencyKey: {
        type: jobType,
        idempotencyKey: input.idempotencyKey,
      },
    },
    include: { programmingAttempt: true },
  });
  if (existingJob?.programmingAttempt) {
    if (existingJob.programmingAttempt.inputFingerprint !== inputFingerprint) {
      throw new AssignmentOperationError("相同幂等键对应了不同判题输入", 409);
    }
    return existingJob.programmingAttempt;
  }
  const latest = await transaction.programmingAttempt.findFirst({
    where: input.studentAnswerId
      ? { studentAnswerId: input.studentAnswerId, kind: input.kind }
      : { recommendationId: input.recommendationId, kind: input.kind },
    orderBy: { revisionNumber: "desc" },
    select: { id: true, revisionNumber: true },
  });
  const attempt = await transaction.programmingAttempt.create({
    data: {
      studentAnswerId: input.studentAnswerId,
      assignmentQuestionId: input.assignmentQuestionId,
      recommendationId: input.recommendationId,
      questionId: input.questionId,
      studentId: input.studentId,
      createdById: input.createdById,
      configSnapshotId: snapshot?.id,
      configRevisionId: snapshot ? undefined : configRevision.id,
      kind: input.kind,
      revisionNumber: (latest?.revisionNumber ?? 0) + 1,
      sourceCode: input.sourceCode,
      inputFingerprint,
      ruleVersion:
        snapshot?.executorRuleVersion ?? configRevision.executorRuleVersion,
      maxScore: configRevision.totalPoints,
      supersedesAttemptId: latest?.id ?? null,
    },
  });
  const jobInput = { programmingAttemptId: attempt.id };
  const job = await transaction.backgroundJob.create({
    data: {
      type: jobType,
      requestedById: input.createdById,
      courseId: input.courseId,
      idempotencyKey: input.idempotencyKey,
      inputFingerprint: backgroundJobFingerprint({
        requestedById: input.createdById,
        courseId: input.courseId,
        maxAttempts: MAX_ATTEMPTS,
        input: jobInput,
      }),
      input: jobInput,
      maxAttempts: MAX_ATTEMPTS,
    },
  });
  return transaction.programmingAttempt.update({
    where: { id: attempt.id },
    data: { backgroundJobId: job.id },
  });
}

export async function createPublicProgrammingRun(
  studentId: string,
  submissionId: string,
  rawInput: unknown,
) {
  const input = createPublicProgrammingRunSchema.parse(rawInput);
  const attempt = await runAssignmentSerializable(async (transaction) => {
    const submission = await transaction.submission.findFirst({
      where: {
        id: submissionId,
        studentId,
        status: SubmissionStatus.IN_PROGRESS,
        assignment: {
          status: "PUBLISHED",
          classroom: {
            status: "ACTIVE",
            memberships: { some: { studentId, status: "ACTIVE" } },
          },
        },
      },
      select: {
        id: true,
        assignmentId: true,
        assignment: {
          select: {
            classroomId: true,
            classroom: { select: { courseId: true } },
          },
        },
      },
    });
    if (!submission) throw new ResourceNotFoundError("作答记录不存在");
    await assertStudentWorkAccess(
      transaction,
      submission.assignmentId,
      studentId,
      submissionId,
    );
    await assertClassroomWorkAllowed(
      transaction,
      submission.assignment.classroomId,
    );
    const question = await transaction.assignmentQuestion.findFirst({
      where: {
        id: input.assignmentQuestionId,
        assignmentId: submission.assignmentId,
        typeSnapshot: QuestionType.PYTHON_PROGRAMMING,
      },
      select: { id: true, points: true },
    });
    if (!question) throw new ResourceNotFoundError("编程作业题不存在");
    const answer = await transaction.studentAnswer.upsert({
      where: {
        submissionId_assignmentQuestionId: {
          submissionId,
          assignmentQuestionId: question.id,
        },
      },
      update: {},
      create: {
        submissionId,
        assignmentQuestionId: question.id,
        maxScore: question.points,
      },
    });
    return createAttemptAndJob(transaction, {
      studentAnswerId: answer.id,
      assignmentQuestionId: question.id,
      studentId,
      createdById: studentId,
      sourceCode: input.sourceCode,
      kind: ProgrammingAttemptKind.PUBLIC_RUN,
      courseId: submission.assignment.classroom.courseId,
      idempotencyKey: `public:${answer.id}:${input.idempotencyKey}`,
    });
  }, "公开样例运行请求发生冲突，请重试");
  return { attemptId: attempt.id, status: attempt.status };
}

export async function createFormalProgrammingAttempt(
  transaction: Prisma.TransactionClient,
  input: {
    studentAnswerId: string;
    assignmentQuestionId: string;
    studentId: string;
    sourceCode: string;
    courseId: string | null;
  },
) {
  const latest = await transaction.programmingAttempt.findFirst({
    where: {
      studentAnswerId: input.studentAnswerId,
      kind: ProgrammingAttemptKind.FORMAL_JUDGE,
    },
    orderBy: { revisionNumber: "desc" },
    select: { revisionNumber: true },
  });
  return createAttemptAndJob(transaction, {
    ...input,
    createdById: input.studentId,
    kind: ProgrammingAttemptKind.FORMAL_JUDGE,
    idempotencyKey: `formal:${input.studentAnswerId}:revision:${(latest?.revisionNumber ?? 0) + 1}`,
  });
}

export async function createRecommendationProgrammingAttempt(
  studentId: string,
  recommendationId: string,
  rawInput: unknown,
) {
  const input = createRecommendationProgrammingAttemptSchema.parse(rawInput);
  return runAssignmentSerializable(async (transaction) => {
    await assertPracticeGroupWritable(transaction, studentId, recommendationId);
    const existing = await transaction.programmingAttempt.findFirst({
      where: {
        studentId,
        recommendationId,
        backgroundJob: {
          is: {
            type: "PYTHON_JUDGE",
            idempotencyKey: `recommendation:${recommendationId}:${input.idempotencyKey}`,
          },
        },
      },
      select: { id: true, sourceCode: true, status: true },
    });
    if (existing) {
      if (existing.sourceCode !== input.sourceCode)
        throw new AssignmentOperationError("相同幂等键对应了不同判题输入", 409);
      return { attemptId: existing.id, status: existing.status };
    }
    const recommendation =
      await transaction.personalizedRecommendation.findFirst({
        where: {
          id: recommendationId,
          studentId,
          status: { in: ["PENDING", "STARTED"] },
          question: {
            type: QuestionType.PYTHON_PROGRAMMING,
            status: "ACTIVE",
            deletedAt: null,
          },
          OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
          courseCycle: {
            is: {
              classroom: {
                status: "ACTIVE",
                memberships: { some: { studentId, status: "ACTIVE" } },
              },
            },
          },
        },
        select: {
          id: true,
          questionId: true,
          status: true,
          assignedPoints: true,
          courseCycle: { select: { courseId: true } },
          question: {
            select: {
              programmingConfigRevisions: {
                orderBy: { revisionNumber: "desc" },
                take: 1,
                select: { id: true },
              },
            },
          },
        },
      });
    const configRevisionId =
      recommendation?.question.programmingConfigRevisions[0]?.id;
    const courseId = recommendation?.courseCycle?.courseId ?? null;
    if (!recommendation || !configRevisionId || !courseId)
      throw new ResourceNotFoundError("推荐练习不存在");
    if (recommendation.status === "PENDING") {
      await transaction.personalizedRecommendation.update({
        where: { id: recommendation.id },
        data: { status: "STARTED", startedAt: new Date() },
      });
    }
    const attempt = await createAttemptAndJob(transaction, {
      recommendationId: recommendation.id,
      questionId: recommendation.questionId,
      configRevisionId,
      studentId,
      createdById: studentId,
      sourceCode: input.sourceCode,
      kind: ProgrammingAttemptKind.FORMAL_JUDGE,
      courseId,
      idempotencyKey: `recommendation:${recommendation.id}:${input.idempotencyKey}`,
    });
    return { attemptId: attempt.id, status: attempt.status };
  }, "推荐判题请求发生冲突，请重试");
}

export async function getProgrammingAttemptPayload(attemptId: string) {
  return prisma.$transaction(async (transaction) => {
    const attempt = await transaction.programmingAttempt.findUnique({
      where: { id: attemptId },
      include: {
        configSnapshot: {
          include: {
            configRevision: {
              include: { testCases: { orderBy: { sortOrder: "asc" } } },
            },
          },
        },
        configRevision: {
          include: { testCases: { orderBy: { sortOrder: "asc" } } },
        },
      },
    });
    if (!attempt) throw new ResourceNotFoundError("判题 Attempt 不存在");
    if (
      attempt.status !== ProgrammingAttemptStatus.PENDING &&
      attempt.status !== ProgrammingAttemptStatus.RUNNING
    ) {
      throw new AssignmentOperationError("判题 Attempt 已进入终态", 409);
    }
    const now = new Date();
    const started = await transaction.programmingAttempt.updateMany({
      where: { id: attempt.id, status: { in: ["PENDING", "RUNNING"] } },
      data: {
        status: ProgrammingAttemptStatus.RUNNING,
        startedAt: attempt.startedAt ?? now,
      },
    });
    if (!started.count)
      throw new AssignmentOperationError("判题 Attempt 已进入终态", 409);
    const config =
      attempt.configSnapshot?.configRevision ?? attempt.configRevision;
    if (!config) throw new AssignmentOperationError("判题配置不存在", 409);
    const allCases = config.testCases;
    const selectedCases =
      attempt.kind === ProgrammingAttemptKind.PUBLIC_RUN
        ? allCases.filter(
            (testCase) =>
              testCase.visibility === ProgrammingTestVisibility.PUBLIC,
          )
        : allCases;
    return {
      attemptId: attempt.id,
      kind: attempt.kind,
      language: judgeLanguage(config.executorRuleVersion),
      sourceCode: attempt.sourceCode,
      inputFingerprint: attempt.inputFingerprint,
      limits: {
        cpuTimeMs: attempt.configSnapshot?.cpuTimeMs ?? config.cpuTimeMs,
        wallTimeMs: attempt.configSnapshot?.wallTimeMs ?? config.wallTimeMs,
        memoryBytes: attempt.configSnapshot?.memoryBytes ?? config.memoryBytes,
        outputBytes: attempt.configSnapshot?.outputBytes ?? config.outputBytes,
        processCount:
          attempt.configSnapshot?.processCount ?? config.processCount,
      },
      testCases: selectedCases.map((testCase) => ({
        id: testCase.id,
        visibility: testCase.visibility,
        stdin: testCase.stdin,
        expectedOutput: testCase.expectedOutput,
        sortOrder: testCase.sortOrder,
      })),
    };
  });
}

async function recomputeSubmission(
  transaction: Prisma.TransactionClient,
  submissionId: string,
  gradedAt: Date,
) {
  const submission = await transaction.submission.findUniqueOrThrow({
    where: { id: submissionId },
    include: {
      assignment: {
        select: {
          title: true,
          totalPoints: true,
          examSessionId: true,
          autoPublishOnGraded: true,
          classroom: { select: { courseId: true } },
          questions: { select: { typeSnapshot: true } },
        },
      },
      answers: { select: { score: true, gradingStatus: true } },
    },
  });
  const earned = submission.answers.reduce(
    (sum, answer) => sum.add(answer.score ?? 0),
    new Prisma.Decimal(0),
  );
  const unfinished = submission.answers.some(
    (answer) =>
      answer.gradingStatus === GradingStatus.UNGRADED ||
      answer.gradingStatus === GradingStatus.MANUAL_REVIEW_REQUIRED,
  );
  const shouldAutoPublish =
    !unfinished &&
    canAutoPublishSubmission({
      autoPublishOnGraded: submission.assignment.autoPublishOnGraded,
      isExam: Boolean(submission.assignment.examSessionId),
      questionTypes: submission.assignment.questions.map((q) => q.typeSnapshot),
      answerStatuses: submission.answers.map((a) => a.gradingStatus),
    });
  const maxScore = submission.assignment.totalPoints;
  await transaction.submission.update({
    where: { id: submissionId },
    data: {
      status: unfinished
        ? SubmissionStatus.PENDING_REVIEW
        : shouldAutoPublish
          ? SubmissionStatus.PUBLISHED
          : SubmissionStatus.GRADED,
      score: earned,
      maxScore,
      percentage: maxScore.gt(0)
        ? earned.div(maxScore).mul(100).toDecimalPlaces(2)
        : 0,
      gradedAt: unfinished ? null : gradedAt,
      publishedAt: shouldAutoPublish ? gradedAt : null,
    },
  });
  if (shouldAutoPublish) {
    await notifyAssignmentGradesPublished(
      [
        {
          recipientId: submission.studentId,
          submissionId,
          assignmentTitle: submission.assignment.title,
          isExam: false,
        },
      ],
      transaction,
    );
    if (submission.assignment.classroom.courseId) {
      await recalculateStudentCourseConceptMastery(
        transaction,
        submission.studentId,
        submission.assignment.classroom.courseId,
      );
    }
  }
}

async function projectJudgeResult(
  transaction: Prisma.TransactionClient,
  job: { id: string; type: string; input: Prisma.JsonValue },
  result: ProgrammingJudgeResult,
) {
  const jobInput = programmingJobInputSchema.parse(job.input);
  if (jobInput.programmingAttemptId !== result.attemptId) {
    throw new AssignmentOperationError("判题任务结果引用不一致", 409);
  }
  const attempt = await transaction.programmingAttempt.findUnique({
    where: { id: result.attemptId },
    include: {
      studentAnswer: {
        select: {
          submissionId: true,
          assignmentQuestion: { select: { points: true } },
        },
      },
      recommendation: {
        select: {
          id: true,
          studentId: true,
          questionId: true,
          assignedPoints: true,
          courseCycle: { select: { courseId: true } },
        },
      },
      configSnapshot: {
        include: {
          configRevision: {
            include: { testCases: { orderBy: { sortOrder: "asc" } } },
          },
        },
      },
      configRevision: {
        include: { testCases: { orderBy: { sortOrder: "asc" } } },
      },
    },
  });
  if (!attempt || attempt.backgroundJobId !== job.id) {
    throw new ResourceNotFoundError("判题 Attempt 不存在");
  }
  const config =
    attempt.configSnapshot?.configRevision ?? attempt.configRevision;
  if (!config) throw new AssignmentOperationError("判题配置不存在", 409);
  const allCases = config.testCases;
  const expectedCases =
    attempt.kind === ProgrammingAttemptKind.PUBLIC_RUN
      ? allCases.filter(
          (testCase) =>
            testCase.visibility === ProgrammingTestVisibility.PUBLIC,
        )
      : allCases;
  const resultByCase = new Map(
    result.cases.map((item) => [item.testCaseId, item]),
  );
  if (
    resultByCase.size !== expectedCases.length ||
    expectedCases.some((testCase) => !resultByCase.has(testCase.id))
  ) {
    throw new AssignmentOperationError("判题用例结果不完整", 409);
  }
  if (result.cases.some((item) => item.errorType === "INTERNAL_ERROR")) {
    throw new AssignmentOperationError("执行器系统故障不能投影为学生成绩", 409);
  }
  const now = new Date();
  let earned = new Prisma.Decimal(0);
  let overall: ProgrammingJudgeErrorType = ProgrammingJudgeErrorType.NONE;
  const rows = expectedCases.map((testCase, index) => {
    const item = resultByCase.get(testCase.id)!;
    const passed =
      item.errorType === "NONE" &&
      normalizeProgramOutput(item.stdout) ===
        normalizeProgramOutput(testCase.expectedOutput);
    const errorType = judgeError(item.errorType, passed);
    if (!passed && overall === ProgrammingJudgeErrorType.NONE) {
      overall = errorType;
    }
    const earnedPoints = passed ? testCase.points : new Prisma.Decimal(0);
    earned = earned.add(earnedPoints);
    return {
      attemptId: attempt.id,
      testCaseId: testCase.id,
      caseIndex: index + 1,
      visibility: testCase.visibility,
      passed,
      earnedPoints,
      maxPoints: testCase.points,
      errorType,
      safeErrorSummary: safeSummary(errorType),
      stdout:
        testCase.visibility === ProgrammingTestVisibility.PUBLIC
          ? item.stdout.slice(0, 16_384)
          : null,
      stderr:
        testCase.visibility === ProgrammingTestVisibility.PUBLIC
          ? safePublicStderr(item.stderr)
          : null,
      resourceUsage:
        item.resourceUsage === null
          ? Prisma.DbNull
          : (item.resourceUsage as Prisma.InputJsonObject),
    };
  });
  await transaction.programmingTestCaseResult.createMany({ data: rows });
  await transaction.programmingAttempt.update({
    where: { id: attempt.id },
    data: {
      status: ProgrammingAttemptStatus.SUCCEEDED,
      score:
        attempt.kind === ProgrammingAttemptKind.FORMAL_JUDGE ? earned : null,
      overallErrorType: overall,
      safeErrorSummary: safeSummary(overall),
      completedAt: now,
    },
  });
  if (attempt.kind === ProgrammingAttemptKind.FORMAL_JUDGE) {
    if (attempt.studentAnswer) {
      const submission = await transaction.submission.findUniqueOrThrow({
        where: { id: attempt.studentAnswer.submissionId },
        select: { assignmentId: true },
      });
      const access = await gradingAccess(
        transaction,
        submission.assignmentId,
        attempt.studentId,
      );
      if (access.reason) {
        await transaction.programmingAttempt.update({
          where: { id: attempt.id },
          data: {
            status: ProgrammingAttemptStatus.CANCELLED,
            safeErrorSummary: `判题已完成，成绩未计入：${access.reason}`,
          },
        });
        return {
          attemptId: attempt.id,
          score: null,
          status: "CANCELLED",
          reason: access.reason,
        };
      }
      await touchAssignmentLifecycle(transaction, submission.assignmentId);
    }
    const requiresScoreReview = rows.some((row) =>
      needsProgrammingScoreReview(
        row.errorType,
        earned.toNumber(),
        attempt.maxScore.toNumber(),
        attempt.sourceCode,
      ),
    );
    if (attempt.studentAnswerId && attempt.studentAnswer) {
      // Keep raw test-case scores in the judge record; the paper owns the answer's full score.
      const maxScore = attempt.studentAnswer.assignmentQuestion.points;
      const score = earned
        .mul(maxScore)
        .div(attempt.maxScore)
        .toDecimalPlaces(2);
      await transaction.studentAnswer.update({
        where: { id: attempt.studentAnswerId },
        data: {
          gradingStatus: requiresScoreReview
            ? GradingStatus.MANUAL_REVIEW_REQUIRED
            : GradingStatus.AUTO_GRADED,
          graderId: null,
          teacherFeedback: null,
          score,
          maxScore,
          isCorrect: earned.equals(attempt.maxScore),
          gradedAt: now,
          assessmentRevisionKey: attempt.id,
        },
      });
    }
    if (attempt.studentAnswer)
      await recomputeSubmission(
        transaction,
        attempt.studentAnswer.submissionId,
        now,
      );
    if (attempt.studentAnswerId)
      await appendAssessmentLearningEventsAndProjectEvidence(transaction, [
        attempt.studentAnswerId,
      ]);
    if (attempt.recommendationId && attempt.recommendation) {
      const isCorrect = earned.equals(attempt.maxScore);
      const practiceMax =
        attempt.recommendation.assignedPoints ?? attempt.maxScore;
      const practiceScore = attempt.recommendation.assignedPoints
        ? earned.div(attempt.maxScore).mul(practiceMax).toDecimalPlaces(2)
        : earned;
      const answer = await transaction.recommendationPracticeAnswer.upsert({
        where: { recommendationId: attempt.recommendationId },
        update: {
          assessmentRevisionKey: attempt.id,
          textAnswer: attempt.sourceCode,
          score: practiceScore,
          maxScore: practiceMax,
          isCorrect,
        },
        create: {
          recommendationId: attempt.recommendationId,
          questionId: attempt.recommendation.questionId,
          idempotencyKey: `programming-attempt:${attempt.id}`,
          assessmentRevisionKey: attempt.id,
          textAnswer: attempt.sourceCode,
          score: practiceScore,
          maxScore: practiceMax,
          isCorrect,
        },
        select: { id: true },
      });
      await transaction.personalizedRecommendation.update({
        where: { id: attempt.recommendationId },
        data: {
          status: "COMPLETED",
          completedAt: now,
          wasCorrect: isCorrect,
          score: practiceScore,
          maxScore: practiceMax,
        },
      });
      const projection = await appendRecommendationPracticeLearningEvent(
        transaction,
        answer.id,
      );
      if (projection)
        await ensureLearnerProfileSnapshot(
          transaction,
          attempt.recommendation.studentId,
          projection.courseId,
        );
    }
  }
  return { attemptId: attempt.id, score: earned.toNumber() };
}

export async function completeProgrammingJob(jobId: string, rawInput: unknown) {
  const envelope = programmingCompleteEnvelopeSchema.parse(rawInput);
  const result = envelope.result;
  return completeBackgroundJob(
    jobId,
    { leaseId: envelope.leaseId, result, resourceUsage: {} },
    (transaction, job) => projectJudgeResult(transaction, job, result),
  );
}

export async function failProgrammingJob(jobId: string, rawInput: unknown) {
  return failBackgroundJob(
    jobId,
    rawInput,
    async (transaction, job, willRetry) => {
      const input = programmingJobInputSchema.parse(job.input);
      if (!willRetry) {
        await transaction.programmingAttempt.updateMany({
          where: {
            id: input.programmingAttemptId,
            status: {
              in: [
                ProgrammingAttemptStatus.PENDING,
                ProgrammingAttemptStatus.RUNNING,
              ],
            },
          },
          data: {
            status: ProgrammingAttemptStatus.SYSTEM_ERROR,
            overallErrorType: ProgrammingJudgeErrorType.SYSTEM_ERROR,
            safeErrorSummary: safeSummary(
              ProgrammingJudgeErrorType.SYSTEM_ERROR,
            ),
            completedAt: new Date(),
          },
        });
      }
      return { attemptId: input.programmingAttemptId };
    },
  );
}

const attemptInclude = {
  backgroundJob: { select: { status: true, progress: true, errorCode: true } },
  testResults: { orderBy: { caseIndex: "asc" as const } },
} satisfies Prisma.ProgrammingAttemptInclude;

function studentAttemptDto(
  attempt: Prisma.ProgrammingAttemptGetPayload<{
    include: typeof attemptInclude;
  }>,
) {
  return {
    id: attempt.id,
    kind: attempt.kind,
    status: attempt.status,
    jobStatus: attempt.backgroundJob?.status ?? null,
    progress: attempt.backgroundJob?.progress ?? 0,
    score: attempt.score?.toNumber() ?? null,
    maxScore: attempt.maxScore.toNumber(),
    errorType: attempt.overallErrorType,
    safeErrorSummary: attempt.safeErrorSummary,
    createdAt: attempt.createdAt,
    completedAt: attempt.completedAt,
    cases: attempt.testResults.map((item) => ({
      index: item.caseIndex,
      passed: item.passed,
      score: item.earnedPoints.toNumber(),
      maxScore: item.maxPoints.toNumber(),
      errorType: item.errorType,
      safeErrorSummary: item.safeErrorSummary,
      // 耗时内存是学生自己那次运行的数据，不涉及隐藏用例内容。
      resourceUsage: (() => {
        const usage = sandboxResourceUsageSchema.safeParse(item.resourceUsage);
        return usage.success ? usage.data : null;
      })(),
    })),
  };
}

export async function getStudentProgrammingAttempt(
  studentId: string,
  attemptId: string,
) {
  const attempt = await prisma.programmingAttempt.findFirst({
    where: { id: attemptId, studentId },
    include: {
      ...attemptInclude,
      recommendation: { select: { cycleKey: true } },
      studentAnswer: { select: { submission: { select: { status: true } } } },
      assignmentQuestion: {
        select: {
          assignment: {
            select: { status: true, examSessionId: true, deletedAt: true },
          },
        },
      },
    },
  });
  if (!attempt) throw new ResourceNotFoundError("判题记录不存在");
  if (
    attempt.assignmentQuestion?.assignment.status === "REVOKED" ||
    attempt.assignmentQuestion?.assignment.deletedAt
  )
    throw new ResourceNotFoundError("判题记录不存在");
  if (
    attempt.assignmentQuestion?.assignment.examSessionId &&
    attempt.kind === ProgrammingAttemptKind.FORMAL_JUDGE &&
    attempt.studentAnswer?.submission.status !== SubmissionStatus.PUBLISHED
  )
    throw new ResourceNotFoundError("判题记录不存在");
  if (attempt.recommendation)
    await readPracticeManagement(studentId, attempt.recommendation.cycleKey);
  return studentAttemptDto(attempt);
}

export async function rejudgeProgrammingAttempt(
  teacherId: string,
  attemptId: string,
  reason: string,
  idempotencyKey: string,
  context: AuditRequestContext,
) {
  return runAssignmentSerializable(async (transaction) => {
    const previous = await transaction.programmingAttempt.findFirst({
      where: {
        id: attemptId,
        kind: ProgrammingAttemptKind.FORMAL_JUDGE,
        assignmentQuestion: { assignment: { teacherId } },
      },
      include: {
        studentAnswer: {
          select: {
            submissionId: true,
            submission: {
              select: {
                assignment: {
                  select: {
                    id: true,
                    classroom: { select: { courseId: true } },
                  },
                },
              },
            },
          },
        },
      },
    });
    if (
      !previous ||
      !previous.studentAnswerId ||
      !previous.assignmentQuestionId ||
      !previous.studentAnswer
    )
      throw new ResourceNotFoundError("判题记录不存在");
    await assertGradingWritable(
      transaction,
      teacherId,
      previous.studentAnswer.submission.assignment.id,
      previous.studentId,
      previous.studentAnswer.submissionId,
    );
    const created = await createAttemptAndJob(transaction, {
      studentAnswerId: previous.studentAnswerId,
      assignmentQuestionId: previous.assignmentQuestionId,
      studentId: previous.studentId,
      createdById: teacherId,
      sourceCode: previous.sourceCode,
      kind: ProgrammingAttemptKind.FORMAL_JUDGE,
      courseId: previous.studentAnswer.submission.assignment.classroom.courseId,
      idempotencyKey: `rejudge:${previous.studentAnswerId}:${idempotencyKey}`,
    });
    await writeTeachingAuditLog(transaction, {
      actorId: teacherId,
      action: AuditAction.PROGRAMMING_ATTEMPT_REJUDGED,
      targetType: AuditTargetType.ASSIGNMENT,
      targetId: previous.assignmentQuestionId,
      summary: "重新判定 编程提交",
      beforeData: { attemptId: previous.id },
      afterData: { attemptId: created.id, reason },
      context,
    });
    return { attemptId: created.id, status: created.status };
  }, "重判请求发生冲突，请重试");
}

export async function revokeProgrammingAttempt(
  teacherId: string,
  attemptId: string,
  reason: string,
  context: AuditRequestContext,
) {
  return runAssignmentSerializable(async (transaction) => {
    const previous = await transaction.programmingAttempt.findFirst({
      where: {
        id: attemptId,
        kind: ProgrammingAttemptKind.FORMAL_JUDGE,
        status: ProgrammingAttemptStatus.SUCCEEDED,
        assignmentQuestion: { assignment: { teacherId } },
      },
      include: {
        studentAnswer: {
          select: {
            submissionId: true,
            submission: { select: { assignmentId: true } },
          },
        },
      },
    });
    if (
      !previous ||
      !previous.studentAnswerId ||
      !previous.assignmentQuestionId ||
      !previous.configSnapshotId ||
      !previous.studentAnswer
    )
      throw new ResourceNotFoundError("判题记录不存在");
    await assertGradingWritable(
      transaction,
      teacherId,
      previous.studentAnswer.submission.assignmentId,
      previous.studentId,
      previous.studentAnswer.submissionId,
    );
    const latest = await transaction.programmingAttempt.findFirst({
      where: {
        studentAnswerId: previous.studentAnswerId,
        kind: ProgrammingAttemptKind.FORMAL_JUDGE,
      },
      orderBy: { revisionNumber: "desc" },
      select: { id: true, revisionNumber: true },
    });
    if (!latest || latest.id !== previous.id) {
      throw new AssignmentOperationError("只能撤销最新正式判题修订", 409);
    }
    const now = new Date();
    const revoked = await transaction.programmingAttempt.create({
      data: {
        studentAnswerId: previous.studentAnswerId,
        assignmentQuestionId: previous.assignmentQuestionId,
        studentId: previous.studentId,
        createdById: teacherId,
        configSnapshotId: previous.configSnapshotId,
        kind: ProgrammingAttemptKind.FORMAL_JUDGE,
        revisionNumber: latest.revisionNumber + 1,
        sourceCode: previous.sourceCode,
        inputFingerprint: programmingAttemptFingerprint({
          revokedAttemptId: previous.id,
          reason,
        }),
        ruleVersion: previous.ruleVersion,
        status: ProgrammingAttemptStatus.CANCELLED,
        maxScore: previous.maxScore,
        overallErrorType: ProgrammingJudgeErrorType.CANCELLED,
        safeErrorSummary: "教师已撤销本次判题结果",
        supersedesAttemptId: previous.id,
        completedAt: now,
      },
    });
    await transaction.studentAnswer.update({
      where: { id: previous.studentAnswerId },
      data: {
        gradingStatus: GradingStatus.UNGRADED,
        score: null,
        isCorrect: null,
        gradedAt: null,
        assessmentRevisionKey: `revoked:${revoked.id}`,
      },
    });
    await recomputeSubmission(
      transaction,
      previous.studentAnswer.submissionId,
      now,
    );
    await appendAssessmentLearningEventsAndProjectEvidence(transaction, [
      previous.studentAnswerId,
    ]);
    await writeTeachingAuditLog(transaction, {
      actorId: teacherId,
      action: AuditAction.PROGRAMMING_ATTEMPT_REVOKED,
      targetType: AuditTargetType.ASSIGNMENT,
      targetId: previous.assignmentQuestionId,
      summary: "撤销 编程判题结果",
      beforeData: { attemptId: previous.id },
      afterData: { attemptId: revoked.id, reason },
      context,
    });
    return { attemptId: revoked.id, status: revoked.status };
  }, "撤销请求发生冲突，请重试");
}

export async function rejudgeRecommendationProgrammingAttempt(
  teacherId: string,
  attemptId: string,
  reason: string,
  idempotencyKey: string,
  context: AuditRequestContext,
) {
  return runAssignmentSerializable(async (transaction) => {
    const previous = await transaction.programmingAttempt.findFirst({
      where: {
        id: attemptId,
        kind: ProgrammingAttemptKind.FORMAL_JUDGE,
        recommendation: { courseCycle: { is: { course: { teacherId } } } },
      },
      include: {
        recommendation: {
          select: {
            questionId: true,
            courseCycle: { select: { courseId: true } },
          },
        },
      },
    });
    if (
      !previous?.recommendationId ||
      !previous.questionId ||
      !previous.configRevisionId ||
      !previous.recommendation?.courseCycle
    )
      throw new ResourceNotFoundError("推荐判题记录不存在");
    const created = await createAttemptAndJob(transaction, {
      recommendationId: previous.recommendationId,
      questionId: previous.questionId,
      configRevisionId: previous.configRevisionId,
      studentId: previous.studentId,
      createdById: teacherId,
      sourceCode: previous.sourceCode,
      kind: ProgrammingAttemptKind.FORMAL_JUDGE,
      courseId: previous.recommendation.courseCycle.courseId,
      idempotencyKey: `recommendation-rejudge:${previous.recommendationId}:${idempotencyKey}`,
    });
    await writeGovernanceAuditLog(transaction, {
      actorId: teacherId,
      action: AuditAction.RECOMMENDATION_PROGRAMMING_ATTEMPT_REJUDGED,
      targetType: AuditTargetType.COURSE,
      targetId: previous.recommendation.courseCycle.courseId,
      summary: "重新判定推荐 编程练习",
      beforeData: { attemptId: previous.id },
      afterData: { attemptId: created.id, reason },
      context,
    });
    return { attemptId: created.id, status: created.status };
  }, "推荐重判请求发生冲突，请重试");
}

export async function revokeRecommendationProgrammingAttempt(
  teacherId: string,
  attemptId: string,
  reason: string,
  context: AuditRequestContext,
) {
  return runAssignmentSerializable(async (transaction) => {
    const previous = await transaction.programmingAttempt.findFirst({
      where: {
        id: attemptId,
        kind: ProgrammingAttemptKind.FORMAL_JUDGE,
        status: ProgrammingAttemptStatus.SUCCEEDED,
        recommendation: { courseCycle: { is: { course: { teacherId } } } },
      },
      include: {
        recommendation: {
          include: {
            practiceAnswer: { select: { id: true } },
            courseCycle: { select: { courseId: true } },
          },
        },
      },
    });
    if (
      !previous?.recommendationId ||
      !previous.questionId ||
      !previous.configRevisionId ||
      !previous.recommendation?.practiceAnswer ||
      !previous.recommendation.courseCycle
    )
      throw new ResourceNotFoundError("推荐判题记录不存在");
    const latest = await transaction.programmingAttempt.findFirst({
      where: {
        recommendationId: previous.recommendationId,
        kind: ProgrammingAttemptKind.FORMAL_JUDGE,
      },
      orderBy: { revisionNumber: "desc" },
      select: { id: true, revisionNumber: true },
    });
    if (latest?.id !== previous.id)
      throw new AssignmentOperationError("只能撤销最新推荐判题修订", 409);
    const now = new Date();
    const revoked = await transaction.programmingAttempt.create({
      data: {
        recommendationId: previous.recommendationId,
        questionId: previous.questionId,
        studentId: previous.studentId,
        createdById: teacherId,
        configRevisionId: previous.configRevisionId,
        kind: ProgrammingAttemptKind.FORMAL_JUDGE,
        revisionNumber: latest.revisionNumber + 1,
        sourceCode: previous.sourceCode,
        inputFingerprint: programmingAttemptFingerprint({
          revokedAttemptId: previous.id,
          reason,
        }),
        ruleVersion: previous.ruleVersion,
        status: ProgrammingAttemptStatus.CANCELLED,
        maxScore: previous.maxScore,
        overallErrorType: ProgrammingJudgeErrorType.CANCELLED,
        safeErrorSummary: "教师已撤销本次推荐判题结果",
        supersedesAttemptId: previous.id,
        completedAt: now,
      },
    });
    await transaction.personalizedRecommendation.update({
      where: { id: previous.recommendationId },
      data: {
        status: "STARTED",
        completedAt: null,
        wasCorrect: null,
        score: null,
        maxScore: null,
      },
    });
    const projection = await revokeRecommendationPracticeLearningEvent(
      transaction,
      previous.recommendation.practiceAnswer.id,
    );
    if (projection)
      await ensureLearnerProfileSnapshot(
        transaction,
        previous.studentId,
        projection.courseId,
      );
    await writeGovernanceAuditLog(transaction, {
      actorId: teacherId,
      action: AuditAction.RECOMMENDATION_PROGRAMMING_ATTEMPT_REVOKED,
      targetType: AuditTargetType.COURSE,
      targetId: previous.recommendation.courseCycle.courseId,
      summary: "撤销推荐 编程判题结果",
      beforeData: { attemptId: previous.id },
      afterData: { attemptId: revoked.id, reason },
      context,
    });
    return { attemptId: revoked.id, status: revoked.status };
  }, "推荐撤销请求发生冲突，请重试");
}

export async function cancelStudentProgrammingAttempt(
  studentId: string,
  attemptId: string,
) {
  return prisma.$transaction(async (transaction) => {
    const attempt = await transaction.programmingAttempt.findFirst({
      where: {
        id: attemptId,
        studentId,
        kind: ProgrammingAttemptKind.PUBLIC_RUN,
        status: {
          in: [
            ProgrammingAttemptStatus.PENDING,
            ProgrammingAttemptStatus.RUNNING,
          ],
        },
      },
      include: { backgroundJob: true },
    });
    if (!attempt) return { cancelled: false };
    const now = new Date();
    const leaseId = attempt.backgroundJob?.currentLeaseId;
    if (attempt.backgroundJob && leaseId) {
      await transaction.backgroundJobAttempt.updateMany({
        where: {
          jobId: attempt.backgroundJob.id,
          leaseId,
          completedAt: null,
        },
        data: {
          completedAt: now,
          heartbeatAt: now,
          errorCode: "CANCELLED",
          retryable: false,
        },
      });
    }
    if (attempt.backgroundJob) {
      await transaction.backgroundJob.updateMany({
        where: {
          id: attempt.backgroundJob.id,
          status: {
            in: [BackgroundJobStatus.PENDING, BackgroundJobStatus.RUNNING],
          },
        },
        data: {
          status: BackgroundJobStatus.CANCELLED,
          currentLeaseId: null,
          cancelRequestedAt: now,
          completedAt: now,
          errorCode: "CANCELLED",
          retryable: false,
        },
      });
    }
    await transaction.programmingAttempt.update({
      where: { id: attempt.id },
      data: {
        status: ProgrammingAttemptStatus.CANCELLED,
        overallErrorType: ProgrammingJudgeErrorType.CANCELLED,
        safeErrorSummary: safeSummary(ProgrammingJudgeErrorType.CANCELLED),
        completedAt: now,
      },
    });
    return { cancelled: true };
  });
}
