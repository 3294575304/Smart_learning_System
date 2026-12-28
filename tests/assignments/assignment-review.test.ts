import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AssignmentReview } from "@/components/assignments/assignment-review";

const base = {
  title: "章节练习",
  category: "COURSE_ASSIGNMENT" as const,
  description: "请独立完成",
  course: "Python 程序设计",
  classrooms: ["一班", "二班"],
  publishedAt: "2026-12-12T14:00",
  dueAt: "2026-12-19T14:00",
  allowResubmission: true,
  allowAttachments: false,
  resources: [],
  questions: [
    {
      id: "q2",
      title: "第二题先作答",
      content: "print('<script>')",
      type: "PYTHON_PROGRAMMING" as const,
      points: 70,
    },
    {
      id: "q1",
      title: "第一题后作答",
      content: "完整题干",
      options: [{ label: "A", content: "选项内容" }],
      type: "SHORT_ANSWER" as const,
      points: 30,
    },
  ],
  totalPoints: 100,
  onEditBasic() {},
  onEditQuestions() {},
};

test("作业预览包含多班发布设置、完整题干和实际题序配分，并转义题干", () => {
  const html = renderToStaticMarkup(
    React.createElement(AssignmentReview, base),
  );
  for (const text of [
    "章节练习",
    "课程作业",
    "一班、二班",
    "2026-12-19 14:00",
    "独立保留每次记录",
    "100 分",
    "70",
    "30",
    "完整题干",
    "选项内容",
    "修改作业安排",
    "自动出分，交卷后仅显示分数",
    "修改题目与配分",
  ])
    assert.ok(html.includes(text), text);
  assert.ok(html.indexOf("第二题先作答") < html.indexOf("第一题后作答"));
  assert.ok(html.includes("&lt;script&gt;"));
  assert.ok(!html.includes("<script>"));
});

test("直接任务预览展示任务、教师附件、学生附件策略和教师评分参考", () => {
  const html = renderToStaticMarkup(
    React.createElement(AssignmentReview, {
      ...base,
      task: {
        prompt: "完成实验并提交报告",
        referenceAnswer: "教师评分依据",
        points: 100,
      },
      resources: [{ id: "f1", name: "实验材料.pdf" }],
      questions: [],
    }),
  );
  for (const text of [
    "直接布置任务",
    "完成实验并提交报告",
    "实验材料.pdf",
    "不允许上传",
    "仅教师可见",
    "教师评分依据",
    "修改任务",
  ])
    assert.ok(html.includes(text), text);
  assert.ok(!html.includes("题目预览"));
});

test("开启查卷时明确说明学生可以查看原卷和评分参考", () => {
  const html = renderToStaticMarkup(
    React.createElement(AssignmentReview, {
      ...base,
      allowPaperReview: true,
      task: { prompt: "说明思路", referenceAnswer: "标准答案", points: 100 },
      questions: [],
    }),
  );
  assert.match(html, /自动出分，交卷后可看原卷、答案及解析/);
  assert.match(html, /交卷后学生可见/);
  assert.doesNotMatch(html, /仅教师可见/);
});
