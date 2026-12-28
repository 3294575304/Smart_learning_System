import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  buildManualSurvey,
  SurveyAttainmentFields,
} from "@/components/quality-reports/survey-attainment-fields";
import { manualSurveySchema } from "@/services/quality-reports/manual-survey";

Object.assign(globalThis, { React });

const targets = [
  { code: "OBJ-1", title: "知识" },
  { code: "OBJ-2", title: "能力" },
];

function renderFields(
  props: React.ComponentProps<typeof SurveyAttainmentFields>,
) {
  return renderToStaticMarkup(
    React.createElement(SurveyAttainmentFields, props),
  );
}

test("课程报告的每个手填目标预填 0.6，其他问卷来源禁用这些字段", () => {
  const html = renderFields({ surveyTargets: targets });
  for (const index of targets.keys()) {
    assert.match(
      html,
      new RegExp(`name="surveyAttainment${index}"[^>]*value="0\\.6"`),
    );
  }
  const inactive = renderFields({ surveyTargets: targets, active: false });
  assert.match(inactive, /<fieldset[^>]*hidden=""[^>]*disabled=""/);
});

test("一键生成显示和提交相同的默认值，保留教师输入的零值和小数", () => {
  const surveyTargets = [
    ...targets,
    { code: "OBJ-3", title: "素养", surveyValue: "0" },
    { code: "OBJ-4", title: "实践", surveyValue: "0.85" },
  ];
  const html = renderFields({ surveyTargets, onChange: () => {} });
  assert.deepEqual(
    [...html.matchAll(/<input[^>]*value="([^"]*)"/g)].map((match) => match[1]),
    ["0.6", "0.6", "0", "0.85"],
  );
  const data = manualSurveySchema.parse(buildManualSurvey(surveyTargets));
  assert.deepEqual(
    data.outcomes.map((row) => row.attainment),
    [0.6, 0.6, 0, 0.85],
  );
});

test("教师主动清空达成度后保持为空并阻止提交", () => {
  const surveyTargets = [{ ...targets[0], surveyValue: "" }];
  const html = renderFields({ surveyTargets, onChange: () => {} });
  assert.match(html, /<input[^>]*required=""[^>]*value=""/);
  assert.equal(
    manualSurveySchema.safeParse(buildManualSurvey(surveyTargets)).success,
    false,
  );
});
