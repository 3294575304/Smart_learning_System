import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SchoolScopeBoard } from "@/components/admin/governance/school-scope-board";
import { getFiveStepSummary } from "@/services/accreditation/five-step-summary";
import { courseProgress } from "@/services/accreditation/helpers";
import { submissionIssues } from "@/services/accreditation/attainment-review";
import { completionLabel } from "@/services/accreditation/course-scope";
import { evaluate } from "@/services/accreditation/calculation.mjs";
import type { Cycle, State } from "@/services/accreditation/schemas";
import {
  schoolScopeTotals,
  scanMajorComplianceAnomalies,
  type SchoolCollegeOverview,
} from "@/services/accreditation/school-overview-types";

Object.assign(globalThis, { React });

test("跨专业按门次合计，待院级审核按报告，已退回、未建批次和历史补录不冒充发布", () => {
  const college = {
    id: "college",
    name: "学院",
    majors: ["院级审核", "已归档", "已发布", "已退回", ""].map((phase, i) => ({
      id: "major" + i,
      managers: [],
      collegeName: "学院",
      name: "专业" + i,
      supportCount: 114,
      threshold: 0.68,
      activeCycle: phase
        ? {
            id: "batch",
            name: "2026级",
            phase,
            totalCourses: 84,
            returnedCourses: i === 3 ? 2 : 0,
            receivedCourses: i === 3 ? 83 : 84,
            steps: {
              planUploaded: true,
              reportPublished: i === 1 || i === 2,
              reviewStage: phase,
              supportCount: 114,
              validMappingCount: 114,
              reportCount: i === 3 ? 83 : 84,
              totalCourses: 84,
            },
            minimumAttainment: i === 1 || i === 2 ? 0.763 : null,
          }
        : null,
    })),
  } as unknown as SchoolCollegeOverview;
  const t = schoolScopeTotals([college], []);
  assert.equal(t.totalCourses, 336);
  assert.equal(t.receivedCourses, 335);
  assert.equal(t.courseReportPercent, 99.7);
  assert.equal(t.pendingReports, 1);
  assert.equal(t.returnedReports, 1);
  assert.equal(t.publishedCount, 2);
  assert.equal(t.missingCount, 1);
  assert.equal(completionLabel(9999, 10000), "99.9%");
  assert.equal(completionLabel(0, 0), "—");
  const html = renderToStaticMarkup(
    React.createElement(SchoolScopeBoard, {
      colleges: [college],
      anomalies: [],
      batch: "2026级",
      collegeId: "ALL",
      onOpen() {},
      onGrant() {},
      onCollege() {},
    }),
  );
  assert.match(html, /99.7%/);
  assert.match(html, /40.0%/);
  const text = html.replace(/<[^>]*>/g, "").replace(/\s/g, "");
  assert.match(text, /课程数据收集进度335\/336门次/);
  assert.match(text, /待补齐1门次·需补正2门次/);
  assert.match(text, /已发布报告2份/);
  assert.doesNotMatch(text, /归集|课程复核|待送审|支撑课报送/);
  assert.equal(html.match(/待院级审核报告/g)?.length, 1);
  assert.equal(html.match(/<table/g)?.length, 1);
  assert.doesNotMatch(html, /50.0%|院级待审核事项|待院级审核课程/);
  college.majors[1].activeCycle!.phase = "历史补录";
  const trimmed = schoolScopeTotals([college], []);
  assert.equal(trimmed.publishedCount, 1);
  assert.equal(trimmed.archivedCount, 0);
  assert.equal(trimmed.participatingCount, 3);
  assert.equal(trimmed.historicalCount, 1);
  assert.equal(trimmed.expectedCount, 4);
  assert.equal(trimmed.missingCount, 1);
  assert.equal(trimmed.totalCourses, 252);
  assert.equal(trimmed.receivedCourses, 251);
  assert.equal(trimmed.totalSupports, 342);
  assert.equal(trimmed.correctionCourses, 2);
});

test("多个指标点共用一门支撑课，非支撑课缺大纲与报告只提示，零分有效，原成绩和支撑权重不变", () => {
  const cycle: Cycle = {
    id: "2026",
    name: "2026级",
    submitted: { 数学: "ok" },
    scores: { 数学: { G1: 0 } },
    bindings: {},
    locked: false,
  };
  const state: State = {
    name: "软件工程",
    version: "2023版",
    source: "方案.docx",
    threshold: 0.68,
    confirmed: true,
    requirements: ["工程知识"],
    cycles: [cycle],
    audit: [],
    courses: [
      {
        name: "数学",
        teacher: "",
        teacherId: "",
        goals: [{ name: "目标", id: "G1" }],
        syllabusTargets: [
          { id: "G1", name: "目标", evidence: "大纲", points: ["1-1", "1-2"] },
        ],
      },
      { name: "选修", teacher: "", teacherId: "", goals: [] },
    ],
    points: ["1-1", "1-2"].map((id) => ({
      id,
      description: "应用",
      supports: [
        { course: "数学", weight: 1, goals: [{ id: "G1", weight: 1 }] },
      ],
    })),
  };
  const before = structuredClone(state);
  const steps = getFiveStepSummary(state, cycle);
  assert.equal(steps.totalCourses, 1);
  assert.equal(steps.reportCount, 1);
  assert.equal(steps.checksReady, true);
  assert.equal(steps.supportCount, 2);
  assert.deepEqual(steps.optionalMaterials, [
    { course: "选修", missing: ["教学大纲", "课程报告"] },
  ]);
  assert.equal(courseProgress(state, cycle).complete, true);
  const ctx = {
    workspaceId: "ws",
    collegeId: "co",
    collegeName: "学院",
    majorName: state.name,
    state,
    cycleId: cycle.id,
    minimumAttainment: null,
  };
  const warnings = scanMajorComplianceAnomalies({ ...ctx, steps });
  assert.deepEqual(
    warnings.map((a) => [a.severity, a.kind]),
    [["WARNING", "OPTIONAL_MATERIALS"]],
  );
  assert.deepEqual(
    submissionIssues(state, cycle, evaluate(state, cycle.id), [], {
      数学: "待复核",
    }),
    [],
  );
  assert.deepEqual(state, before);
  const historic = structuredClone(state);
  const prior = historic.cycles[0];
  prior.phase = "历史补录";
  prior.locked = true;
  const old = getFiveStepSummary(historic, prior);
  assert.equal(old.reviewStage, "历史补录");
  assert.equal(old.reportPublished, false);
  assert.equal(old.totalCourses, 0);
  assert.equal(old.reportCount, 0);
  assert.equal(old.supportCount, 0);
  assert.deepEqual(old.optionalMaterials, []);
  assert.deepEqual(
    scanMajorComplianceAnomalies({ ...ctx, state: historic, steps: old }),
    [],
  );
  delete cycle.submitted.数学;
  assert.equal(courseProgress(state, cycle).complete, false);
  assert.ok(
    scanMajorComplianceAnomalies({
      ...ctx,
      steps: getFiveStepSummary(state, cycle),
    }).some((a) => a.severity === "BLOCKING" && a.kind === "REPORT_MISSING"),
  );
  assert.ok(
    submissionIssues(state, cycle, evaluate(state, cycle.id), [], {}).includes(
      "支撑课程未报送齐全",
    ),
  );
});
