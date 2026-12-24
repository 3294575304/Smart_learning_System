import assert from "node:assert/strict";
import test from "node:test";

import { GradeValueStatus, QualityReportSourceType } from "@prisma/client";

import {
  buildDeterministicNarrative,
  calculateQualityReportStatistics,
} from "@/services/quality-reports/calculation";
import { auditQualityReportDraft } from "@/services/quality-reports/quality-audit";
import type { QualityReportSourceSnapshot } from "@/services/quality-reports/schemas";

function source(): QualityReportSourceSnapshot {
  return {
    course: {
      id: "cm0000000000000000000000",
      name: "Python 程序设计",
      courseNo: "PY",
      term: "2026-2",
      teacherName: "教师",
      courseNature: "选修",
      credits: 0,
      majorClass: "计算机 2025 级 1 班",
      college: "",
      major: "",
      teachingMethodDetails: "",
      scoringCriteria: "",
    },
    classroom: { id: null, name: "计算机 2025 级 1 班" },
    sourceType: QualityReportSourceType.UPLOAD,
    components: [{ code: "final", name: "期末考试", weight: 1 }],
    students: [
      {
        studentId: null,
        studentNo: "001",
        displayName: "学生",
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
}

test("总评构成使用冻结的大纲，目标占比不作为总评权重；来源不一致必须提示错误", () => {
  const input = source();
  input.syllabus = {
    publishedStructureId: "cm0000000000000000000002",
    versionNumber: 2,
    courseName: input.course.name,
    courseCategory: null,
    courseNature: null,
    credits: 4,
    teachingCollege: null,
    applicableMajors: null,
    objectiveCount: 0,
    assessmentCount: 2,
    assessments: [
      { code: "usual", name: "平时表现", weight: 0.4 },
      { code: "final", name: "期末考试", weight: 0.6 },
    ],
  };
  const stats = calculateQualityReportStatistics(input);
  const narrative = buildDeterministicNarrative(input, stats);
  assert.equal(narrative.gradeComposition, "平时表现 40% + 期末考试 60%");
  assert.ok(
    auditQualityReportDraft(input, stats, narrative).issues.some(
      (item) => item.code === "ASSESSMENT_SYLLABUS_MISMATCH",
    ),
  );
  input.components = input.syllabus.assessments ?? [];
  assert.equal(
    auditQualityReportDraft(
      input,
      calculateQualityReportStatistics(input),
      narrative,
    ).issues.some((item) => item.code === "ASSESSMENT_SYLLABUS_MISMATCH"),
    false,
  );
  input.syllabus.assessments = [];
  assert.ok(
    auditQualityReportDraft(input, stats, narrative).issues.some(
      (item) => item.code === "ASSESSMENT_SYLLABUS_MISMATCH",
    ),
  );
});

test("自动审查区分大纲、基础信息、目标达成和问卷缺口", () => {
  const input = source();
  const stats = calculateQualityReportStatistics(input);
  const baseline = buildDeterministicNarrative(input, stats);
  const audit = auditQualityReportDraft(input, stats, baseline, {
    fallbackUsed: true,
    errorCode: "AI_NARRATIVE_INVALID",
  });
  assert.equal(audit.status, "INCOMPLETE");
  const codes = new Set(audit.issues.map((item) => item.code));
  for (const code of [
    "SYLLABUS_NOT_PUBLISHED",
    "COURSE_CREDITS_MISSING",
    "COURSE_COLLEGE_MISSING",
    "COURSE_MAJOR_MISSING",
    "COURSE_OBJECTIVES_MISSING",
    "SURVEY_MISSING",
    "AI_NARRATIVE_FALLBACK",
  ])
    assert.ok(codes.has(code), code);
});

test("独立报告使用教师确认的大纲信息，不误报未发布正式大纲", () => {
  const input = source();
  input.sourceReference = {
    standalone: true,
    syllabusSource: { mode: "MANUAL" },
  };
  input.syllabus = {
    publishedStructureId: null,
    versionNumber: 1,
    courseName: input.course.name,
    courseCategory: null,
    courseNature: null,
    credits: null,
    teachingCollege: null,
    applicableMajors: null,
    objectiveCount: 1,
    assessmentCount: 1,
    assessments: input.components,
    teachingContent: ["Python 基础"],
  };
  const stats = calculateQualityReportStatistics(input);
  const narrative = buildDeterministicNarrative(input, stats);
  const codes = new Set(
    auditQualityReportDraft(input, stats, narrative).issues.map(
      (item) => item.code,
    ),
  );
  assert.equal(codes.has("SYLLABUS_NOT_PUBLISHED"), false);
  assert.equal(codes.has("SYLLABUS_OBJECTIVES_MISSING"), false);
  assert.equal(narrative.courseSummary.includes("正式大纲"), false);
});

test("独立报告未上传问卷时明确标注未纳入，而非提示补做问卷", () => {
  const input = source();
  input.sourceReference = { standalone: true };
  const stats = calculateQualityReportStatistics(input);
  const audit = auditQualityReportDraft(
    input,
    stats,
    buildDeterministicNarrative(input, stats),
  );
  const survey = audit.issues.find((item) => item.code === "SURVEY_MISSING");
  assert.equal(survey?.title, "本次未纳入问卷数据");
  assert.match(survey?.action ?? "", /独立报告页/u);
});

test("有正式目标但未计算达成度时给出补算提示而非目标缺失", () => {
  const input: QualityReportSourceSnapshot = {
    ...source(),
    course: {
      ...source().course,
      credits: 4,
      college: "计算机学院",
      major: "计算机相关专业",
    },
    syllabus: {
      publishedStructureId: "cm0000000000000000000002",
      versionNumber: 1,
      courseName: "Python 程序设计",
      courseCategory: "专业选修课",
      courseNature: "选修",
      credits: 4,
      teachingCollege: "计算机学院",
      applicableMajors: "计算机相关专业",
      objectiveCount: 1,
      assessmentCount: 1,
    },
    outcomes: [
      {
        code: "OBJ-1",
        title: "知识目标",
        description: "掌握 Python 基础语法。",
        threshold: 0.68,
        attainmentIndex: null,
        participantCount: 0,
        componentAllocations: [{ componentCode: "final", allocationRate: 1 }],
        studentScores: [],
      },
    ],
  };
  const stats = calculateQualityReportStatistics(input);
  const audit = auditQualityReportDraft(
    input,
    stats,
    buildDeterministicNarrative(input, stats),
  );
  const codes = new Set(audit.issues.map((item) => item.code));
  assert.ok(codes.has("OUTCOME_ATTAINMENT_MISSING"));
  assert.equal(codes.has("COURSE_OBJECTIVES_MISSING"), false);
});

test("自动审查阻止 A/B 公式不一致并提示问卷目标映射缺口", () => {
  const input: QualityReportSourceSnapshot = {
    ...source(),
    course: {
      ...source().course,
      credits: 4,
      college: "计算机学院",
      major: "计算机相关专业",
    },
    syllabus: {
      publishedStructureId: "cm0000000000000000000002",
      versionNumber: 1,
      courseName: "Python 程序设计",
      courseCategory: "专业选修课",
      courseNature: "选修",
      credits: 4,
      teachingCollege: "计算机学院",
      applicableMajors: "计算机相关专业",
      objectiveCount: 1,
      assessmentCount: 1,
    },
    outcomes: [
      {
        code: "1.1",
        title: "知识目标",
        description: "掌握 Python 基础语法。",
        threshold: 0.68,
        attainmentIndex: 0.9,
        participantCount: 1,
        componentAllocations: [{ componentCode: "final", allocationRate: 1 }],
        studentScores: [0.8],
      },
    ],
    survey: {
      surveyId: "cm0000000000000000000003",
      title: "结课问卷",
      mode: "ANONYMOUS",
      summaryRevisionId: "cm0000000000000000000004",
      summaryRevisionNumber: 1,
      responseCount: 5,
      eligibleCount: 5,
      responseRate: 1,
      minSampleSize: 5,
      isSuppressed: false,
      overallMean: 4.2,
      outcomes: [{ code: "2.1", title: "能力目标", count: 5, mean: 4.2 }],
      dimensions: [],
      themes: [],
      themeNarrative: "",
      ruleVersion: "course-survey-summary-v1",
    },
  };
  const stats = calculateQualityReportStatistics(input);
  const audit = auditQualityReportDraft(
    input,
    stats,
    buildDeterministicNarrative(input, stats),
  );
  const codes = new Set(audit.issues.map((item) => item.code));
  assert.ok(!codes.has("ATTENDANCE_MISSING"));
  assert.ok(codes.has("OUTCOME_ATTAINMENT_FORMULA_MISMATCH"));
  assert.ok(codes.has("SURVEY_OUTCOME_MAPPING_INCOMPLETE"));
  assert.equal(audit.status, "INCOMPLETE");
});
