import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { CourseObjectiveMapWorkspace } from "../../components/courses/course-objective-map-workspace";
import { formatChapterTitle } from "../../lib/chapter-label";
import type { CourseObjectiveMap } from "../../services/learner-profiles/concept-objectives";

Object.assign(globalThis, { React });

test("formatChapterTitle 自动补齐中文序数且对已有第X章前缀幂等", () => {
  assert.equal(formatChapterTitle("Python 概述", 0), "第一章 Python 概述");
  assert.equal(formatChapterTitle("基本数据类型", 1), "第二章 基本数据类型");
  assert.equal(formatChapterTitle("综合项目", 9), "第十章 综合项目");
  assert.equal(formatChapterTitle("进阶专题", 11), "第十二章 进阶专题");
  assert.equal(
    formatChapterTitle("第三章 字符串与列表", 2),
    "第三章 字符串与列表",
  );
  assert.equal(formatChapterTitle("第 4 章 选择结构", 3), "第 4 章 选择结构");
});

const sampleMap: CourseObjectiveMap = {
  course: { id: "course-a", name: "Python 程序设计" },
  syllabusVersion: 2,
  graphVersion: 4,
  reviewVersion: "syl-2/graph-4",
  taggedQuestionCount: 12,
  multiTargetQuestionCount: 2,
  chapters: [
    {
      key: "ch-1",
      name: "基本数据类型",
      title: "第二章 基本数据类型",
      conceptCount: 2,
    },
  ],
  concepts: [
    {
      conceptId: "concept-1",
      conceptKey: "syllabus:kp:KP-2-1",
      code: "KP-2-1",
      name: "变量与数值类型",
      chapterKey: "ch-1",
      chapterName: "基本数据类型",
      chapterTitle: "第二章 基本数据类型",
      questionCount: 5,
      links: [
        {
          id: "link-1",
          objectiveCode: "OBJ-1",
          source: "MANUAL",
          needsReview: false,
          support: 0.8,
        },
      ],
    },
    {
      conceptId: "concept-2",
      conceptKey: "syllabus:kp:KP-2-2",
      code: "KP-2-2",
      name: "应用实例",
      chapterKey: "ch-1",
      chapterName: "基本数据类型",
      chapterTitle: "第二章 基本数据类型",
      questionCount: 1,
      links: [],
    },
  ],
  summary: {
    conceptCount: 2,
    mappedConceptCount: 1,
    confirmedConceptCount: 1,
    unmappedConceptCount: 1,
    confirmedLinkCount: 1,
    derivedLinkCount: 1,
    multiObjectiveConceptCount: 0,
  },
  preview: {
    token: "a".repeat(64),
    additions: [
      {
        conceptId: "concept-2",
        objectiveCode: "OBJ-2",
        share: 0.67,
        count: 2,
        name: "应用实例",
      },
    ],
    updates: [],
    removals: [],
    unassigned: [],
    overlapping: [],
    historicalManualCount: 0,
  },
  objectives: [
    {
      code: "OBJ-1",
      title: "基础语法",
      description: "掌握基础语法",
      taggedQuestionCount: 7,
      confirmedCount: 1,
      derivedCount: 0,
      links: [
        {
          id: "link-1",
          conceptId: "concept-1",
          code: "KP-2-1",
          name: "变量与数值类型",
          chapterTitle: "第二章 基本数据类型",
          source: "MANUAL",
          needsReview: false,
          support: 0.8,
          questionCount: 5,
        },
      ],
    },
    {
      code: "OBJ-2",
      title: "流程控制",
      description: "掌握流程控制",
      taggedQuestionCount: 5,
      confirmedCount: 0,
      derivedCount: 1,
      links: [],
    },
  ],
};

test("知识点—目标映射工作台默认渲染章节×OBJ矩阵、4项KPI、未归属标记与整章批量按钮", () => {
  const html = renderToStaticMarkup(
    React.createElement(CourseObjectiveMapWorkspace, {
      courseId: "course-a",
      initialMap: sampleMap,
      initialShowPreview: true,
    }),
  );
  assert.match(html, /知识点映射覆盖率/);
  assert.match(html, /教师已确认映射/);
  assert.match(html, /待确认自动推断/);
  assert.match(html, /未归属知识点/);
  assert.match(html, /第二章 基本数据类型/);
  assert.match(html, /整章设 OBJ-1/);
  assert.match(html, /未归属/);
  assert.match(html, /✓ 已确认/);
  assert.match(html, /确认全部推断（1）/);
  assert.match(html, /重新推断差异预览/);
  assert.match(html, /\+ 新增候选（1）/);
  assert.match(html, /仅教师已确认映射用于学生端「按目标查看掌握度」/);
});
