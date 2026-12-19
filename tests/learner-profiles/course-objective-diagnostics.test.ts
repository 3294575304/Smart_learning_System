import assert from "node:assert/strict";
import test from "node:test";

import {
  aggregateProcessEvidence,
  classifyStudentCause,
  computeDistributionBuckets,
  computeSpread,
  evaluateSurveyGap,
  normalizeThresholdIndex,
  objectiveRollup,
  objectivePassRate,
} from "../../services/course-analytics/objective-calculations";

test("多 OBJ 作业与题目按权重同步折算分子分母，不把得分率砍半且自动去重", () => {
  const result = aggregateProcessEvidence([
    {
      evidenceKey: "sub:s1",
      studentId: "stu-1",
      classroomId: "cls-1",
      assignmentId: "asg-1",
      assignmentTitle: "综合实验 3",
      assignmentDate: "2026-11-01T10:00:00.000Z",
      earnedScore: 80,
      maxScore: 100,
      objectives: [
        { code: "OBJ-2", weight: 1 },
        { code: "OBJ-3", weight: 1 },
      ],
    },
    // 同一证据键重复传入同一 OBJ 必须去重
    {
      evidenceKey: "sub:s1",
      studentId: "stu-1",
      classroomId: "cls-1",
      assignmentId: "asg-1",
      assignmentTitle: "综合实验 3",
      assignmentDate: "2026-11-01T10:00:00.000Z",
      earnedScore: 80,
      maxScore: 100,
      objectives: [{ code: "OBJ-3", weight: 1 }],
    },
    {
      evidenceKey: "ans:a2",
      studentId: "stu-1",
      classroomId: "cls-1",
      assignmentId: "asg-2",
      assignmentTitle: "异常调试测验",
      assignmentDate: "2026-11-10T10:00:00.000Z",
      earnedScore: 20,
      maxScore: 50,
      objectives: [{ code: "OBJ-3", weight: 1 }],
    },
  ]);

  // OBJ-2: 40 / 50 = 0.80
  assert.equal(result.studentIndex.get("stu-1")?.get("OBJ-2"), 0.8);
  // OBJ-3: (40 + 20) / (50 + 50) = 0.60
  assert.equal(result.studentIndex.get("stu-1")?.get("OBJ-3"), 0.6);

  const obj3Trend = result.trendByObjective.get("OBJ-3") ?? [];
  assert.equal(obj3Trend.length, 2);
  assert.equal(obj3Trend[0]?.assignmentId, "asg-1");
  assert.equal(obj3Trend[0]?.value, 0.8);
  assert.equal(obj3Trend[1]?.assignmentId, "asg-2");
  assert.equal(obj3Trend[1]?.value, 0.4);
});

test("OBE 直接达成与问卷自评间接达成偏差分类（含小样本隐私抑制）", () => {
  const overconfident = evaluateSurveyGap(0.59, 0.82, 0.65, false);
  assert.equal(overconfident.kind, "overconfident");
  assert.equal(overconfident.gap, 0.23);

  const aligned = evaluateSurveyGap(0.84, 0.86, 0.65, false);
  assert.equal(aligned.kind, "aligned");

  const conservative = evaluateSurveyGap(0.82, 0.68, 0.65, false);
  assert.equal(conservative.kind, "conservative");

  const suppressed = evaluateSurveyGap(0.59, 0.82, 0.65, true);
  assert.equal(suppressed.kind, "suppressed");

  const missing = evaluateSurveyGap(0.72, null, 0.65, false);
  assert.equal(missing.kind, "missing");
});

test("学生未达标行为归因正确区分「理解困难型」与「投入不足型」", () => {
  assert.equal(
    classifyStudentCause({
      absentCount: 0,
      attendanceRate: 100,
      missingSubmissionCount: 0,
      lateSubmissionCount: 0,
    }),
    "cognitive",
  );

  assert.equal(
    classifyStudentCause({
      absentCount: 0,
      attendanceRate: 100,
      missingSubmissionCount: 1,
      lateSubmissionCount: 0,
    }),
    "effort",
  );

  assert.equal(
    classifyStudentCause({
      absentCount: 2,
      attendanceRate: 80,
      missingSubmissionCount: 0,
      lateSubmissionCount: 0,
    }),
    "effort",
  );
});

test("四档学生分布单列未评估学生且阈值/极差计算准确", () => {
  assert.equal(normalizeThresholdIndex(65), 0.65);
  assert.equal(normalizeThresholdIndex(0.7), 0.7);
  assert.equal(normalizeThresholdIndex(null), 0.65);

  const dist = computeDistributionBuckets([0.52, 0.68, 0.79, 0.91, null], 0.65);
  assert.deepEqual(dist, {
    fail: 1,
    warn: 1,
    pass: 1,
    excellent: 1,
    unassessed: 1,
    assessedTotal: 4,
  });

  assert.equal(computeSpread([0.59, 0.66, 0.77, null]), 0.18);
  assert.equal(computeSpread([0.75, null]), null);
});

test("临界达标计入达标率，未评估不计入分母", () => {
  const dist = computeDistributionBuckets([0, 0.65, 0.66, 1, null], 0.65);
  assert.equal(objectivePassRate(dist), 75);
  assert.equal(
    objectivePassRate(computeDistributionBuckets([null], 0.65)),
    null,
  );
});

test("按有效目标权重归一化，缺失权重时等权，零分与缺失分开", () => {
  assert.deepEqual(
    objectiveRollup([
      { value: 0.9, weight: 60 },
      { value: 0.5, weight: 20 },
      { value: null, weight: 20 },
    ]),
    { value: 0.8, weighted: true },
  );
  assert.deepEqual(
    objectiveRollup([
      { value: 0, weight: 0 },
      { value: 0.6, weight: 30 },
    ]),
    { value: 0.3, weighted: false },
  );
  assert.deepEqual(objectiveRollup([{ value: null, weight: 100 }]), {
    value: null,
    weighted: false,
  });
});
