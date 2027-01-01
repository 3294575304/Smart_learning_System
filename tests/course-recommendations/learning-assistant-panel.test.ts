import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  AppRouterContext,
  type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";
import { LearningAssistantPanel } from "../../components/recommendations/learning-assistant-panel";
import { extractPlaceholderExample } from "../../components/ui/complete-placeholder-example";

Object.assign(globalThis, { React });
const courses = [
  {
    courseId: "python",
    courseName: "Python 程序设计",
    concepts: [{ id: "loop", name: "while循环" }],
    chapters: [
      { id: "one", name: "第一章", code: "CH1", conceptIds: ["loop"] },
    ],
  },
];
const router: AppRouterInstance = {
  back() {},
  forward() {},
  refresh() {},
  push() {},
  replace() {},
  prefetch() {},
};
function render(
  props: Omit<
    React.ComponentProps<typeof LearningAssistantPanel>,
    "initialAvailable"
  >,
) {
  return renderToStaticMarkup(
    React.createElement(
      AppRouterContext.Provider,
      { value: router },
      React.createElement(LearningAssistantPanel, {
        ...props,
        initialAvailable: true,
      }),
    ),
  );
}
test("单课程直接输入，主题可选且默认折叠，同课程班级不产生重复课程选择", () => {
  const html = render({ courses: [...courses, ...courses] });
  assert.match(html, /向课程学习助手提问<\/span><textarea\b/u);
  const input = html.match(/<textarea\b[^>]*>/u)?.[0];
  assert.ok(input);
  assert.doesNotMatch(input, /\sdisabled(?:=|\s|>)/u);
  assert.ok(
    extractPlaceholderExample(input.match(/placeholder="([^"]+)"/u)?.[1] ?? ""),
  );
  assert.match(html, /限定章节主题（可选，默认自动识别）/u);
  assert.doesNotMatch(html, /<details[^>]*\bopen/u);
  assert.doesNotMatch(html, /aria-label="课程"/u);
  assert.doesNotMatch(html, /先选择上方|先选学习主题/u);
});
test("多课程保留切换，图谱进入保留明确主题", () => {
  const html = render({
    courses: [
      ...courses,
      { ...courses[0], courseId: "second", courseName: "另一课程" },
    ],
    initialConceptId: "loop",
  });
  assert.match(html, /aria-label="课程"/u);
  assert.match(html, /当前主题：while循环/u);
  const example = html.match(/<textarea\b[^>]*placeholder="([^"]+)"/u)?.[1];
  assert.ok(example);
  assert.match(extractPlaceholderExample(example) ?? "", /while循环/u);
});
