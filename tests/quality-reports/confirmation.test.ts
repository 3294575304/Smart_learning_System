import assert from "node:assert/strict";
import test from "node:test";
import {
  parseConfirmedPlatformRequest,
  qualityReportPlatformInputSchema,
} from "@/services/quality-reports/schemas";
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
