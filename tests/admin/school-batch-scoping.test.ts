import assert from "node:assert/strict";
import test from "node:test";
import {getFiveStepSummary} from "@/services/accreditation/five-step-summary";
import type { Cycle, State } from "@/services/accreditation/schemas";
import type { SchoolCollegeOverview } from "@/services/accreditation/school-overview-types";
import {
  classifyGrantStatus,
  schoolScopeTotals,
  selectSchoolCycle,
  scanMajorComplianceAnomalies,
} from "@/services/accreditation/school-overview-types";
import { createPlan } from "@/services/accreditation/calculation.mjs";
import securitySeed from "@/services/accreditation/security.json";

test("缺少所选年级不借用别届，未建批次不影响发布率与报送率", () => {
  const cycles = [
    { id: "a", name: "2024级", locked: true },
    { id: "b", name: "2026级", locked: false },
  ] as Cycle[];
  assert.equal(selectSchoolCycle(cycles, "2025级"), null);
  assert.equal(selectSchoolCycle(cycles, "2024级")?.id, "a");
  assert.equal(selectSchoolCycle(cycles, null)?.id, "b");
  assert.equal(selectSchoolCycle(cycles, "2026级本科")?.id, "b");
  assert.equal(selectSchoolCycle(cycles, "2026级补评"), null);
  assert.equal(
    selectSchoolCycle(
      [...cycles, { ...cycles[1], id: "c", name: "2028级" }],
      null,
    )?.id,
    "c",
  );
  assert.equal(
    selectSchoolCycle([...cycles, { ...cycles[1], id: "d" }], "2026级"),
    null,
  );
  const college = {
    grantStatus: "ACTIVE",
    majors: [
      { grantStatus: "VACANT", supportCount: 123, activeCycle: null },
      {
        grantStatus: "EXPIRING",
        supportCount: 212,
        activeCycle: { phase: "已发布", totalCourses: 84, receivedCourses: 84 },
      },
    ],
  } as SchoolCollegeOverview;
  const totals = schoolScopeTotals([college], []);
  assert.equal(totals.missingCount, 1);
  assert.equal(totals.publishedCount, 1);
  assert.equal(totals.totalSupports, 212);
  assert.equal(totals.totalCourses, 84);
  assert.equal(totals.courseReportPercent, 100);
  assert.equal(totals.grantCoveragePercent, 67);
});
test("授权截止次日零时立即到期，非法日期不作长期有效", () => {
  const end = Date.parse("2026-12-31T23:59:59.999+08:00");
  assert.equal(
    classifyGrantStatus(["t"], "2026-12-31", end).status,
    "EXPIRING",
  );
  assert.equal(
    classifyGrantStatus(["t"], "2026-12-31", end + 1).status,
    "EXPIRED",
  );
  assert.equal(classifyGrantStatus(["t"], "invalid", end).status, "EXPIRED");
});
test("校级合规与专业端口径一致，等级和映射阻断，低分跟进改进", () => {
  const state = createPlan(securitySeed) as unknown as State;
  const ctx = {
    workspaceId: "ws",
    collegeId: "college",
    collegeName: "学院",
    majorName: "专业",
    state,
    cycleId: "2026",
    minimumAttainment: 0.52,
  };
  const issues = scanMajorComplianceAnomalies({
    ...ctx,
    steps: {
      planUploaded: true,
      reportPublished: false,
      missingSyllabusCourses: ["课程甲"],
      missingReportCourses: ["课程乙"],
      invalidReportCourses: ["课程丙"],
      invalidMappings: [{ pointId: "1-1", course: "课程丁" }],
    } as NonNullable<
      Parameters<typeof scanMajorComplianceAnomalies>[0]["steps"]
    >,
  });
  for (const kind of [
    "LEVEL_CHECK_REQUIRED",
    "MAPPING_INVALID",
    "REPORT_INVALID",
    "REPORT_MISSING",
  ])
    assert.ok(issues.some((a) => a.kind === kind && a.severity === "BLOCKING"));
  const syllabus = issues.find((a) => a.kind === "SYLLABUS_MISSING");
  assert.equal(syllabus?.severity, "WARNING");
  assert.equal(syllabus?.step, 2);
  assert.equal(syllabus?.courseName, "课程甲");
  const mapped = scanMajorComplianceAnomalies({
    ...ctx,
    minimumPointId: "3-2",
    steps: {
      ...getFiveStepSummary(state,state.cycles[0]),
      planUploaded: true,
      reportPublished: false,
      syllabusReady: false,
      missingSyllabusCourses: ["课程甲"],
      missingReportCourses: [],
      invalidReportCourses: [],
      invalidMappings: [{ pointId: "2-1", course: "课程甲" }],
    } as NonNullable<
      Parameters<typeof scanMajorComplianceAnomalies>[0]["steps"]
    >,
  });
  assert.ok(
    mapped.some(
      (a) =>
        a.kind === "MAPPING_INVALID" &&
        a.severity === "BLOCKING" &&
        a.pointId === "2-1" &&
        a.courseName === "课程甲",
    ),
  );
  assert.ok(
    mapped.some(
      (a) =>
        a.kind === "ATTAINMENT_BELOW_THRESHOLD" &&
        a.pointId === "3-2" &&
        a.step === 5,
    ),
  );
  assert.equal(
    issues.find((a) => a.kind === "ATTAINMENT_BELOW_THRESHOLD")?.severity,
    "WARNING",
  );
  assert.ok(issues.every((a) => a.cycleId === "2026"));
});
