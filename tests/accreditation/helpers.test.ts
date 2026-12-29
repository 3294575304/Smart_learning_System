import assert from "node:assert/strict";
import test from "node:test";
import { createPlan } from "@/services/accreditation/calculation.mjs";
import computerSeed from "@/services/accreditation/computer.json";
import {
  formatAttainment,
  matchCourseName,
  normalizeCourseName,
  resolveCycleApproval,
  resolveCyclePlan,
  summarizeCoursePointMappings,
  summarizeDataSourceBreakdown,
} from "@/services/accreditation/helpers";
import { scanMajorComplianceAnomalies } from "@/services/accreditation/school-overview-types";
import type { Cycle, Plan, State } from "@/services/accreditation/schemas";

test("P0-1: 多指标点支撑课程按二维关系正确汇总每个指标点的 α 映射与达成贡献", () => {
  const plan: Plan = {
    name: "软件工程",
    version: "2026版",
    source: "测试方案",
    threshold: 0.6,
    confirmed: true,
    requirements: ["工程知识"],
    courses: [
      {
        name: "高等数学(A1、A2)",
        teacher: "张老师",
        teacherId: "t1",
        goals: [
          { id: "OBJ-1", name: "目标1" },
          { id: "OBJ-2", name: "目标2" },
        ],
      },
    ],
    points: [
      {
        id: "1-1",
        description: "指标点1-1",
        supports: [
          {
            course: "高等数学(A1、A2)",
            weight: 0.5,
            goals: [
              { id: "OBJ-1", weight: 0.6 },
              { id: "OBJ-2", weight: 0.4 },
            ],
          },
        ],
      },
      {
        id: "1-2",
        description: "指标点1-2",
        supports: [
          {
            course: "高等数学(A1、A2)",
            weight: 0.4,
            goals: [
              { id: "OBJ-1", weight: 0.3 },
              { id: "OBJ-2", weight: 0.7 },
            ],
          },
        ],
      },
    ],
  };

  const summary = summarizeCoursePointMappings(plan, "高等数学(A1、A2)", {
    "OBJ-1": 0.8,
    "OBJ-2": 0.7,
  });

  assert.equal(summary.totalPoints, 2);
  assert.equal(summary.configuredPoints, 2);
  assert.equal(summary.allConfigured, true);
  assert.deepEqual(summary.pointIds, ["1-1", "1-2"]);
  assert.ok(Math.abs((summary.entries[0]?.weightedScore ?? 0) - 0.76) < 1e-6);
  assert.ok(Math.abs((summary.entries[1]?.weightedScore ?? 0) - 0.73) < 1e-6);
});

test("P0-2: 届次独立方案解析与校级合规扫描优先读取 cycle.plan 而非顶层 state", () => {
  const baseState = createPlan(computerSeed) as unknown as State;
  const independentPlan: Plan = structuredClone({
    name: baseState.name,
    version: "2027版",
    source: "2027版独立方案",
    threshold: 0.65,
    confirmed: true,
    requirements: ["工程知识"],
    courses: [
      {
        name: "高等数学（A1、A2）",
        teacher: "",
        teacherId: "",
        goals: [{ id: "OBJ-1", name: "目标1" }],
      },
    ],
    points: [
      {
        id: "1-1",
        description: "2027版指标点",
        supports: [
          {
            course: "高等数学（A1、A2）",
            weight: 1,
            level: "H",
            goals: [{ id: "OBJ-1", weight: 1 }],
          },
        ],
      },
    ],
  });
  const cycle2027: Cycle = {
    id: "2027",
    name: "2027级",
    planVersion: "2027版",
    plan: independentPlan,
    planApproval: { status: "已通过", by: "admin", reason: "审核通过" },
    locked: false,
    scores: {},
    submitted: {},
    bindings: {},
  };

  const effPlan = resolveCyclePlan(baseState, cycle2027);
  const effApproval = resolveCycleApproval(baseState, cycle2027);
  assert.equal(effPlan.version, "2027版");
  assert.equal(effPlan.threshold, 0.65);
  assert.equal(effApproval?.status, "已通过");

  // 顶层 state 含 5-3 权重 0.9 阻断异常，但 2027 独立方案已修复，扫描应以 effPlan 为准
  const anomalies = scanMajorComplianceAnomalies({
    collegeId: "col-1",
    collegeName: "计算机学院",
    workspaceId: "ws-1",
    majorName: "计算机科学与技术",
    state: baseState,
    plan: effPlan,
    approvalStatus: effApproval?.status,
    cycleId: "2027",
    minimumAttainment: 0.72,
  });
  assert.equal(
    anomalies.filter((a) => a.severity === "BLOCKING").length,
    0,
    "2027 独立方案无权重异常且已达标，不应混入顶层旧方案阻断项",
  );
});

test("P2-1: 课程名称规范化匹配兼容全半角括号、空格与大小写差异", () => {
  const candidates = [
    "高等数学（A1、A2）",
    "计算机程序设计语言(C++)",
    "大学物理（1、2）",
  ];
  assert.deepEqual(matchCourseName("高等数学(A1、A2)", candidates), {
    matched: "高等数学（A1、A2）",
    fuzzy: true,
  });
  assert.deepEqual(matchCourseName("计算机程序设计语言 c++", candidates), {
    matched: "计算机程序设计语言(C++)",
    fuzzy: true,
  });
  assert.deepEqual(matchCourseName("高等数学（A1、A2）", candidates), {
    matched: "高等数学（A1、A2）",
    fuzzy: false,
  });
  assert.equal(
    normalizeCourseName("大学物理(1、2)"),
    normalizeCourseName("大学物理（1，2）"),
  );
});

test("P0-4 & P1-4: 数据来源结构汇总与小数格式化统一口径", () => {
  const plan: Plan = {
    name: "软件工程",
    version: "2026版",
    source: "测试",
    threshold: 0.6,
    confirmed: true,
    requirements: ["工程知识"],
    courses: [
      { name: "C1", teacher: "", teacherId: "", goals: [] },
      { name: "C2", teacher: "", teacherId: "", goals: [] },
      { name: "C3", teacher: "", teacherId: "", goals: [] },
      { name: "C4", teacher: "", teacherId: "", goals: [] },
    ],
    points: [
      {
        id: "1-1",
        description: "1-1",
        supports: [{ course: "C1", weight: 1, goals: [] }],
      },
    ],
  };
  const cycle: Cycle = {
    id: "2026",
    name: "2026级",
    locked: false,
    scores: {},
    submitted: {
      C1: "2026-12-29T00:00:00Z",
      C2: "2026-12-29T00:00:00Z",
      C3: null, // 已绑定但未发布，不计入有效归集
    },
    bindings: {
      C1: { gradebookIds: ["gb1"], goalMap: {} },
      C3: { gradebookIds: ["gb3"], goalMap: {} },
    },
  };
  const breakdown = summarizeDataSourceBreakdown(plan, cycle);
  assert.deepEqual(breakdown, {
    directCount: 1,
    collaborationCount: 0,
    manualOrReportCount: 1,
    pendingCount: 2,
    total: 4,
  });
  assert.equal(formatAttainment(0.7, 4), "0.7000");
  assert.equal(formatAttainment(0.7156, 3), "0.716");
  assert.equal(formatAttainment(null, 4), "待完成");
});
