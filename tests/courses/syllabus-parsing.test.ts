import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { PrismaClient } from "@prisma/client";
import { PDFDocument, StandardFonts } from "pdf-lib";

import {
  AIProviderRequestError,
  type AIProvider,
  type AIProviderOptions,
} from "@/services/ai/provider";
import {
  MAX_SYLLABUS_MAX_COMPLETION_TOKENS,
  parseSyllabusMaxCompletionTokens,
  resolveAIThinkingMode,
} from "@/services/ai/provider-config";
import { MockAIProvider } from "@/services/ai/mock-provider";
import { OpenAICompatibleProvider } from "@/services/ai/openai-compatible";
import {
  createTeacherCourse,
  listTeacherCourseTemplates,
  uploadTeacherCourseSyllabus,
  type CourseSyllabusUploadFile,
} from "@/services/courses/service";
import { LocalStorageService } from "@/services/storage/local-storage";
import { extractTextFromPdf } from "@/services/syllabus-parsing/pdf-extractor";
import { extractSyllabusText } from "@/services/syllabus-parsing/source-extractor";
import { parseSyllabusStructure } from "@/services/syllabus-parsing/parser";
import { SyllabusParseOperationError } from "@/services/syllabus-parsing/errors";
import { markParseSucceeded } from "@/services/syllabus-parsing/repository";
import { buildSyllabusParseMessages } from "@/services/syllabus-parsing/prompt";
import {
  storedSyllabusParseOutputSchema,
  syllabusParseOutputSchema,
  type SyllabusParseInput,
  type SyllabusParseOutput,
} from "@/services/syllabus-parsing/schemas";
import {
  createTeacherSyllabusParse,
  getTeacherSyllabusParses,
  isRetryableSyllabusParseFailure,
} from "@/services/syllabus-parsing/service";
import { ensureTestQuestionCategory } from "@/tests/helpers/question-course-category";

const prisma = new PrismaClient();
const auditContext = {
  ipAddress: "127.0.0.1",
  userAgent: "syllabus-parsing-test",
};

const validOutput: SyllabusParseOutput = {
  courseInfo: {
    courseName: "Python Programming",
    courseCode: "PY101",
    credits: 2,
    courseCategory: "专业课",
    courseNature: "必修",
    teachingLanguage: "中文",
    offeredTerm: "第 2 学期",
    applicableMajors: "计算机相关专业",
    teachingCollege: "计算机学院",
    totalHours: 32,
    theoryHours: 20,
    practiceHours: 12,
    description: "Python programming syllabus.",
    sourceRefs: [{ page: 1, verified: false }],
  },
  objectives: [
    {
      code: "OBJ-1",
      title: "Programming foundations",
      description: "Python",
      sourceRefs: [{ page: 1, verified: false }],
    },
  ],
  chapters: [
    {
      code: "CH-1",
      title: "Introduction",
      description: null,
      suggestedHours: 2,
      order: 1,
      sourceRefs: [{ page: 1, verified: false }],
      knowledgePoints: [
        {
          code: "KP-1",
          name: "Basic syntax",
          description: null,
          importance: "CORE",
          sourceRefs: [{ page: 1, verified: false }],
        },
      ],
    },
  ],
  practiceItems: [],
  prerequisites: [],
  keyTopics: [],
  difficultTopics: [],
  assessments: [
    {
      code: "ASSESS-1",
      name: "Final examination",
      type: "EXAM",
      weight: 100,
      description: null,
      sourceRefs: [{ page: 1, verified: false }],
    },
  ],
  objectiveAssessmentMappings: [
    {
      objectiveCode: "OBJ-1",
      assessmentCode: "ASSESS-1",
      allocationRate: 100,
      sourceRefs: [{ page: 1, verified: false }],
    },
  ],
  materials: [],
  warnings: [],
};

async function textPdf(text = "Python Programming Syllabus PY101 32 hours") {
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.Helvetica);
  const page = document.addPage();
  page.drawText(text, { x: 40, y: 760, font, size: 12 });
  return Buffer.from(await document.save());
}

function uploadFile(data: Buffer, name = "syllabus.pdf") {
  return {
    name,
    type: "application/pdf",
    size: data.length,
    arrayBuffer: async () => Uint8Array.from(data).buffer,
  } satisfies CourseSyllabusUploadFile;
}

function providerWith(
  responder: (
    input: SyllabusParseInput,
    options: AIProviderOptions,
  ) => unknown | Promise<unknown>,
): AIProvider {
  return {
    name: "syllabus-test",
    model: "syllabus-test-v1",
    analyzeStudentPerformance: async () => ({}),
    parseSyllabus: async (input, options) => responder(input, options),
  };
}

test("PDF extractor reads normal text and rejects invalid or empty PDFs", async () => {
  const extracted = await extractTextFromPdf(await textPdf());
  assert.equal(extracted.pageCount, 1);
  assert.match(extracted.pages[0]?.text ?? "", /Python Programming/u);

  await assert.rejects(
    () => extractTextFromPdf(Buffer.from("not a pdf")),
    /不是合法 PDF/u,
  );
  await assert.rejects(
    () => extractTextFromPdf(Buffer.from("%PDF-1.7\nbroken")),
    /已损坏或无法读取/u,
  );
  const emptyDocument = await PDFDocument.create();
  emptyDocument.addPage();
  const emptyPdf = Buffer.from(await emptyDocument.save());
  await assert.rejects(() => extractTextFromPdf(emptyPdf), /没有可提取文本/u);
});

test("Word syllabus extraction accepts DOCX and rejects mismatched or damaged Word files", async () => {
  const data = await fs.readFile(
    new URL(
      "../questions/fixtures/chinese-stream-boundary.docx",
      import.meta.url,
    ),
  );
  const extracted = await extractSyllabusText(data, "教学大纲.docx");
  assert.equal(extracted.pageCount, 1);
  assert.match(extracted.pages[0]?.text ?? "", /答案：正确/u);
  await assert.rejects(
    () => extractSyllabusText(data, "教学大纲.doc"),
    /已损坏/u,
  );
  await assert.rejects(
    () => extractSyllabusText(Buffer.from("PKbroken"), "教学大纲.docx"),
    /已损坏/u,
  );
});

test(
  "用户上传的 2024 Python 教学大纲可完整提取并进入紧凑提示词",
  { skip: !process.env.SYLLABUS_ACCEPTANCE_PDF_PATH },
  async () => {
    const samplePath = process.env.SYLLABUS_ACCEPTANCE_PDF_PATH;
    assert.ok(samplePath);
    const extracted = await extractTextFromPdf(await fs.readFile(samplePath));
    assert.equal(extracted.pageCount, 11);
    assert.equal(extracted.pages.length, 11);
    assert.equal(extracted.characterCount, 8_643);
    assert.match(extracted.pages[1]?.text ?? "", /Python 程序设计/u);
    assert.match(extracted.pages[2]?.text ?? "", /课程目标/u);
    assert.match(extracted.pages[6]?.text ?? "", /课程实验/u);

    const messages = buildSyllabusParseMessages({
      courseHint: {
        name: "Python 程序设计",
        courseNo: "PYTHON-2024",
        term: "2026-2027-1",
      },
      pages: extracted.pages,
    });
    const sentInput = JSON.parse(messages[1]!.content) as SyllabusParseInput;
    assert.equal(sentInput.pages.length, 11);
    assert.equal(sentInput.pages.at(-1)?.pageNumber, 11);
    assert.match(messages[0]!.content, /完整性优先/u);
  },
);

test("strict AI JSON validation retries once and accepts a repaired output", async () => {
  const extracted = await extractTextFromPdf(await textPdf());
  let calls = 0;
  const provider = providerWith((_input, options) => {
    calls += 1;
    if (calls === 1) return "not-json";
    assert.ok(options.validationError);
    return validOutput;
  });
  const result = await parseSyllabusStructure(provider, {
    courseHint: {
      name: "Python Programming",
      courseNo: "PY101",
      term: "2026-2027-1",
    },
    pages: extracted.pages,
  });
  assert.equal(calls, 2);
  assert.equal(result.retryCount, 1);
  // The matrix is tagged and unsupported credits are cleared before review.
  assert.equal(result.output.assessmentMethod, "REVERSE_MATRIX");
  const normalized: Partial<SyllabusParseOutput> = { ...result.output };
  delete normalized.assessmentMethod;
  const expected = structuredClone(validOutput);
  expected.courseInfo.credits = null;
  expected.warnings = [
    "原文未找到与“学分”字段直接对应的数值，已清除自动推测值，请人工核对。",
    "未提取到学分；生成教学质量报告前请对照大纲补充并发布审核修订。",
  ];
  assert.deepEqual(normalized, expected);
});

test("2024 Python 固定样本验收结构覆盖目标原文、细粒度知识点、实验、学时和考核权重", async () => {
  const expected = structuredClone(validOutput);
  const objectiveTexts = [
    "课程目标 1：掌握 Python 程序设计的基础知识，能够运用程序设计方法分析并解决实际问题。",
    "课程目标 2：具备使用 Python 开发、调试与测试程序的能力，并能评价解决方案。",
    "课程目标 3：形成规范严谨的工程意识、持续学习意识和团队协作素养。",
  ];
  expected.objectives = Array.from({ length: 3 }, (_, index) => ({
    code: "OBJ-" + (index + 1),
    title: "课程目标 " + (index + 1),
    description: objectiveTexts[index]!,
    sourceRefs: [{ page: 3, verified: false }],
  }));
  expected.chapters = Array.from({ length: 11 }, (_, index) => ({
    code: "CH-" + (index + 1),
    title: "第 " + (index + 1) + " 章",
    description: null,
    suggestedHours: index === 0 || index === 1 ? 1 : 2,
    order: index + 1,
    knowledgePoints: [
      {
        code: "KP-" + (index + 1) + "-1",
        name: "具体小知识点 " + (index + 1),
        description: "内容边界与教学要求 " + (index + 1),
        importance: "CORE" as const,
        ...(index === 0
          ? {
              subtopics: [
                {
                  code: "1.1.1",
                  name: "Python 语言的发展历史",
                  sourceRefs: [{ page: 3, verified: false }],
                },
              ],
            }
          : {}),
        sourceRefs: [
          { page: Math.min(6, 3 + Math.floor(index / 3)), verified: false },
        ],
      },
    ],
    sourceRefs: [
      { page: Math.min(6, 3 + Math.floor(index / 3)), verified: false },
    ],
  }));
  expected.practiceItems = Array.from({ length: 8 }, (_, index) => ({
    code: "EXP-" + (index + 1),
    ...(index === 0 ? { practiceType: "验证" } : {}),
    title: "实验 " + (index + 1),
    description: null,
    suggestedHours: index < 4 ? 1 : 2,
    relatedChapterCodes: ["CH-" + Math.min(11, index + 2)],
    sourceRefs: [{ page: index < 6 ? 7 : 8, verified: false }],
  }));
  expected.assessments = [
    ["平时表现", 10],
    ["课程作业", 5],
    ["期中考试", 5],
    ["课程实验", 20],
    ["期末考试", 60],
  ].map(([name, weight], index) => ({
    code: "ASSESS-" + (index + 1),
    name: String(name),
    type: "COURSE_ASSESSMENT",
    weight: Number(weight),
    description: null,
    sourceRefs: [{ page: 9, verified: false }],
  }));
  expected.objectiveAssessmentMappings = [];
  const execution = await parseSyllabusStructure(
    providerWith(() => expected),
    {
      courseHint: {
        name: "Python 程序设计",
        courseNo: "PYTHON-2024",
        term: "2026-2027-1",
      },
      pages: Array.from({ length: 11 }, (_, index) => ({
        pageNumber: index + 1,
        text:
          index === 7
            ? "课程目标在各考核方式中占比 平时表现 课程作业 期中考试 课程实验 期末考试 目标1 50% 60% 60% 50% 60% 目标2 25% 20% 30% 25% 30%"
            : index === 8
              ? "目标3 25% 20% 10% 25% 10% 合计 100% 100% 100% 100% 100% 各考核方式占总成绩权重 10% 5% 5% 20% 60%"
              : index === 2
                ? objectiveTexts.join(" ")
                : "固定样本第 " + (index + 1) + " 页",
      })),
    },
  );

  assert.equal(execution.output.objectives.length, 3);
  assert.deepEqual(
    execution.output.objectives.map((objective) => objective.description),
    objectiveTexts,
  );
  assert.equal(execution.output.chapters.length, 11);
  assert.deepEqual(
    execution.output.chapters[0]?.knowledgePoints.map((point) => point.code),
    ["KP-1-1"],
  );
  assert.equal(
    execution.output.chapters[0]?.knowledgePoints[0]?.subtopics?.[0]?.name,
    "Python 语言的发展历史",
  );
  assert.equal(
    execution.output.chapters.reduce(
      (sum, chapter) => sum + (chapter.suggestedHours ?? 0),
      0,
    ),
    20,
  );
  assert.equal(execution.output.practiceItems.length, 8);
  assert.equal(execution.output.practiceItems[0]?.practiceType, "验证");
  assert.equal(execution.output.practiceItems[1]?.practiceType, undefined);
  assert.equal(
    execution.output.practiceItems.reduce(
      (sum, item) => sum + (item.suggestedHours ?? 0),
      0,
    ),
    12,
  );
  assert.deepEqual(
    execution.output.assessments.map((item) => [item.name, item.weight]),
    [
      ["平时表现", 10],
      ["课程作业", 5],
      ["期中考试", 5],
      ["课程实验", 20],
      ["期末考试", 60],
    ],
  );
  assert.deepEqual(
    execution.output.objectiveAssessmentMappings.map(
      (item) => item.allocationRate,
    ),
    [50, 60, 60, 50, 60, 25, 20, 30, 25, 30, 25, 20, 10, 25, 10],
  );
  assert.equal(
    execution.output.objectiveAssessmentMappings.every(
      (item) => item.sourceRefs[0]?.page === 8,
    ),
    true,
  );
  assert.match(
    buildSyllabusParseMessages({
      courseHint: { name: "Python", courseNo: "PY", term: "2026-1" },
      pages: [{ pageNumber: 1, text: "实践教学内容" }],
    })[0]!.content,
    /practiceItems/u,
  );
});

test("只有权重表的大纲仍从课程目标评定表换算占比", async () => {
  const gridPages = [
    "5.3 课程目标评定方法",
    "课程目标\t毕业要求指标点\t考核与评价方式及成绩评价比例(%)\t设定总分值Σ\t",
    "\t\t课内讨论(10.0%)\t课后作业(10.0%)\t实验(20.0%)\t期末考试(60.0%)\t\t",
    "课程目标1\t5-1\t5.0\t5.0\t10.0\t30.0\t50.0\t",
    "课程目标2\t5-3\t5.0\t5.0\t10.0\t30.0\t50.0\t",
    "合计\t\t10.0\t10.0\t20.0\t60.0\t100.0\t",
  ].join("\n");
  const aiOutput = structuredClone(validOutput);
  aiOutput.objectives = ["课程目标1", "课程目标2"].map((title, index) => ({
    code: `OBJ-${index + 1}`,
    title,
    description: title,
    sourceRefs: [{ page: 1, verified: false }],
  }));
  aiOutput.assessments = [
    ["ASSESS-1", "期末笔试", 40],
    ["ASSESS-2", "期末机试", 20],
    ["ASSESS-3", "课内讨论", 10],
    ["ASSESS-4", "平时测试与作业", 10],
    ["ASSESS-5", "实验", 20],
  ].map(([code, name, weight]) => ({
    code: String(code),
    name: String(name),
    type: String(name),
    weight: Number(weight),
    description: null,
    sourceRefs: [{ page: 1, verified: false }],
  }));
  aiOutput.objectiveAssessmentMappings = [];
  aiOutput.chapters = [];
  aiOutput.practiceItems = [];
  aiOutput.warnings = [];

  const execution = await parseSyllabusStructure(
    providerWith(() => aiOutput),
    {
      courseHint: {
        name: "面向对象编程（C++）",
        courseNo: "C++",
        term: "2026-1",
      },
      pages: [{ pageNumber: 1, text: gridPages }],
    },
  );

  const mappings = execution.output.objectiveAssessmentMappings;
  assert.equal(execution.output.assessmentMethod, "REVERSE_MATRIX");
  assert.equal(mappings.length, 10);
  assert.deepEqual(
    execution.output.assessments.map((assessment) => [
      assessment.name,
      mappings
        .filter((mapping) => mapping.assessmentCode === assessment.code)
        .reduce((sum, mapping) => sum + (mapping.allocationRate ?? 0), 0),
    ]),
    [
      ["期末笔试", 100],
      ["期末机试", 100],
      ["课内讨论", 100],
      ["平时测试与作业", 100],
      ["实验", 100],
    ],
  );
  assert.match(execution.output.warnings.join("\n"), /按列合计换算/u);
});

test("完全缺少目标分解时输出等分草稿而不是空白矩阵", async () => {
  const aiOutput = structuredClone(validOutput);
  aiOutput.objectives = ["课程目标1", "课程目标2", "课程目标3"].map(
    (title, index) => ({
      code: `OBJ-${index + 1}`,
      title,
      description: title,
      sourceRefs: [{ page: 1, verified: false }],
    }),
  );
  aiOutput.objectiveAssessmentMappings = [];
  aiOutput.chapters = [];
  aiOutput.practiceItems = [];
  aiOutput.warnings = [];
  aiOutput.assessments = [
    ["ASSESS-1", "期末考试", 60],
    ["ASSESS-2", "作业", 40],
  ].map(([code, name, weight]) => ({
    code: String(code),
    name: String(name),
    type: String(name),
    weight: Number(weight),
    description: null,
    sourceRefs: [{ page: 1, verified: false }],
  }));

  const execution = await parseSyllabusStructure(
    providerWith(() => aiOutput),
    {
      courseHint: { name: "课程", courseNo: "C1", term: "2026-1" },
      pages: [
        {
          pageNumber: 1,
          text: "本课程无课程目标分解表。课程目标1 课程目标2 课程目标3",
        },
      ],
    },
  );

  const mappings = execution.output.objectiveAssessmentMappings;
  assert.equal(mappings.length, 6);
  for (const assessment of execution.output.assessments) {
    const total = mappings
      .filter((mapping) => mapping.assessmentCode === assessment.code)
      .reduce((sum, mapping) => sum + (mapping.allocationRate ?? 0), 0);
    assert.equal(total, 100);
  }
  assert.match(execution.output.warnings.join("\n"), /等分生成草稿/u);
});

test("v6 AI 输出必须显式包含实践项目且旧存量结构只读兼容", () => {
  const legacy = structuredClone(validOutput) as Record<string, unknown>;
  delete legacy.practiceItems;
  const mappings = legacy.objectiveAssessmentMappings as Array<
    Record<string, unknown>
  >;
  delete mappings[0]?.allocationRate;
  assert.equal(syllabusParseOutputSchema.safeParse(legacy).success, false);
  const stored = storedSyllabusParseOutputSchema.parse(legacy);
  assert.deepEqual(stored.practiceItems, []);
  assert.equal(stored.objectiveAssessmentMappings[0]?.allocationRate, null);
});

test("invalid JSON uses two repair retries and then reports INVALID_AI_JSON", async () => {
  let calls = 0;
  await assert.rejects(
    () =>
      parseSyllabusStructure(
        providerWith(() => {
          calls += 1;
          return "not-json";
        }),
        {
          courseHint: { name: "Python", courseNo: "PY101", term: "2026" },
          pages: [{ pageNumber: 1, text: "Python syllabus" }],
        },
      ),
    (error: unknown) =>
      error instanceof SyllabusParseOperationError &&
      error.code === "INVALID_AI_JSON",
  );
  assert.equal(calls, 3);
});

test("provider returning before the deadline succeeds", async () => {
  let calls = 0;
  const result = await parseSyllabusStructure(
    providerWith(async () => {
      calls += 1;
      await new Promise((resolve) => setTimeout(resolve, 5));
      return validOutput;
    }),
    {
      courseHint: { name: "Python", courseNo: "PY101", term: "2026" },
      pages: [{ pageNumber: 1, text: "Python syllabus" }],
    },
    100,
  );
  assert.equal(calls, 1);
  assert.equal(result.retryCount, 0);
});

test("provider timeout aborts the request, calls once, and maps PROVIDER_TIMEOUT", async () => {
  let calls = 0;
  await assert.rejects(
    () =>
      parseSyllabusStructure(
        providerWith(
          (_input, options) =>
            new Promise((_resolve, reject) => {
              calls += 1;
              options.signal.addEventListener(
                "abort",
                () => reject(new DOMException("aborted", "AbortError")),
                { once: true },
              );
            }),
        ),
        {
          courseHint: { name: "Python", courseNo: "PY101", term: "2026" },
          pages: [{ pageNumber: 1, text: "Python syllabus" }],
        },
        10,
      ),
    (error: unknown) =>
      error instanceof SyllabusParseOperationError &&
      error.code === "PROVIDER_TIMEOUT",
  );
  assert.equal(calls, 1);
});

test("schema failure uses two repair retries and ends as INVALID_AI_OUTPUT", async () => {
  let calls = 0;
  await assert.rejects(
    () =>
      parseSyllabusStructure(
        providerWith(() => {
          calls += 1;
          return { unexpected: true };
        }),
        {
          courseHint: { name: "Python", courseNo: "PY101", term: "2026" },
          pages: [{ pageNumber: 1, text: "Python syllabus" }],
        },
      ),
    (error: unknown) =>
      error instanceof SyllabusParseOperationError &&
      error.code === "INVALID_AI_OUTPUT",
  );
  assert.equal(calls, 3);
});

test("provider empty content is retried once before failing the parse", async () => {
  let calls = 0;
  const result = await parseSyllabusStructure(
    providerWith(() => {
      calls += 1;
      if (calls === 1) {
        throw new AIProviderRequestError(
          "empty response",
          "PROVIDER_EMPTY_RESPONSE",
        );
      }
      return validOutput;
    }),
    {
      courseHint: { name: "Python", courseNo: "PY101", term: "2026" },
      pages: [{ pageNumber: 1, text: "Python syllabus" }],
    },
  );
  assert.equal(calls, 2);
  assert.equal(result.retryCount, 1);
});

test("finish_reason length automatically retries once with a compact repair", async () => {
  let calls = 0;
  const result = await parseSyllabusStructure(
    providerWith((_input, options) => {
      calls += 1;
      if (calls === 2) {
        assert.match(options.validationError ?? "", /显著压缩/u);
        return validOutput;
      }
      return {
        content: "{}",
        requestId: "req-1",
        finishReason: "length",
        usage: { promptTokens: 10, completionTokens: 20, totalTokens: 30 },
        responseLength: 2,
      };
    }),
    {
      courseHint: { name: "Python", courseNo: "PY101", term: "2026" },
      pages: [{ pageNumber: 1, text: "Python syllabus" }],
    },
  );
  assert.equal(calls, 2);
  assert.equal(result.retryCount, 1);
});

test(
  "empty chat content with finish_reason length maps to AI_OUTPUT_TRUNCATED",
  { concurrency: false },
  async () => {
    const originalFetch = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = async () => {
      calls += 1;
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: { content: null, reasoning_content: "omitted" },
              finish_reason: "length",
            },
          ],
          usage: {
            prompt_tokens: 10,
            completion_tokens: 8192,
            total_tokens: 8202,
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    };
    try {
      const provider = new OpenAICompatibleProvider({
        apiKey: "test",
        baseUrl: "https://example.invalid/v1",
        model: "test",
      });
      await assert.rejects(
        () =>
          parseSyllabusStructure(provider, {
            courseHint: { name: "Python", courseNo: "PY101", term: "2026" },
            pages: [{ pageNumber: 1, text: "Python syllabus" }],
          }),
        (error: unknown) =>
          error instanceof SyllabusParseOperationError &&
          error.code === "AI_OUTPUT_TRUNCATED",
      );
      assert.equal(calls, 3);
    } finally {
      globalThis.fetch = originalFetch;
    }
  },
);

test("openai-compatible client has implicit retries disabled", () => {
  const provider = new OpenAICompatibleProvider({
    apiKey: "test",
    baseUrl: "https://example.invalid/v1",
    model: "test",
  });
  assert.equal(provider.maxRetries, 0);
});

test("syllabus request uses the quality-first 32768 completion-token default", async () => {
  const originalFetch = globalThis.fetch;
  let requestBody: Record<string, unknown> | undefined;
  globalThis.fetch = async (_input, init) => {
    requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return new Response(
      JSON.stringify({
        choices: [
          {
            message: { content: JSON.stringify(validOutput) },
            finish_reason: "stop",
          },
        ],
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
      }),
      { status: 200 },
    );
  };
  try {
    const provider = new OpenAICompatibleProvider({
      apiKey: "test",
      baseUrl: "https://example.invalid/v1",
      model: "test",
    });
    await provider.parseSyllabus(
      {
        courseHint: { name: "Python", courseNo: "PY101", term: "2026" },
        pages: [{ pageNumber: 1, text: "Python syllabus" }],
      },
      { signal: new AbortController().signal },
    );
    assert.equal(requestBody?.max_tokens, 32_768);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test(
  "syllabus provider config honors 16384 tokens and disables DeepSeek thinking",
  { concurrency: false },
  async () => {
    assert.equal(parseSyllabusMaxCompletionTokens(undefined), 32_768);
    assert.equal(parseSyllabusMaxCompletionTokens("16384"), 16_384);
    assert.equal(
      parseSyllabusMaxCompletionTokens("999999"),
      MAX_SYLLABUS_MAX_COMPLETION_TOKENS,
    );
    assert.equal(
      resolveAIThinkingMode(undefined, "https://api.deepseek.com/v1"),
      "disabled",
    );
    assert.equal(
      resolveAIThinkingMode(undefined, "https://example.invalid/v1"),
      undefined,
    );

    const originalFetch = globalThis.fetch;
    let requestBody: Record<string, unknown> | undefined;
    globalThis.fetch = async (_input, init) => {
      requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: { content: JSON.stringify(validOutput) },
              finish_reason: "stop",
            },
          ],
          usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
        }),
        { status: 200 },
      );
    };
    try {
      const provider = new OpenAICompatibleProvider({
        apiKey: "test",
        baseUrl: "https://api.deepseek.com",
        model: "deepseek-v4-flash",
        thinkingMode: "disabled",
        syllabusMaxCompletionTokens: 16_384,
      });
      await provider.parseSyllabus(
        {
          courseHint: { name: "Python", courseNo: "PY101", term: "2026" },
          pages: [{ pageNumber: 1, text: "Python syllabus" }],
        },
        { signal: new AbortController().signal },
      );
      assert.equal(requestBody?.max_tokens, 16_384);
      assert.deepEqual(requestBody?.thinking, { type: "disabled" });
    } finally {
      globalThis.fetch = originalFetch;
    }
  },
);

test("syllabus prompt requires compact page-only references by default", () => {
  const messages = buildSyllabusParseMessages({
    courseHint: { name: "Python", courseNo: "PY101", term: "2026" },
    pages: [{ pageNumber: 1, text: "Python syllabus" }],
  });
  assert.match(messages[0]?.content ?? "", /紧凑的单行 JSON/u);
  assert.match(messages[0]?.content ?? "", /不要输出 quote/u);
  assert.match(messages[0]?.content ?? "", /完整性优先/u);
  assert.match(messages[0]?.content ?? "", /allocationRate/u);
  assert.match(messages[0]?.content ?? "", /每列合计 100/u);
  assert.match(messages[0]?.content ?? "", /正向分解/u);
  assert.match(messages[0]?.content ?? "", /逐字保留原文中的完整课程目标/u);
  assert.match(messages[0]?.content ?? "", /不得摘要、改写、合并、拆分或省略/u);
  assert.match(messages[0]?.content ?? "", /下一级具体小知识点/u);
  assert.match(messages[0]?.content ?? "", /KP-章序-点序/u);
});

test("paraphrased course objectives are rejected and repaired with verbatim source text", async () => {
  const sourceObjective =
    "课程目标 1：掌握 Python 程序设计的基础知识，能够运用程序设计方法分析并解决实际问题。";
  let calls = 0;
  const result = await parseSyllabusStructure(
    providerWith((_input, options) => {
      calls += 1;
      const output = structuredClone(validOutput);
      output.objectives[0]!.title = "课程目标 1";
      output.objectives[0]!.description =
        calls === 1 ? "掌握 Python 并解决问题。" : sourceObjective;
      output.objectives[0]!.sourceRefs = [{ page: 1, verified: false }];
      if (calls === 2) {
        assert.match(options.validationError ?? "", /完整复现 PDF 原文/u);
      }
      return output;
    }),
    {
      courseHint: { name: "Python", courseNo: "PY101", term: "2026" },
      pages: [{ pageNumber: 1, text: sourceObjective }],
    },
  );
  assert.equal(calls, 2);
  assert.equal(result.output.objectives[0]?.description, sourceObjective);
});

test("PDF 字形间空白和错误引用页不会误判课程目标或触发额外 AI 调用", async () => {
  const objective =
    "掌握Python语言的基本语法规则和编程规范，理解面向对象编程思想。";
  let calls = 0;
  const output = structuredClone(validOutput);
  output.objectives[0] = {
    code: "OBJ-1",
    title: "课程目标 1",
    description: objective,
    sourceRefs: [{ page: 1, verified: false }],
  };
  const result = await parseSyllabusStructure(
    providerWith(() => {
      calls += 1;
      return output;
    }),
    {
      courseHint: { name: "Python", courseNo: "PY101", term: "2026" },
      pages: [
        { pageNumber: 1, text: "课程基本信息" },
        {
          pageNumber: 3,
          text: "1. 知识 掌 握 Python 语言的基本语法规则和编程规范，理解面向对象编程思想。",
        },
      ],
    },
  );
  assert.equal(calls, 1);
  assert.deepEqual(result.output.objectives[0]?.sourceRefs, [
    { page: 3, verified: false },
  ]);
  assert.equal(result.output.objectives[0]?.title, "知识");
});

test("已完成内部修复仍无效的 AI 输出不再触发后台任务重复计费", () => {
  assert.equal(
    isRetryableSyllabusParseFailure(
      new SyllabusParseOperationError(
        "invalid output",
        502,
        "INVALID_AI_OUTPUT",
      ),
    ),
    false,
  );
  assert.equal(
    isRetryableSyllabusParseFailure(
      new SyllabusParseOperationError(
        "provider timeout",
        502,
        "PROVIDER_TIMEOUT",
      ),
    ),
    true,
  );
  assert.equal(isRetryableSyllabusParseFailure(new Error("unknown")), false);
});

test("terminal writes use attemptId so a late result cannot overwrite a newer attempt", async () => {
  let where: unknown;
  const client = {
    syllabusParseDraft: {
      updateMany: async (input: { where: unknown }) => {
        where = input.where;
        return { count: 0 };
      },
    },
  };
  const result = await markParseSucceeded(
    "draft-1",
    "old-attempt",
    {
      provider: "test",
      model: "test",
      retryCount: 0,
      completedAt: new Date(),
      structuredResult: {},
      extractedTextMetadata: {},
    },
    client as never,
  );
  assert.equal(result.count, 0);
  assert.deepEqual(where, {
    id: "draft-1",
    attemptId: "old-attempt",
    status: "PROCESSING",
  });
});

test("three invalid AI outputs fail without creating a fabricated fallback", async () => {
  const extracted = await extractTextFromPdf(await textPdf());
  let calls = 0;
  await assert.rejects(
    () =>
      parseSyllabusStructure(
        providerWith(() => {
          calls += 1;
          return { unexpected: true };
        }),
        {
          courseHint: {
            name: "Python Programming",
            courseNo: "PY101",
            term: "2026-2027-1",
          },
          pages: extracted.pages,
        },
      ),
    /结构化解析失败/u,
  );
  assert.equal(calls, 3);
});

test("Mock Provider returns a stable schema-valid syllabus draft", async () => {
  const extracted = await extractTextFromPdf(await textPdf());
  const input: SyllabusParseInput = {
    courseHint: {
      name: "Python Programming",
      courseNo: "PY101",
      term: "2026-2027-1",
    },
    pages: extracted.pages,
  };
  const provider = new MockAIProvider();
  const first = await parseSyllabusStructure(provider, input);
  const second = await parseSyllabusStructure(provider, input);
  assert.deepEqual(first.output, second.output);
});

test("parse drafts are version-isolated, idempotent and preserve existing data", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "zhixue-parse-"));
  const previousRoot = process.env.LOCAL_UPLOAD_ROOT;
  process.env.LOCAL_UPLOAD_ROOT = root;
  const createdCourseIds: string[] = [];
  try {
    const [teacher, teacherTwo, template] = await Promise.all([
      prisma.user.findUniqueOrThrow({
        where: { email: "teacher@example.com" },
        select: { id: true },
      }),
      prisma.user.findUniqueOrThrow({
        where: { email: "teacher2@example.com" },
        select: { id: true },
      }),
      prisma.user
        .findUniqueOrThrow({
          where: { email: "teacher@example.com" },
          select: { id: true },
        })
        .then(({ id }) => listTeacherCourseTemplates(id))
        .then((items) =>
          items.find((item) => item.code === "python-programming-v1"),
        ),
    ]);
    assert.ok(template);
    const suffix = randomBytes(4).toString("hex");
    const course = await createTeacherCourse(
      teacher.id,
      {
        templateId: template.id,
        questionCategoryId: (
          await ensureTestQuestionCategory(prisma, teacher.id)
        ).id,
        courseNo: `PARSE-${suffix}`,
        term: "2026-2027-1",
        name: "Python Programming",
        description: null,
      },
      auditContext,
    );
    createdCourseIds.push(course.id);

    await assert.rejects(
      () =>
        createTeacherSyllabusParse(teacher.id, course.id, {
          provider: new MockAIProvider(),
        }),
      /尚未上传教学大纲/u,
    );

    const baseline = await Promise.all([
      prisma.assignment.count(),
      prisma.classMembership.count(),
      prisma.submission.count(),
    ]);
    const storage = new LocalStorageService(root);
    const firstPdf = await textPdf();
    const firstSyllabus = await uploadTeacherCourseSyllabus(
      teacher.id,
      course.id,
      uploadFile(firstPdf),
      auditContext,
      { storage },
    );
    const first = await createTeacherSyllabusParse(teacher.id, course.id, {
      provider: new MockAIProvider(),
      storage,
    });
    assert.equal(first.reused, false);
    assert.equal(first.draft.status, "SUCCEEDED");
    assert.equal(first.draft.syllabus.versionNumber, 1);
    assert.ok(first.draft.result);

    const replay = await createTeacherSyllabusParse(teacher.id, course.id, {
      provider: providerWith(() => {
        throw new Error("reused draft must not call provider");
      }),
      storage,
    });
    assert.equal(replay.reused, true);
    assert.equal(replay.draft.id, first.draft.id);

    await assert.rejects(
      () =>
        createTeacherSyllabusParse(teacherTwo.id, course.id, {
          provider: new MockAIProvider(),
          storage,
        }),
      /课程不存在/u,
    );

    const secondSyllabus = await uploadTeacherCourseSyllabus(
      teacher.id,
      course.id,
      uploadFile(await textPdf("Python Syllabus version two")),
      auditContext,
      { storage },
    );
    assert.equal(secondSyllabus.versionNumber, 2);
    assert.notEqual(secondSyllabus.id, firstSyllabus.id);
    const second = await createTeacherSyllabusParse(teacher.id, course.id, {
      provider: new MockAIProvider(),
      storage,
    });
    assert.notEqual(second.draft.id, first.draft.id);
    const queried = await getTeacherSyllabusParses(teacher.id, course.id);
    assert.equal(queried.current?.syllabus.versionNumber, 2);
    assert.equal(queried.history.length, 2);
    assert.equal(
      queried.history.find((item) => item.syllabus.versionNumber === 1)
        ?.isCurrentSyllabusVersion,
      false,
    );

    await uploadTeacherCourseSyllabus(
      teacher.id,
      course.id,
      uploadFile(await textPdf("Python Syllabus version three")),
      auditContext,
      { storage },
    );
    await assert.rejects(
      () =>
        createTeacherSyllabusParse(teacher.id, course.id, {
          provider: providerWith(() => ({ invalid: true })),
          storage,
        }),
      /结构化解析失败/u,
    );
    let failed = await getTeacherSyllabusParses(teacher.id, course.id);
    assert.equal(failed.current?.status, "FAILED");
    assert.equal(failed.current?.errorCode, "INVALID_AI_OUTPUT");
    assert.equal(failed.current?.result, null);

    await assert.rejects(
      () =>
        createTeacherSyllabusParse(teacher.id, course.id, {
          provider: new MockAIProvider(),
          storage,
          failSuccessWriteForTest: true,
          logger: { error: () => undefined },
        }),
      /解析失败/u,
    );
    failed = await getTeacherSyllabusParses(teacher.id, course.id);
    assert.equal(failed.current?.status, "FAILED");
    assert.equal(failed.current?.result, null);

    const recovered = await createTeacherSyllabusParse(teacher.id, course.id, {
      provider: new MockAIProvider(),
      storage,
    });
    assert.equal(recovered.draft.status, "SUCCEEDED");
    assert.equal(recovered.draft.executionCount, 3);

    assert.deepEqual(
      await Promise.all([
        prisma.assignment.count(),
        prisma.classMembership.count(),
        prisma.submission.count(),
      ]),
      baseline,
    );
  } finally {
    if (createdCourseIds.length > 0) {
      await prisma.auditLog.deleteMany({
        where: { targetId: { in: createdCourseIds } },
      });
      await prisma.syllabusParseDraft.deleteMany({
        where: { courseId: { in: createdCourseIds } },
      });
      await prisma.course.deleteMany({
        where: { id: { in: createdCourseIds } },
      });
    }
    if (previousRoot === undefined) delete process.env.LOCAL_UPLOAD_ROOT;
    else process.env.LOCAL_UPLOAD_ROOT = previousRoot;
    await fs.rm(root, { recursive: true, force: true });
  }
});
