import assert from "node:assert/strict";
import test from "node:test";

import {
  buildClassroomReportOverviews,
  resolveClassroomPublishedGradebookId,
  resolveInitialActiveClassroom,
} from "@/components/quality-reports/classroom-scope-helpers";

const classrooms = [
  { id: "cls-1", name: "软件2301班" },
  { id: "cls-2", name: "软件2302班" },
  { id: "cls-3", name: "软件2303班" },
];

const gradebooks = [
  {
    id: "gb-1",
    classroom: { id: "cls-1", name: "软件2301班" },
    currentPublication: {
      id: "pub-1",
      versionNumber: 2,
      publishedAt: "2026-11-28T00:00:00.000Z",
    },
  },
  {
    id: "gb-2",
    classroom: { id: "cls-2", name: "软件2302班" },
    currentPublication: null,
  },
];

const surveys = [
  { id: "s-1", title: "2301 结课问卷", classroomId: "cls-1" },
  { id: "s-2", title: "2302 结课问卷", classroomId: "cls-2" },
];

const reports = [
  {
    id: "rep-1",
    versionNumber: 1,
    status: "SUCCEEDED" as const,
    reviewStatus: "APPROVED" as const,
    classroom: { id: "cls-1", name: "软件2301班" },
    createdAt: "2026-11-20T10:00:00.000Z",
  },
  {
    id: "rep-2",
    versionNumber: 2,
    status: "SUCCEEDED" as const,
    reviewStatus: "PENDING_REVIEW" as const,
    classroom: { id: "cls-1", name: "软件2301班" },
    createdAt: "2026-12-01T10:00:00.000Z",
  },
];

test("buildClassroomReportOverviews distinguishes PUBLISHED, DRAFT, and NONE per classroom", () => {
  const overviews = buildClassroomReportOverviews(
    classrooms,
    gradebooks,
    surveys,
    reports,
  );
  assert.equal(overviews.length, 3);
  assert.equal(overviews[0]?.gradebookState, "PUBLISHED");
  assert.equal(overviews[0]?.publishedVersion, 2);
  assert.equal(overviews[0]?.latestReport?.id, "rep-2");
  assert.equal(overviews[0]?.surveyCount, 1);

  assert.equal(overviews[1]?.gradebookState, "DRAFT");
  assert.equal(overviews[1]?.publishedVersion, null);
  assert.equal(overviews[1]?.latestReport, null);
  assert.equal(overviews[1]?.surveyCount, 1);

  assert.equal(overviews[2]?.gradebookState, "NONE");
  assert.equal(overviews[2]?.gradebookId, null);
  assert.equal(overviews[2]?.surveyCount, 0);
});

test("resolveInitialActiveClassroom strictly respects URL classroomId and defaults multi-class to ALL", () => {
  const overviews = buildClassroomReportOverviews(
    classrooms,
    gradebooks,
    surveys,
    reports,
  );
  assert.equal(
    resolveInitialActiveClassroom("cls-3", undefined, overviews),
    "cls-3",
  );
  assert.equal(
    resolveInitialActiveClassroom(undefined, "gb-2", overviews),
    "cls-2",
  );
  assert.equal(
    resolveInitialActiveClassroom(undefined, undefined, overviews),
    "ALL",
  );
  assert.equal(
    resolveInitialActiveClassroom(undefined, undefined, [overviews[0]!]),
    "cls-1",
  );
});

test("resolveClassroomPublishedGradebookId never falls back to another classroom gradebook", () => {
  assert.equal(
    resolveClassroomPublishedGradebookId("cls-1", gradebooks),
    "gb-1",
  );
  assert.equal(resolveClassroomPublishedGradebookId("cls-2", gradebooks), "");
  assert.equal(resolveClassroomPublishedGradebookId("cls-3", gradebooks), "");
  assert.equal(resolveClassroomPublishedGradebookId("ALL", gradebooks), "");
});

test("历史成绩册不能把同名归档班补回报告总览与切换栏", () => {
  const result = buildClassroomReportOverviews(
    [classrooms[0]],
    [
      ...gradebooks,
      {
        ...gradebooks[0],
        id: "old",
        classroom: { id: "archived", name: classrooms[0].name },
      },
    ],
    surveys,
    reports,
  );
  assert.deepEqual(
    result.map((row) => row.classroomId),
    ["cls-1"],
  );
  assert.equal(result[0].gradebookId, "gb-1");
  assert.deepEqual(
    buildClassroomReportOverviews([], gradebooks, surveys, reports),
    [],
  );
});
