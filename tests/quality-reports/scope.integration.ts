import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { prisma } from "@/lib/prisma";
import { createPublishedGraphFixture } from "../helpers/teaching-graph-fixture";
import {
  getTeacherQualityReports,
  queueUploadedQualityReport,
} from "@/services/quality-reports/service";
import { qualityReportSourceSnapshotSchema } from "@/services/quality-reports/schemas";
import { STANDALONE_SYLLABUS_JOB_TYPE } from "@/services/quality-reports/standalone-syllabus";
import { parseSpreadsheetWorkbook } from "@/services/student-imports/spreadsheet-parser";

async function checkFormativeDownloads(
  token: string,
  teacherId: string,
  otherTeacherId: string,
  studentId: string,
) {
  const studentToken = randomUUID();
  await prisma.authSession.create({
    data: {
      userId: studentId,
      tokenHash: createHash("sha256").update(studentToken).digest("hex"),
      expiresAt: new Date(Date.now() + 60000),
    },
  });
  const reference = {
    fileVersionId: teacherId,
    checksumSha256: "e".repeat(64),
  };
  const foreignJob = await prisma.backgroundJob.create({
    data: {
      type: STANDALONE_SYLLABUS_JOB_TYPE,
      requestedById: otherTeacherId,
      status: "SUCCEEDED",
      result: { ...reference, provider: "openai-compatible" },
      input: {},
      inputFingerprint: "b".repeat(64),
      idempotencyKey: randomUUID(),
    },
  });
  const settings = {
    courseName: "Python 程序设计",
    term: "测试学期",
    teacherName: "教师",
    classroomName: "测试班",
    grade: {
      studentNoColumn: "学号",
      components: [{ code: "H", name: "作业", column: "作业", weight: 1 }],
    },
    outcomes: [
      {
        code: "A",
        title: "应用",
        threshold: 0.6,
        allocations: [{ componentCode: "H", rate: 1 }],
      },
    ],
  };
  function download(
    session: string,
    format: string,
    input: unknown = settings,
    type = "text/csv",
  ) {
    const body = new FormData();
    body.set("format", format);
    body.set("input", JSON.stringify(input));
    body.set(
      "grade",
      new File(["学号,作业\n0012345678901,70\n"], "sample.csv", { type }),
    );
    return fetch(
      "http://127.0.0.1:3193/api/teacher/quality-reports/standalone/export",
      {
        method: "POST",
        headers: session ? { cookie: `smart_learning_session=${session}` } : {},
        body,
      },
    );
  }
  assert.equal((await download("", "regular")).status, 401);
  assert.equal((await download(studentToken, "regular")).status, 403);
  assert.equal((await download(token, "unknown")).status, 400);
  assert.equal((await download(token, "regular", {})).status, 400);
  assert.equal(
    (await download(token, "regular", settings, "image/png")).status,
    400,
  );
  assert.equal(
    (
      await download(token, "attainment", {
        ...settings,
        syllabusReference: { ...reference, jobId: foreignJob.id },
      })
    ).status,
    404,
  );
  const count = await prisma.courseQualityReport.count();
  for (const format of ["regular", "attainment", "regular"]) {
    const response = await download(token, format);
    assert.equal(response.status, 200);
    assert.match(
      response.headers.get("cache-control") ?? "",
      /private, no-store/u,
    );
    assert.match(
      response.headers.get("content-disposition") ?? "",
      /attachment;.*\.xlsx$/u,
    );
    const workbook = parseSpreadsheetWorkbook(
      "xlsx",
      Buffer.from(await response.arrayBuffer()),
    );
    assert.equal(
      workbook.sheets[0]?.name,
      format === "regular" ? "平时成绩表" : "总评",
    );
    const [names, weights, student] = workbook.sheets[0].rows;
    assert.equal(
      names.cells[3].value,
      format === "regular" ? "平时成绩" : "总评成绩",
    );
    assert.equal(weights.cells[2].value, "（100%）");
    assert.equal(student.cells[3].value, "70");
  }
  assert.equal(await prisma.courseQualityReport.count(), count);
  const logs = await prisma.auditLog.findMany({
    where: {
      actorId: teacherId,
      action: "GRADE_EXPORT_DOWNLOADED",
      targetType: "QUALITY_REPORT",
    },
  });
  assert.equal(logs.length, 3);
  assert.doesNotMatch(JSON.stringify(logs), /0012345678901|sample\.csv/u);
  console.log(
    "PASS standalone exports: authorization, input, ownership, private XLSX, retry and audit",
  );
}

async function main() {
  assert.match(
    new URL(process.env.DATABASE_URL ?? "").searchParams.get("schema") ?? "",
    /^quality_scope_it_/u,
  );
  const [teacher, outsider, student, otherStudent] = await Promise.all(
    [
      "teacher@example.com",
      "teacher2@example.com",
      "student@example.com",
      "student2@example.com",
    ].map((email) =>
      prisma.user.findUniqueOrThrow({
        where: { email },
        include: { profile: true },
      }),
    ),
  );
  const template = await prisma.courseTemplate.findFirstOrThrow();
  const course = await prisma.course.create({
    data: {
      teacher: { connect: { id: teacher.id } },
      template: { connect: { id: template.id } },
      questionCategory: {
        create: {
          name: "报告分班回归",
          normalizedName: `quality-scope-${randomUUID()}`,
          schoolId: teacher.schoolId,
        },
      },
      name: "报告分班回归",
      courseNo: randomUUID(),
      term: "2026",
    },
  });
  const a = await prisma.classroom.create({
    data: {
      courseId: course.id,
      teacherId: teacher.id,
      name: "报告甲班",
      joinCode: randomUUID(),
      status: "COMPLETED",
      memberships: { create: { studentId: student.id } },
    },
  });
  const b = await prisma.classroom.create({
    data: {
      courseId: course.id,
      teacherId: teacher.id,
      name: "报告乙班",
      joinCode: randomUUID(),
      memberships: { create: { studentId: otherStudent.id } },
    },
  });
  await createPublishedGraphFixture(course.id, teacher.id);
  const syllabus = await prisma.publishedSyllabusStructure.findFirstOrThrow({
    where: { courseId: course.id },
  });
  const fingerprint = "b".repeat(64);
  const draft = await prisma.assessmentSchemeDraft.create({
    data: {
      courseId: course.id,
      createdById: teacher.id,
      structureJson: {},
      sourceFingerprint: fingerprint,
    },
  });
  const review = await prisma.assessmentSchemeReviewRevision.create({
    data: {
      draftId: draft.id,
      courseId: course.id,
      editedById: teacher.id,
      revisionNumber: 1,
      structureJson: {},
      sourceFingerprint: fingerprint,
    },
  });
  const scheme = await prisma.publishedAssessmentScheme.create({
    data: {
      courseId: course.id,
      reviewRevisionId: review.id,
      sourcePublishedSyllabusStructureId: syllabus.id,
      publishedById: teacher.id,
      versionNumber: 1,
      structureJson: {},
      sourceFingerprint: fingerprint,
      calculationRuleVersion: "test",
      components: {
        create: {
          code: "FINAL",
          name: "期末考试",
          type: "FINAL_EXAM",
          fullScore: 100,
          weight: 100,
          sourceType: "MANUAL",
          sortOrder: 1,
          sourceJson: [],
          rubricJson: [],
        },
      },
    },
  });
  await prisma.course.update({
    where: { id: course.id },
    data: {
      currentPublishedSyllabusStructureId: syllabus.id,
      currentPublishedAssessmentSchemeId: scheme.id,
    },
  });
  const context = { ipAddress: null, userAgent: "quality-scope-test" };
  function fileFor(member: typeof student) {
    return new File(
      [
        `学号,姓名,期末考试(100%)\n${member.profile!.studentNo},${member.profile!.displayName},80\n`,
      ],
      "grades.csv",
      { type: "text/csv" },
    );
  }
  const input = {
    sourceType: "UPLOAD",
    classroomId: a.id,
    teachingMethodDetails: "小组讨论",
    scoringCriteria: "按评分细则逐项核对",
  };
  await assert.rejects(
    queueUploadedQualityReport(
      outsider.id,
      course.id,
      input,
      fileFor(student),
      context,
    ),
    /不存在/u,
  );
  await assert.rejects(
    queueUploadedQualityReport(
      teacher.id,
      course.id,
      input,
      fileFor(otherStudent),
      context,
    ),
    /名单不符/u,
  );
  await assert.rejects(
    queueUploadedQualityReport(
      teacher.id,
      course.id,
      { ...input, classroomId: b.id },
      fileFor(student),
      context,
    ),
    /名单不符/u,
  );
  const queued = await queueUploadedQualityReport(
    teacher.id,
    course.id,
    input,
    fileFor(student),
    context,
  );
  const snapshot = qualityReportSourceSnapshotSchema.parse(
    queued.report.sourceSnapshotJson,
  );
  assert.equal(snapshot.classroom.id, a.id);
  assert.equal(snapshot.students.length, 1);
  assert.equal(snapshot.students[0]?.studentId, student.id);
  assert.equal(snapshot.components[0]?.weight, 1);
  assert.equal(
    snapshot.course.teachingMethodDetails,
    input.teachingMethodDetails,
  );
  const replay = await queueUploadedQualityReport(
    teacher.id,
    course.id,
    input,
    fileFor(student),
    context,
  );
  assert.equal(replay.report.id, queued.report.id);
  await queueUploadedQualityReport(
    teacher.id,
    course.id,
    { ...input, classroomId: b.id },
    fileFor(otherStudent),
    context,
  );
  const scoped = await getTeacherQualityReports(teacher.id, course.id, a.id);
  assert.equal(scoped.reports.length, 1);
  assert.equal(scoped.reports[0]?.classroom?.id, a.id);
  assert.ok(scoped.classrooms.every((item) => item.id === a.id));
  const all = await getTeacherQualityReports(teacher.id, course.id);
  assert.equal(all.reports.length, 2);
  assert.ok(all.classrooms.some((item) => item.id === a.id));
  await assert.rejects(
    getTeacherQualityReports(outsider.id, course.id, a.id),
    /不存在/u,
  );
  console.log(
    "PASS quality report service: class ownership, closed class options, roster scope, dynamic scheme, retained metadata, idempotency, scoped history",
  );

  if (process.argv.includes("--http")) {
    const token = randomUUID();
    await prisma.authSession.create({
      data: {
        userId: teacher.id,
        tokenHash: createHash("sha256").update(token).digest("hex"),
        expiresAt: new Date(Date.now() + 60000),
      },
    });
    const server = spawn(
      process.execPath,
      [
        resolve("node_modules/next/dist/bin/next"),
        "start",
        "-H",
        "127.0.0.1",
        "-p",
        "3193",
      ],
      {
        env: { ...process.env, BACKGROUND_LONG_TASK_WORKER_WAKE_URL: "" },
        windowsHide: true,
        stdio: "ignore",
      },
    );
    try {
      let ready = false;
      for (let i = 0; i < 60; i++) {
        try {
          if ((await fetch("http://127.0.0.1:3193/login")).ok) {
            ready = true;
            break;
          }
        } catch {}
        await new Promise((r) => setTimeout(r, 250));
      }
      assert.ok(ready, "isolated HTTP server must start");
      const form = new FormData();
      form.set("file", fileFor(student));
      form.set("classroomId", a.id);
      form.set("teachingMethodDetails", "HTTP上传授课方式");
      form.set("scoringCriteria", "HTTP上传评分标准");
      const response = await fetch(
        `http://127.0.0.1:3193/api/teacher/courses/${course.id}/quality-reports`,
        {
          method: "POST",
          headers: { cookie: `smart_learning_session=${token}` },
          body: form,
        },
      );
      assert.equal(response.status, 202);
      const payload = await response.json();
      const report = await prisma.courseQualityReport.findUniqueOrThrow({
        where: { id: payload.data.report.id },
      });
      const saved = qualityReportSourceSnapshotSchema.parse(
        report.sourceSnapshotJson,
      );
      assert.equal(saved.course.teachingMethodDetails, "HTTP上传授课方式");
      assert.equal(saved.course.scoringCriteria, "HTTP上传评分标准");
      const history = await fetch(
        `http://127.0.0.1:3193/api/teacher/courses/${course.id}/quality-reports?classroomId=${a.id}`,
        { headers: { cookie: `smart_learning_session=${token}` } },
      );
      const records = await history.json();
      assert.equal(history.status, 200);
      assert.equal(records.data.reports.length, 2);
      assert.ok(
        records.data.reports.every(
          (item: { classroom: { id: string } }) => item.classroom.id === a.id,
        ),
      );
      console.log(
        "PASS quality report HTTP: multipart metadata preserved and history filtered by classroom",
      );
      await checkFormativeDownloads(token, teacher.id, outsider.id, student.id);
    } finally {
      server.kill();
      await new Promise<void>((r) => {
        if (server.exitCode !== null) r();
        else {
          server.once("exit", () => r());
          setTimeout(r, 3000);
        }
      });
    }
  }
}
main()
  .finally(() => prisma.$disconnect())
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
