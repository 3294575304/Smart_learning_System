import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { TeacherAssistantConversation } from "@/components/courses/teacher-assistant-conversation";
import type { TeacherAssistantAlert } from "@/services/course-analytics/evaluation-state";
import { assistantStarters } from "@/services/course-analytics/teacher-assistant-catalog";
import { renderWithRouter } from "../helpers/render-with-router";

Object.assign(globalThis, { React });

function renderConversation(alerts: TeacherAssistantAlert[]) {
  return renderWithRouter(
    React.createElement(TeacherAssistantConversation, {
      alerts,
      onNavigate() {},
    }),
  );
}

test("教师助手在滚动区之后保留独立的多行提问区和发送按钮", () => {
  const html = renderConversation([]);
  assert.doesNotMatch(html, /教学提醒/u);
  assert.match(html, /href="\/teacher\/quality-reports\/standalone"/u);
  assert.match(html, /href="\/teacher\/results\?openAnalysis=1"/u);
  for (const starter of assistantStarters) {
    assert.ok(html.includes(starter.label));
    assert.ok(html.includes(starter.text));
  }
  assert.match(html, /overflow-y-auto.*<\/section><\/div>.*<form/u);
  assert.match(html, /<textarea[^>]+rows="5"[^>]+maxLength="240"/iu);
  assert.match(html, /<button[^>]+type="submit".*发送问题/u);
});

test("教师助手把待办入口放在工具和示例之前，保留各自的处理链接", () => {
  const html = renderConversation([
    {
      id: "pending-review",
      title: "1 份作业待批改",
      detail: "等待人工评阅",
      cta: "去批改",
      href: "/teacher/assignments?pendingOnly=1",
      tone: "warning",
    },
    {
      id: "weak-mastery",
      title: "检测到偏弱知识点记录",
      detail: "部分知识点需要关注",
      cta: "看学情",
      href: "/teacher/results",
      tone: "danger",
    },
  ]);
  assert.match(html, /教学提醒.*2 项.*去批改.*看学情.*常用工具.*试着问我/u);
  assert.match(html, /href="\/teacher\/assignments\?pendingOnly=1"/u);
  assert.match(html, /href="\/teacher\/results"/u);
});
