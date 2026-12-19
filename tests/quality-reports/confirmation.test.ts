import assert from "node:assert/strict";
import test from "node:test";
import {
  parseConfirmedPlatformRequest,
  qualityReportPlatformInputSchema,
  qualityReportSurveySnapshotSchema,
} from "@/services/quality-reports/schemas";
import { manualSurveySnapshot } from "@/services/quality-reports/manual-survey";
import { QualityReportOperationError } from "@/services/quality-reports/errors";

const request = {
  sourceType: "PLATFORM",
  gradebookId: "cm12345678901234567890123",
  expectedPublicationId: "cm12345678901234567890124",
  confirmed: true,
  surveySelection: { mode: "NONE" },
};

test("课程报告确认后保留核对的发布版本，并通过服务层严格校验", () => {
  const input = parseConfirmedPlatformRequest(request);
  assert.equal(input.expectedPublicationId, request.expectedPublicationId);
  assert.deepEqual(qualityReportPlatformInputSchema.parse(input), input);
});

test("草稿台账在核对确认后无需发布版本即可通过校验", () => {
  const draftInput = parseConfirmedPlatformRequest({
    sourceType: "PLATFORM",
    gradebookId: "cm12345678901234567890123",
    expectedPublicationId: null,
    useDraftSnapshot: true,
    confirmed: true,
    surveySelection: { mode: "NONE" },
  });
  assert.equal(draftInput.useDraftSnapshot, true);
  assert.equal(draftInput.expectedPublicationId, null);
});

test("缺少确认、发布版本或携带未知字段时返回 400", () => {
  for (const overrides of [
    { confirmed: false },
    { confirmed: undefined },
    { confirmed: "true" },
    { expectedPublicationId: undefined },
    { unknownField: true },
  ]) {
    assert.throws(
      () => parseConfirmedPlatformRequest({ ...request, ...overrides }),
      (error) =>
        error instanceof QualityReportOperationError && error.status === 400,
    );
  }
});

const targets = [
  { code: "CO1", title: "理解概念" },
  { code: "CO2", title: "应用方法" },
];
const data = {
  outcomes: [
    { code: "CO2", attainment: 1 },
    { code: "CO1", attainment: 0 },
  ],
};
function manualRequest(payload: unknown) {
  return parseConfirmedPlatformRequest({
    ...request,
    surveySelection: { mode: "MANUAL", data: payload },
  }).surveySelection;
}

test("历史对比与本轮手填问卷可同时提交，目标数据各自保留", () => {
  const historySelection = {
    mode: "UPLOAD",
    term: "2025 秋",
    values: [{ code: "CO1", average: 0.72 }],
    problem: "",
    action: "",
  };
  const surveySelection = { mode: "MANUAL", data };
  const parsed = parseConfirmedPlatformRequest({
    ...request,
    historySelection,
    surveySelection,
  });
  assert.deepEqual(parsed.historySelection, historySelection);
  assert.deepEqual(parsed.surveySelection, surveySelection);
});

test("按目标编码匹配正式名称，保留达成度边界值且不推算答卷人数和均值", () => {
  const selection = manualRequest(data);
  assert.ok(selection?.mode === "MANUAL");
  const survey = qualityReportSurveySnapshotSchema.parse(
    manualSurveySnapshot(selection.data, targets),
  );
  assert.equal(survey?.overallMean, null);
  assert.equal(survey?.responseRate, null);
  assert.deepEqual(survey?.outcomes[0], {
    ...targets[0],
    attainment: 0,
    count: null,
    mean: null,
  });
});
test("手填问卷拒绝目标错配、重复、缺失和达成度越界", () => {
  assert.throws(
    () => manualSurveySnapshot(data, targets.slice(1)),
    QualityReportOperationError,
  );
  assert.throws(
    () =>
      manualSurveySnapshot(
        data,
        targets.map((t) => ({ ...t, code: t.code + "X" })),
      ),
    QualityReportOperationError,
  );
  for (const patch of [
    { outcomes: [{ code: "CO1" }] },
    { outcomes: [] },
    { outcomes: [...data.outcomes, ...data.outcomes] },
    ...[-0.01, 1.01, null, ""].map((attainment) => ({
      outcomes: [{ code: "CO1", attainment }],
    })),
  ]) {
    assert.throws(
      () => manualRequest({ ...data, ...patch }),
      QualityReportOperationError,
    );
  }
});
