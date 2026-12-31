import { selectTeachingIssues } from "@/services/quality-reports/issue-selection";
import { comparisonText } from "@/services/quality-reports/history";
import assert from "node:assert/strict";
import test from "node:test";

import { GradeValueStatus, QualityReportSourceType } from "@prisma/client";

import type { AIProvider } from "@/services/ai/provider";
import { OpenAICompatibleProvider } from "@/services/ai/openai-compatible";
import {
  buildDeterministicNarrative,
  calculateQualityReportStatistics,
} from "@/services/quality-reports/calculation";
import { executeQualityReportNarrative } from "@/services/quality-reports/ai-execution";
import { buildQualityReportPrompt } from "@/services/quality-reports/prompt";
import type { QualityReportSourceSnapshot } from "@/services/quality-reports/schemas";
import type { QualityReportAIInput } from "@/services/quality-reports/schemas";

const source: QualityReportSourceSnapshot = {
  course: {
    id: "cm0000000000000000000000",
    name: "Python",
    courseNo: "PY",
    term: "2026-1",
    teacherName: "不会发送给 AI",
    courseNature: "专业(必)",
    credits: 4,
    majorClass: "一班",
    college: "学院",
    major: "专业",
    teachingMethodDetails: "",
    scoringCriteria: "",
  },
  classroom: { id: null, name: "一班" },
  sourceType: QualityReportSourceType.PLATFORM,
  components: [{ code: "final", name: "期末考试", weight: 1 }],
  students: [
    {
      studentId: "cm0000000000000000000001",
      studentNo: "20260001",
      displayName: "不会发送给 AI",
      status: GradeValueStatus.SCORED,
      componentScores: { final: 80 },
      totalScore: 80,
    },
  ],
  outcomes: [],
  attendance: { sessionCount: 0, presentRate: null },
  survey: null,
  sourceReference: {},
};
const statistics = calculateQualityReportStatistics(source);
const baseline = buildDeterministicNarrative(source, statistics);

function provider(responder: (input: unknown) => unknown): AIProvider {
  return {
    name: "test-provider",
    model: "test-model",
    analyzeStudentPerformance: async () => ({}),
    parseSyllabus: async () => ({}),
    writeQualityReportNarrative: async (input) => responder(input),
  };
}

test("课程总结在初稿和重试时均展开学习成果和教学实施，限制无依据归因", () => {
  for (const error of [undefined, "请补充教学内容"]) {
    const prompt = buildQualityReportPrompt(error);
    assert.match(prompt, /段数、顺序和篇幅随材料调整/);
    assert.doesNotMatch(prompt, /最多900字|用约160至220字|第三段说明/);
    assert.match(prompt, /回顾学习成果/);
    assert.match(prompt, /回顾教学实施/);
    assert.match(prompt, /不从低分推断学习态度/);
    assert.match(prompt, /正文直接陈述结论/);
    assert.match(prompt, /禁止仅删除推测词后把猜测写成事实/);
    assert.match(prompt, /全班均分，不能代表不及格学生/);
    assert.doesNotMatch(prompt, /指出需要结合哪些作答|撰写初稿/);
  }
});

test("报告 AI 只接收去标识化聚合并接受严格结构文字", async () => {
  let serializedInput = "";
  const result = await executeQualityReportNarrative(
    provider((input) => {
      serializedInput = JSON.stringify(input);
      return {
        gradeAnalysis: baseline.gradeAnalysis,
        outcomeAnalysis: "当前没有目标达成数据，因此不作达成结论。",
        outcomeDetails: [],
        studentEvaluation: "学生评价",
        courseSummary:
          "本课程采用期末考试考核学生的学习成果，考试成绩占总评成绩的全部权重。班级总评平均分为80.00分，参评学生均已及格，本次没有不及格学生。",
        improvementMeasures:
          "1. 结合具体作答情况整理典型错误，安排集中讲评，并让学生独立完成订正。2. 围绕课程学习要求设计递进练习，为基础不同的学生提供相应的练习材料。3. 增加答疑与反馈机会，帮助学生解决独立练习时遇到的问题。",
      };
    }),
    source,
    statistics,
    baseline,
  );
  assert.equal(result.fallbackUsed, false);
  assert.match(result.output.improvementMeasures, /递进练习/u);
  assert.doesNotMatch(serializedInput, /20260001|不会发送给 AI/u);
});

test("独立报告没有正式大纲时可接受基于考核事实的总结", async () => {
  const standaloneSource: QualityReportSourceSnapshot = {
    ...source,
    syllabus: {
      publishedStructureId: null,
      versionNumber: 1,
      courseName: "Python",
      courseCategory: null,
      courseNature: null,
      credits: null,
      teachingCollege: null,
      applicableMajors: null,
      objectiveCount: 0,
      assessmentCount: 1,
      assessments: source.components,
      teachingContent: [],
      assessmentDescriptions: [],
    },
    sourceReference: { standalone: true },
  };
  const standaloneStatistics =
    calculateQualityReportStatistics(standaloneSource);
  const standaloneBaseline = buildDeterministicNarrative(
    standaloneSource,
    standaloneStatistics,
  );
  let publishedSyllabus: boolean | undefined;
  const result = await executeQualityReportNarrative(
    provider((raw) => {
      publishedSyllabus = (raw as QualityReportAIInput).dataAvailability
        .publishedSyllabus;
      return {
        gradeAnalysis: standaloneBaseline.gradeAnalysis,
        outcomeAnalysis: "本次未对课程目标达成情况作出评价。",
        outcomeDetails: [],
        studentEvaluation: "本次未纳入问卷数据。",
        courseSummary:
          "本课程采用期末考试考核学生的学习成果，考试成绩占总评成绩的全部权重。班级总评平均分为80.00分，参评学生均已及格，本次没有不及格学生。",
        improvementMeasures:
          "1. 结合具体作答整理典型错误，安排集中讲评并让学生独立订正。2. 围绕课程目标设计基础到综合的递进练习，观察学生完成情况。3. 针对练习中的共性问题提供答疑，并及时调整下一次讲解重点。",
      };
    }),
    standaloneSource,
    standaloneStatistics,
    standaloneBaseline,
  );
  assert.equal(publishedSyllabus, false);
  assert.equal(result.fallbackUsed, false);
});

test("报告 AI 连续三次输出无效时保留确定性基础报告", async () => {
  let attempts = 0;
  const result = await executeQualityReportNarrative(
    provider(() => {
      attempts += 1;
      return { invalid: true };
    }),
    source,
    statistics,
    baseline,
  );
  assert.equal(attempts, 3);
  assert.equal(result.fallbackUsed, true);
  assert.equal(result.errorCode, "AI_NARRATIVE_INVALID");
  assert.deepEqual(result.output, baseline);
});

test("没有问卷值时拒绝在目标图分析中编造学生自评", async () => {
  const result = await executeQualityReportNarrative(
    provider((input) => ({
      ...(input as QualityReportAIInput).deterministicBaseline,
      outcomeAnalysis: "图1显示达成度计算值与学生问卷调查值一致。",
    })),
    source,
    statistics,
    baseline,
  );
  assert.equal(result.fallbackUsed, true);
  assert.doesNotMatch(result.output.outcomeAnalysis, /问卷调查值/u);
});

test("逐图分析缺少两档个体占比时回退到含实测比例的基础文案", async () => {
  const withOutcome: QualityReportSourceSnapshot = {
    ...source,
    outcomes: [
      {
        code: "OBJ-1",
        title: "知识目标",
        description: "掌握 Python 基础语法。",
        threshold: 0.68,
        attainmentIndex: 0.8,
        participantCount: 1,
        studentScores: [80],
      },
    ],
  };
  const stats = calculateQualityReportStatistics(withOutcome);
  const draft = buildDeterministicNarrative(withOutcome, stats);
  const result = await executeQualityReportNarrative(
    provider((input) => ({
      ...(input as QualityReportAIInput).deterministicBaseline,
      outcomeDetails: [
        {
          code: "OBJ-1",
          analysis:
            "课程目标1达成度为0.80，说明基础语法学习达到要求。后续安排程序设计练习与反馈，帮助学生巩固所学内容。",
        },
      ],
    })),
    withOutcome,
    stats,
    draft,
  );
  assert.equal(result.fallbackUsed, true);
  assert.match(result.output.outcomeDetails[0]?.analysis ?? "", /100\.00%/u);
});

test("课程总结遗漏四项主题时重试并安全降级，不因字数足够接受空泛总结", async () => {
  let attempts = 0;
  const result = await executeQualityReportNarrative(
    provider(() => {
      attempts += 1;
      return {
        ...baseline,
        courseSummary:
          "本班学生整体成绩较好。后续教学应巩固基础知识并安排综合任务与分层辅导，使学生能够及时发现学习中的问题，通过订正和练习逐步提高独立完成任务的能力，并继续开展针对性练习。",
      };
    }),
    source,
    statistics,
    baseline,
  );
  assert.equal(attempts, 3);
  assert.equal(result.fallbackUsed, true);
  assert.equal(result.output.courseSummary, baseline.courseSummary);
});

test(
  "教学质量报告 Provider 默认预留 8192 个输出 token",
  { concurrency: false },
  async () => {
    const originalFetch = globalThis.fetch;
    const requestBodies: Array<Record<string, unknown>> = [];
    globalThis.fetch = async (_input, init) => {
      requestBodies.push(
        JSON.parse(String(init?.body)) as Record<string, unknown>,
      );
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  gradeAnalysis: "成绩分析",
                  outcomeAnalysis: "目标分析",
                  outcomeDetails: [],
                  studentEvaluation: "学生评价",
                  courseSummary: "课程总结",
                  improvementMeasures: "持续改进",
                }),
              },
              finish_reason: "stop",
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    };
    try {
      const aiInput: QualityReportAIInput = {
        course: { name: "Python", courseNo: "PY", term: "2026-1" },
        statistics: {
          participantCount: 1,
          mean: 80,
          passRate: 1,
          excellentRate: 0,
          distribution: [],
          componentMeans: [],
          outcomes: [],
          attendance: { sessionCount: 0, presentRate: null },
        },
        survey: null,
        dataAvailability: {
          publishedSyllabus: true,
          outcomeAttainmentCount: 0,
          outcomeCount: 0,
          surveyAvailable: false,
          attendanceAvailable: false,
        },
        deterministicBaseline: baseline,
      };
      const openAIProvider = new OpenAICompatibleProvider({
        apiKey: "test",
        baseUrl: "https://example.invalid/v1",
        model: "test",
      });
      await openAIProvider.writeQualityReportNarrative!(aiInput, {
        signal: new AbortController().signal,
      });
      assert.equal(requestBodies[0]?.max_tokens, 8_192);
      const messages = JSON.stringify(requestBodies[0]?.messages);
      assert.match(messages, /weightedAverage/u);
      assert.match(messages, /不得编造历年对比/u);
      assert.match(messages, /displayName/u);
      assert.match(messages, /最多380字/u);
      assert.match(messages, /用本学科的术语/u);
      assert.match(messages, /只有本班相应问卷内容支持/u);
      assert.doesNotMatch(
        buildQualityReportPrompt(),
        /Python|编程|算法设计|模块开发/u,
      );
      assert.match(messages, /主题标签和提及次数不能证明褒贬/u);
      assert.match(messages, /相对弱项与未达成/u);
      assert.match(messages, /只重点关注不及格学生/u);
      assert.doesNotMatch(messages, /意味着|达标|人数最多的分数段/u);
      assert.match(messages, /知识类.*能力类.*素养类/u);
      assert.match(messages, /belowBasicRate/u);
      assert.match(messages, /aboveHighRate/u);
    } finally {
      globalThis.fetch = originalFetch;
    }
  },
);

test("经济学报告的无效目标与总结不影响其余目标，百分比允许省略末尾零", async () => {
  const sample = {
    ...source,
    course: { ...source.course, name: "微观经济学", courseNo: "ECON" },
    outcomes: [
      "理解需求弹性，分析价格变化对销售收入的影响",
      "解释边际成本与供给的关系",
    ].map((description, index) => ({
      code: "E" + index,
      title: "经济分析",
      description,
      threshold: 0.68,
      attainmentIndex: 0.72,
      participantCount: 2,
      studentScores: [65, 80],
    })),
  };
  const stats = calculateQualityReportStatistics(sample);
  const draft = buildDeterministicNarrative(sample, stats);
  const analysis =
    "课程目标1中有50％的学生达到0.80，50%的学生达到期望值0.68。需求弹性既描述需求量对价格变化的敏感程度，也是判断销售收入变化方向的依据。";
  const result = await executeQualityReportNarrative(
    provider((input) => ({
      ...(input as QualityReportAIInput).deterministicBaseline,
      outcomeDetails: [
        { code: "E0", analysis },
        { code: "E1", analysis: "" },
      ],
      courseSummary: "教学实施记录待补充。",
    })),
    sample,
    stats,
    draft,
  );
  assert.equal(result.errorCode, "AI_NARRATIVE_PARTIAL");
  assert.equal(result.output.outcomeDetails[0]?.analysis, analysis);
  assert.equal(
    result.output.outcomeDetails[1]?.analysis,
    draft.outcomeDetails[1]?.analysis,
  );
  assert.match(result.output.courseSummary, /需求弹性/);
  assert.doesNotMatch(
    JSON.stringify(result.output),
    /教学实施记录待补充|Python|编程|模块开发/u,
  );
});

test("机械化正文触发重写，持续失败时返回不含套话的基础报告", async () => {
  let attempts = 0;
  const emptySource = { ...source, students: [] };
  const emptyStatistics = calculateQualityReportStatistics(emptySource);
  const emptyBaseline = buildDeterministicNarrative(
    emptySource,
    emptyStatistics,
  );
  const result = await executeQualityReportNarrative(
    provider((raw) => {
      attempts += 1;
      return {
        ...(raw as QualityReportAIInput).deterministicBaseline,
        gradeAnalysis:
          "本次纳入1名有效学生，平均分80分。成绩分布与各考核环节权重、均值已由表格展示，此处不逐项重复。后续以同口径统计验证改进。",
      };
    }),
    emptySource,
    emptyStatistics,
    emptyBaseline,
  );
  assert.equal(attempts, 3);
  assert.equal(result.fallbackUsed, true);
  assert.doesNotMatch(
    JSON.stringify(result.output),
    /本次纳入|同口径|此处不逐项重复/u,
  );
});

test("模型收到文风修复原因后可成功重写，无需凑满旧版字数", async () => {
  const emptySource = { ...source, students: [] };
  const stats = calculateQualityReportStatistics(emptySource);
  const draft = buildDeterministicNarrative(emptySource, stats);
  const repairMessages: Array<string | undefined> = [];
  const repairingProvider: AIProvider = {
    ...provider(() => ({})),
    writeQualityReportNarrative: async (input, options) => {
      repairMessages.push(options.validationError);
      return {
        ...input.deterministicBaseline,
        gradeAnalysis: options.validationError
          ? "本次无可统计的总评成绩。"
          : "本次纳入0名有效学生。",
      };
    },
  };
  const result = await executeQualityReportNarrative(
    repairingProvider,
    emptySource,
    stats,
    draft,
  );
  assert.equal(repairMessages.length, 2);
  assert.match(repairMessages[1] ?? "", /自然总结/u);
  assert.equal(result.fallbackUsed, false);
  assert.equal(result.output.gradeAnalysis, "本次无可统计的总评成绩。");
});

test("小样本问卷不发送细分数据，也不接受模型编造的学生评价", async () => {
  const suppressed: QualityReportSourceSnapshot = {
    ...source,
    students: [],
    survey: {
      surveyId: "cm0000000000000000000002",
      title: "结课问卷",
      mode: "ANONYMOUS",
      summaryRevisionId: "cm0000000000000000000003",
      summaryRevisionNumber: 1,
      responseCount: 2,
      eligibleCount: 10,
      responseRate: 0.2,
      minSampleSize: 5,
      isSuppressed: true,
      overallMean: 5,
      outcomes: [],
      dimensions: [{ code: "CONTENT", title: "教学内容", count: 2, mean: 5 }],
      themes: [{ key: "DETAIL", label: "不应发送的主题", count: 1 }],
      themeNarrative: "不应发送的原始概括",
      ruleVersion: "test",
    },
  };
  const stats = calculateQualityReportStatistics(suppressed);
  const draft = buildDeterministicNarrative(suppressed, stats);
  let inputText = "";
  const result = await executeQualityReportNarrative(
    provider((raw) => {
      const input = raw as QualityReportAIInput;
      inputText = JSON.stringify(input);
      return {
        ...input.deterministicBaseline,
        studentEvaluation: "学生普遍认为教学方法有效，课程目标全部达成。",
      };
    }),
    suppressed,
    stats,
    draft,
  );
  assert.equal(result.fallbackUsed, false);
  assert.doesNotMatch(inputText, /不应发送/u);
  assert.deepEqual(
    (JSON.parse(inputText) as QualityReportAIInput).survey?.dimensions,
    [],
  );
  assert.equal(
    result.output.studentEvaluation,
    "问卷反馈较少，暂不作总体评价。",
  );
});

test("AI 接收展示名称，回传内部编号仅保留在关联字段中", async () => {
  const noScores: QualityReportSourceSnapshot = {
    ...source,
    students: [],
    outcomes: [
      {
        code: "OBJ-2",
        title: "能力目标",
        threshold: null,
        attainmentIndex: null,
        participantCount: 0,
        studentScores: [],
      },
    ],
  };
  const stats = calculateQualityReportStatistics(noScores);
  const draft = buildDeterministicNarrative(noScores, stats);
  let displayName: string | undefined;
  const result = await executeQualityReportNarrative(
    provider((raw) => {
      const input = raw as QualityReportAIInput;
      displayName = input.statistics.outcomes[0]?.displayName;
      return {
        ...input.deterministicBaseline,
        outcomeAnalysis: "OBJ-2暂无完整证据。",
        outcomeDetails: [
          { code: "OBJ-2", analysis: "课程目标OBJ-2暂无定量证据。" },
        ],
      };
    }),
    noScores,
    stats,
    draft,
  );
  assert.equal(displayName, "课程目标1");
  assert.equal(result.fallbackUsed, false);
  assert.equal(result.output.outcomeAnalysis, "课程目标1暂无完整证据。");
  assert.deepEqual(result.output.outcomeDetails, [
    { code: "OBJ-2", analysis: "课程目标1暂无定量证据。" },
  ]);
});

test("AI 成绩分析超出版面预算时重试后降级，不截断教师或模型正文", async () => {
  let attempts = 0;
  const result = await executeQualityReportNarrative(
    provider((raw) => {
      attempts += 1;
      return {
        ...(raw as QualityReportAIInput).deterministicBaseline,
        gradeAnalysis: "成绩证据".repeat(96),
      };
    }),
    source,
    statistics,
    baseline,
  );
  assert.equal(attempts, 3);
  assert.equal(result.fallbackUsed, true);
  assert.deepEqual(result.output, baseline);
});

test("AI 把及格分数段列为重点时只回退违规段落，保留其他分析并统一措辞", async () => {
  const sample = {
    ...source,
    students: [59, 60, 65, 69].map((score, index) => ({
      ...source.students[0],
      studentNo: String(index),
      totalScore: score,
      componentScores: { final: score },
    })),
  };
  const stats = calculateQualityReportStatistics(sample);
  const draft = buildDeterministicNarrative(sample, stats);
  let received: QualityReportAIInput | undefined;
  const result = await executeQualityReportNarrative(
    provider((raw) => {
      received = raw as QualityReportAIInput;
      return {
        ...received.deterministicBaseline,
        gradeAnalysis: draft.gradeAnalysis + "还应重点关注60至69分的学生。",
        outcomeAnalysis: "均值达标并不意味着所有学生都达标。",
      };
    }),
    sample,
    stats,
    draft,
  );
  assert.deepEqual(received?.statistics.distribution, stats.distribution);
  assert.equal(result.errorCode, "AI_NARRATIVE_PARTIAL");
  assert.equal(result.output.gradeAnalysis, draft.gradeAnalysis);
  assert.match(result.output.gradeAnalysis, /共1名学生不及格/u);
  assert.equal(
    result.output.outcomeAnalysis,
    "均值达成并不表明所有学生都达成。",
  );
});

test("完整班级的过短成绩分析回退到有分布、均分和权重的正文", async () => {
  const sample = {
    ...source,
    students: Array.from({ length: 96 }, (_, i) => ({
      ...source.students[0],
      studentNo: String(i),
      status: "SCORED" as const,
      totalScore: i < 48 ? 85 : 75,
      componentScores: Object.fromEntries(
        source.components.map((part) => [part.code, i < 48 ? 85 : 75]),
      ),
    })),
  };
  const stats = calculateQualityReportStatistics(sample);
  const draft = buildDeterministicNarrative(sample, stats);
  const result = await executeQualityReportNarrative(
    provider((raw) => ({
      ...(raw as QualityReportAIInput).deterministicBaseline,
      gradeAnalysis: draft.gradeAnalysis.split("。")[0] + "。",
    })),
    sample,
    stats,
    draft,
  );
  assert.match(draft.gradeAnalysis, /并列最多，各有48人/);
  assert.match(draft.gradeAnalysis, /占总评/);
  assert.equal(result.output.gradeAnalysis, draft.gradeAnalysis);
});

test("最终成绩分析按全班均分直接给出分差，拒绝臆断不及格学生的失分原因", async () => {
  const stats = {
    ...statistics,
    participantCount: 96,
    mean: 75.7,
    passRate: 0.8438,
    excellentRate: 0.1563,
    distribution: [{ label: "<60", count: 15, ratio: 0.1563 }],
    componentMeans: [
      { code: "coursework", name: "课程作业", weight: 0.5, mean: 78.59 },
      { code: "midterm", name: "期中考试", weight: 0.5, mean: 70.68 },
    ],
  };
  const sample = { ...source, components: stats.componentMeans };
  const draft = buildDeterministicNarrative(sample, stats);
  assert.equal(
    draft.gradeAnalysis,
    "班级总评平均分为75.70分，及格率84.38%，优秀率15.63%，共15名学生不及格，不及格率15.63%。全班“课程作业”平均分为78.59分，“期中考试”平均分为70.68分，后者低7.91分。",
  );
  const endings = [
    "不及格学生的问题可能集中在期中考试所反映的循环、函数与组合数据结构综合运用方面，需结合其平时作业与实验完成情况进一步了解困难所在。",
    "需结合其平时作业与实验完成情况，进一步了解困难所在。",
    "不及格学生的问题集中在循环、函数与组合数据结构综合运用方面。",
  ];
  const feedback: string[] = [];
  const result = await executeQualityReportNarrative(
    {
      ...provider(() => ({})),
      writeQualityReportNarrative: async (input, options) => {
        if (options.validationError) feedback.push(options.validationError);
        return {
          ...input.deterministicBaseline,
          gradeAnalysis: draft.gradeAnalysis + endings.shift(),
          courseSummary:
            "本课程通过课程作业和期中考试考查学生的学习成果。全班课程作业的平均分高于期中考试，两个考核环节的平均成绩相差7.91分。",
        };
      },
    },
    sample,
    stats,
    draft,
  );
  assert.equal(endings.length, 0);
  assert.equal(feedback.length, 2);
  assert.match(feedback[0], /最终报告.*删除推测/u);
  assert.equal(result.errorCode, "AI_NARRATIVE_PARTIAL");
  assert.equal(result.output.gradeAnalysis, draft.gradeAnalysis);
  assert.match(result.output.courseSummary, /两个考核环节/u);
});

test("分析与总结省略后续核实任务，持续改进中保留具体教学行动", async () => {
  const result = await executeQualityReportNarrative(
    provider((raw) => ({
      ...(raw as QualityReportAIInput).deterministicBaseline,
      outcomeAnalysis: "课程目标的达成情况仍需结合课堂表现进一步分析。",
      courseSummary:
        "教学活动围绕课程目标开展，课程考核采用期末考试。班级总评成绩与课程教学内容的具体对应关系，还需结合答卷进一步核实。",
      improvementMeasures:
        "下一轮在课堂中演示分支判断的执行过程，指导学生对照不同输入记录运行结果。实验课上让学生独立设计边界样例，在作业讲评时比较两种解法并订正。",
    })),
    source,
    statistics,
    baseline,
  );
  assert.equal(result.output.outcomeAnalysis, baseline.outcomeAnalysis);
  assert.equal(result.output.courseSummary, baseline.courseSummary);
  assert.match(result.output.improvementMeasures, /独立设计边界样例/u);
  assert.doesNotMatch(
    JSON.stringify(result.output),
    /进一步核实|进一步分析|待补充/u,
  );
});

test("历史对比清理跳号，逐项比较并区分达成和巩固重点", () => {
  const text = comparisonText(
    {
      ...source,
      outcomes: [0.7482, 0.8237].map((attainmentIndex, index) => ({
        code: String(index + 1),
        title: index ? "素养" : "能力",
        threshold: 0.7,
        attainmentIndex,
        participantCount: 96,
      })),
      history: {
        term: "上学期",
        problem: "2．课程考核覆盖目标。\n7. 模块拆分能力仍需加强。",
        plan: "1.加强模块训练。\n4.增加互评。",
        action: "",
        values: [
          { code: "1", average: 0.76 },
          { code: "2", average: 0.79 },
        ],
      },
    },
    "",
  );
  assert.match(text, /模块拆分能力仍需加强。\n加强模块训练。增加互评。/u);
  assert.match(text, /下降0.0118。课程目标2.*提高0.0337/u);
  assert.match(text, /均达到期望值.*巩固重点/u);
  assert.doesNotMatch(text, /借阅|7\. |4\.增加|未达到课程要求/u);
});

test("历史报告中的旧分段建议不进入新稿，计划和本轮观察分开", () => {
  const history = {
    term: "2025",
    problem:
      "低分段需重点关注。需结合平时作业进一步了解困难所在。边界分析不足。",
    plan: "增加异常输入练习。",
    action: "增加异常输入练习。",
    result: "能完成基础练习并不意味着课程目标已达标。",
    values: [],
  };
  const text = comparisonText(
    { ...source, history },
    baseline.improvementMeasures,
  );
  assert.match(
    text,
    /边界分析不足。\n增加异常输入练习。\n（2）本轮改进措施与成效\n能完成基础练习并不表明课程目标已达成。/u,
  );
  assert.equal(text.match(/增加异常输入练习/gu)?.length, 1);
  assert.doesNotMatch(text, /分段|意味着|达标|进一步了解/u);
});

test("对比初稿分别传入计划、实施和观察，隐去身份并交由程序插入数值", async () => {
  const history = {
    term: "2025",
    problem: "不会发送给 AI 20260001 模块拆分困难",
    plan: "分组联调",
    action: "先试行两次代码评审",
    result: "接口描述更完整",
    values: [],
  };
  const sample = { ...source, history };
  let received: QualityReportAIInput | undefined;
  const result = await executeQualityReportNarrative(
    provider((input) => {
      received = input as QualityReportAIInput;
      return {
        gradeAnalysis: baseline.gradeAnalysis,
        outcomeAnalysis: "当前没有目标达成数据，因此不作达成结论。",
        outcomeDetails: [],
        studentEvaluation: "学生评价",
        courseSummary:
          "本课程采用期末考试考核学生的学习成果，考试成绩占总评成绩的全部权重。班级总评平均分为80.00分，参评学生均已及格，本次没有不及格学生。",
        improvementMeasures:
          "【上一轮问题与计划】\n上一轮学生在模块拆分上存在困难，原计划安排分组联调。\n【本轮落实与成效】\n本轮先试行代码评审，观察到接口描述更完整。\n【本轮问题】\n目前还缺少能够判断学生独立开展模块联调的材料。\n【改进方向】\n下一轮在实验课中加入多模块联调任务，用统一评分表检查接口和测试覆盖。",
      };
    }),
    sample,
    statistics,
    baseline,
  );
  assert.equal(result.fallbackUsed, false);
  assert.equal(received?.comparison?.previousPlan, history.plan);
  assert.equal(received?.comparison?.implementation, history.action);
  assert.equal(received?.comparison?.observations, history.result);
  assert.doesNotMatch(JSON.stringify(received), /不会发送给 AI|20260001/u);
  const text = comparisonText(sample, result.output.improvementMeasures);
  assert.match(
    text,
    /上一轮教学问题与改进计划\n上一轮学生.*分组联调。\n（2）本轮改进措施与成效\n本轮先试行代码评审[\s\S]*本轮教学存在的问题[\s\S]*多模块联调任务/u,
  );
  assert.doesNotMatch(text, /【|】/u);
});

test("其他章节校验失败仍保留独立通过校验的改进分析，排除数据复核套话", async () => {
  const sample = {
    ...source,
    history: {
      term: "上一轮",
      problem: "模块拆分困难",
      action: "",
      values: [],
    },
  };
  const run = (next: string) =>
    executeQualityReportNarrative(
      provider(() => ({
        improvementMeasures:
          "【上一轮问题与计划】上一轮指出学生在模块拆分中难以确定职责边界。\n【本轮落实与成效】本轮缺少可以说明模块化训练实施情况的记录。\n【本轮问题】现有课堂资料仍不足以判断学生独立调试的表现。\n【改进方向】" +
          next,
      })),
      sample,
      statistics,
      baseline,
    );
  const valid = await run(
    "在实验课中将数据读取与清洗拆成两个函数，学生互换样例验证接口并修订。",
  );
  assert.equal(valid.fallbackUsed, true);
  assert.match(valid.output.improvementMeasures, /互换样例/u);
  const bad = await run(
    "下轮先用同类任务诊断，期末按相同评分标准复核平均达成度和达标人数。",
  );
  assert.equal(bad.output.improvementMeasures, baseline.improvementMeasures);
});

test("教学问题由 AI 选择原句，过滤身份信息并拒绝越界下标", async () => {
  const context =
    "上年度已调整考试难度。\n李明同学（20260001）换个情境就无从下手。\n课堂示范后仍需提示。下轮增加案例练习。";
  const mock = {
    ...provider(() => null),
    selectTeachingIssues: async (lines: string[]) => {
      assert.doesNotMatch(lines.join(""), /李明|20260001/u);
      return JSON.stringify({
        indices: [2, 1, 2],
        planIndices: [3],
        confidence: 0.9,
      });
    },
  };
  assert.deepEqual(
    (await selectTeachingIssues(mock, context))?.planIndices,
    [3],
  );
  assert.deepEqual(
    (await selectTeachingIssues(mock, context))?.indices,
    [1, 2],
  );
  assert.equal(
    await selectTeachingIssues(
      {
        ...mock,
        selectTeachingIssues: async () => ({
          indices: [0],
          planIndices: [],
          confidence: 0.2,
        }),
      },
      context,
    ),
    null,
  );
  await assert.rejects(
    selectTeachingIssues(
      {
        ...mock,
        selectTeachingIssues: async () => ({
          indices: [4],
          planIndices: [],
          confidence: 1,
        }),
      },
      context,
    ),
  );
});
