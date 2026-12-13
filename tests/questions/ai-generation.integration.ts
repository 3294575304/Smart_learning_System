import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { setTimeout } from "node:timers/promises";

import { PrismaClient, QuestionType } from "@prisma/client";

import {
  confirmAllQuestionCandidates,
  confirmQuestionCandidate,
  deleteQuestionGenerationBatch,
  discardQuestionCandidate,
  editQuestionCandidate,
  getQuestionGenerationBatch,
  listQuestionGenerationBatches,
  queueQuestionGeneration,
  retryQuestionGeneration,
} from "@/services/ai-question-generation/service";
import { AI_QUESTION_JOB_TYPE } from "@/services/ai-question-generation/schemas";
import { executeClaimedAIQuestionGenerationJob } from "@/services/ai-question-generation/worker";
import {
  claimBackgroundJobById,
  claimNextBackgroundJob,
} from "@/services/background-jobs/repository";
import { loadAIQuestionGenerationMetrics } from "@/services/admin/dashboard/repository";
import {
  createQuestion,
  getTeacherQuestion,
} from "@/services/questions/service";
import { assertIsolatedIntegrationEnvironment } from "../integration/database";
import { publishExamTestSyllabus } from "../exams/syllabus-fixture";
import { createPublishedGraphFixture } from "../helpers/teaching-graph-fixture";
import { commitTeacherQuestionImport } from "@/services/question-import/service";
import { questionImportCommitSchema } from "@/services/question-import/schemas";

assertIsolatedIntegrationEnvironment("HTTP_INTEGRATION_SCHEMA");
const prisma = new PrismaClient();

async function claimTestJob(jobId: string, workerId: string) {
  // A database-generated nextAttemptAt can be slightly ahead of the test clock.
  for (let attempt = 0; attempt < 30; attempt++) {
    const job = await claimBackgroundJobById(jobId, {
      workerId,
      executorVersion: "ai-question-v3",
      acceptedTypes: [AI_QUESTION_JOB_TYPE],
      leaseDurationMs: 30_000,
    });
    if (job) return job;
    await setTimeout(100);
  }
  const pending = await prisma.backgroundJob.findUnique({
    where: { id: jobId },
    select: { status: true, attemptCount: true, nextAttemptAt: true },
  });
  throw new Error(`测试任务未能领取：${JSON.stringify(pending)}`);
}

async function main() {
  process.env.AI_PROVIDER = "mock";
  const [teacher, otherTeacher, course] = await Promise.all([
    prisma.user.findUniqueOrThrow({
      where: { email: "teacher@example.com" },
      select: { id: true, schoolId: true },
    }),
    prisma.user.findUniqueOrThrow({
      where: { email: "teacher2@example.com" },
      select: { id: true },
    }),
    prisma.course.findFirstOrThrow({
      where: {
        teacher: { email: "teacher@example.com" },
        courseNo: "PYTHON-2026",
      },
      select: { id: true, questionCategoryId: true },
    }),
  ]);
  assert.ok(teacher.schoolId);
  const schoolId = teacher.schoolId;
  const start = new Date(Date.now() - 3_600_000);
  const end = new Date(Date.now() + 3_600_000);
  const metricsBefore = await loadAIQuestionGenerationMetrics(
    schoolId,
    start,
    end,
  );
  const original = await createQuestion(teacher.id, {
    title: `变式原题 ${randomUUID().slice(0, 8)}`,
    content: "Python 中如何把用户输入的一行文本输出到标准输出？",
    type: QuestionType.SHORT_ANSWER,
    questionCategoryId: course.questionCategoryId,
    options: [],
    answer: {
      kind: "REFERENCE",
      value: "使用 input() 读取，再用 print() 输出。",
    },
    explanation: "input() 读取文本，print() 输出结果。",
    tags: ["Python 输入输出"],
    knowledgePointIds: [],
  });
  const analogyInput = {
    courseId: course.id,
    mode: "ANALOGY",
    chapterCode: null,
    conceptIds: [],
    sourceQuestionId: original.id,
    bloomLevel: "APPLY",
    difficulty: 3,
    counts: { SINGLE_CHOICE: 1 },
    singleChoiceOptions: 4,
    multipleChoiceOptions: 4,
    idempotencyKey: randomUUID(),
  };
  assert.equal(original.origin, "MANUAL");
  const requested = await queueQuestionGeneration(
    teacher.id,
    analogyInput,
    null,
    {
      ipAddress: null,
      userAgent: null,
    },
  );
  assert.equal(requested.status, "PENDING");
  assert.equal(
    (
      await queueQuestionGeneration(teacher.id, analogyInput, null, {
        ipAddress: null,
        userAgent: null,
      })
    ).id,
    requested.id,
  );
  const before = await getQuestionGenerationBatch(teacher.id, requested.id);
  assert.equal(before.candidates.length, 0);
  await assert.rejects(
    getQuestionGenerationBatch(otherTeacher.id, requested.id),
    /生成任务不存在/u,
  );
  const job = await claimNextBackgroundJob({
    workerId: "ai-question-it",
    executorVersion: "ai-question-v1",
    acceptedTypes: [AI_QUESTION_JOB_TYPE],
    leaseDurationMs: 30_000,
  });
  assert.equal(job?.id, before.jobId);
  assert.ok(job?.currentLeaseId);
  await executeClaimedAIQuestionGenerationJob(
    job.id,
    job.currentLeaseId,
    requested.id,
    1,
  );
  const ready = await getQuestionGenerationBatch(teacher.id, requested.id);
  assert.equal(ready.status, "READY");
  assert.equal(ready.candidates.length, 1);
  const candidate = ready.candidates[0]!;
  await assert.rejects(
    confirmQuestionCandidate(
      otherTeacher.id,
      requested.id,
      candidate.id,
      { expectedRevision: candidate.revision },
      { ipAddress: null, userAgent: null },
    ),
    /生成任务不存在/u,
  );
  await assert.rejects(
    editQuestionCandidate(
      teacher.id,
      requested.id,
      candidate.id,
      {
        expectedRevision: candidate.revision + 1,
        question: candidate.questionJson,
        programmingConfig: null,
        sourceIds: (candidate.sourceRefs as Array<{ id: string }>).map(
          (item) => item.id,
        ),
      },
      { ipAddress: null, userAgent: null },
    ),
    /候选题已变化/u,
  );
  const revised = await editQuestionCandidate(
    teacher.id,
    requested.id,
    candidate.id,
    {
      expectedRevision: candidate.revision,
      question: {
        ...(candidate.questionJson as Record<string, unknown>),
        title: "教师审核后的变式题",
      },
      programmingConfig: null,
      sourceIds: (candidate.sourceRefs as Array<{ id: string }>).map(
        (item) => item.id,
      ),
    },
    { ipAddress: null, userAgent: null },
  );
  assert.equal(revised.revision, candidate.revision + 1);
  const history = (await getQuestionGenerationBatch(teacher.id, requested.id))
    .candidates[0]?.reviewHistory as Array<{ revision: number }>;
  assert.equal(history.length, 1);
  assert.equal(history[0]?.revision, candidate.revision);
  const confirmed = await confirmQuestionCandidate(
    teacher.id,
    requested.id,
    candidate.id,
    { expectedRevision: revised.revision, primaryConceptId: null },
    { ipAddress: null, userAgent: null },
  );
  const repeated = await confirmQuestionCandidate(
    teacher.id,
    requested.id,
    candidate.id,
    { expectedRevision: revised.revision, primaryConceptId: null },
    { ipAddress: null, userAgent: null },
  );
  assert.equal(repeated.questionId, confirmed.questionId);
  const stored = await prisma.question.findUniqueOrThrow({
    where: { id: confirmed.questionId },
    select: {
      status: true,
      questionCategoryId: true,
      type: true,
      origin: true,
    },
  });
  assert.equal(stored.status, "ACTIVE");
  assert.equal(stored.questionCategoryId, course.questionCategoryId);
  assert.equal(stored.type, QuestionType.SINGLE_CHOICE);
  assert.equal(stored.origin, "AI_ASSISTED");
  assert.equal(
    (await getTeacherQuestion(teacher.id, confirmed.questionId)).aiSource
      ?.promptVersion,
    "ai-question-v3",
  );
  const audit = await prisma.auditLog.findFirstOrThrow({
    where: {
      targetId: confirmed.questionId,
      action: "AI_QUESTION_CANDIDATE_CONFIRMED",
    },
  });
  assert.match(JSON.stringify(audit.afterData), /"origin":"AI_ASSISTED"/u);
  const jobStatusBeforeDelete = await prisma.backgroundJob.findUniqueOrThrow({
    where: { id: job.id },
    select: { status: true },
  });
  await assert.rejects(
    deleteQuestionGenerationBatch(otherTeacher.id, requested.id, {
      ipAddress: null,
      userAgent: null,
    }),
    /生成任务不存在/u,
  );
  assert.deepEqual(
    await deleteQuestionGenerationBatch(teacher.id, requested.id, {
      ipAddress: null,
      userAgent: null,
    }),
    { deleted: true },
  );
  assert.deepEqual(
    await deleteQuestionGenerationBatch(teacher.id, requested.id, {
      ipAddress: null,
      userAgent: null,
    }),
    { deleted: true },
  );
  assert.equal(
    (await listQuestionGenerationBatches(teacher.id)).some(
      (item) => item.id === requested.id,
    ),
    false,
  );
  await assert.rejects(
    getQuestionGenerationBatch(teacher.id, requested.id),
    /生成任务不存在/u,
  );
  assert.ok(
    await prisma.question.findUnique({ where: { id: confirmed.questionId } }),
  );
  const retainedBatch =
    await prisma.aIQuestionGenerationBatch.findUniqueOrThrow({
      where: { id: requested.id },
      include: { candidates: true },
    });
  assert.ok(retainedBatch.deletedAt);
  assert.equal(retainedBatch.status, "READY");
  assert.equal(
    retainedBatch.candidates[0]?.confirmedQuestionId,
    confirmed.questionId,
  );
  assert.deepEqual(
    await prisma.backgroundJob.findUniqueOrThrow({
      where: { id: job.id },
      select: { status: true },
    }),
    jobStatusBeforeDelete,
  );
  assert.equal(
    await prisma.auditLog.count({
      where: {
        targetId: requested.id,
        action: "AI_QUESTION_BATCH_DELETED",
      },
    }),
    1,
  );
  await assert.rejects(
    queueQuestionGeneration(
      teacher.id,
      {
        courseId: course.id,
        mode: "RANGE",
        chapterCode: null,
        conceptIds: [],
        sourceQuestionId: null,
        bloomLevel: "REMEMBER",
        difficulty: 2,
        counts: { TRUE_FALSE: 1 },
        singleChoiceOptions: 4,
        multipleChoiceOptions: 4,
        idempotencyKey: randomUUID(),
      },
      null,
      { ipAddress: null, userAgent: null },
    ),
    /需要先发布课程知识图谱/u,
  );
  const fileBatch = await queueQuestionGeneration(
    teacher.id,
    {
      courseId: course.id,
      mode: "FILE",
      chapterCode: null,
      conceptIds: [],
      sourceQuestionId: null,
      bloomLevel: "UNDERSTAND",
      difficulty: 2,
      counts: { TRUE_FALSE: 1 },
      singleChoiceOptions: 4,
      multipleChoiceOptions: 4,
      idempotencyKey: randomUUID(),
    },
    new File(
      [
        "Python 的 print 函数把指定内容输出到标准输出。教师可以要求学生说明其作用。",
      ],
      "lesson.txt",
      { type: "text/plain" },
    ),
    { ipAddress: null, userAgent: null },
  );
  const fileJob = await claimNextBackgroundJob({
    workerId: "ai-question-file-it",
    executorVersion: "ai-question-v1",
    acceptedTypes: [AI_QUESTION_JOB_TYPE],
    leaseDurationMs: 30_000,
  });
  assert.ok(fileJob?.currentLeaseId);
  await executeClaimedAIQuestionGenerationJob(
    fileJob.id,
    fileJob.currentLeaseId,
    fileBatch.id,
    1,
  );
  const fileReady = await getQuestionGenerationBatch(teacher.id, fileBatch.id);
  assert.equal(fileReady.status, "READY");
  assert.equal(fileReady.candidates.length, 1);
  assert.match(
    JSON.stringify(fileReady.candidates[0]?.sourceRefs),
    /lesson\.txt/u,
  );
  await discardQuestionCandidate(
    teacher.id,
    fileBatch.id,
    fileReady.candidates[0]!.id,
    { expectedRevision: fileReady.candidates[0]!.revision },
    { ipAddress: null, userAgent: null },
  );
  assert.equal(
    (await getQuestionGenerationBatch(teacher.id, fileBatch.id)).candidates[0]
      ?.status,
    "DISCARDED",
  );
  const bulkBatch = await queueQuestionGeneration(
    teacher.id,
    {
      courseId: course.id,
      mode: "FILE",
      chapterCode: null,
      conceptIds: [],
      sourceQuestionId: null,
      bloomLevel: "UNDERSTAND",
      difficulty: 2,
      counts: { TRUE_FALSE: 2 },
      singleChoiceOptions: 4,
      multipleChoiceOptions: 4,
      idempotencyKey: randomUUID(),
    },
    new File(["Python 的 print 函数输出内容。"], "bulk-lesson.txt", {
      type: "text/plain",
    }),
    { ipAddress: null, userAgent: null },
  );
  const bulkJob = await claimNextBackgroundJob({
    workerId: "ai-question-bulk-it",
    executorVersion: "ai-question-v2",
    acceptedTypes: [AI_QUESTION_JOB_TYPE],
    leaseDurationMs: 30_000,
  });
  assert.ok(bulkJob?.currentLeaseId);
  await executeClaimedAIQuestionGenerationJob(
    bulkJob.id,
    bulkJob.currentLeaseId,
    bulkBatch.id,
    1,
  );
  const bulkReady = await getQuestionGenerationBatch(teacher.id, bulkBatch.id);
  assert.equal(bulkReady.status, "READY");
  assert.equal(bulkReady.candidates.length, 2);
  const bulkInput = {
    candidates: bulkReady.candidates.map((item) => ({
      id: item.id,
      expectedRevision: item.revision,
      primaryConceptId: item.primaryConceptId,
    })),
  };
  await assert.rejects(
    confirmAllQuestionCandidates(otherTeacher.id, bulkBatch.id, bulkInput, {
      ipAddress: null,
      userAgent: null,
    }),
    /生成任务不存在/u,
  );
  await assert.rejects(
    confirmAllQuestionCandidates(
      teacher.id,
      bulkBatch.id,
      {
        candidates: bulkInput.candidates.map((item) => ({
          ...item,
          expectedRevision: item.expectedRevision + 1,
        })),
      },
      { ipAddress: null, userAgent: null },
    ),
    /候选题已变化/u,
  );
  const bulkResult = await confirmAllQuestionCandidates(
    teacher.id,
    bulkBatch.id,
    bulkInput,
    { ipAddress: null, userAgent: null },
  );
  assert.equal(bulkResult.confirmedCount, 2);
  assert.equal(bulkResult.failed.length, 0);
  const bulkOrigins = await prisma.question.findMany({
    where: { aiGenerationCandidate: { batchId: bulkBatch.id } },
    select: { origin: true },
  });
  assert.deepEqual(
    bulkOrigins.map((item) => item.origin),
    ["AI_GENERATED", "AI_GENERATED"],
  );
  assert.equal(
    (
      await getQuestionGenerationBatch(teacher.id, bulkBatch.id)
    ).candidates.filter((item) => item.status === "CONFIRMED").length,
    2,
  );
  const partialBatch = await queueQuestionGeneration(
    teacher.id,
    {
      courseId: course.id,
      mode: "FILE",
      chapterCode: null,
      conceptIds: [],
      sourceQuestionId: null,
      bloomLevel: "APPLY",
      difficulty: 3,
      counts: { SHORT_ANSWER: 2 },
      singleChoiceOptions: 4,
      multipleChoiceOptions: 4,
      idempotencyKey: randomUUID(),
    },
    new File(["Python 的 len 函数返回序列长度。"], "partial-lesson.txt", {
      type: "text/plain",
    }),
    { ipAddress: null, userAgent: null },
  );
  const oldFetch = globalThis.fetch;
  const oldEnvironment = {
    AI_PROVIDER: process.env.AI_PROVIDER,
    AI_API_KEY: process.env.AI_API_KEY,
    AI_BASE_URL: process.env.AI_BASE_URL,
    AI_MODEL: process.env.AI_MODEL,
  };
  let allowSecond = false;
  let allowMultiple = false;
  let sawSpecificMultipleRepair = false;
  try {
    process.env.AI_PROVIDER = "openai-compatible";
    process.env.AI_API_KEY = "integration-test";
    process.env.AI_BASE_URL = "https://example.invalid/v1";
    process.env.AI_MODEL = "integration-test";
    globalThis.fetch = async (_url, init) => {
      const messages = JSON.parse(String(init?.body)).messages as Array<{
        content: string;
      }>;
      const isReview = messages[0]?.content.includes("独立题目审查助手");
      const input = JSON.parse(messages[1]?.content ?? "{}");
      if (
        input.type === "MULTIPLE_CHOICE" &&
        messages[0]?.content.includes("多选题至少需要两个正确选项")
      )
        sawSpecificMultipleRepair = true;
      const output = isReview
        ? {
            reviews: [
              {
                index: 0,
                factsSupported: true,
                answerConsistent: true,
                clear: true,
                objectiveAligned: true,
                reason: "已核对",
              },
            ],
          }
        : input.type === "MULTIPLE_CHOICE"
          ? {
              questions: [
                {
                  question: {
                    title: "len 函数多选题",
                    content: "下列关于 len 函数的说法，哪些正确？",
                    type: "MULTIPLE_CHOICE",
                    objectiveCode:
                      input.targetObjectiveCode ?? input.objectives[0].code,
                    difficulty: 3,
                    options: [
                      {
                        label: "A",
                        content: "len('ab') 的结果是 2",
                        sortOrder: 1,
                      },
                      {
                        label: "B",
                        content: "len('ab') 的结果是 3",
                        sortOrder: 2,
                      },
                      {
                        label: "C",
                        content: "len([]) 的结果是 0",
                        sortOrder: 3,
                      },
                      {
                        label: "D",
                        content: "len([]) 的结果是 1",
                        sortOrder: 4,
                      },
                    ],
                    answer: {
                      kind: "CHOICE",
                      correctOptionLabels: allowMultiple ? ["A", "C"] : ["A"],
                    },
                    explanation: "len 返回序列长度，因此 A 和 C 正确。",
                    tags: ["序列长度"],
                  },
                  programmingConfig: null,
                  sourceIds: [input.evidence[0].id],
                  primaryConceptId: null,
                },
              ],
            }
          : input.sequence === 2 && !allowSecond
            ? { questions: [] }
            : {
                questions: [
                  {
                    question: {
                      title: `序列长度题 ${input.sequence}`,
                      content: `字符串 s = 'abc'，请说明 len(s) 的结果，并解释原因。题号 ${input.sequence}`,
                      type: "SHORT_ANSWER",
                      objectiveCode:
                        input.targetObjectiveCode ?? input.objectives[0].code,
                      difficulty: 3,
                      options: [],
                      answer: {
                        kind: "REFERENCE",
                        value: "结果为 3，因为字符串包含三个字符。",
                      },
                      explanation: "len 返回字符串中的字符数量。",
                      tags: ["字符串长度"],
                    },
                    programmingConfig: null,
                    sourceIds: [input.evidence[0].id],
                    primaryConceptId: null,
                  },
                ],
              };
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: { content: JSON.stringify(output) },
              finish_reason: "stop",
            },
          ],
        }),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        },
      );
    };
    const partialJob = await claimNextBackgroundJob({
      workerId: "ai-question-partial-it",
      executorVersion: "ai-question-v2",
      acceptedTypes: [AI_QUESTION_JOB_TYPE],
      leaseDurationMs: 30_000,
    });
    assert.ok(partialJob?.currentLeaseId);
    await executeClaimedAIQuestionGenerationJob(
      partialJob.id,
      partialJob.currentLeaseId,
      partialBatch.id,
      1,
    );
    const partial = await getQuestionGenerationBatch(
      teacher.id,
      partialBatch.id,
    );
    assert.equal(partial.status, "PARTIAL");
    assert.equal(partial.generatedCount, 1);
    assert.equal(partial.failedCount, 1);
    const metrics = await loadAIQuestionGenerationMetrics(schoolId, start, end);
    assert.deepEqual(metrics, {
      generated: metricsBefore.generated + 5,
      confirmed: metricsBefore.confirmed + 3,
      editedBeforeConfirmation: metricsBefore.editedBeforeConfirmation + 1,
      reviewEdits: metricsBefore.reviewEdits + 1,
      firstValidationChecks: metricsBefore.firstValidationChecks + 6,
      firstValidationPasses: metricsBefore.firstValidationPasses + 5,
      terminalBatches: metricsBefore.terminalBatches + 4,
      incompleteBatches: metricsBefore.incompleteBatches + 1,
    });
    const empty = await loadAIQuestionGenerationMetrics(
      "another-school",
      start,
      end,
    );
    assert.ok(Object.values(empty).every((value) => value === 0));
    assert.equal(
      (partial.failureDetails as Array<{ ordinal: number }>)[0]?.ordinal,
      2,
    );
    const firstCandidateId = partial.candidates[0]?.id;
    allowSecond = true;
    await retryQuestionGeneration(teacher.id, partialBatch.id);
    const retryBatch = await getQuestionGenerationBatch(
      teacher.id,
      partialBatch.id,
    );
    assert.ok(retryBatch.jobId);
    const retryJob = await claimTestJob(
      retryBatch.jobId,
      "ai-question-retry-it",
    );
    assert.ok(retryJob?.currentLeaseId);
    await executeClaimedAIQuestionGenerationJob(
      retryJob.id,
      retryJob.currentLeaseId,
      partialBatch.id,
      2,
    );
    const completed = await getQuestionGenerationBatch(
      teacher.id,
      partialBatch.id,
    );
    assert.equal(completed.status, "READY");
    assert.equal(completed.candidates.length, 2);
    assert.equal(completed.candidates[0]?.id, firstCandidateId);
    assert.equal((completed.failureDetails as unknown[]).length, 0);
    const retriedCounters =
      await prisma.aIQuestionGenerationBatch.findUniqueOrThrow({
        where: { id: partialBatch.id },
        select: { firstValidationChecks: true, firstValidationPasses: true },
      });
    assert.deepEqual(retriedCounters, {
      firstValidationChecks: 3,
      firstValidationPasses: 2,
    });
    const multipleBatch = await queueQuestionGeneration(
      teacher.id,
      {
        courseId: course.id,
        mode: "FILE",
        chapterCode: null,
        conceptIds: [],
        sourceQuestionId: null,
        bloomLevel: "REMEMBER",
        difficulty: 3,
        counts: { MULTIPLE_CHOICE: 1 },
        singleChoiceOptions: 4,
        multipleChoiceOptions: 4,
        idempotencyKey: randomUUID(),
      },
      new File(["Python 的 len 函数返回序列长度。"], "multiple-lesson.txt", {
        type: "text/plain",
      }),
      { ipAddress: null, userAgent: null },
    );
    const multipleWaiting = await getQuestionGenerationBatch(
      teacher.id,
      multipleBatch.id,
    );
    assert.ok(multipleWaiting.jobId);
    const multipleJob = await claimTestJob(
      multipleWaiting.jobId,
      "ai-question-multiple-it",
    );
    assert.ok(multipleJob?.currentLeaseId);
    await executeClaimedAIQuestionGenerationJob(
      multipleJob.id,
      multipleJob.currentLeaseId,
      multipleBatch.id,
      1,
    );
    const multipleFailed = await getQuestionGenerationBatch(
      teacher.id,
      multipleBatch.id,
    );
    assert.equal(multipleFailed.status, "FAILED");
    assert.match(
      JSON.stringify(multipleFailed.failureDetails),
      /多选题至少需要两个正确选项/u,
    );
    assert.equal(sawSpecificMultipleRepair, true);
    allowMultiple = true;
    await retryQuestionGeneration(teacher.id, multipleBatch.id);
    const multipleRetry = await getQuestionGenerationBatch(
      teacher.id,
      multipleBatch.id,
    );
    assert.ok(multipleRetry.jobId);
    const multipleRetryJob = await claimTestJob(
      multipleRetry.jobId,
      "ai-question-multiple-retry-it",
    );
    assert.ok(multipleRetryJob?.currentLeaseId);
    await executeClaimedAIQuestionGenerationJob(
      multipleRetryJob.id,
      multipleRetryJob.currentLeaseId,
      multipleBatch.id,
      2,
    );
    const multipleReady = await getQuestionGenerationBatch(
      teacher.id,
      multipleBatch.id,
    );
    assert.equal(multipleReady.status, "READY");
    assert.equal(multipleReady.candidates.length, 1);
    assert.deepEqual(
      (
        multipleReady.candidates[0]?.questionJson as {
          answer: { correctOptionLabels: string[] };
        }
      ).answer.correctOptionLabels,
      ["A", "C"],
    );
  } finally {
    globalThis.fetch = oldFetch;
    for (const [key, value] of Object.entries(oldEnvironment)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
  const pendingBatch = await queueQuestionGeneration(
    teacher.id,
    { ...analogyInput, idempotencyKey: randomUUID() },
    null,
    { ipAddress: null, userAgent: null },
  );
  await deleteQuestionGenerationBatch(teacher.id, pendingBatch.id, {
    ipAddress: null,
    userAgent: null,
  });
  const hiddenPendingBatch =
    await prisma.aIQuestionGenerationBatch.findUniqueOrThrow({
      where: { id: pendingBatch.id },
    });
  assert.ok(hiddenPendingBatch.jobId);
  assert.equal(
    (
      await prisma.backgroundJob.findUniqueOrThrow({
        where: { id: hiddenPendingBatch.jobId },
      })
    ).status,
    "PENDING",
  );
  assert.equal(
    (await listQuestionGenerationBatches(teacher.id)).some(
      (item) => item.id === pendingBatch.id,
    ),
    false,
  );
  const legacyQuestions = await prisma.question.createManyAndReturn({
    data: Array.from({ length: 21 }, (_, index) => ({
      creatorId: teacher.id,
      questionCategoryId: course.questionCategoryId,
      title: `历史来源样本 ${index}`,
      content: "历史题干",
      type: "TRUE_FALSE",
      correctBoolean: true,
      explanation: "历史解析",
      tags: ["AI 辅助出题"],
    })),
    select: { id: true },
  });
  await prisma.aIQuestionGenerationCandidate.createMany({
    data: legacyQuestions.slice(0, 20).map(({ id }, index) => ({
      batchId: pendingBatch.id,
      ordinal: index + 1,
      status: "CONFIRMED",
      confirmedQuestionId: id,
      questionJson: { title: "采纳后的标题", tags: ["教师标签"] },
      sourceRefs: [],
      qualityFlags: [],
      reviewHistory:
        index % 3 === 0
          ? []
          : [
              {
                revision: 1,
                questionJson: {
                  title: index % 3 === 1 ? "初始标题" : "采纳后的标题",
                  tags: ["原标签"],
                },
                programmingConfig: null,
              },
            ],
    })),
  });
  const migration = readFileSync(
    "prisma/migrations/20261110140000_ai_question_provenance/migration.sql",
    "utf8",
  );
  const backfill = migration.slice(migration.indexOf("WITH confirmed AS"));
  for (const updatedCount of [20, 0]) {
    assert.equal(await prisma.$executeRawUnsafe(backfill), updatedCount);
    const origins = new Map(
      (
        await prisma.question.findMany({
          where: { id: { in: legacyQuestions.map(({ id }) => id) } },
          select: { id: true, origin: true },
        })
      ).map(({ id, origin }) => [id, origin]),
    );
    assert.deepEqual(
      legacyQuestions.map(({ id }) => origins.get(id)),
      legacyQuestions.map((_, index) =>
        index === 20
          ? "MANUAL"
          : index % 3 === 1
            ? "AI_ASSISTED"
            : "AI_GENERATED",
      ),
    );
  }
  const syllabus = await publishExamTestSyllabus(
    prisma,
    course.id,
    teacher.id,
    4,
  );
  const scope = {
    courseId: course.id,
    mode: "ANALOGY",
    sourceQuestionId: original.id,
    objectiveCodes: ["O1", "O2", "O3", "O4"],
    counts: { FILL_BLANK: 1 },
    singleChoiceOptions: 4,
    multipleChoiceOptions: 4,
    idempotencyKey: randomUUID(),
  };
  const context = { ipAddress: null, userAgent: null };
  await assert.rejects(
    queueQuestionGeneration(
      teacher.id,
      { ...scope, objectiveCodes: ["FOREIGN"] },
      null,
      context,
    ),
    /当前正式大纲/,
  );
  const run = await queueQuestionGeneration(teacher.id, scope, null, context);
  const waiting = await getQuestionGenerationBatch(teacher.id, run.id);
  assert.equal(waiting.objectives.length, 4);
  assert.ok(waiting.jobId);
  const leased = await claimTestJob(waiting.jobId, "ai-question-it-multi");
  assert.ok(leased?.currentLeaseId);
  await executeClaimedAIQuestionGenerationJob(
    leased.id,
    leased.currentLeaseId,
    run.id,
    1,
  );
  const generated = (await getQuestionGenerationBatch(teacher.id, run.id))
    .candidates[0];
  assert.ok(generated);
  const edit = {
    expectedRevision: generated.revision,
    question: {
      ...(generated.questionJson as Record<string, unknown>),
      objectiveCodes: scope.objectiveCodes,
    },
    programmingConfig: null,
    sourceIds: (generated.sourceRefs as Array<{ id: string }>).map(
      ({ id }) => id,
    ),
  };
  await assert.rejects(
    editQuestionCandidate(
      teacher.id,
      run.id,
      generated.id,
      {
        ...edit,
        question: { ...edit.question, objectiveCodes: ["FOREIGN"] },
      },
      context,
    ),
    /不属于该任务的正式大纲/,
  );
  const saved = await editQuestionCandidate(
    teacher.id,
    run.id,
    generated.id,
    edit,
    context,
  );
  const outcome = await confirmQuestionCandidate(
    teacher.id,
    run.id,
    generated.id,
    {
      expectedRevision: saved.revision,
    },
    context,
  );
  const linked = await prisma.questionCourseObjective.findMany({
    where: {
      questionId: outcome.questionId,
      courseId: course.id,
      syllabusStructureId: syllabus.id,
    },
    orderBy: { objectiveCode: "asc" },
    select: { objectiveCode: true },
  });
  assert.deepEqual(
    linked.map(({ objectiveCode }) => objectiveCode),
    scope.objectiveCodes,
  );
  console.log("AI question confirmed with four syllabus objectives");
  // The mock generates identical text for the same question type and ordinal.
  await prisma.question.update({
    where: { id: outcome.questionId },
    data: { deletedAt: new Date() },
  });

  const concept = await prisma.knowledgeGraphConcept.create({
    data: { courseId: course.id, stableKey: "objective-scope-test" },
  });
  const { publishVersion } = await createPublishedGraphFixture(
    course.id,
    teacher.id,
    syllabus.id,
  );
  const graph = await publishVersion(40, [concept.id]);
  const point = graph.nodes[0];
  assert.ok(point);
  await prisma.conceptObjectiveLink.createMany({
    data: [
      {
        courseId: course.id,
        conceptId: concept.id,
        syllabusStructureId: syllabus.id,
        objectiveCode: "O1",
        source: "MANUAL",
      },
      {
        courseId: course.id,
        conceptId: concept.id,
        syllabusStructureId: syllabus.id,
        objectiveCode: "O2",
        source: "DERIVED",
      },
    ],
  });
  const scopedRequest = {
    ...scope,
    conceptIds: [concept.id],
    objectiveCodes: ["O2"],
    idempotencyKey: randomUUID(),
  };
  await assert.rejects(
    queueQuestionGeneration(teacher.id, scopedRequest, null, context),
    /已确认绑定范围/,
  );
  const boundRun = await queueQuestionGeneration(
    teacher.id,
    { ...scopedRequest, objectiveCodes: [] },
    null,
    context,
  );
  const boundBatch = await getQuestionGenerationBatch(teacher.id, boundRun.id);
  assert.ok(boundBatch.jobId);
  const boundLease = await claimTestJob(
    boundBatch.jobId,
    "ai-question-it-mapping",
  );
  assert.ok(boundLease.currentLeaseId);
  await executeClaimedAIQuestionGenerationJob(
    boundLease.id,
    boundLease.currentLeaseId,
    boundRun.id,
    1,
  );
  const boundCandidate = (
    await getQuestionGenerationBatch(teacher.id, boundRun.id)
  ).candidates[0];
  assert.ok(boundCandidate);
  assert.equal(boundCandidate.primaryConceptId, concept.id);
  assert.deepEqual(
    (boundCandidate.questionJson as { objectiveCodes: string[] })
      .objectiveCodes,
    ["O1"],
  );
  await assert.rejects(
    editQuestionCandidate(
      teacher.id,
      boundRun.id,
      boundCandidate.id,
      {
        expectedRevision: boundCandidate.revision,
        question: {
          ...(boundCandidate.questionJson as Record<string, unknown>),
          objectiveCodes: ["O2"],
        },
        programmingConfig: null,
        sourceIds: (boundCandidate.sourceRefs as Array<{ id: string }>).map(
          ({ id }) => id,
        ),
      },
      context,
    ),
    /已确认绑定不一致/,
  );

  const importData = questionImportCommitSchema.parse({
    source: { fileName: "mapping-test.txt", checksum: "c".repeat(64) },
    categoryId: course.questionCategoryId,
    objectiveScope: {
      courseId: course.id,
      syllabusStructureId: syllabus.id,
      graphVersionId: graph.id,
    },
    questions: [
      {
        rowKey: "1",
        title: point.code + " 客观题",
        content: "Python 使用缩进划分代码块。",
        type: "TRUE_FALSE",
        options: [],
        answer: { kind: "BOOLEAN", value: true },
        explanation: "",
        tags: [],
        objectiveConceptId: concept.id,
        objectiveCodes: ["O1"],
      },
    ],
  });
  await assert.rejects(
    commitTeacherQuestionImport(
      teacher.id,
      {
        ...importData,
        questions: importData.questions.map((item) => ({
          ...item,
          objectiveCodes: ["O2"],
        })),
      },
      context,
    ),
    /课程目标绑定已变化/,
  );
  const imported = await commitTeacherQuestionImport(
    teacher.id,
    importData,
    context,
  );
  const importedBinding =
    await prisma.questionKnowledgeGraphBinding.findFirstOrThrow({
      where: { questionId: imported.questionIds[0], courseId: course.id },
    });
  assert.equal(importedBinding.conceptId, concept.id);
  console.log(
    "Confirmed mappings constrain generation, candidate edits and imports",
  );
  await prisma.$disconnect();
}

main().catch(async (error) => {
  await prisma.$disconnect();
  console.error(error);
  process.exitCode = 1;
});
