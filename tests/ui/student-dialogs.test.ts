import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { ReadOnlyAnswerCard } from "@/components/assignments/read-only-answer-card";
import { StudentSurveyForm } from "@/components/course-surveys/student-survey-form";
import { FavoriteRemovalDialog } from "@/components/question-favorites/favorite-button";

Object.assign(globalThis, { React });

test("学生端提交、删除、覆盖和站内离开均使用系统确认框", async () => {
  for (const file of [
    "assignments/answer-sheet",
    "course-surveys/student-survey-form",
    "question-favorites/favorite-button",
    "question-favorites/favorite-center",
    "recommendations/learning-conversation-history",
    "recommendations/recommendation-practice",
    "recommendations/recommendation-practice-set",
    "recommendations/self-reflection-panel",
    "wrong-questions/wrong-question-practice",
  ]) {
    const source = await readFile(`components/${file}.tsx`, "utf8");
    assert.doesNotMatch(source, /window\.(confirm|alert|prompt)\s*\(/u, file);
    assert.match(source, /<(ConfirmDialog|FavoriteRemovalDialog)\b/u, file);
    if (file.includes("wrong-question-practice")) {
      assert.match(source, /addEventListener\("beforeunload", protect\)/u);
    }
  }
});

test("问卷确认保留一次性提交和不计分提示，确认按钮不会再次触发表单提交", () => {
  const html = renderToStaticMarkup(
    React.createElement(StudentSurveyForm, {
      surveyId: "survey",
      mode: "ANONYMOUS",
      questions: [],
    }),
  );
  const dialog = html.match(/<dialog\b[\s\S]*?<\/dialog>/u)?.[0] ?? "";
  assert.match(dialog, /确认提交问卷/u);
  assert.match(dialog, /不计入课程成绩.*只能提交一次.*不能修改/u);
  assert.equal(dialog.match(/type="button"/gu)?.length, 2);
  assert.doesNotMatch(dialog, /type="submit"/u);
});

test("删除备注使用危险操作样式并优先提供保留入口，忙碌时禁止重复操作", () => {
  const html = renderToStaticMarkup(
    React.createElement(FavoriteRemovalDialog, {
      busy: true,
      onCancel() {},
      onConfirm() {},
    }),
  );
  assert.match(html, /data-dialog-tone="danger"/u);
  assert.match(html, /删除.*个人备注/u);
  assert.match(html, /保留收藏.*处理中/u);
  assert.equal(html.match(/<button[^>]+disabled/gu)?.length, 2);
});

test("居中确认和右侧详情共用面板样式入口，保留标题、说明和关闭按钮", () => {
  const center = renderToStaticMarkup(
    React.createElement(FavoriteRemovalDialog, {
      busy: false,
      onCancel() {},
      onConfirm() {},
    }),
  );
  assert.match(center, /data-dialog-panel="center"/u);
  assert.match(center, /aria-labelledby="([^"]+)".*<h2 id="\1"/u);
  assert.match(center, /aria-describedby="([^"]+)".*<div id="\1"/u);
  const drawer = renderToStaticMarkup(
    React.createElement(ReadOnlyAnswerCard, {
      questions: [{ id: "q", sortOrder: 1, targetId: "question-1" }],
    }),
  );
  assert.match(drawer, /data-dialog-panel="right"/u);
  assert.match(drawer, /aria-label="收起答题卡"/u);
});
