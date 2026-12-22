import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { prisma } from "@/lib/prisma";
import {
  getTeacherQualityReports,
  previewTeacherHistory,
  freezeHistory,
} from "@/services/quality-reports/service";
import { qualityReportSourceSnapshotSchema } from "@/services/quality-reports/schemas";

test("同分类跨课程按班级仅列最高正式版，预览和生成拒绝越权及过期选择", async (t) => {
  assert.match(
    new URL(process.env.DATABASE_URL ?? "").searchParams.get("schema") ?? "",
    /^unit_it_[a-z0-9_]+$/u,
  );
  t.after(() => prisma.$disconnect());
  const [teacher, other] = await Promise.all(
    ["teacher@example.com", "teacher2@example.com"].map((email) =>
      prisma.user.findUniqueOrThrow({ where: { email } }),
    ),
  );
  const template = await prisma.courseTemplate.findFirstOrThrow();
  const category = () =>
    prisma.questionCourseCategory.create({
      data: {
        schoolId: teacher.schoolId,
        name: randomUUID(),
        normalizedName: randomUUID(),
      },
    });
  const group = await category();
  const makeCourse = (
    teacherId: string,
    questionCategoryId: string,
    courseNo: string,
  ) =>
    prisma.course.create({
      data: {
        teacherId,
        questionCategoryId,
        courseNo,
        templateId: template.id,
        term: "2026",
        name: "历史测试" + courseNo,
        status: "ACTIVE",
      },
    });
  const current = await makeCourse(teacher.id, group.id, "HIST-A");
  const previous = await makeCourse(teacher.id, group.id, "HIST-B");
  const unrelated = await makeCourse(
    teacher.id,
    (await category()).id,
    "HIST-C",
  );
  const foreign = await makeCourse(other.id, group.id, "HIST-D");
  const makeClass = (course: typeof current, name = "一班") =>
    prisma.classroom.create({
      data: {
        courseId: course.id,
        teacherId: course.teacherId,
        name,
        joinCode: randomUUID(),
      },
    });
  const a = await makeClass(current),
    b = await makeClass(previous),
    c = await makeClass(previous, "二班");
  const snapshot = {
    course: {
      id: current.id,
      name: current.name,
      courseNo: current.courseNo,
      term: "2026",
      teacherName: "测试",
      courseNature: "",
      credits: 1,
      majorClass: "",
      college: "",
      major: "",
    },
    classroom: { id: a.id, name: a.name },
    sourceType: "PLATFORM",
    components: [{ code: "A", name: "考试", weight: 1 }],
    students: [
      {
        studentId: null,
        studentNo: "001",
        displayName: "示例",
        status: "SCORED",
        componentScores: { A: 80 },
        totalScore: 80,
      },
    ],
    outcomes: [],
    attendance: { sessionCount: 0, presentRate: null },
    sourceReference: {},
  };
  const report = (room: typeof a, versionNumber: number, approved = true) =>
    prisma.courseQualityReport.create({
      data: {
        courseId: room.courseId,
        classroomId: room.id,
        requestedById: room.teacherId,
        versionNumber,
        sourceType: "PLATFORM",
        status: "SUCCEEDED",
        reviewStatus: approved ? "APPROVED" : "PENDING_REVIEW",
        inputFingerprint: randomUUID(),
        templateVersion: "test",
        templateChecksumSha256: "0".repeat(64),
        calculationRuleVersion: "test",
        promptVersion: "test",
        sourceSnapshotJson: {
          ...snapshot,
          course: { ...snapshot.course, id: room.courseId },
          classroom: { id: room.id, name: room.name },
        },
      },
    });
  const first = await report(a, 1),
    old = await report(b, 1),
    latest = await report(b, 2),
    draft = await report(b, 3, false),
    second = await report(c, 4);
  const wrong = await report(await makeClass(unrelated), 1),
    outside = await report(await makeClass(foreign), 1);
  await report(await makeClass(current, "仅草稿"), 2, false);
  await prisma.course.update({
    where: { id: previous.id },
    data: { status: "ARCHIVED", archivedAt: new Date() },
  });
  const archive = await getTeacherQualityReports(teacher.id, previous.id);
  assert.ok(archive.reports.some(r => r.id === draft.id && r.reviewStatus === "PENDING_REVIEW"));
  const options = (await getTeacherQualityReports(teacher.id, current.id, a.id))
    .historyOptions;
  assert.deepEqual(
    new Set(options.map((r) => r.id)),
    new Set([first.id, latest.id, second.id]),
  );
  assert.equal(options.length, 3);
  assert.equal(
    (await previewTeacherHistory(teacher.id, current.id, latest.id)).term,
    "2026",
  );
  const source = qualityReportSourceSnapshotSchema.parse(snapshot);
  for (const row of [old, draft, wrong, outside]) {
    await assert.rejects(
      previewTeacherHistory(teacher.id, current.id, row.id),
      /不可用|更新的正式报告/,
    );
    await assert.rejects(
      freezeHistory(teacher.id, source, {
        mode: "PLATFORM",
        reportId: row.id,
        problem: "测试问题",
        action: "测试改进",
      }),
      /不可用|更新的正式报告/,
    );
  }
  await prisma.courseQualityReport.update({
    where: { id: draft.id },
    data: { reviewStatus: "APPROVED", reviewedAt: new Date(), reviewedById: teacher.id },
  });
  const refreshed = await getTeacherQualityReports(teacher.id, current.id, a.id);
  assert.ok(refreshed.historyOptions.some(r => r.id === draft.id));
  assert.ok(!refreshed.historyOptions.some(r => r.id === latest.id));
  await previewTeacherHistory(teacher.id, current.id, draft.id);
});
