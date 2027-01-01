import assert from "node:assert/strict";
import test from "node:test";

import { GradeValueStatus, QualityReportSourceType } from "@prisma/client";

import {
  buildDeterministicNarrative,
  calculateQualityReportStatistics,
} from "@/services/quality-reports/calculation";
import type { QualityReportSourceSnapshot } from "@/services/quality-reports/schemas";
import { manualSurveySnapshot } from "@/services/quality-reports/manual-survey";
import {
  buildGradeComposition,
  buildGradeDistributionSummary,
} from "@/services/quality-reports/presentation";
import { REPORT_PROCESS_LANGUAGE } from "@/services/quality-reports/prompt";

const source: QualityReportSourceSnapshot = {
  course: {
    id: "cm0000000000000000000000",
    name: "Python",
    courseNo: "PY",
    term: "2025-1",
    teacherName: "教师",
    courseNature: "专业(必)",
    credits: 4,
    majorClass: "一班",
    college: "学院",
    major: "专业",
    teachingMethodDetails: "",
    scoringCriteria: "",
  },
  classroom: { id: "cm0000000000000000000001", name: "一班" },
  sourceType: QualityReportSourceType.UPLOAD,
  components: [{ code: "final", name: "期末考试", weight: 1 }],
  students: [
    {
      studentId: null,
      studentNo: "001",
      displayName: "甲",
      status: GradeValueStatus.SCORED,
      componentScores: { final: 95 },
      totalScore: 95,
    },
    {
      studentId: null,
      studentNo: "002",
      displayName: "乙",
      status: GradeValueStatus.SCORED,
      componentScores: { final: 55 },
      totalScore: 55,
    },
    {
      studentId: null,
      studentNo: "003",
      displayName: "丙",
      status: GradeValueStatus.EXEMPT,
      componentScores: { final: null },
      totalScore: null,
    },
  ],
  outcomes: [],
  attendance: { sessionCount: 0, presentRate: null },
  survey: null,
  sourceReference: {},
};

test("大纲目标仅有手填自评时，报告保留自评并将客观达成度留空", () => {
  const outcomes = [
    {
      code: "CO1",
      title: "理解概念",
      threshold: null,
      attainmentIndex: null,
      participantCount: 0,
      studentScores: [],
    },
  ];
  const survey = manualSurveySnapshot(
    {
      outcomes: [{ code: "CO1", attainment: 0.85 }],
    },
    outcomes,
  );
  const report = calculateQualityReportStatistics({
    ...source,
    outcomes,
    survey,
  });
  assert.equal(report.outcomes[0]?.surveyMean, null);
  assert.equal(report.outcomes[0]?.surveyNormalized, 0.85);
  assert.equal(report.outcomes[0]?.surveyResponseCount, null);
  assert.equal(report.outcomes[0]?.attainmentIndex, null);
});

test("目标成绩统一按百分制换算，极低分不误计为达标", () => {
  const result = calculateQualityReportStatistics({
    ...source,
    outcomes: [
      {
        code: "O1",
        title: "目标一",
        threshold: 0.6,
        attainmentIndex: 0.01,
        participantCount: 4,
        studentScores: [0, 0.5, 1, 1.5],
      },
    ],
  });
  assert.equal(result.outcomes[0]?.aboveThresholdCount, 0);
  assert.equal(result.outcomes[0]?.aboveHighCount, 0);
  assert.equal(result.outcomes[0]?.maximum, 0.015);
  assert.equal(result.outcomes[0]?.median, 0.0075);
});

test("报告复算复用正式逐人免修规则，达成度与正式75分均值一致", () => {
  const result = calculateQualityReportStatistics({
    ...source,
    sourceType: "PLATFORM",
    components: [
      { code: "a", name: "项目A", weight: 0.5 },
      { code: "b", name: "项目B", weight: 0.5 },
    ],
    students: [
      {
        ...source.students[0]!,
        componentScores: { a: 100, b: 40 },
        totalScore: 70,
      },
      {
        ...source.students[1]!,
        componentScores: { a: null, b: 80 },
        componentStatuses: { a: "EXEMPT", b: "COMPLETE" },
        totalScore: 80,
      },
    ],
    outcomes: [
      {
        code: "O1",
        title: "目标一",
        threshold: 0.6,
        attainmentIndex: 0.75,
        participantCount: 2,
        studentScores: [70, 80],
        componentAllocations: [
          { componentCode: "a", allocationRate: 1 },
          { componentCode: "b", allocationRate: 1 },
        ],
      },
    ],
  });
  assert.equal(result.outcomes[0]?.computedAttainmentIndex, 0.75);
  assert.equal(result.outcomes[0]?.weightedAverage, 75);
  assert.equal(result.outcomes[0]?.weightedMaximum, 100);
});

test("平台报告缺少正式达成度时保留成绩统计，目标计算结果留空", () => {
  const result = calculateQualityReportStatistics({
    ...source,
    sourceType: "PLATFORM",
    components: [{ code: "a", name: "项目A", weight: 1 }],
    students: [
      { ...source.students[0]!, componentScores: { a: 80 }, totalScore: 80 },
    ],
    outcomes: [
      {
        code: "O1",
        title: "目标一",
        threshold: 0.6,
        attainmentIndex: null,
        participantCount: 0,
        componentAllocations: [{ componentCode: "a", allocationRate: 1 }],
      },
    ],
  });
  assert.equal(result.mean, 80);
  assert.equal(result.outcomes[0]?.computedAttainmentIndex, null);
  assert.equal(result.outcomes[0]?.weightedAverage, null);
  assert.equal(result.outcomes[0]?.weightedMaximum, null);
});

test("成绩构成保留正式大纲考核名称和实际权重，不替换为固定平台文案", () => {
  assert.equal(
    buildGradeComposition([
      { name: "平时表现", weight: 0.1 },
      { name: "课程作业", weight: 0.05 },
      { name: "期中考试", weight: 0.05 },
      { name: "课程实验", weight: 0.2 },
      { name: "期末考试", weight: 0.6 },
    ]),
    "平时表现 10% + 课程作业 5% + 期中考试 5% + 课程实验 20% + 期末考试 60%",
  );
  assert.equal(
    buildGradeComposition([
      { name: "项目展示", weight: 0.375 },
      { name: "期末考试", weight: 0.625 },
    ]),
    "项目展示 37.5% + 期末考试 62.5%",
  );
});

test("降级报告不含统计处理套话，单项考核不强行比较强弱", () => {
  const narrative = buildDeterministicNarrative(
    source,
    calculateQualityReportStatistics(source),
  );
  assert.equal(narrative.gradeComposition, "期末考试 100%");
  assert.doesNotMatch(JSON.stringify(narrative), REPORT_PROCESS_LANGUAGE);
  assert.doesNotMatch(narrative.gradeAnalysis, /最高|最低|相对薄弱/u);
  assert.doesNotMatch(narrative.gradeAnalysis, /各有1人|分段|90-100/u);
  assert.match(narrative.gradeAnalysis, /共1名学生不及格/u);
  assert.doesNotMatch(narrative.gradeAnalysis, /同类题复测/u);
  assert.equal(narrative.studentEvaluation, "本次未纳入问卷数据。");
});

test("报告均分和分段统一按最终整数总评统计", () => {
  const sample = {
    ...source,
    students: [89.5, 79.49, 59.5, 59.49].map((totalScore, index) => ({
      ...source.students[0]!, studentNo: String(index), totalScore,
    })),
  };
  const result = calculateQualityReportStatistics(sample);
  assert.deepEqual(result.distribution.map((item) => item.count), [1, 0, 1, 1, 1]);
  assert.equal(result.mean, 72);
  assert.equal(result.passRate, 0.75);
  assert.equal(sample.students[0]?.totalScore, 89.5);
});

test("特殊状态与缺失成绩不进入成绩分布分母", () => {
  const result = calculateQualityReportStatistics(source);
  assert.equal(result.participantCount, 2);
  assert.equal(result.excludedCount, 1);
  assert.equal(result.mean, 75);
  assert.equal(result.passRate, 0.5);
  assert.deepEqual(
    result.distribution.map((item) => item.count),
    [1, 0, 0, 0, 1],
  );
});

test("两个入口均保留分布统计，只关注不及格学生，60分及以上不算入", () => {
  for (const standalone of [true, false]) {
    for (const scores of [
      [59.49, 60, 65, 69],
      [60, 65, 69],
    ]) {
      const sample = {
        ...source,
        sourceReference: { standalone },
        sourceType: standalone
          ? QualityReportSourceType.UPLOAD
          : QualityReportSourceType.PLATFORM,
        students: scores.map((score, index) => ({
          ...source.students[0],
          studentNo: String(index),
          totalScore: score,
          componentScores: { final: score },
        })),
      };
      const stats = calculateQualityReportStatistics(sample);
      const { gradeAnalysis, courseSummary } = buildDeterministicNarrative(
        sample,
        stats,
      );
      assert.equal(
        stats.distribution.find((item) => item.label === "60-69")?.count,
        3,
      );
      for (const text of [gradeAnalysis, courseSummary]) {
        assert.doesNotMatch(text, /分数段|分段|60[-至]69/u);
        if (scores.includes(59.49)) assert.match(text, /共1名学生不及格/u);
        else {
          assert.match(text, /无不及格学生/u);
          assert.doesNotMatch(text, /重点关注/u);
        }
      }
    }
  }
});

test("成绩分布说明使用程序统计值且不作模糊等级判断", () => {
  const stats = calculateQualityReportStatistics(source);
  const summary = buildGradeDistributionSummary({
    ...stats,
    mean: 75.7,
    passRate: 0.8438,
    excellentRate: 0.1563,
    distribution: [
      { label: "90-100", count: 10, ratio: 0.1563 },
      { label: "80-89", count: 12, ratio: 0.1875 },
      { label: "70-79", count: 20, ratio: 0.3125 },
      { label: "60-69", count: 12, ratio: 0.1875 },
      { label: "<60", count: 10, ratio: 0.1563 },
    ],
  });
  assert.equal(
    summary,
    "班级总评平均分为75.70分，及格率84.38%，优秀率15.63%，共10名学生不及格，不及格率15.63%。",
  );
  assert.doesNotMatch(summary, /中等偏上/u);
});

test("无问卷的目标分析按图号和两档个体占比陈述", () => {
  const input: QualityReportSourceSnapshot = {
    ...source,
    outcomes: [
      {
        code: "1.1",
        title: "知识目标",
        description: "掌握 Python 基础语法。",
        threshold: 0.68,
        attainmentIndex: 0.7,
        participantCount: 2,
        studentScores: [80, 60],
      },
    ],
  };
  const narrative = buildDeterministicNarrative(
    input,
    calculateQualityReportStatistics(input),
  );
  assert.match(
    narrative.outcomeAnalysis,
    /课程目标达成情况图.*课程目标1.*0\.70/u,
  );
  assert.match(
    narrative.outcomeDetails[0]?.analysis ?? "",
    /达到0\.80的占50\.00%/u,
  );
  assert.match(
    narrative.outcomeDetails[0]?.analysis ?? "",
    /期望值0\.68的占50\.00%/u,
  );
  assert.doesNotMatch(narrative.outcomeAnalysis, /学生自评|问卷调查值/u);
});

test("学生评价用自然语言概括问卷且不照抄主题次数或客观达成结论", () => {
  const withSurvey: QualityReportSourceSnapshot = {
    ...source,
    survey: {
      surveyId: "cm0000000000000000000002",
      title: "结课问卷",
      mode: "ANONYMOUS",
      summaryRevisionId: "cm0000000000000000000003",
      summaryRevisionNumber: 1,
      responseCount: 8,
      eligibleCount: 10,
      responseRate: 0.8,
      minSampleSize: 5,
      isSuppressed: false,
      overallMean: 4.25,
      outcomes: [{ code: "OBJ-1", title: "目标一", count: 8, mean: 4.1 }],
      dimensions: [],
      themes: [{ key: "PRACTICE", label: "实践与练习", count: 3 }],
      themeNarrative: "开放题主要涉及实践与练习。",
      ruleVersion: "course-survey-summary-v1",
    },
  };
  const narrative = buildDeterministicNarrative(
    withSurvey,
    calculateQualityReportStatistics(withSurvey),
  );
  assert.match(narrative.studentEvaluation, /学生反馈涉及实践与练习/u);
  assert.match(narrative.studentEvaluation, /评价良好/u);
  assert.doesNotMatch(
    narrative.studentEvaluation,
    /8\/10|4\.10|响应率|客观达成|普遍认为|增加实践/u,
  );
});

test("已识别课程目标但缺少达成度时不会误报为全部达标", () => {
  const withUncalculatedOutcome: QualityReportSourceSnapshot = {
    ...source,
    outcomes: [
      {
        code: "OBJ-1",
        title: "知识目标",
        description: "掌握 Python 基础语法。",
        threshold: null,
        attainmentIndex: null,
        participantCount: 0,
        componentAllocations: [],
        studentScores: [],
      },
    ],
  };
  const narrative = buildDeterministicNarrative(
    withUncalculatedOutcome,
    calculateQualityReportStatistics(withUncalculatedOutcome),
  );
  assert.match(narrative.outcomeAnalysis, /未对课程目标达成情况作出评价/u);
  assert.doesNotMatch(narrative.outcomeAnalysis, /均达到/u);
});

test("按模板 A/B 口径计算目标统计并关联归一化学生自评", () => {
  const withOutcomeEvidence: QualityReportSourceSnapshot = {
    ...source,
    components: [
      { code: "regular", name: "平时表现", weight: 0.4 },
      { code: "final", name: "期末考试", weight: 0.6 },
    ],
    students: [
      {
        studentId: null,
        studentNo: "001",
        displayName: "甲",
        status: GradeValueStatus.SCORED,
        componentScores: { regular: 80, final: 70 },
        totalScore: 74,
      },
      {
        studentId: null,
        studentNo: "002",
        displayName: "乙",
        status: GradeValueStatus.SCORED,
        componentScores: { regular: 70, final: 60 },
        totalScore: 64,
      },
    ],
    outcomes: [
      {
        code: "1.1",
        title: "知识目标",
        description: "掌握基础知识。",
        threshold: 0.7,
        attainmentIndex: 0.71,
        participantCount: 2,
        componentAllocations: [
          { componentCode: "regular", allocationRate: 0.5 },
          { componentCode: "final", allocationRate: 0.25 },
        ],
        studentScores: [80, 60],
      },
    ],
    survey: {
      surveyId: "cm0000000000000000000002",
      title: "结课问卷",
      mode: "ANONYMOUS",
      summaryRevisionId: "cm0000000000000000000003",
      summaryRevisionNumber: 1,
      responseCount: 2,
      eligibleCount: 2,
      responseRate: 1,
      minSampleSize: 2,
      isSuppressed: false,
      overallMean: 4.5,
      outcomes: [{ code: " 1.1 ", title: "知识目标", count: 2, mean: 4.5 }],
      dimensions: [],
      themes: [],
      themeNarrative: "",
      ruleVersion: "course-survey-summary-v1",
    },
  };
  const result = calculateQualityReportStatistics(withOutcomeEvidence);
  const outcome = result.outcomes[0];
  assert.equal(outcome?.weightedAverage, 24.75);
  assert.equal(outcome?.weightedMaximum, 35);
  assert.equal(outcome?.computedAttainmentIndex, 0.7071);
  assert.equal(outcome?.aboveThresholdCount, 1);
  assert.equal(outcome?.aboveThresholdRate, 0.5);
  assert.equal(outcome?.aboveHighCount, 1);
  assert.equal(outcome?.median, 0.7);
  assert.equal(outcome?.minimum, 0.6);
  assert.equal(outcome?.maximum, 0.8);
  assert.equal(outcome?.surveyNormalized, 0.9);
});

test("课程总结缺少实施依据时省略核对提示，不宣称一致或有效", () => {
  const narrative = buildDeterministicNarrative(
    source,
    calculateQualityReportStatistics(source),
  );
  assert.doesNotMatch(
    narrative.courseSummary,
    /考核与评分标准：|教学内容与授课方式：|需进一步核实|与正式大纲一致|尚无可对应/u,
  );
  assert.ok(narrative.courseSummary.length <= 700);
});

test("外语课和艺术课使用本课目标与教学记录，不套用编程课文案", () => {
  for (const [name, concept, task, method] of [
    [
      "大学英语",
      "掌握英语语法",
      "辨析词典中近义词的语境差异",
      "通过原文对读比较不同译法",
    ],
    [
      "色彩基础",
      "理解冷暖对比",
      "分析画面的空间层次",
      "以写生作品互评讨论冷暖变化",
    ],
  ] as const) {
    const sample = {
      ...source,
      course: { ...source.course, name, teachingMethodDetails: method },
      outcomes: [
        {
          code: "A",
          title: "课程目标一",
          description: concept + "，" + task,
          threshold: 0.68,
          attainmentIndex: 0.75,
          participantCount: 2,
          studentScores: [60, 90],
        },
      ],
    };
    const draft = buildDeterministicNarrative(
      sample,
      calculateQualityReportStatistics(sample),
    );
    const section = draft.outcomeDetails[0]?.analysis ?? "";
    assert.ok(section.includes(concept) && section.includes(task));
    assert.ok(draft.courseSummary.includes(method));
    assert.ok(draft.improvementMeasures.includes(task));
    assert.doesNotMatch(
      JSON.stringify(draft),
      /程序设计|Python|模块开发|按键查找|数据结构/u,
    );
    assert.doesNotMatch(section, /建议|练习|布置/u);
  }
});

test("课程总结按正式大纲核对考核项目和权重", () => {
  const withSyllabus: QualityReportSourceSnapshot = {
    ...source,
    syllabus: {
      publishedStructureId: "cm0000000000000000000004",
      versionNumber: 1,
      courseName: "Python",
      courseCategory: null,
      courseNature: null,
      credits: null,
      teachingCollege: null,
      applicableMajors: null,
      objectiveCount: 0,
      assessmentCount: 1,
      assessments: [{ code: "final", name: "期末考试", weight: 1 }],
      teachingContent: ["基本语法", "程序设计"],
    },
  };
  const matching = buildDeterministicNarrative(
    withSyllabus,
    calculateQualityReportStatistics(withSyllabus),
  );
  assert.match(matching.courseSummary, /考核项目及权重与正式大纲一致/);
  assert.match(matching.courseSummary, /基本语法、程序设计/);
  const different = {
    ...withSyllabus,
    components: [{ code: "final", name: "期末考试", weight: 0.6 }],
  };
  assert.match(
    buildDeterministicNarrative(
      different,
      calculateQualityReportStatistics(different),
    ).courseSummary,
    /与正式大纲存在差异/,
  );
});

test("目标分析区分达标、相对薄弱和不同能力，低分比例不含恰好60分", () => {
  const input: QualityReportSourceSnapshot = {
    ...source,
    outcomes: [
      {
        code: "OBJ-1",
        title: "知识",
        description: "掌握 Python 语法、列表和字典。",
        attainmentIndex: 0.75,
      },
      {
        code: "OBJ-2",
        title: "能力",
        description: "算法设计与模块开发。",
        attainmentIndex: 0.75,
      },
      {
        code: "OBJ-3",
        title: "素养",
        description: "计算思维和资料检索。",
        attainmentIndex: 0.82,
      },
    ].map((item, index) => ({
      ...item,
      threshold: 0.68,
      participantCount: 4,
      studentScores: index === 2 ? [80, 80, 84, 84] : [59, 60, 85, 96],
    })),
  };
  const result = buildDeterministicNarrative(
    input,
    calculateQualityReportStatistics(input),
  );
  assert.match(
    result.outcomeAnalysis,
    /课程目标1、课程目标2虽已达成.*相对较低/u,
  );
  assert.match(result.outcomeAnalysis, /Python.*算法.*计算思维/u);
  assert.match(
    result.outcomeDetails[0].analysis,
    /低于0\.60的占25\.00%.*列表和字典/u,
  );
  assert.match(
    result.outcomeDetails[1].analysis,
    /算法设计与模块开发.*实际需求/u,
  );
  assert.match(result.outcomeDetails[2].analysis, /计算思维.*资料检索/u);
  assert.doesNotMatch(
    JSON.stringify(result.outcomeDetails),
    /可让学生|分步任务|建议安排/u,
  );
  assert.doesNotMatch(result.outcomeDetails[2].analysis, /显著进步|低于0\.60/u);
});

test("只有问卷自评时按学习任务归纳感受和建议，避免把自评写成达标结论", () => {
  const outcomes = ["掌握基本语法", "独立设计模块"].map((title, i) => ({
    title,
    code: "OBJ-" + (i + 1),
    threshold: null,
    attainmentIndex: null,
    participantCount: 0,
    studentScores: [],
  }));
  const survey = manualSurveySnapshot(
    {
      outcomes: outcomes.map(({ code }, i) => ({
        code,
        attainment: i === 0 ? 0.9 : 0.72,
      })),
    },
    outcomes,
  );
  const input = { ...source, outcomes, survey };
  const text = buildDeterministicNarrative(
    input,
    calculateQualityReportStatistics(input),
  ).studentEvaluation;
  assert.match(text, /掌握基本语法.*独立设计模块.*\n总体上/u);
  assert.doesNotMatch(text, /0\.9|0\.72|课程目标已达成|学生普遍认为/u);
});
