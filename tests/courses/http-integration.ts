import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { PrismaClient } from "@prisma/client";
import { PDFDocument, StandardFonts } from "pdf-lib";

import { SESSION_COOKIE_NAME } from "@/services/auth/constants";
import { assertIsolatedIntegrationEnvironment } from "../integration/database";

interface ApiSuccess<T> {
  success: true;
  data: T;
}

assertIsolatedIntegrationEnvironment("HTTP_INTEGRATION_SCHEMA");
const prisma = new PrismaClient();
const port = 13311;
const baseUrl = `http://127.0.0.1:${port}`;

async function testPdf(title: string): Promise<Buffer> {
  const document = await PDFDocument.create();
  document.setTitle(title);
  const font = await document.embedFont(StandardFonts.Helvetica);
  const page = document.addPage([595, 842]);
  page.drawText("Python syllabus text 32 hours", {
    x: 40,
    y: 780,
    font,
    size: 12,
  });
  return Buffer.from(await document.save());
}

let pdfA: Buffer<ArrayBufferLike> = Buffer.alloc(0);
let pdfB: Buffer<ArrayBufferLike> = Buffer.alloc(0);
const rosterCsvA = Buffer.from(
  [
    "学年学期(文本),课程号(文本),学号(文本),姓名(文本),班级(文本),成绩标识(文本),期末成绩(100.0%)(文本),特殊原因(文本),等级成绩类型(文本),备注(文本)",
    "2026-2027-1,HTTP-PY,20260001,学生一,软件1班,,,,,",
    "2026-2027-1,HTTP-PY,20260002,学生二,软件1班,,,,,",
  ].join("\n"),
  "utf8",
);
function buildMatchingRosterCsv(courseNo: string): Buffer {
  return Buffer.from(
    [
      "学年学期(文本),课程号(文本),学号(文本),姓名(文本),班级(文本),成绩标识(文本),期末成绩(100.0%)(文本),特殊原因(文本),等级成绩类型(文本),备注(文本)",
      `2026-2027-1,${courseNo},20260003,学生三,软件2班,,,,,`,
      `2026-2027-1,${courseNo},20260004,已注册学生,软件2班,,,,,`,
    ].join("\n"),
    "utf8",
  );
}
const serverOutput: string[] = [];
const sessionIds: string[] = [];
const createdTemplateIds: string[] = [];
const createdCourseIds: string[] = [];
const createdClassroomIds: string[] = [];
const createdAssignmentIds: string[] = [];
const createdSyllabusIds: string[] = [];
const createdCourseFileIds: string[] = [];
const createdStudentImportBatchIds: string[] = [];
const createdImportUserIds: string[] = [];
const uploadRoot = mkdtempSync(join(tmpdir(), "zhixue-http-syllabus-"));
const workerSecret = randomBytes(32).toString("hex");
const workerWakeUrl = "http://127.0.0.1:13312/wake";
const environment = {
  ...process.env,
  LOCAL_UPLOAD_ROOT: uploadRoot,
  AI_PROVIDER: "mock",
  BACKGROUND_JOB_WORKER_SECRET: workerSecret,
  BACKGROUND_LONG_TASK_WORKER_WAKE_PORT: "13312",
  BACKGROUND_LONG_TASK_WORKER_WAKE_URL: workerWakeUrl,
  BACKGROUND_LONG_TASK_WORKER_POLL_INTERVAL_MS: "100",
};
const workerOutput: string[] = [];
const worker = spawn(
  process.execPath,
  [
    "--conditions=react-server",
    "--import",
    "tsx",
    "services/background-worker/main.ts",
  ],
  {
    cwd: process.cwd(),
    env: environment,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  },
);
worker.stdout.on("data", (chunk: Buffer) =>
  workerOutput.push(chunk.toString()),
);
worker.stderr.on("data", (chunk: Buffer) =>
  workerOutput.push(chunk.toString()),
);
worker.on("error", (error) => workerOutput.push(error.message));

const server = spawn(
  process.execPath,
  [
    resolve("node_modules/next/dist/bin/next"),
    "start",
    "-H",
    "127.0.0.1",
    "-p",
    String(port),
  ],
  {
    cwd: process.cwd(),
    env: environment,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  },
);

server.stdout.on("data", (chunk: Buffer) =>
  serverOutput.push(chunk.toString()),
);
server.stderr.on("data", (chunk: Buffer) =>
  serverOutput.push(chunk.toString()),
);

async function waitForServer(): Promise<void> {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      const response = await fetch(`${baseUrl}/login`);
      if (response.ok) return;
    } catch {
      // The production server is still starting.
    }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 250));
  }
  throw new Error(`Test server did not start:\n${serverOutput.join("")}`);
}

async function waitForWorker(): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (worker.exitCode !== null || worker.signalCode !== null) break;
    try {
      const response = await fetch(workerWakeUrl, {
        method: "POST",
        headers: { Authorization: `Bearer ${workerSecret}` },
        signal: AbortSignal.timeout(1_000),
      });
      if (response.status === 204) return;
    } catch {
      // Wait for the independent worker to open its wake endpoint.
    }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 100));
  }
  throw new Error(`Test worker did not start:\n${workerOutput.join("")}`);
}

async function stopProcess(child: typeof server): Promise<void> {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null)
    return;
  const exited = once(child, "exit");
  child.kill();
  const timeout = setTimeout(() => child.kill("SIGKILL"), 5_000);
  try {
    await exited;
  } finally {
    clearTimeout(timeout);
  }
}

async function sessionCookie(userId: string): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  const session = await prisma.authSession.create({
    data: {
      userId,
      tokenHash: createHash("sha256").update(token).digest("hex"),
      expiresAt: new Date(Date.now() + 120_000),
    },
  });
  sessionIds.push(session.id);
  return `${SESSION_COOKIE_NAME}=${token}`;
}

async function requestJson(
  path: string,
  cookie?: string,
  method = "GET",
  body?: unknown,
): Promise<Response> {
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(cookie ? { cookie } : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function requestMultipart(
  path: string,
  cookie: string | undefined,
  fileName: string,
  mimeType: string,
  data: Buffer,
): Promise<Response> {
  const formData = new FormData();
  formData.set(
    "file",
    new Blob([new Uint8Array(data)], { type: mimeType }),
    fileName,
  );

  return fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: {
      ...(cookie ? { cookie } : {}),
    },
    body: formData,
  });
}

async function main(): Promise<void> {
  [pdfA, pdfB] = await Promise.all([
    testPdf("HTTP Python 教学大纲"),
    testPdf("HTTP Python 教学大纲第二版"),
  ]);

  try {
    await waitForServer();
    await waitForWorker();
    const [admin, teacher, teacherTwo, student] = await Promise.all([
      prisma.user.findUniqueOrThrow({ where: { email: "admin@example.com" } }),
      prisma.user.findUniqueOrThrow({
        where: { email: "teacher@example.com" },
      }),
      prisma.user.findUniqueOrThrow({
        where: { email: "teacher2@example.com" },
      }),
      prisma.user.findUniqueOrThrow({
        where: { email: "student@example.com" },
      }),
    ]);
    const questionCategory =
      await prisma.questionCourseCategory.findFirstOrThrow({
        where: { isActive: true },
        select: { id: true },
      });
    const [adminCookie, teacherCookie, teacherTwoCookie, studentCookie] =
      await Promise.all([
        sessionCookie(admin.id),
        sessionCookie(teacher.id),
        sessionCookie(teacherTwo.id),
        sessionCookie(student.id),
      ]);

    assert.equal(
      (await requestJson("/api/admin/course-templates")).status,
      401,
    );
    assert.equal(
      (await requestJson("/api/admin/course-templates", teacherCookie)).status,
      403,
    );
    assert.equal(
      (await requestJson("/api/admin/course-templates", studentCookie)).status,
      403,
    );
    assert.equal(
      (await requestJson("/api/teacher/course-templates")).status,
      401,
    );
    assert.equal(
      (await requestJson("/api/teacher/course-templates", adminCookie)).status,
      403,
    );
    assert.equal((await requestJson("/api/teacher/courses")).status, 401);
    assert.equal(
      (await requestJson("/api/teacher/courses", adminCookie)).status,
      403,
    );
    assert.equal(
      (await requestJson("/api/teacher/courses", studentCookie)).status,
      403,
    );

    const invalidTemplate = await requestJson(
      "/api/admin/course-templates",
      adminCookie,
      "POST",
      {
        code: "Bad Template",
        name: "",
        description: "",
        version: "",
      },
    );
    assert.equal(invalidTemplate.status, 400);

    const templateCode = `it-course-template-${randomBytes(4).toString("hex")}`;
    const createdTemplateResponse = await requestJson(
      "/api/admin/course-templates",
      adminCookie,
      "POST",
      {
        code: templateCode,
        name: "HTTP 测试课程模板",
        description: "用于课程 HTTP 集成测试",
        version: "1.0",
      },
    );
    assert.equal(createdTemplateResponse.status, 201);
    const createdTemplate =
      (await createdTemplateResponse.json()) as ApiSuccess<{ id: string }>;
    createdTemplateIds.push(createdTemplate.data.id);

    assert.equal(
      (
        await requestJson("/api/admin/course-templates", adminCookie, "POST", {
          code: templateCode,
          name: "重复模板",
          description: "重复",
          version: "1.0",
        })
      ).status,
      409,
    );

    const editTemplateResponse = await requestJson(
      `/api/admin/course-templates/${createdTemplate.data.id}`,
      adminCookie,
      "PATCH",
      {
        name: "HTTP 测试课程模板（更新）",
        description: "更新后的描述",
        version: "1.1",
      },
    );
    assert.equal(editTemplateResponse.status, 200);

    assert.equal(
      (
        await requestJson(
          `/api/admin/course-templates/${createdTemplate.data.id}/disable`,
          adminCookie,
          "POST",
        )
      ).status,
      200,
    );
    assert.equal(
      (
        await requestJson("/api/teacher/courses", teacherCookie, "POST", {
          templateId: createdTemplate.data.id,
          questionCategoryId: questionCategory.id,
          courseNo: `HTTP-${randomBytes(3).toString("hex").toUpperCase()}`,
          term: "2026-2027-1",
          name: "停用模板课程",
          description: "不应被允许",
        })
      ).status,
      404,
    );

    assert.equal(
      (
        await requestJson(
          `/api/admin/course-templates/${createdTemplate.data.id}/enable`,
          adminCookie,
          "POST",
        )
      ).status,
      200,
    );

    const activeTemplatesResponse = await requestJson(
      "/api/teacher/course-templates",
      teacherCookie,
    );
    assert.equal(activeTemplatesResponse.status, 200);
    const activeTemplates =
      (await activeTemplatesResponse.json()) as ApiSuccess<
        Array<{ id: string }>
      >;
    assert.equal(
      activeTemplates.data.some((item) => item.id === createdTemplate.data.id),
      true,
    );

    assert.equal(
      (await requestJson("/api/teacher/courses/not-a-cuid", teacherCookie))
        .status,
      400,
    );
    assert.equal(
      (
        await requestJson(
          "/api/admin/course-templates/cm12345678901234567890123",
          adminCookie,
        )
      ).status,
      404,
    );

    const courseNo = `HTTP-${randomBytes(3).toString("hex").toUpperCase()}`;
    const createCourseResponse = await requestJson(
      "/api/teacher/courses",
      teacherCookie,
      "POST",
      {
        templateId: createdTemplate.data.id,
        questionCategoryId: questionCategory.id,
        courseNo,
        term: "2026-2027-1",
        name: "HTTP 测试课程",
        description: "课程创建测试",
      },
    );
    assert.equal(createCourseResponse.status, 201);
    const createdCourse = (await createCourseResponse.json()) as ApiSuccess<{
      id: string;
    }>;
    createdCourseIds.push(createdCourse.data.id);

    const syllabusPath = `/api/teacher/courses/${createdCourse.data.id}/syllabus`;
    const syllabusDownloadPath = `${syllabusPath}/download`;
    assert.equal(
      (
        await requestMultipart(
          syllabusPath,
          undefined,
          "unauthorized.pdf",
          "application/pdf",
          pdfA,
        )
      ).status,
      401,
    );
    assert.equal(
      (
        await requestMultipart(
          syllabusPath,
          studentCookie,
          "student.pdf",
          "application/pdf",
          pdfA,
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await requestMultipart(
          syllabusPath,
          adminCookie,
          "admin.pdf",
          "application/pdf",
          pdfA,
        )
      ).status,
      403,
    );

    const uploadSyllabusResponse = await requestMultipart(
      syllabusPath,
      teacherCookie,
      "python-syllabus.pdf",
      "application/pdf",
      pdfA,
    );
    assert.equal(uploadSyllabusResponse.status, 200);
    const uploadedSyllabus =
      (await uploadSyllabusResponse.json()) as ApiSuccess<{
        id: string;
        originalName: string;
        sizeBytes: number;
      }>;
    createdSyllabusIds.push(uploadedSyllabus.data.id);
    assert.equal(uploadedSyllabus.data.originalName, "python-syllabus.pdf");
    assert.equal(uploadedSyllabus.data.sizeBytes, pdfA.length);

    const syllabusParsePath = `${syllabusPath}/parse`;
    assert.equal(
      (await requestJson(syllabusParsePath, undefined, "POST")).status,
      401,
    );
    assert.equal(
      (await requestJson(syllabusParsePath, studentCookie, "POST")).status,
      403,
    );
    assert.equal(
      (await requestJson(syllabusParsePath, adminCookie, "POST")).status,
      403,
    );
    assert.equal(
      (await requestJson(syllabusParsePath, teacherTwoCookie, "POST")).status,
      404,
    );
    const parseResponse = await requestJson(
      syllabusParsePath,
      teacherCookie,
      "POST",
    );
    assert.equal(parseResponse.status, 202, await parseResponse.clone().text());
    const parsedSyllabus = (await parseResponse.json()) as ApiSuccess<{
      reused: boolean;
      draft: {
        status: string;
        isCurrentSyllabusVersion: boolean;
      };
    }>;
    assert.equal(parsedSyllabus.data.reused, false);
    assert.equal(parsedSyllabus.data.draft.status, "PENDING");
    assert.equal(parsedSyllabus.data.draft.isCurrentSyllabusVersion, true);
    let parseCompleted = false;
    for (let attempt = 0; attempt < 300; attempt += 1) {
      const response = await requestJson(syllabusParsePath, teacherCookie);
      assert.equal(response.status, 200, await response.clone().text());
      const state = (await response.json()) as ApiSuccess<{
        current: { status: string; result: { courseInfo: unknown } | null };
      }>;
      assert.notEqual(
        state.data.current.status,
        "FAILED",
        JSON.stringify(state),
      );
      if (state.data.current.status === "SUCCEEDED") {
        assert.ok(state.data.current.result?.courseInfo);
        parseCompleted = true;
        break;
      }
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 100));
    }
    assert.ok(
      parseCompleted,
      `Syllabus worker timed out:\n${workerOutput.join("")}`,
    );
    assert.equal(
      (await requestJson(syllabusParsePath, teacherCookie, "POST")).status,
      200,
    );
    const parseQueryResponse = await requestJson(
      syllabusParsePath,
      teacherCookie,
    );
    assert.equal(parseQueryResponse.status, 200);
    assert.equal(
      (await requestJson(syllabusParsePath, studentCookie)).status,
      403,
    );
    assert.equal(
      (await requestJson(syllabusParsePath, adminCookie)).status,
      403,
    );
    assert.equal(
      (await requestJson(syllabusParsePath, teacherTwoCookie)).status,
      404,
    );

    const parseState = (await parseQueryResponse.json()) as ApiSuccess<{
      current: {
        id: string;
        result: {
          courseInfo: unknown;
          objectives: Array<Record<string, unknown>>;
          chapters: unknown[];
          prerequisites: unknown[];
          keyTopics: unknown[];
          difficultTopics: unknown[];
          assessments: unknown[];
          objectiveAssessmentMappings: unknown[];
          materials: unknown[];
          warnings: string[];
        };
      };
      review: null;
      published: { current: null; history: [] };
    }>;
    const reviewPath = `${syllabusParsePath}/${parseState.data.current.id}/review`;
    const publishPath = `${syllabusParsePath}/${parseState.data.current.id}/publish`;
    assert.equal(
      (await requestJson(reviewPath, studentCookie, "PATCH", {})).status,
      403,
    );
    const parsedStructure = parseState.data.current.result;
    const objectiveCount = parsedStructure.objectives.length;
    assert.ok(objectiveCount > 0);
    const share = Math.floor(10_000 / objectiveCount);
    const remainder = 10_000 % objectiveCount;
    const reviewedStructure = {
      ...parsedStructure,
      courseInfo: {
        ...(parsedStructure.courseInfo as Record<string, unknown>),
        credits: 2,
        totalHours: 32,
        theoryHours: 24,
        practiceHours: 8,
      },
      objectives: parsedStructure.objectives.map((objective, index) => ({
        ...objective,
        overallAllocationRate: (share + (index < remainder ? 1 : 0)) / 100,
      })),
    };
    const reviewResponse = await requestJson(
      reviewPath,
      teacherCookie,
      "PATCH",
      {
        expectedRevisionNumber: 0,
        structure: reviewedStructure,
      },
    );
    assert.equal(
      reviewResponse.status,
      200,
      await reviewResponse.clone().text(),
    );
    const review = (await reviewResponse.json()) as ApiSuccess<{
      id: string;
      revisionNumber: number;
    }>;
    assert.equal(review.data.revisionNumber, 1);
    assert.equal(
      (
        await requestJson(reviewPath, teacherCookie, "PATCH", {
          expectedRevisionNumber: 0,
          structure: reviewedStructure,
        })
      ).status,
      409,
    );
    const publishResponse = await requestJson(
      publishPath,
      teacherCookie,
      "POST",
      { reviewRevisionId: review.data.id },
    );
    assert.equal(
      publishResponse.status,
      200,
      await publishResponse.clone().text(),
    );
    const published = (await publishResponse.json()) as ApiSuccess<{
      id: string;
      versionNumber: number;
    }>;
    assert.equal(published.data.versionNumber, 1);
    const replayPublish = await requestJson(
      publishPath,
      teacherCookie,
      "POST",
      { reviewRevisionId: review.data.id },
    );
    assert.equal(replayPublish.status, 200);
    assert.equal(
      ((await replayPublish.json()) as ApiSuccess<{ id: string }>).data.id,
      published.data.id,
    );
    const publishedPath = `${syllabusPath}/published`;
    assert.equal((await requestJson(publishedPath, studentCookie)).status, 403);
    assert.equal((await requestJson(publishedPath, adminCookie)).status, 403);
    assert.equal(
      (await requestJson(publishedPath, teacherTwoCookie)).status,
      404,
    );
    const publishedQuery = await requestJson(publishedPath, teacherCookie);
    assert.equal(publishedQuery.status, 200);
    assert.equal(
      (
        (await publishedQuery.json()) as ApiSuccess<{
          current: { id: string };
          history: unknown[];
        }>
      ).data.current.id,
      published.data.id,
    );

    const graphPath = `/api/teacher/courses/${createdCourse.data.id}/knowledge-graph`;
    assert.equal((await requestJson(graphPath)).status, 401);
    assert.equal((await requestJson(graphPath, adminCookie)).status, 403);
    assert.equal((await requestJson(graphPath, studentCookie)).status, 403);
    assert.equal((await requestJson(graphPath, teacherTwoCookie)).status, 404);
    const graphQueue = await requestJson(graphPath, teacherCookie, "POST");
    assert.equal(graphQueue.status, 202, await graphQueue.clone().text());
    type GraphStateResponse = ApiSuccess<{
      sourceSyllabusStructureId: string;
      draft: {
        id: string;
        status: string;
        structure: unknown;
      } | null;
      review: { id: string; revisionNumber: number } | null;
      published: { current: { id: string } | null; history: unknown[] };
    }>;
    let graphState: GraphStateResponse | null = null;
    for (let attempt = 0; attempt < 300; attempt += 1) {
      const graphQuery = await requestJson(graphPath, teacherCookie);
      assert.equal(graphQuery.status, 200, await graphQuery.clone().text());
      graphState = (await graphQuery.json()) as GraphStateResponse;
      assert.notEqual(
        graphState.data.draft?.status,
        "FAILED",
        JSON.stringify(graphState),
      );
      if (graphState.data.draft?.status === "SUCCEEDED") break;
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 100));
    }
    assert.equal(graphState?.data.draft?.status, "SUCCEEDED");
    assert.ok(graphState?.data.draft?.structure);
    if (!graphState?.data.draft)
      throw new Error("Knowledge graph draft did not finish");
    const graphDraft = graphState.data.draft;
    await prisma.knowledgeGraphDraft.update({
      where: { id: graphDraft.id },
      data: {
        aiEnhancementStatus: "FAILED",
        aiWarningCode: "PROVIDER_HTTP_ERROR",
        aiWarningMessage: "AI 服务返回了 HTTP 错误。",
      },
    });
    const degradedGraphQuery = await requestJson(graphPath, teacherCookie);
    const degradedGraphState = (await degradedGraphQuery.json()) as ApiSuccess<{
      sourceSyllabusStructureId: string;
      draft: { id: string; structure: unknown };
    }>;
    assert.ok(degradedGraphState.data.draft.structure);
    const graphReviewPath = `${graphPath}/drafts/${graphDraft.id}/review`;
    const graphReviewResponse = await requestJson(
      graphReviewPath,
      teacherCookie,
      "PATCH",
      {
        expectedRevisionNumber: 0,
        structure: degradedGraphState.data.draft.structure,
      },
    );
    assert.equal(
      graphReviewResponse.status,
      200,
      await graphReviewResponse.clone().text(),
    );
    const graphReview = (await graphReviewResponse.json()) as ApiSuccess<{
      id: string;
      revisionNumber: number;
    }>;
    const graphPublishPath = `${graphPath}/drafts/${graphDraft.id}/publish`;
    const graphConflict = await requestJson(
      graphPublishPath,
      teacherCookie,
      "POST",
      {
        reviewRevisionId: graphReview.data.id,
        expectedRevisionNumber: 2,
        publishedSyllabusStructureId:
          degradedGraphState.data.sourceSyllabusStructureId,
      },
    );
    assert.equal(graphConflict.status, 409);
    assert.equal(
      ((await graphConflict.json()) as { code: string }).code,
      "GRAPH_REVISION_CONFLICT",
    );
    const graphPublishResponse = await requestJson(
      graphPublishPath,
      teacherCookie,
      "POST",
      {
        reviewRevisionId: graphReview.data.id,
        expectedRevisionNumber: 1,
        publishedSyllabusStructureId:
          degradedGraphState.data.sourceSyllabusStructureId,
      },
    );
    assert.equal(
      graphPublishResponse.status,
      200,
      await graphPublishResponse.clone().text(),
    );
    const graphPublished = (await graphPublishResponse.json()) as ApiSuccess<{
      id: string;
      versionNumber: number;
    }>;
    assert.equal(graphPublished.data.versionNumber, 1);
    const graphReplay = await requestJson(
      graphPublishPath,
      teacherCookie,
      "POST",
      {
        reviewRevisionId: graphReview.data.id,
        expectedRevisionNumber: 1,
        publishedSyllabusStructureId:
          degradedGraphState.data.sourceSyllabusStructureId,
      },
    );
    assert.equal(graphReplay.status, 200);
    assert.equal(
      ((await graphReplay.json()) as ApiSuccess<{ id: string }>).data.id,
      graphPublished.data.id,
    );
    const graphAfterPublish = (await (
      await requestJson(graphPath, teacherCookie)
    ).json()) as ApiSuccess<{
      published: { current: { id: string }; history: Array<{ id: string }> };
    }>;
    assert.equal(
      graphAfterPublish.data.published.current.id,
      graphPublished.data.id,
    );
    assert.equal(graphAfterPublish.data.published.history.length, 1);
    assert.equal(
      await prisma.auditLog.count({
        where: {
          action: "KNOWLEDGE_GRAPH_PUBLISHED",
          targetId: graphPublished.data.id,
        },
      }),
      1,
    );

    assert.equal(
      (
        await requestMultipart(
          syllabusPath,
          teacherTwoCookie,
          "foreign.pdf",
          "application/pdf",
          pdfA,
        )
      ).status,
      404,
    );

    const syllabusInfoResponse = await requestJson(syllabusPath, teacherCookie);
    assert.equal(syllabusInfoResponse.status, 200);
    const syllabusInfo = (await syllabusInfoResponse.json()) as ApiSuccess<{
      originalName: string;
      sizeBytes: number;
      storageKey?: string;
    } | null>;
    assert.equal(syllabusInfo.data?.originalName, "python-syllabus.pdf");
    assert.equal(syllabusInfo.data?.sizeBytes, pdfA.length);
    assert.equal(syllabusInfo.data?.storageKey, undefined);

    const downloadResponse = await fetch(`${baseUrl}${syllabusDownloadPath}`, {
      headers: { cookie: teacherCookie },
    });
    assert.equal(downloadResponse.status, 200);
    assert.match(
      downloadResponse.headers.get("content-type") ?? "",
      /application\/pdf/u,
    );
    assert.match(
      downloadResponse.headers.get("content-disposition") ?? "",
      /attachment/u,
    );
    assert.equal(
      Buffer.from(await downloadResponse.arrayBuffer()).equals(pdfA),
      true,
    );
    assert.equal(
      (
        await fetch(`${baseUrl}${syllabusDownloadPath}`, {
          headers: { cookie: teacherTwoCookie },
        })
      ).status,
      404,
    );

    const invalidSyllabusResponse = await requestMultipart(
      syllabusPath,
      teacherCookie,
      "fake.pdf",
      "application/pdf",
      Buffer.from("not a pdf"),
    );
    assert.equal(invalidSyllabusResponse.status, 400);
    const invalidSyllabus = (await invalidSyllabusResponse.json()) as {
      success: false;
      error: string;
    };
    assert.equal(invalidSyllabus.success, false);
    assert.equal(invalidSyllabus.error.includes(uploadRoot), false);
    assert.equal(invalidSyllabus.error.includes("Prisma"), false);

    const replaceSyllabusResponse = await requestMultipart(
      syllabusPath,
      teacherCookie,
      "python-syllabus-v2.pdf",
      "application/pdf",
      pdfB,
    );
    assert.equal(replaceSyllabusResponse.status, 200);
    const replacedSyllabus =
      (await replaceSyllabusResponse.json()) as ApiSuccess<{
        id: string;
        originalName: string;
        sizeBytes: number;
      }>;
    assert.notEqual(replacedSyllabus.data.id, uploadedSyllabus.data.id);
    assert.equal(replacedSyllabus.data.originalName, "python-syllabus-v2.pdf");
    assert.equal(replacedSyllabus.data.sizeBytes, pdfB.length);
    const replacedDownloadResponse = await fetch(
      `${baseUrl}${syllabusDownloadPath}`,
      {
        headers: { cookie: teacherCookie },
      },
    );
    assert.equal(
      Buffer.from(await replacedDownloadResponse.arrayBuffer()).equals(pdfB),
      true,
    );

    const rosterPath = `/api/teacher/courses/${createdCourse.data.id}/files/student-roster`;
    assert.equal(
      (
        await requestMultipart(
          rosterPath,
          undefined,
          "students.csv",
          "text/csv",
          rosterCsvA,
        )
      ).status,
      401,
    );
    assert.equal(
      (
        await requestMultipart(
          rosterPath,
          studentCookie,
          "students.csv",
          "text/csv",
          rosterCsvA,
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await requestMultipart(
          rosterPath,
          adminCookie,
          "students.csv",
          "text/csv",
          rosterCsvA,
        )
      ).status,
      403,
    );

    const uploadRosterResponse = await requestMultipart(
      rosterPath,
      teacherCookie,
      "students.csv",
      "text/csv",
      rosterCsvA,
    );
    assert.equal(uploadRosterResponse.status, 201);
    const uploadedRoster = (await uploadRosterResponse.json()) as ApiSuccess<{
      id: string;
      versionNumber: number;
      originalFileName: string;
      checksumSha256: string;
      storageKey?: string;
    }>;
    createdCourseFileIds.push(uploadedRoster.data.id);
    assert.equal(uploadedRoster.data.versionNumber, 1);
    assert.equal(uploadedRoster.data.originalFileName, "students.csv");
    assert.equal(uploadedRoster.data.storageKey, undefined);

    assert.equal(
      (
        await requestMultipart(
          rosterPath,
          teacherTwoCookie,
          "foreign.csv",
          "text/csv",
          rosterCsvA,
        )
      ).status,
      404,
    );

    const rosterListResponse = await requestJson(rosterPath, teacherCookie);
    assert.equal(rosterListResponse.status, 200);
    const rosterList = (await rosterListResponse.json()) as ApiSuccess<
      Array<{ id: string; versionNumber: number; storageKey?: string }>
    >;
    assert.deepEqual(
      rosterList.data.map((item) => item.versionNumber),
      [1],
    );
    assert.equal(rosterList.data[0]?.storageKey, undefined);

    const rosterDownloadPath = `/api/teacher/course-files/${uploadedRoster.data.id}/download`;
    const rosterDownloadResponse = await fetch(
      `${baseUrl}${rosterDownloadPath}`,
      {
        headers: { cookie: teacherCookie },
      },
    );
    assert.equal(rosterDownloadResponse.status, 200);
    assert.match(
      rosterDownloadResponse.headers.get("content-type") ?? "",
      /text\/csv/u,
    );
    assert.equal(
      Buffer.from(await rosterDownloadResponse.arrayBuffer()).equals(
        rosterCsvA,
      ),
      true,
    );
    assert.equal(
      (
        await fetch(`${baseUrl}${rosterDownloadPath}`, {
          headers: { cookie: teacherTwoCookie },
        })
      ).status,
      404,
    );
    const adminRosterDownloadResponse = await fetch(
      `${baseUrl}/api/admin/course-files/${uploadedRoster.data.id}/download`,
      { headers: { cookie: adminCookie } },
    );
    assert.equal(adminRosterDownloadResponse.status, 200);
    assert.equal(
      Buffer.from(await adminRosterDownloadResponse.arrayBuffer()).equals(
        rosterCsvA,
      ),
      true,
    );
    assert.equal(
      (
        await fetch(
          `${baseUrl}/api/teacher/course-files/cm12345678901234567890123/download`,
          { headers: { cookie: teacherCookie } },
        )
      ).status,
      404,
    );

    const duplicateRosterResponse = await requestMultipart(
      rosterPath,
      teacherCookie,
      "students-again.csv",
      "text/csv",
      rosterCsvA,
    );
    assert.equal(duplicateRosterResponse.status, 201);
    const duplicateRoster =
      (await duplicateRosterResponse.json()) as ApiSuccess<{
        id: string;
        versionNumber: number;
        checksumSha256: string;
      }>;
    createdCourseFileIds.push(duplicateRoster.data.id);
    assert.equal(duplicateRoster.data.versionNumber, 2);
    assert.equal(
      duplicateRoster.data.checksumSha256,
      uploadedRoster.data.checksumSha256,
    );

    const nextRosterResponse = await requestMultipart(
      rosterPath,
      teacherCookie,
      "students-v3.csv",
      "text/csv",
      buildMatchingRosterCsv(courseNo),
    );
    assert.equal(nextRosterResponse.status, 201);
    const nextRoster = (await nextRosterResponse.json()) as ApiSuccess<{
      id: string;
      versionNumber: number;
    }>;
    createdCourseFileIds.push(nextRoster.data.id);
    assert.equal(nextRoster.data.versionNumber, 3);

    const firstRosterDownloadAfterNewVersion = await fetch(
      `${baseUrl}${rosterDownloadPath}`,
      {
        headers: { cookie: teacherCookie },
      },
    );
    assert.equal(
      Buffer.from(
        await firstRosterDownloadAfterNewVersion.arrayBuffer(),
      ).equals(rosterCsvA),
      true,
    );
    const invalidRosterResponse = await requestMultipart(
      rosterPath,
      teacherCookie,
      "fake.xlsx",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      Buffer.from("not a workbook"),
    );
    assert.equal(invalidRosterResponse.status, 400);
    const invalidRoster = (await invalidRosterResponse.json()) as {
      success: false;
      error: string;
    };
    assert.equal(invalidRoster.success, false);
    assert.equal(invalidRoster.error.includes(uploadRoot), false);
    assert.equal(invalidRoster.error.includes("Prisma"), false);

    assert.equal(
      (
        await requestJson("/api/teacher/courses", teacherCookie, "POST", {
          templateId: createdTemplate.data.id,
          questionCategoryId: questionCategory.id,
          courseNo,
          term: "2026-2027-1",
          name: "重复课程",
          description: "重复课程",
        })
      ).status,
      409,
    );

    const teacherCoursesResponse = await requestJson(
      "/api/teacher/courses",
      teacherCookie,
    );
    assert.equal(teacherCoursesResponse.status, 200);
    const teacherCourses = (await teacherCoursesResponse.json()) as ApiSuccess<
      Array<{ id: string }>
    >;
    assert.equal(
      teacherCourses.data.some((item) => item.id === createdCourse.data.id),
      true,
    );

    const deletableCourse = await prisma.course.create({
      data: {
        questionCategory: {
          connectOrCreate: {
            where: {
              id: "test-category-automated-test-category",
            },
            create: {
              id: "test-category-automated-test-category",
              name: "自动化测试课程分类",
              normalizedName: "automated-test-category",
            },
          },
        },
        template: { connect: { id: createdTemplate.data.id } },
        teacher: { connect: { id: teacher.id } },
        courseNo: `HTTP-DELETE-${randomBytes(3).toString("hex").toUpperCase()}`,
        term: "2026-2027-1",
        name: "HTTP 可直接删除启用课程",
        status: "ACTIVE",
      },
      select: { id: true },
    });
    createdCourseIds.push(deletableCourse.id);
    assert.equal(
      (
        await requestJson(
          `/api/teacher/courses/${deletableCourse.id}`,
          undefined,
          "DELETE",
        )
      ).status,
      401,
    );
    assert.equal(
      (
        await requestJson(
          `/api/teacher/courses/${deletableCourse.id}`,
          studentCookie,
          "DELETE",
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await requestJson(
          `/api/teacher/courses/${deletableCourse.id}`,
          adminCookie,
          "DELETE",
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await requestJson(
          `/api/teacher/courses/${deletableCourse.id}`,
          teacherTwoCookie,
          "DELETE",
        )
      ).status,
      404,
    );

    const deleteResponse = await requestJson(
      `/api/teacher/courses/${deletableCourse.id}`,
      teacherCookie,
      "DELETE",
    );
    assert.equal(deleteResponse.status, 200);
    assert.equal(
      (
        (await deleteResponse.json()) as ApiSuccess<{
          id: string;
        }>
      ).data.id,
      deletableCourse.id,
    );
    assert.equal(
      (
        await prisma.course.findUniqueOrThrow({
          where: { id: deletableCourse.id },
          select: { status: true },
        })
      ).status,
      "ARCHIVED",
    );
    assert.equal(
      (
        await requestJson(
          `/api/teacher/courses/${deletableCourse.id}`,
          teacherCookie,
          "DELETE",
        )
      ).status,
      404,
    );
    const coursesAfterDelete = (await requestJson(
      "/api/teacher/courses",
      teacherCookie,
    ).then((response) => response.json())) as ApiSuccess<Array<{ id: string }>>;
    assert.equal(
      coursesAfterDelete.data.some((item) => item.id === deletableCourse.id),
      false,
    );

    const formalCourse = await prisma.course.create({
      data: {
        questionCategory: {
          connectOrCreate: {
            where: {
              id: "test-category-automated-test-category",
            },
            create: {
              id: "test-category-automated-test-category",
              name: "自动化测试课程分类",
              normalizedName: "automated-test-category",
            },
          },
        },
        template: { connect: { id: createdTemplate.data.id } },
        teacher: { connect: { id: teacher.id } },
        courseNo: `HTTP-FORMAL-${randomBytes(3).toString("hex").toUpperCase()}`,
        term: "2026-2027-1",
        name: "HTTP 已有教学数据草稿",
        status: "DRAFT",
      },
      select: { id: true },
    });
    createdCourseIds.push(formalCourse.id);
    const formalClassroom = await prisma.classroom.create({
      data: {
        teacherId: teacher.id,
        courseId: formalCourse.id,
        joinCode: `HTTPFORMAL${randomBytes(4).toString("hex").toUpperCase()}`,
        name: "HTTP 正式数据班级",
      },
      select: { id: true },
    });
    createdClassroomIds.push(formalClassroom.id);
    const formalAssignment = await prisma.assignment.create({
      data: {
        classroomId: formalClassroom.id,
        teacherId: teacher.id,
        title: "HTTP 已发布作业",
        status: "PUBLISHED",
        publishedAt: new Date(),
      },
      select: { id: true },
    });
    createdAssignmentIds.push(formalAssignment.id);
    assert.equal(
      (
        await requestJson(
          `/api/teacher/courses/${formalCourse.id}`,
          teacherCookie,
          "DELETE",
        )
      ).status,
      200,
    );
    const preservedFormalCourse = await prisma.course.findUniqueOrThrow({
      where: { id: formalCourse.id },
      select: { status: true, archivedAt: true },
    });
    assert.equal(preservedFormalCourse.status, "ARCHIVED");
    assert.ok(preservedFormalCourse.archivedAt);
    assert.equal(
      await prisma.assignment.count({ where: { id: formalAssignment.id } }),
      1,
    );
    assert.equal(
      (
        await prisma.classroom.findUniqueOrThrow({
          where: { id: formalClassroom.id },
          select: { courseId: true },
        })
      ).courseId,
      formalCourse.id,
    );

    assert.equal(
      (
        await requestJson(
          `/api/teacher/courses/${createdCourse.data.id}`,
          teacherTwoCookie,
        )
      ).status,
      404,
    );
    assert.equal(
      (
        await requestJson(
          "/api/teacher/courses/cm12345678901234567890123",
          teacherCookie,
        )
      ).status,
      404,
    );

    const classroom = await prisma.classroom.create({
      data: {
        teacherId: teacher.id,
        joinCode: `HTTPCOURSE${randomBytes(4).toString("hex").toUpperCase()}`,
        name: "HTTP 课程关联班级",
        description: "HTTP 集成测试班级",
        status: "ACTIVE",
        allowStudentLeave: true,
      },
      select: { id: true },
    });
    createdClassroomIds.push(classroom.id);

    const classroomRosterPath = `/api/teacher/classrooms/${classroom.id}/files/student-roster`;
    const classroomRosterResponse = await requestMultipart(
      classroomRosterPath,
      teacherCookie,
      "classroom-students.csv",
      "text/csv",
      rosterCsvA,
    );
    assert.equal(classroomRosterResponse.status, 201);
    const classroomRoster =
      (await classroomRosterResponse.json()) as ApiSuccess<{
        id: string;
        resource: { type: "CLASSROOM"; id: string };
        versionNumber: number;
      }>;
    createdCourseFileIds.push(classroomRoster.data.id);
    assert.equal(classroomRoster.data.resource.type, "CLASSROOM");
    assert.equal(classroomRoster.data.resource.id, classroom.id);
    assert.equal(classroomRoster.data.versionNumber, 1);
    assert.equal(
      (
        await requestMultipart(
          classroomRosterPath,
          teacherTwoCookie,
          "foreign-class.csv",
          "text/csv",
          rosterCsvA,
        )
      ).status,
      404,
    );
    const classroomRosterListResponse = await requestJson(
      classroomRosterPath,
      teacherCookie,
    );
    assert.equal(classroomRosterListResponse.status, 200);
    const classroomRosterList =
      (await classroomRosterListResponse.json()) as ApiSuccess<
        Array<{ id: string; versionNumber: number }>
      >;
    assert.deepEqual(
      classroomRosterList.data.map((item) => item.versionNumber),
      [1],
    );

    assert.equal(
      (
        await requestJson(
          `/api/teacher/courses/${createdCourse.data.id}/classrooms/${classroom.id}`,
          teacherCookie,
          "POST",
        )
      ).status,
      200,
    );
    const linkedDetail = (await requestJson(
      `/api/teacher/courses/${createdCourse.data.id}`,
      teacherCookie,
    ).then((response) => response.json())) as ApiSuccess<{
      linkedClassrooms: Array<{ id: string }>;
      classrooms: Array<{ id: string; currentCourse: { id: string } | null }>;
    }>;
    assert.equal(linkedDetail.data.linkedClassrooms.length, 1);
    assert.equal(linkedDetail.data.linkedClassrooms[0]?.id, classroom.id);
    assert.equal(
      linkedDetail.data.classrooms.find((item) => item.id === classroom.id)
        ?.currentCourse?.id,
      createdCourse.data.id,
    );

    const studentImportPreviewPath = `/api/teacher/course-files/${uploadedRoster.data.id}/student-import-preview`;
    assert.equal(
      (
        await requestJson(studentImportPreviewPath, undefined, "POST", {
          classroomId: classroom.id,
        })
      ).status,
      401,
    );
    assert.equal(
      (
        await requestJson(studentImportPreviewPath, adminCookie, "POST", {
          classroomId: classroom.id,
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await requestJson(studentImportPreviewPath, studentCookie, "POST", {
          classroomId: classroom.id,
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await requestJson(studentImportPreviewPath, teacherTwoCookie, "POST", {
          classroomId: classroom.id,
        })
      ).status,
      404,
    );
    const previewResponse = await requestJson(
      studentImportPreviewPath,
      teacherCookie,
      "POST",
      {
        classroomId: classroom.id,
        page: 1,
        pageSize: 1,
      },
    );
    assert.equal(previewResponse.status, 200);
    const preview = (await previewResponse.json()) as ApiSuccess<{
      batch: {
        id: string;
        summary: {
          totalRows: number;
          validRows: number;
          warningCount: number;
          errorCount: number;
        };
      };
      pagination: { totalRows: number; pageSize: number };
      rows: Array<{ rowNumber: number; issues: Array<{ code: string }> }>;
    }>;
    createdStudentImportBatchIds.push(preview.data.batch.id);
    assert.equal(preview.data.batch.summary.totalRows, 2);
    assert.equal(preview.data.batch.summary.validRows, 2);
    assert.equal(preview.data.batch.summary.errorCount, 0);
    assert.equal(preview.data.pagination.totalRows, 2);
    assert.equal(preview.data.pagination.pageSize, 1);
    assert.equal(preview.data.rows.length, 1);

    const studentImportBatchPath = `/api/teacher/student-import-batches/${preview.data.batch.id}?page=1&pageSize=1`;
    assert.equal(
      (await requestJson(studentImportBatchPath, teacherCookie)).status,
      200,
    );
    assert.equal(
      (await requestJson(studentImportBatchPath, teacherTwoCookie)).status,
      404,
    );
    assert.equal((await requestJson(studentImportBatchPath)).status, 401);

    const preservedPasswordHash = "preserved-http-password-hash";
    const existingRosterStudent = await prisma.user.create({
      data: {
        email: "iteration-one-existing@example.test",
        passwordHash: preservedPasswordHash,
        role: "STUDENT",
        schoolId: teacher.schoolId,
        mustChangePassword: false,
        profile: {
          create: {
            displayName: "已注册学生原姓名",
            studentNo: "20260004",
          },
        },
      },
      select: { id: true },
    });
    createdImportUserIds.push(existingRosterStudent.id);

    const executionPreviewPath = `/api/teacher/course-files/${nextRoster.data.id}/student-import-preview`;
    const executionPreviewResponse = await requestJson(
      executionPreviewPath,
      teacherCookie,
      "POST",
      {
        classroomId: classroom.id,
        confirmMapping: true,
        page: 1,
        pageSize: 20,
      },
    );
    assert.equal(executionPreviewResponse.status, 200);
    const executionPreview =
      (await executionPreviewResponse.json()) as ApiSuccess<{
        batch: {
          id: string;
          status: string;
          summary: {
            newUserRows: number;
            existingUserRows: number;
            errorCount: number;
          };
        };
      }>;
    createdStudentImportBatchIds.push(executionPreview.data.batch.id);
    assert.equal(executionPreview.data.batch.status, "CONFIRMED");
    assert.equal(executionPreview.data.batch.summary.newUserRows, 1);
    assert.equal(executionPreview.data.batch.summary.existingUserRows, 1);
    assert.equal(executionPreview.data.batch.summary.errorCount, 0);

    const executePath = `/api/teacher/student-import-batches/${executionPreview.data.batch.id}/execute`;
    assert.equal(
      (await requestJson(executePath, undefined, "POST")).status,
      401,
    );
    assert.equal(
      (await requestJson(executePath, studentCookie, "POST")).status,
      403,
    );
    assert.equal(
      (await requestJson(executePath, adminCookie, "POST")).status,
      403,
    );
    assert.equal(
      (await requestJson(executePath, teacherTwoCookie, "POST")).status,
      404,
    );

    const concurrentExecutionResponses = await Promise.all([
      requestJson(executePath, teacherCookie, "POST"),
      requestJson(executePath, teacherCookie, "POST"),
    ]);
    assert.deepEqual(
      concurrentExecutionResponses.map((response) => response.status),
      [200, 200],
    );
    const concurrentExecutionResults = (await Promise.all(
      concurrentExecutionResponses.map(
        async (response) =>
          (await response.json()) as ApiSuccess<{
            summary: {
              createdUserRows: number;
              matchedExistingUserRows: number;
              alreadyEnrolledRows: number;
              failedRows: number;
            };
            initialCredentials: Array<{
              studentName: string;
              studentNo: string;
              initialPassword: string;
            }>;
          }>,
      ),
    )) as Array<
      ApiSuccess<{
        summary: {
          createdUserRows: number;
          matchedExistingUserRows: number;
          alreadyEnrolledRows: number;
          failedRows: number;
        };
        initialCredentials: Array<{
          studentName: string;
          studentNo: string;
          initialPassword: string;
        }>;
      }>
    >;
    const initialCredentials = concurrentExecutionResults.flatMap(
      (result) => result.data.initialCredentials,
    );
    assert.equal(initialCredentials.length, 0);
    assert.equal(
      concurrentExecutionResults.every(
        (result) =>
          result.data.summary.createdUserRows === 1 &&
          result.data.summary.matchedExistingUserRows === 1 &&
          result.data.summary.alreadyEnrolledRows === 0 &&
          result.data.summary.failedRows === 0,
      ),
      true,
    );

    const importedRosterIdentity =
      await prisma.studentIdentity.findUniqueOrThrow({
        where: { studentNo: "20260003" },
        include: { assignments: true },
      });
    assert.ok(importedRosterIdentity.userId);
    assert.equal(importedRosterIdentity.name, "学生三");
    assert.equal(importedRosterIdentity.assignments.length, 1);

    const existingRosterStudentAfter = await prisma.user.findUniqueOrThrow({
      where: { id: existingRosterStudent.id },
      select: {
        passwordHash: true,
        mustChangePassword: true,
        profile: { select: { displayName: true } },
      },
    });
    assert.equal(
      existingRosterStudentAfter.passwordHash,
      preservedPasswordHash,
    );
    assert.equal(existingRosterStudentAfter.mustChangePassword, false);
    assert.equal(
      existingRosterStudentAfter.profile?.displayName,
      "已注册学生原姓名",
    );
    assert.equal(
      await prisma.classMembership.count({
        where: {
          classroomId: classroom.id,
          studentId: {
            in: [existingRosterStudent.id],
          },
        },
      }),
      1,
    );

    const replayExecutionResponse = await requestJson(
      executePath,
      teacherCookie,
      "POST",
    );
    assert.equal(replayExecutionResponse.status, 200);
    const replayExecution =
      (await replayExecutionResponse.json()) as ApiSuccess<{
        initialCredentials: unknown[];
      }>;
    assert.equal(replayExecution.data.initialCredentials.length, 0);

    const persistedSensitiveData = await Promise.all([
      prisma.studentImportBatch.findUniqueOrThrow({
        where: { id: executionPreview.data.batch.id },
        select: { mappingConfig: true, previewSummary: true },
      }),
      prisma.studentImportRow.findMany({
        where: { batchId: executionPreview.data.batch.id },
        select: { sourceRow: true, errorDetail: true },
      }),
      prisma.auditLog.findMany({
        where: { targetId: executionPreview.data.batch.id },
        select: {
          summary: true,
          beforeData: true,
          afterData: true,
        },
      }),
    ]);
    assert.equal(
      JSON.stringify(persistedSensitiveData).includes("passwordHash"),
      false,
    );

    const accountSheetPath = `/api/teacher/student-import-batches/${executionPreview.data.batch.id}/account-sheet-downloads`;
    assert.equal(
      (await requestJson(accountSheetPath, undefined, "POST")).status,
      401,
    );
    assert.equal(
      (await requestJson(accountSheetPath, studentCookie, "POST")).status,
      403,
    );
    assert.equal(
      (await requestJson(accountSheetPath, teacherTwoCookie, "POST")).status,
      404,
    );
    assert.equal(
      (await requestJson(accountSheetPath, teacherCookie, "POST")).status,
      200,
    );
    assert.equal(
      (await requestJson(accountSheetPath, teacherCookie, "POST")).status,
      409,
    );
    const accountSheetState = await prisma.studentImportBatch.findUniqueOrThrow(
      {
        where: { id: executionPreview.data.batch.id },
        select: {
          accountSheetDownloadCount: true,
          accountSheetDownloadedAt: true,
        },
      },
    );
    assert.equal(accountSheetState.accountSheetDownloadCount, 1);
    assert.ok(accountSheetState.accountSheetDownloadedAt);

    const repeatRosterUploadResponse = await requestMultipart(
      rosterPath,
      teacherCookie,
      "students-v4-same-list.csv",
      "text/csv",
      buildMatchingRosterCsv(courseNo),
    );
    assert.equal(repeatRosterUploadResponse.status, 201);
    const repeatRoster =
      (await repeatRosterUploadResponse.json()) as ApiSuccess<{
        id: string;
        versionNumber: number;
      }>;
    createdCourseFileIds.push(repeatRoster.data.id);
    assert.equal(repeatRoster.data.versionNumber, 4);

    const repeatPreviewResponse = await requestJson(
      `/api/teacher/course-files/${repeatRoster.data.id}/student-import-preview`,
      teacherCookie,
      "POST",
      {
        classroomId: classroom.id,
        confirmMapping: true,
      },
    );
    assert.equal(repeatPreviewResponse.status, 200);
    const repeatPreview = (await repeatPreviewResponse.json()) as ApiSuccess<{
      batch: { id: string; status: string };
    }>;
    createdStudentImportBatchIds.push(repeatPreview.data.batch.id);
    assert.equal(repeatPreview.data.batch.status, "CONFIRMED");
    const repeatExecutePath = `/api/teacher/student-import-batches/${repeatPreview.data.batch.id}/execute`;
    const repeatImportResponse = await requestJson(
      repeatExecutePath,
      teacherCookie,
      "POST",
    );
    assert.equal(repeatImportResponse.status, 200);
    const repeatImport = (await repeatImportResponse.json()) as ApiSuccess<{
      summary: {
        createdUserRows: number;
        matchedExistingUserRows: number;
        alreadyEnrolledRows: number;
      };
      initialCredentials: unknown[];
    }>;
    assert.equal(repeatImport.data.summary.createdUserRows, 0);
    assert.equal(repeatImport.data.summary.matchedExistingUserRows, 0);
    assert.equal(repeatImport.data.summary.alreadyEnrolledRows, 2);
    assert.equal(repeatImport.data.initialCredentials.length, 0);
    assert.equal(
      (
        await requestJson(
          `/api/teacher/student-import-batches/${repeatPreview.data.batch.id}/account-sheet-downloads`,
          teacherCookie,
          "POST",
        )
      ).status,
      409,
    );
    assert.equal(
      await prisma.userProfile.count({
        where: { studentNo: { in: ["20260003", "20260004"] } },
      }),
      2,
    );
    assert.equal(
      await prisma.classMembership.count({
        where: {
          classroomId: classroom.id,
          studentId: {
            in: [existingRosterStudent.id],
          },
        },
      }),
      1,
    );

    assert.equal(
      (
        await requestJson(
          `/api/teacher/courses/${createdCourse.data.id}/classrooms/${classroom.id}`,
          teacherTwoCookie,
          "DELETE",
        )
      ).status,
      404,
    );

    assert.equal(
      (
        await requestJson(
          `/api/teacher/courses/${createdCourse.data.id}/classrooms/${classroom.id}`,
          teacherCookie,
          "DELETE",
        )
      ).status,
      409,
    );
    assert.equal(
      (
        await requestJson(
          `/api/teacher/courses/${createdCourse.data.id}/classrooms/${classroom.id}`,
          teacherCookie,
          "DELETE",
        )
      ).status,
      409,
    );

    const createClassroomPath = `/api/teacher/courses/${createdCourse.data.id}/classrooms`;
    const classroomInput = {
      name: "HTTP 新建课程一班",
      description: "在课程建设中创建",
      allowStudentLeave: true,
    };
    assert.equal(
      (await requestJson(createClassroomPath, "", "POST", classroomInput))
        .status,
      401,
    );
    assert.equal(
      (
        await requestJson(
          createClassroomPath,
          adminCookie,
          "POST",
          classroomInput,
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await requestJson(
          createClassroomPath,
          studentCookie,
          "POST",
          classroomInput,
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await requestJson(
          createClassroomPath,
          teacherTwoCookie,
          "POST",
          classroomInput,
        )
      ).status,
      404,
    );
    assert.equal(
      (
        await requestJson(createClassroomPath, teacherCookie, "POST", {
          ...classroomInput,
          name: "",
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await requestJson(
          `/api/teacher/courses/${formalCourse.id}/classrooms`,
          teacherCookie,
          "POST",
          classroomInput,
        )
      ).status,
      409,
    );

    const createdInCourseResponse = await requestJson(
      createClassroomPath,
      teacherCookie,
      "POST",
      classroomInput,
    );
    assert.equal(createdInCourseResponse.status, 201);
    const createdInCourse =
      (await createdInCourseResponse.json()) as ApiSuccess<{
        id: string;
        name: string;
      }>;
    createdClassroomIds.push(createdInCourse.data.id);
    assert.equal(
      (
        await prisma.classroom.findUniqueOrThrow({
          where: { id: createdInCourse.data.id },
          select: { courseId: true, teacherId: true, allowStudentLeave: true },
        })
      ).courseId,
      createdCourse.data.id,
    );
    assert.equal(
      (
        await requestJson(
          createClassroomPath,
          teacherCookie,
          "POST",
          classroomInput,
        )
      ).status,
      409,
    );
    const concurrent = await Promise.all([
      requestJson(createClassroomPath, teacherCookie, "POST", {
        ...classroomInput,
        name: "HTTP 并发课程二班",
      }),
      requestJson(createClassroomPath, teacherCookie, "POST", {
        ...classroomInput,
        name: "HTTP 并发课程二班",
      }),
    ]);
    assert.deepEqual(
      concurrent.map((response) => response.status).sort(),
      [201, 409],
    );
    const successfulConcurrentResponse = concurrent.find(
      (response) => response.status === 201,
    );
    assert.ok(successfulConcurrentResponse);
    const concurrentClassroom =
      (await successfulConcurrentResponse.json()) as ApiSuccess<{ id: string }>;
    createdClassroomIds.push(concurrentClassroom.data.id);
    assert.equal(
      await prisma.classroom.count({
        where: { courseId: createdCourse.data.id, name: "HTTP 并发课程二班" },
      }),
      1,
    );
    assert.equal(
      await prisma.auditLog.count({
        where: {
          targetId: createdInCourse.data.id,
          action: "COURSE_CLASSROOM_LINKED",
        },
      }),
      1,
    );

    assert.equal(
      (
        await requestJson(
          `/api/teacher/courses/${createdCourse.data.id}`,
          teacherCookie,
          "PATCH",
          {
            questionCategoryId: questionCategory.id,
            courseNo: `HTTP-${randomBytes(3).toString("hex").toUpperCase()}`,
            term: "2026-2027-1",
            name: "HTTP 测试课程（更新）",
            description: "更新后的课程说明",
          },
        )
      ).status,
      200,
    );

    console.info(
      "Course HTTP integration checks passed: template governance, teacher template visibility, course creation and history-preserving direct deletion, file upload versioning, protected downloads, roster preview and execution, concurrent and cross-batch idempotency, pending identity registration, legacy credential endpoint isolation, ownership isolation, classroom linking, unlinking, and invalid input handling.",
    );
  } finally {
    // Stop consumers before deleting fixtures or their private upload directory.
    await Promise.all([stopProcess(worker), stopProcess(server)]);
    if (createdAssignmentIds.length > 0) {
      await prisma.assignment.deleteMany({
        where: { id: { in: createdAssignmentIds } },
      });
    }
    if (createdStudentImportBatchIds.length > 0) {
      await prisma.auditLog.deleteMany({
        where: { targetId: { in: createdStudentImportBatchIds } },
      });
      await prisma.studentImportRow.deleteMany({
        where: { batchId: { in: createdStudentImportBatchIds } },
      });
      await prisma.studentImportBatch.deleteMany({
        where: { id: { in: createdStudentImportBatchIds } },
      });
    }
    if (createdImportUserIds.length > 0) {
      const createdIdentities = await prisma.studentIdentity.findMany({
        where: { userId: { in: createdImportUserIds } },
        select: { id: true },
      });
      const identityIds = createdIdentities.map((identity) => identity.id);
      await prisma.studentIdentityClassroomAssignment.deleteMany({
        where: { studentIdentityId: { in: identityIds } },
      });
      await prisma.studentIdentity.deleteMany({
        where: { id: { in: identityIds } },
      });
      await prisma.classMembership.deleteMany({
        where: { studentId: { in: createdImportUserIds } },
      });
      await prisma.user.deleteMany({
        where: { id: { in: createdImportUserIds } },
      });
    }
    if (createdCourseFileIds.length > 0) {
      await prisma.auditLog.deleteMany({
        where: { targetId: { in: createdCourseFileIds } },
      });
      await prisma.courseFileVersion.deleteMany({
        where: { id: { in: createdCourseFileIds } },
      });
    }
    if (createdClassroomIds.length > 0) {
      await prisma.classMembership.deleteMany({
        where: { classroomId: { in: createdClassroomIds } },
      });
      await prisma.studentIdentityClassroomAssignment.deleteMany({
        where: { classroomId: { in: createdClassroomIds } },
      });
      await prisma.classroom.deleteMany({
        where: { id: { in: createdClassroomIds } },
      });
    }
    if (createdCourseIds.length > 0) {
      await prisma.course.updateMany({
        where: { id: { in: createdCourseIds } },
        data: {
          currentPublishedSyllabusStructureId: null,
          currentPublishedKnowledgeGraphVersionId: null,
        },
      });
      const graphVersions =
        await prisma.publishedKnowledgeGraphVersion.findMany({
          where: { courseId: { in: createdCourseIds } },
          select: { id: true },
        });
      const graphVersionIds = graphVersions.map((item) => item.id);
      const graphReviews = await prisma.knowledgeGraphReviewRevision.findMany({
        where: { courseId: { in: createdCourseIds } },
        select: { id: true },
      });
      const graphDrafts = await prisma.knowledgeGraphDraft.findMany({
        where: { courseId: { in: createdCourseIds } },
        select: { id: true },
      });
      await prisma.auditLog.deleteMany({
        where: {
          targetId: {
            in: [
              ...graphVersionIds,
              ...graphReviews.map((item) => item.id),
              ...graphDrafts.map((item) => item.id),
            ],
          },
        },
      });
      await prisma.publishedKnowledgeGraphEdge.deleteMany({
        where: { graphVersionId: { in: graphVersionIds } },
      });
      await prisma.publishedKnowledgeGraphNode.deleteMany({
        where: { graphVersionId: { in: graphVersionIds } },
      });
      await prisma.publishedKnowledgeGraphVersion.deleteMany({
        where: { courseId: { in: createdCourseIds } },
      });
      await prisma.knowledgeGraphConcept.deleteMany({
        where: { courseId: { in: createdCourseIds } },
      });
      await prisma.knowledgeGraphReviewRevision.deleteMany({
        where: { courseId: { in: createdCourseIds } },
      });
      await prisma.knowledgeGraphDraft.deleteMany({
        where: { courseId: { in: createdCourseIds } },
      });
      const [reviewRecords, publishedRecords] = await Promise.all([
        prisma.syllabusReviewRevision.findMany({
          where: { courseId: { in: createdCourseIds } },
          select: { id: true },
        }),
        prisma.publishedSyllabusStructure.findMany({
          where: { courseId: { in: createdCourseIds } },
          select: { id: true },
        }),
      ]);
      await prisma.auditLog.deleteMany({
        where: {
          targetId: {
            in: [...reviewRecords, ...publishedRecords].map((item) => item.id),
          },
        },
      });
      await prisma.publishedSyllabusStructure.deleteMany({
        where: { courseId: { in: createdCourseIds } },
      });
      await prisma.syllabusReviewRevision.deleteMany({
        where: { courseId: { in: createdCourseIds } },
      });
      await prisma.syllabusParseDraft.deleteMany({
        where: { courseId: { in: createdCourseIds } },
      });
      await prisma.auditLog.deleteMany({
        where: { targetId: { in: createdCourseIds } },
      });
      if (createdSyllabusIds.length > 0) {
        await prisma.auditLog.deleteMany({
          where: { targetId: { in: createdSyllabusIds } },
        });
      }
      await prisma.backgroundJobAttempt.deleteMany({
        where: {
          job: { courseId: { in: createdCourseIds } },
        },
      });
      await prisma.backgroundJob.deleteMany({
        where: { courseId: { in: createdCourseIds } },
      });
      await prisma.course.deleteMany({
        where: { id: { in: createdCourseIds } },
      });
    }
    if (createdClassroomIds.length > 0) {
      await prisma.auditLog.deleteMany({
        where: { targetId: { in: createdClassroomIds } },
      });
    }
    if (createdTemplateIds.length > 0) {
      await prisma.auditLog.deleteMany({
        where: { targetId: { in: createdTemplateIds } },
      });
      await prisma.courseTemplate.deleteMany({
        where: { id: { in: createdTemplateIds } },
      });
    }
    if (sessionIds.length > 0) {
      await prisma.authSession.deleteMany({
        where: { id: { in: sessionIds } },
      });
    }
    await prisma.$disconnect();
    rmSync(uploadRoot, { recursive: true, force: true });
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
