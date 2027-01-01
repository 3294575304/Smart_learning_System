import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after } from "node:test";

import { prisma } from "@/lib/prisma";
import { aiAttemptKey } from "@/services/ai/governance";
import { aiCostPerMillion } from "@/services/ai/governance-metrics";
import {
  AuthenticationError,
  AuthorizationError,
  ResourceNotFoundError,
} from "@/services/auth/policy";
import { hashPasswordCore } from "@/services/auth/password-core";
import { getUsageOverview } from "@/services/super-admin/usage-overview";
import { getUsageReports } from "@/services/super-admin/usage-reports";
import { usageReportSchema } from "@/services/super-admin/usage-reports-schema";

const database = new URL(process.env.DATABASE_URL ?? "");
assert.match(
  database.searchParams.get("schema") ?? "",
  /^unit_it_[a-z0-9_]+$/u,
);
after(() => prisma.$disconnect());

const range = { from: "2020-12-11", to: "2020-12-11" };
const createdAt = new Date("2020-12-10T16:00:00Z");
test("只允许三项报告筛选、三种列表模式以及明细状态", () => {
  for (const extra of [
    { teacherId: "other" },
    { mode: "teacher" },
    { page: 0 },
    { source: "unknown" },
    { q: "a" },
    { options: "sender", q: "x".repeat(81) },
  ]) {
    assert.equal(
      usageReportSchema.safeParse({ ...range, ...extra }).success,
      false,
    );
  }
});

test("授权、跨校同名、来源、按申请时间筛选、版本与正文模型日志关联", async () => {
  const passwordHash = await hashPasswordCore(randomUUID());
  const admin = await prisma.user.create({
    data: { role: "SUPER_ADMIN", passwordHash },
  });
  const setup = async (name: string, teacherNo: string) => {
    const school = await prisma.school.create({
      data: { name, key: randomUUID() },
    });
    const sender = await prisma.user.create({
      data: {
        role: "TEACHER",
        passwordHash,
        schoolId: school.id,
        profile: { create: { displayName: "李老师", teacherNo } },
      },
    });
    return { schoolId: school.id, senderId: sender.id };
  };
  const a = await setup("甲校", "TA01"),
    b = await setup("乙校", "TB01");
  const input = { ...range, schoolId: a.schoolId };
  const query = usageReportSchema.parse(input);
  await assert.rejects(getUsageReports("", query), AuthenticationError);
  await assert.rejects(getUsageReports(a.senderId, query), AuthorizationError);
  await assert.rejects(getUsageOverview(a.senderId, input), AuthorizationError);
  await assert.rejects(
    getUsageReports(admin.id, { ...query, schoolId: "unknown" }),
    ResourceNotFoundError,
  );
  const course = await prisma.course.create({
    data: {
      teacher: { connect: { id: a.senderId } },
      courseNo: "DS202",
      term: "2025",
      name: "数据结构",
      template: {
        create: { code: "DS", name: "数据结构", schoolId: a.schoolId },
      },
      questionCategory: {
        create: {
          name: "数据结构",
          normalizedName: "数据结构",
          schoolId: a.schoolId,
        },
      },
    },
  });
  const cl = await prisma.classroom.create({
    data: {
      teacherId: a.senderId,
      courseId: course.id,
      name: "测试班",
      joinCode: randomUUID(),
    },
  });
  const common = {
    requestedById: a.senderId,
    createdAt,
    versionNumber: 1,
    inputFingerprint: "a".repeat(64),
    templateVersion: "v1",
    templateChecksumSha256: "b".repeat(64),
    calculationRuleVersion: "r1",
    promptVersion: "v2",
    sourceSnapshotJson: { marker: "do-not-return" },
  };
  const job = await prisma.backgroundJob.create({
    data: {
      type: "QUALITY_REPORT",
      input: {},
      inputFingerprint: common.inputFingerprint,
      idempotencyKey: randomUUID(),
      requestedById: a.senderId,
    },
  });
  const linked = {
    ...common,
    courseId: course.id,
    classroomId: cl.id,
    sourceType: "PLATFORM" as const,
  };
  await prisma.courseQualityReport.create({
    data: { ...linked, createdAt: new Date(createdAt.getTime() - 1) },
  });
  const report = await prisma.courseQualityReport.create({
    data: {
      ...linked,
      versionNumber: 2,
      inputFingerprint: "c".repeat(64),
      status: "SUCCEEDED",
      reviewStatus: "APPROVED",
      reviewedAt: createdAt,
      aiStatus: "FALLBACK",
      narrativeSnapshotJson: { qualityAudit: { status: "READY" } },
      backgroundJobId: job.id,
    },
  });
  const upload = {
    ...common,
    sourceType: "UPLOAD" as const,
    standaloneVersion: 1,
  };
  const student = await prisma.user.create({
    data: { role: "STUDENT", passwordHash, schoolId: a.schoolId },
  });
  await prisma.courseQualityReport.createMany({
    data: [
      { ...upload, standaloneKey: "d".repeat(64), status: "FAILED" },
      { ...upload, standaloneKey: "e".repeat(64), requestedById: b.senderId },
      // 异常归属不能泄露学生或跨校课程，也不能污染概览计数。
      { ...upload, standaloneKey: "1".repeat(64), requestedById: student.id },
      {
        ...linked,
        versionNumber: 4,
        inputFingerprint: "2".repeat(64),
        requestedById: b.senderId,
      },
      {
        ...linked,
        versionNumber: 3,
        inputFingerprint: "f".repeat(64),
        sourceType: "UPLOAD",
        createdAt: new Date(createdAt.getTime() + 86400000),
      },
    ],
  });
  await prisma.auditLog.createMany({
    data: ["docx", "docx", "draft-docx"].map((artifact) => ({
      action: "QUALITY_REPORT_DOWNLOADED" as const,
      targetType: "QUALITY_REPORT" as const,
      targetId: report.id,
      actorId: a.senderId,
      summary: "测试",
      afterData: { artifact },
    })),
  });
  const attempt = {
    createdAt,
    schoolId: a.schoolId,
    capability: "quality_report",
    model: "demo",
    operation: "test",
    requestKey: aiAttemptKey({
      actorId: a.senderId,
      capability: "quality_report",
      requestId: job.id,
    }),
  };
  await prisma.aIProviderAttemptLog.createMany({
    data: [
      { ...attempt, outcome: "RETURNED", totalTokens: 200, latencyMs: 10 },
      {
        ...attempt,
        outcome: "FAILED",
        latencyMs: 20,
        errorCode: "PROVIDER_TIMEOUT",
      },
      { ...attempt, outcome: "REJECTED", latencyMs: 0 },
      { ...attempt, outcome: "RETURNED", schoolId: b.schoolId, latencyMs: 50 },
    ],
  });
  const run = (extra: Record<string, unknown>) =>
    getUsageReports(admin.id, usageReportSchema.parse({ ...input, ...extra }));
  const all = await run({});
  assert("summary" in all);
  assert.deepEqual(all.summary, {
    total: 2,
    succeeded: 1,
    failed: 1,
    pending: 0,
    approved: 1,
    downloaded: 1,
    fallback: 1,
    ready: 1,
    audited: 1,
    senders: 1,
    courses: 1,
  });
  assert.doesNotMatch(
    JSON.stringify(all),
    /do-not-return|requestKey|backgroundJobId|Snapshot|errorCode/,
  );
  const row = all.records.find((r) => r.id === report.id);
  assert.equal(row?.classroom, "测试班");
  assert.equal(row?.teacherName, "李老师");
  assert.equal(row?.version, 2);
  assert.equal(row?.attempts.length, 3);
  assert.equal(
    row?.attempts.find((v) => v.outcome === "RETURNED")?.estimatedCost,
    (200 / 1e6) * aiCostPerMillion(),
  );
  assert.equal(
    row?.attempts.find((v) => v.outcome === "FAILED")?.estimatedCost,
    null,
  );
  const filtered = await run({ status: "failed", page: 15 });
  assert(
    "summary" in filtered &&
      filtered.summary.total === 2 &&
      filtered.total === 1 &&
      filtered.page === 1,
  );
  assert.equal(filtered.records[0].source, "STANDALONE");
  assert.equal((await run({ source: "STANDALONE" })).total, 1);
  assert.equal((await run({ source: "UPLOAD" })).total, 0);
  assert.equal((await run({ senderId: b.senderId })).total, 0);
  assert.equal(
    (await run({ schoolId: b.schoolId, courseId: course.id })).total,
    0,
  );
  const byCourse = await run({ mode: "course" });
  assert(
    "groups" in byCourse &&
      byCourse.groups.length === 2 &&
      byCourse.groups.some((g) => g.id === "standalone"),
  );
  const bySender = await run({ mode: "sender" });
  assert("groups" in bySender && bySender.groups[0].count === 2);
  const names = await run({ options: "sender", q: "李", schoolId: undefined });
  assert("items" in names && names.items.length === 2);
  const sender = await run({ options: "sender", q: "ta01" });
  assert("items" in sender && sender.items[0].id === a.senderId);
  const courses = await run({ options: "course", q: "DS2" });
  assert("items" in courses && courses.items[0].id === course.id);
  assert.equal((await run({ options: "course", q: "%" })).total, 0);
  const { totals, schools } = await getUsageOverview(admin.id, input);
  const brief = await getUsageOverview(admin.id, input, { skipTrends: true });
  assert.equal(brief.totals.calls, totals.calls);
  assert.deepEqual(brief.schools, schools);
  assert.equal(totals.avgLatencyMs, 15);
  assert.equal(totals.rejected, 1);
  assert.equal(totals.calls, 2);
  assert.equal(totals.rejected, 1);
  assert.equal(totals.unmetered, 1);
  assert.equal(totals.p95Ms, 20);
  assert.equal(totals.hourly[0].calls, 2);
  assert.equal(totals.daily[0].calls, 2);
  assert.equal(totals.errors[0].count, 1);
  assert.equal(schools[0].reports, 2);
  assert.equal(schools[0].drafted, 1);
  assert.equal(schools[0].fallback, 1);
  const other = await getUsageOverview(admin.id, {
    ...range,
    schoolId: b.schoolId,
  });
  assert.equal(other.schools[0].reports, 1);
});
