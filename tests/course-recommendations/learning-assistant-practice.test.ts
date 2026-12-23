import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { CoursePracticeCenter } from "../../components/recommendations/course-practice-center";
import { renderWithRouter as render } from "../helpers/render-with-router";

Object.assign(globalThis, { React });

test("未配置授课进度仍显示可用自主练习入口与实际题量说明", () => {
  const html = render(
    React.createElement(CoursePracticeCenter, {
      courses: courses.map((course) => ({
        ...course,
        progressRevisionNumber: null,
      })),
      initialCourseId: "python",
      initialConceptId: "loop",
    }),
  );
  assert.match(html, /定向知识点：循环/u);
  assert.match(html, /按实际可用题目开始练习/u);
  assert.doesNotMatch(html, /教师尚未|教学进度修订/u);
  assert.match(html, /立即生成并开始练习（10 题）/u);
});

const courses = [
  {
    courseId: "python",
    courseName: "Python",
    classroomId: "class",
    classroomName: "一班",
    graphVersionNumber: 2,
    progressRevisionNumber: 1,
    concepts: [
      { id: "loop", code: "KP1", name: "循环" },
      { id: "list", code: "KP2", name: "列表" },
    ],
    chapters: [
      { id: "ch1", code: "CH1", name: "循环结构", conceptIds: ["loop"] },
      { id: "ch2", code: "CH2", name: "数据结构", conceptIds: ["list"] },
    ],
  },
];

test("AI 章节入口进入练习中心后只预选对应章节", () => {
  const html = render(
    React.createElement(CoursePracticeCenter, {
      courses,
      initialCourseId: "python",
      initialChapterId: "ch2",
    }),
  );
  assert.match(html, /aria-pressed="true"[^>]*><span[^>]*><\/span>CH2/u);
  assert.match(html, /aria-pressed="false"[^>]*><span[^>]*><\/span>CH1/u);
  assert.match(html, /已选 1 个章节/u);
});
test("AI 测试入口预选测试模式与固定测试模板", () => {
  const html = render(
    React.createElement(CoursePracticeCenter, {
      courses,
      initialCourseId: "python",
      initialConceptId: "loop",
      initialMode: "TEST",
    }),
  );
  assert.match(html, /定向知识点：循环/u);
  assert.match(html, /立即生成并开始测试（50 题）/u);
  assert.doesNotMatch(html, /练习模板/u);
});
test("陌生章节不会被当作已确认的练习范围", () => {
  const html = render(
    React.createElement(CoursePracticeCenter, {
      courses,
      initialCourseId: "python",
      initialChapterId: "foreign-chapter",
    }),
  );
  assert.doesNotMatch(html, /aria-pressed="true"[^>]*><span[^>]*><\/span>CH/u);
});

test("AI 多章节确认入口预选所有章节并允许继续配置题型", () => {
  const html = render(
    React.createElement(CoursePracticeCenter, {
      courses,
      initialCourseId: "python",
      initialChapterIds: ["ch1", "ch2"],
      initialTemplate: "TRUE_FALSE10",
    }),
  );
  assert.match(html, /aria-pressed="true"[^>]*><span[^>]*><\/span>CH1/u);
  assert.match(html, /aria-pressed="true"[^>]*><span[^>]*><\/span>CH2/u);
  assert.match(html, /已选 2 个章节/u);
});
