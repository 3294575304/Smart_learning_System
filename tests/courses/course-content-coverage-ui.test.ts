import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { CourseContentCoverage } from "../../components/courses/course-content-coverage";
import type { CourseContentCoverage as Coverage } from "../../services/courses/content-coverage";

Object.assign(globalThis, { React });

const emptyCoverage: Coverage = {
  course: { id: "course-a", name: "Python 程序设计" },
  graphVersion: null,
  syllabusVersion: 2,
  reviewVersion: "syl-1/graph-1",
  objectives: [
    { code: "OBJ-1", title: "基础语法", description: "掌握基础语法" },
    { code: "OBJ-2", title: "流程控制", description: "掌握分支循环" },
  ],
  totals: {
    conceptCount: 0,
    boundConceptCount: 0,
    evidencedConceptCount: 0,
    mappedConceptCount: 0,
    confirmedConceptCount: 0,
    derivedLinkCount: 0,
    unmappedConceptCount: 0,
    bindingRate: null,
    evidenceRate: null,
    objectiveRate: null,
  },
  chapters: [],
  gaps: [],
  objectiveGaps: [],
  pointsWithoutEvidence: [],
  canRemediate: 0,
};

function renderCoverage(
  coverage: Coverage | null,
  options: {
    open?: "gaps" | "evidence" | "all";
    showAllGaps?: boolean;
    notice?: string | null;
  } = {},
) {
  return renderToStaticMarkup(
    React.createElement(CourseContentCoverage, {
      courseId: "course-a",
      coverage,
      ...options,
    }),
  );
}

function gap(index: number) {
  return {
    conceptId: `point-${index}`,
    code: `LOOP-${index}`,
    name: `知识点 ${index}`,
    chapterName: "循环结构",
    chapterTitle: "第五章 循环结构",
    questionCount: 0,
    hasEvidence: false,
    objectiveLinks: [],
  };
}

test("课程还没有正式知识图谱时，提供图谱入口并统一命名为「内容覆盖检查」", () => {
  const html = renderCoverage(emptyCoverage);
  assert.match(html, /内容覆盖检查/);
  assert.doesNotMatch(html, /内容覆盖自检/);
  assert.match(html, /当前还没有正式知识图谱版本/);
  assert.match(
    html,
    /href="\/teacher\/courses\/course-a\/knowledge-graph\?from=course-subpage&amp;fromSubpage=content-coverage"/,
  );
});

test("正式图谱没有知识点时，展示该版本及补充指引", () => {
  const html = renderCoverage({ ...emptyCoverage, graphVersion: 2 });
  assert.match(html, /正式图谱 v2 暂无知识点/);
  assert.match(html, /添加知识点并发布图谱/);
  assert.doesNotMatch(html, /覆盖 0%/);
});

test("补题入口携带具体课程和知识点，跳转目标映射与批量关联均透传返回来源", () => {
  const html = renderCoverage({
    ...emptyCoverage,
    graphVersion: 2,
    totals: {
      ...emptyCoverage.totals,
      conceptCount: 1,
      unmappedConceptCount: 1,
      bindingRate: 0,
      evidenceRate: 0,
      objectiveRate: 0,
    },
    gaps: [gap(1)],
    objectiveGaps: [gap(1)],
  });
  assert.match(
    html,
    /href="\/teacher\/questions\/new\?courseId=course-a&amp;conceptId=point-1"/,
  );
  assert.match(
    html,
    /href="\/teacher\/courses\/course-a\/question-mapping\?from=course-subpage&amp;fromSubpage=content-coverage"/,
  );
  assert.match(
    html,
    /href="\/teacher\/courses\/course-a\/objective-map\?from=course-subpage&amp;fromSubpage=content-coverage"/,
  );
  assert.match(html, /第五章 循环结构/);
  assert.match(html, /学生评分覆盖/);
});

test("覆盖看板保留三项指标并移除考核方案及报告入口", () => {
  const html = renderCoverage({
    ...emptyCoverage,
    graphVersion: 3,
    totals: {
      conceptCount: 4,
      boundConceptCount: 3,
      sufficientConceptCount: 2,
      sufficientRate: 50,
      evidencedConceptCount: 1,
      mappedConceptCount: 3,
      confirmedConceptCount: 2,
      confirmedObjectiveRate: 50,
      derivedLinkCount: 1,
      unmappedConceptCount: 1,
      bindingRate: 75,
      evidenceRate: 25,
      objectiveRate: 75,
    },
    gaps: [gap(4)],
    objectiveGaps: [gap(4)],
  });
  assert.match(html, /75%/);
  assert.match(html, /题量充足（≥3题）：2 个（50%）/);
  assert.match(html, /OBJ 正式确认覆盖率/);
  assert.match(html, /已确认 2 · AI 推断 1 · 未映射 1/);
  assert.match(html, /学生评分覆盖/);
  assert.doesNotMatch(html, /考核方案一致性|核对考核方案|导出报告/);
  assert.match(html, /有 1 条自动推断目标待确认/);
  assert.match(html, /学生端「按目标看掌握度」仅展示教师已确认映射/);
});

test("全部知识点都已绑题时给出「已全覆盖」，且默认切到章节覆盖与分布视图", () => {
  const html = renderCoverage({
    ...emptyCoverage,
    graphVersion: 3,
    totals: {
      ...emptyCoverage.totals,
      conceptCount: 5,
      boundConceptCount: 5,
      evidencedConceptCount: 3,
      mappedConceptCount: 5,
      confirmedConceptCount: 5,
      derivedLinkCount: 0,
      unmappedConceptCount: 0,
      bindingRate: 100,
      evidenceRate: 60,
      objectiveRate: 100,
    },
    chapters: [
      {
        key: "ch-1",
        name: "循环结构",
        title: "第五章 循环结构",
        conceptCount: 5,
        boundConceptCount: 5,
        evidencedConceptCount: 3,
        totalQuestionCount: 22,
        mappedConceptCount: 5,
        confirmedConceptCount: 5,
        derivedConceptCount: 0,
        coveredObjectiveCodes: ["OBJ-2"],
      },
    ],
  });
  assert.match(html, /已全覆盖/);
  assert.match(html, /第五章 循环结构/);
  assert.match(html, /各章节知识点覆盖率/);
  assert.match(html, /各章节关联题量分布/);
  assert.match(html, /其中 2 个已绑题尚无学生作答/);
  assert.match(html, /OBJ-2/);
  // 只有绑题一根进度条，不再重复三排进度条
  assert.equal((html.match(/role="progressbar"/g) ?? []).length, 1);
});

test("页面明示「任一学生有证据」口径，并携带返回来源链接到课程画像核对", () => {
  const html = renderCoverage({
    ...emptyCoverage,
    graphVersion: 3,
    totals: {
      ...emptyCoverage.totals,
      conceptCount: 2,
      boundConceptCount: 2,
      evidencedConceptCount: 1,
      bindingRate: 100,
      evidenceRate: 50,
    },
  });
  assert.match(html, /不代表全班均已练习/);
  assert.match(
    html,
    /href="\/teacher\/courses\/course-a\/profiles\?from=course-subpage&amp;fromSubpage=content-coverage"/,
  );
  assert.match(html, /不作为教学考核依据/);
});

test("open=evidence 时激活无评分证据页签并精确链接到已绑定题目（含返回来源）", () => {
  const html = renderCoverage(
    {
      ...emptyCoverage,
      graphVersion: 2,
      totals: {
        ...emptyCoverage.totals,
        conceptCount: 2,
        boundConceptCount: 2,
        evidencedConceptCount: 1,
        bindingRate: 100,
        evidenceRate: 50,
      },
      pointsWithoutEvidence: [
        {
          conceptId: "point-loops",
          code: "LOOP",
          name: "嵌套循环",
          chapterName: "循环结构",
          chapterTitle: "第五章 循环结构",
          questionCount: 2,
          hasEvidence: false,
        },
      ],
    },
    { open: "evidence" },
  );
  assert.match(html, /aria-selected="true"[^>]*>学生评分覆盖/);
  assert.match(html, /第五章 循环结构 · 2 道有效题目/);
  assert.match(
    html,
    /href="\/teacher\/courses\/course-a\/knowledge-graph\?conceptId=point-loops&amp;from=course-subpage&amp;fromSubpage=content-coverage"/,
  );
  assert.doesNotMatch(html, /统计口径|coverage-methodology-panel/);
});

test("未绑题知识点超过首屏条数时显示分页和首屏补题入口", () => {
  const gaps = Array.from({ length: 9 }, (_, index) => gap(index + 1));
  const html = renderCoverage({
    ...emptyCoverage,
    graphVersion: 2,
    totals: {
      ...emptyCoverage.totals,
      conceptCount: 9,
      bindingRate: 0,
      evidenceRate: 0,
    },
    gaps,
  });
  assert.match(html, /下一页/);
  assert.match(
    html,
    /href="\/teacher\/questions\/new\?courseId=course-a&amp;conceptId=point-8"/,
  );
});

test("从补题流程返回时可展开全部缺口，不再折叠", () => {
  const gaps = Array.from({ length: 9 }, (_, index) => gap(index + 1));
  const html = renderCoverage(
    {
      ...emptyCoverage,
      graphVersion: 2,
      totals: {
        ...emptyCoverage.totals,
        conceptCount: 9,
        bindingRate: 0,
        evidenceRate: 0,
      },
      gaps,
    },
    { open: "gaps", showAllGaps: true },
  );
  assert.doesNotMatch(html, /下一页/);
  assert.match(
    html,
    /href="\/teacher\/questions\/new\?courseId=course-a&amp;conceptId=point-9"/,
  );
});

test("补题成功后展示回执，教师能确认「补一个算一个」", () => {
  const html = renderCoverage(
    {
      ...emptyCoverage,
      graphVersion: 2,
      totals: {
        ...emptyCoverage.totals,
        conceptCount: 1,
        boundConceptCount: 1,
        evidencedConceptCount: 0,
        bindingRate: 100,
        evidenceRate: 0,
      },
    },
    { notice: "已创建题目并绑定到「循环」，该知识点已计入覆盖。" },
  );
  assert.match(html, /role="status"/);
  assert.match(html, /已创建题目并绑定到「循环」/);
});
