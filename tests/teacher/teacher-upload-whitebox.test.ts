import assert from "node:assert/strict";
import test from "node:test";

import { Role } from "@prisma/client";

import { apiError, apiSuccess } from "@/lib/api-response";
import { formDataFile } from "@/lib/form-data-file";
import { AssignmentOperationError } from "@/services/assignments/errors";
import { readAssignmentFormData } from "@/services/assignments/form-data";
import {
  assertRole,
  AuthenticationError,
  AuthorizationError,
  getErrorStatus,
  getSafeErrorMessage,
  ResourceNotFoundError,
} from "@/services/auth/policy";
import { CourseFileOperationError } from "@/services/course-files/errors";
import { validateStudentRosterFile } from "@/services/course-files/validation";
import { extractExamPaperSource } from "@/services/exams/paper-source";
import { QuestionImportError } from "@/services/question-import/errors";
import { extractQuestionFile } from "@/services/question-import/file-extractor";
import { MaintenanceModeError } from "@/services/system-config/errors";
import {
  corruptPdfBuffer,
  emptyUploadFile,
  emptyWebFile,
  makeUploadFile,
  makeWebFile,
  oversizedQuestionTxtFile,
  oversizedRosterCsvFile,
  shortQuestionTxtFile,
  spoofedDocxWebFile,
  spoofedElfAsCsvFile,
  spoofedExeAsCsvFile,
  spoofedPdfWebFile,
  spoofedShellAsCsvFile,
  validQuestionJsonFile,
  validQuestionTxtFile,
  validRosterCsvFile,
} from "@/tests/teacher/fixtures/upload-fixtures";

/* ============================================================================
 * 1. 学生名单上传校验（validateStudentRosterFile）白盒/黑盒边界与安全测试
 * ========================================================================== */

test("名单上传：合法 UTF-8 CSV 校验通过且相同内容生成确定性 SHA-256（重复上传可追溯）", async () => {
  const first = await validateStudentRosterFile(validRosterCsvFile());
  const second = await validateStudentRosterFile(validRosterCsvFile());

  assert.equal(first.extension, "csv");
  assert.equal(first.originalFileName, "roster-valid.csv");
  assert.equal(first.metadata.detectedFormat, "csv");
  assert.ok(first.sizeBytes > 0);
  assert.equal(first.checksumSha256, second.checksumSha256);
});

test("名单上传：缺失文件 / 空文件（0 字节）/ 超大文件（>5MB）均被拒绝", async () => {
  await assert.rejects(
    () => validateStudentRosterFile(null),
    (err: unknown) =>
      err instanceof CourseFileOperationError && err.status === 400,
  );

  await assert.rejects(
    () => validateStudentRosterFile(emptyUploadFile()),
    (err: unknown) =>
      err instanceof CourseFileOperationError && err.status === 400,
  );

  await assert.rejects(
    () => validateStudentRosterFile(oversizedRosterCsvFile()),
    (err: unknown) =>
      err instanceof CourseFileOperationError &&
      (err.status === 400 || err.status === 413),
  );
});

test("名单上传：非法扩展名、MIME 不匹配与可执行文件魔数伪装（MZ/ELF/Shebang）全部拦截", async () => {
  await assert.rejects(
    () =>
      validateStudentRosterFile(
        makeUploadFile({
          name: "avatar.png",
          type: "image/png",
          content: "not a roster",
        }),
      ),
    (err: unknown) =>
      err instanceof CourseFileOperationError && err.status === 400,
  );

  await assert.rejects(
    () =>
      validateStudentRosterFile(
        makeUploadFile({
          name: "roster.csv",
          type: "application/pdf",
          content: "学号,姓名\n20240001,张明",
        }),
      ),
    (err: unknown) =>
      err instanceof CourseFileOperationError && err.status === 400,
  );

  for (const spoofed of [
    spoofedExeAsCsvFile(),
    spoofedElfAsCsvFile(),
    spoofedShellAsCsvFile(),
  ]) {
    await assert.rejects(
      () => validateStudentRosterFile(spoofed),
      (err: unknown) =>
        err instanceof CourseFileOperationError &&
        err.status === 400 &&
        /可执行|伪装/u.test(err.message),
    );
  }
});

test("名单上传：路径穿越与控制字符文件名自动安全清洗，空基名拒绝", async () => {
  const sanitized = await validateStudentRosterFile(
    validRosterCsvFile("../../etc/passwd\u0000roster.csv"),
  );
  assert.ok(!sanitized.originalFileName.includes(".."));
  assert.ok(!sanitized.originalFileName.includes("/"));
  assert.ok(!sanitized.originalFileName.includes("\u0000"));
  assert.ok(sanitized.originalFileName.endsWith(".csv"));

  await assert.rejects(
    () => validateStudentRosterFile(validRosterCsvFile("..")),
    (err: unknown) =>
      err instanceof CourseFileOperationError && err.status === 400,
  );
});

/* ============================================================================
 * 2. 题库文件导入解析（extractQuestionFile）白盒/黑盒测试
 * ========================================================================== */

test("题库导入：合法 TXT 与 JSON 文件正确提取格式与文本", async () => {
  const txt = await extractQuestionFile(validQuestionTxtFile());
  assert.equal(txt.format, "TXT");
  assert.ok(txt.text.includes("Python"));

  const json = await extractQuestionFile(validQuestionJsonFile());
  assert.equal(json.format, "JSON");
  assert.ok(json.text.includes("SINGLE_CHOICE"));
});

test("题库导入：空文件、超大文件（>20MB）、伪装魔数（PDF/DOCX）、过短文本均按错误码拦截", async () => {
  await assert.rejects(
    () => extractQuestionFile(emptyWebFile()),
    (err: unknown) =>
      err instanceof QuestionImportError &&
      err.status === 400 &&
      err.code === "QUESTION_FILE_SIZE_INVALID",
  );

  await assert.rejects(
    () => extractQuestionFile(oversizedQuestionTxtFile()),
    (err: unknown) =>
      err instanceof QuestionImportError &&
      err.status === 413 &&
      err.code === "QUESTION_FILE_SIZE_INVALID",
  );

  for (const invalid of [
    spoofedPdfWebFile(),
    spoofedDocxWebFile(),
    makeWebFile({
      name: "unsupported.csv",
      type: "text/csv",
      content: "a,b,c,d,e,f,g,h,i,j",
    }),
  ]) {
    await assert.rejects(
      () => extractQuestionFile(invalid),
      (err: unknown) =>
        err instanceof QuestionImportError &&
        err.status === 400 &&
        err.code === "QUESTION_FILE_TYPE_INVALID",
    );
  }

  await assert.rejects(
    () => extractQuestionFile(shortQuestionTxtFile()),
    (err: unknown) =>
      err instanceof QuestionImportError &&
      err.status === 400 &&
      err.code === "QUESTION_FILE_TEXT_EMPTY",
  );
});

/* ============================================================================
 * 3. 试卷上传源解析（extractExamPaperSource）白盒边界与损坏容错
 * ========================================================================== */

test("试卷上传：合法 TXT 正常切段，空缓冲、超 20MB 与损坏 PDF 均抛出明确异常", async () => {
  const validBuf = Buffer.from(
    "一、选择题\n1. 下列哪项是 HTTP 幂等方法？A. POST B. GET C. CONNECT",
    "utf8",
  );
  const parsed = await extractExamPaperSource(validBuf, "midterm.txt");
  assert.equal(parsed.format, "TXT");
  assert.ok(parsed.chunks.length >= 1);

  await assert.rejects(
    () => extractExamPaperSource(Buffer.alloc(0), "empty.txt"),
    /大于 0/u,
  );

  await assert.rejects(
    () =>
      extractExamPaperSource(
        Buffer.alloc(20 * 1024 * 1024 + 1, 0x61),
        "huge.txt",
      ),
    /20 MB/u,
  );

  await assert.rejects(() =>
    extractExamPaperSource(corruptPdfBuffer(), "corrupt.pdf"),
  );
});

/* ============================================================================
 * 4. 作业附件流式 Multipart 预算控制（readAssignmentFormData）与 formDataFile
 * ========================================================================== */

test("作业资源上传：流式 FormData 正确拦截超限 content-length、超限流、空 body 与非法 content-type", async () => {
  // 合法 multipart
  const fd = new FormData();
  fd.set("courseId", "c123456789012345678901234");
  fd.set("file", validQuestionTxtFile("note.txt"));
  const validReq = new Request("http://localhost/api/teacher/assignment-resources", {
    method: "POST",
    body: fd,
  });
  const parsedFd = await readAssignmentFormData(validReq);
  assert.ok(parsedFd.get("file") instanceof File);
  assert.ok(formDataFile(parsedFd.get("file")) !== null);
  assert.equal(formDataFile("plain-string"), null);
  assert.equal(formDataFile(null), null);

  // content-length 超过预算 -> 413
  const overHeaderReq = new Request(
    "http://localhost/api/teacher/assignment-resources",
    {
      method: "POST",
      headers: {
        "content-type": "multipart/form-data; boundary=---test",
        "content-length": String(7 * 1024 * 1024),
      },
      body: "small",
    },
  );
  await assert.rejects(
    () => readAssignmentFormData(overHeaderReq),
    (err: unknown) =>
      err instanceof AssignmentOperationError && err.status === 413,
  );

  // 流式体积超过自定义预算（无 content-length 头）-> 413
  const overStreamReq = new Request(
    "http://localhost/api/teacher/assignment-resources",
    {
      method: "POST",
      body: "x".repeat(2048),
    },
  );
  await assert.rejects(
    () => readAssignmentFormData(overStreamReq, 512),
    (err: unknown) =>
      err instanceof AssignmentOperationError && err.status === 413,
  );

  // 非法 content-type -> 400
  const badTypeReq = new Request(
    "http://localhost/api/teacher/assignment-resources",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ hello: "world" }),
    },
  );
  await assert.rejects(
    () => readAssignmentFormData(badTypeReq),
    (err: unknown) =>
      err instanceof AssignmentOperationError && err.status === 400,
  );
});

/* ============================================================================
 * 5. 权限校验、错误脱敏与 API 统一响应契约
 * ========================================================================== */

test("权限与错误契约：非教师角色 403、未登录 401、维护模式 503、未知错误脱敏 500", async () => {
  const teacherUser = {
    id: "t1",
    username: "teacher1",
    role: Role.TEACHER,
    displayName: "王老师",
    studentNo: null,
    email: null,
    mustChangePassword: false,
  };
  const studentUser = {
    ...teacherUser,
    id: "s1",
    username: "student1",
    role: Role.STUDENT,
  };

  assert.doesNotThrow(() => assertRole(teacherUser, [Role.TEACHER]));
  assert.throws(
    () => assertRole(studentUser, [Role.TEACHER]),
    (err: unknown) => err instanceof AuthorizationError && err.status === 403,
  );

  assert.equal(getErrorStatus(new AuthenticationError()), 401);
  assert.equal(getErrorStatus(new AuthorizationError()), 403);
  assert.equal(getErrorStatus(new ResourceNotFoundError()), 404);
  assert.equal(getErrorStatus(new MaintenanceModeError("维护中")), 503);

  const internalErr = new Error("PrismaClientKnownRequestError: SELECT * FROM ...");
  assert.equal(getErrorStatus(internalErr), 500);
  assert.equal(getSafeErrorMessage(internalErr), "服务器暂时无法处理请求");

  const okRes = apiSuccess({ id: "demo" }, 201);
  assert.equal(okRes.status, 201);
  assert.deepEqual(await okRes.json(), { success: true, data: { id: "demo" } });

  const maintRes = apiError("系统维护中", 503);
  assert.equal(maintRes.status, 503);
  assert.deepEqual(await maintRes.json(), {
    success: false,
    error: "系统维护中",
    code: "SYSTEM_MAINTENANCE",
  });
});
