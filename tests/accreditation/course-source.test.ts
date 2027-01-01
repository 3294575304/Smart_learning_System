import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { strFromU8, unzipSync } from "fflate";
import { PlanVersionHub } from "@/components/accreditation/plan-version-hub";
import {
  assignedTeacherName,
  planCourseSource,
} from "@/services/accreditation/course-source";
import type { Cycle, Plan, State } from "@/services/accreditation/schemas";
import { renderCourseSyllabusMarkdown } from "@/services/accreditation/document-store";
import {
  syllabusCourses,
  syllabusWord,
} from "@/services/accreditation/syllabus-word";

Object.assign(globalThis, { React });

const cycle: Cycle = {
  id: "2026",
  name: "2026级",
  locked: false,
  scores: {},
  bindings: {},
  submitted: { 数据结构: "2026-01-01" },
};
const uploaded: Plan["courses"][number] = {
  name: "数据结构",
  teacherId: "",
  teacher: "模拟",
  goals: [{ id: "G1", name: "编程" }],
  syllabusName: "大纲.docx",
};
const linked = {
  ...uploaded,
  name: "算法",
  teacherId: "t1",
  teacher: "王老师",
  sourceCourseId: "p1",
};
const state: State = {
  name: "计算机",
  version: "2026版",
  confirmed: false,
  source: "方案.pdf",
  threshold: 0.68,
  points: [],
  courses: [uploaded, linked, { ...uploaded, name: "大学英语" }],
  requirements: [],
  cycles: [cycle],
  audit: [],
};

test("已报送文件不需要再关联，教师文本和单独的教师账号都不表示已有平台课程", () => {
  assert.equal(assignedTeacherName(uploaded), "");
  assert.equal(assignedTeacherName({ ...uploaded, teacher: "张老师" }), "");
  assert.equal(planCourseSource(uploaded, cycle).sourceLabel, "文件导入");
  assert.equal(planCourseSource(uploaded, cycle).linkRestriction, "已报送");
  assert.equal(planCourseSource(linked, cycle).sourceLabel, "平台课程");
  assert.equal(planCourseSource(linked, cycle).linkRestriction, "");
  assert.equal(assignedTeacherName(linked, "王教授"), "王教授");
  assert.equal(
    planCourseSource({ ...linked, sourceCourseId: "" }).sourceLabel,
    "文件导入",
  );
  assert.deepEqual(planCourseSource(state.courses[2], cycle), {
    effectiveCategory: "PUBLIC",
    sourceLabel: "文件导入",
    linkRestriction: "外院课程",
  });
  const collaboration = {
    id: "1",
    course: "算法",
    collegeId: "2",
    status: "已通过" as const,
    by: "a",
    reason: "跨院报送",
    at: "2026",
    signature: "s",
  };
  const cross = planCourseSource(
    { ...uploaded, name: "算法" },
    { ...cycle, collaborations: [collaboration] },
  );
  assert.equal(cross.sourceLabel, "跨院协作");
  assert.ok(cross.linkRestriction);
});

test("默认大纲表仅保留一个选填入口，只有真实关联计入平台课程数", () => {
  const render = (initialSubTab: "syllabus" | "versions") =>
    renderToStaticMarkup(
      React.createElement(PlanVersionHub, {
        workspaceId: "w",
        state,
        cycles: [cycle],
        currentCycle: cycle,
        teachers: [{ id: "t1", name: "王教授" }],
        initialSubTab,
        busy: false,
        locked: false,
        onExportPlan() {},
        onReview() {},
        async onSyncCourseSyllabus() {
          return true;
        },
      }),
    );
  const html = render("syllabus");
  assert.equal(html.split("关联平台课程（选填）").length - 1, 1);
  assert.match(html, /课程数据来源/);
  assert.match(html, /文件导入/);
  assert.match(html, /平台课程 1/);
  assert.match(html, /王教授/);
  assert.match(html, /返回年度看板/);
  assert.match(html, /方案与大纲详情/);
  assert.match(html, /平台关联 1 门/);
  assert.match(html, /课程数据已收齐 0 \/ 0 门/);
  assert.doesNotMatch(html, /培养方案审核|审核详情|院级审核中|撤回送审/);
  assert.match(html, /本院核心课 2/);
  assert.match(html, /实践环节 0/);
  assert.match(html, /外院公共课 1/);
  assert.doesNotMatch(html, /外院课程/);
  assert.doesNotMatch(html, /模拟|待绑课程|绑定课程|尚未绑定|已指定授课教师/);
  const board = render("versions");
  assert.match(board, /草稿 1/);
  assert.doesNotMatch(board, /草稿修订/);
  assert.match(board, /2026级 · 计算机[\s\S]*2026版培养方案/);
  assert.match(board, /方案结构[\s\S]*教学大纲[\s\S]*审核详情[\s\S]*进入详情/);
  assert.doesNotMatch(board, /方案文档：|方案\.pdf|达标阈值|课程来源|课程报送|课程数据已收齐|平台关联/);
});

test("旧数据的占位教师不进入大纲预览和 Word，正常教师姓名保留", () => {
  const courses = syllabusCourses(state);
  assert.equal(courses[0].teacher, "");
  assert.doesNotMatch(
    renderCourseSyllabusMarkdown(courses[0]),
    /授课教师|模拟|待指定/,
  );
  assert.match(renderCourseSyllabusMarkdown(courses[1]), /王老师/);
  const bytes = syllabusWord(
    { majorName: state.name, cycleName: cycle.name, version: state.version },
    courses,
  );
  const xml = strFromU8(unzipSync(bytes)["word/document.xml"]);
  assert.doesNotMatch(xml, /模拟|待指定/);
  assert.match(xml, /授课教师：王老师/);
  assert.equal(uploaded.teacher, "模拟");
});
