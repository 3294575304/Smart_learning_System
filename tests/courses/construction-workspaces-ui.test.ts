import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { evaluateAssessmentSchemeReadiness } from "../../components/courses/assessment-scheme-readiness";
import { CourseEmptyOnboarding } from "../../components/courses/course-empty-onboarding";
import { CourseSetupSubpageStepper } from "../../components/courses/course-setup-guide-controls";
import { buildCourseSetupProgress } from "../../services/courses/setup-progress";
import {
  publishableAssessmentSchemeSchema,
  type AssessmentSchemeStructure,
} from "../../services/assessment-schemes/schemas";

Object.assign(globalThis, { React });

function validAssessmentStructure(): AssessmentSchemeStructure {
  return {
    calculationMethod: "REVERSE_MATRIX",
    warnings: [],
    outcomes: [
      {
        code: "OBJ-1",
        title: "目标 1",
        description: "掌握基础语法",
        attainmentThreshold: 60,
        sortOrder: 1,
        sourceRefs: [],
      },
      {
        code: "OBJ-2",
        title: "目标 2",
        description: "完成工程实践",
        attainmentThreshold: 65,
        sortOrder: 2,
        sourceRefs: [],
      },
    ],
    components: [
      {
        code: "CMP-1",
        name: "平时作业",
        type: "COURSE_ASSIGNMENT",
        fullScore: 100,
        weight: 40,
        sourceType: "PLATFORM_ASSIGNMENT",
        assignmentAggregationConfirmed: true,
        sortOrder: 1,
        enabled: true,
        description: null,
        sourceRefs: [],
        rubricBands: [],
        mappings: [
          { objectiveCode: "OBJ-1", allocationRate: 60, sourceRefs: [] },
          { objectiveCode: "OBJ-2", allocationRate: 40, sourceRefs: [] },
        ],
      },
      {
        code: "CMP-2",
        name: "期末考试",
        type: "FINAL_EXAM",
        fullScore: 100,
        weight: 60,
        sourceType: "MANUAL",
        sortOrder: 2,
        enabled: true,
        description: null,
        sourceRefs: [],
        rubricBands: [],
        mappings: [
          { objectiveCode: "OBJ-1", allocationRate: 50, sourceRefs: [] },
          { objectiveCode: "OBJ-2", allocationRate: 50, sourceRefs: [] },
        ],
      },
    ],
  };
}

test("考核方案实时就绪校验覆盖总权重 100%、目标比例合计、停用项排除与正向分解限制", () => {
  const valid = evaluateAssessmentSchemeReadiness(validAssessmentStructure());
  assert.equal(valid.ready, true);
  assert.equal(valid.weightValid, true);
  assert.equal(valid.totalWeight, 100);
  assert.equal(valid.blockingIssues.length, 0);

  const legacyUnconfirmed = validAssessmentStructure();
  legacyUnconfirmed.thresholdConfirmed = false;
  assert.equal(
    evaluateAssessmentSchemeReadiness(legacyUnconfirmed).ready,
    true,
  );

  // 总评权重不足 100% 时给出精确差额
  const underWeight = validAssessmentStructure();
  underWeight.components[0]!.weight = 30;
  const underResult = evaluateAssessmentSchemeReadiness(underWeight);
  assert.equal(underResult.ready, false);
  assert.equal(underResult.weightValid, false);
  assert.equal(underResult.totalWeight, 90);
  assert.equal(underResult.weightDelta, 10);
  assert.match(underResult.blockingIssues[0] ?? "", /还差 10%/u);
  assert.equal(
    underResult.blockingItems[0]?.targetId,
    "assessment-weight-summary",
  );

  // 停用项目不计入总评权重与阻断项
  const withDisabled = validAssessmentStructure();
  withDisabled.components.push({
    code: "CMP-3",
    name: "停用项",
    type: "REGULAR_PERFORMANCE",
    fullScore: null,
    weight: 50,
    sourceType: null,
    sortOrder: 3,
    enabled: false,
    description: null,
    sourceRefs: [],
    rubricBands: [],
    mappings: [
      { objectiveCode: "OBJ-1", allocationRate: null, sourceRefs: [] },
    ],
  });
  const disabledResult = evaluateAssessmentSchemeReadiness(withDisabled);
  assert.equal(disabledResult.ready, true);
  assert.equal(disabledResult.totalWeight, 100);
  assert.equal(disabledResult.enabledCount, 2);

  // 单项课程目标比例合计不为 100% 时阻断
  const badMapping = validAssessmentStructure();
  badMapping.components[0]!.mappings[1]!.allocationRate = 20;
  const badMappingResult = evaluateAssessmentSchemeReadiness(badMapping);
  assert.equal(badMappingResult.ready, false);
  assert.equal(badMappingResult.componentStates[0]!.mappingTotal, 80);
  assert.equal(badMappingResult.componentStates[0]!.mappingValid, false);

  const forward = validAssessmentStructure();
  forward.calculationMethod = "FORWARD_DECOMPOSITION";
  forward.thresholdConfirmed = false;
  const forwardResult = evaluateAssessmentSchemeReadiness(forward);
  assert.equal(forwardResult.ready, true);
  assert.equal(
    publishableAssessmentSchemeSchema.safeParse(forward).success,
    true,
  );
  assert.ok(
    forwardResult.blockingIssues.every((item) => !/勾选确认/.test(item)),
  );
});

test("正向分解允许平时表现和期末考试分别使用平台来源", () => {
  const structure = validAssessmentStructure();
  structure.calculationMethod = "FORWARD_DECOMPOSITION";
  const [regular, exam] = structure.components;
  assert.ok(regular && exam);
  regular.type = "REGULAR_PERFORMANCE";
  regular.sourceType = "PLATFORM_DATA";
  regular.assignmentAggregationConfirmed = undefined;
  exam.sourceType = "PLATFORM_ASSIGNMENT";
  assert.equal(evaluateAssessmentSchemeReadiness(structure).ready, false);
  assert.equal(
    publishableAssessmentSchemeSchema.safeParse(structure).success,
    false,
  );
  regular.platformDataMode = "ATTENDANCE";
  assert.equal(evaluateAssessmentSchemeReadiness(structure).ready, true);
  assert.equal(
    publishableAssessmentSchemeSchema.safeParse(structure).success,
    true,
  );
});

test("平时成绩使用平台数据时须选择具体内容后才能发布", () => {
  const structure = validAssessmentStructure();
  structure.components[0]!.type = "REGULAR_PERFORMANCE";
  structure.components[0]!.sourceType = "PLATFORM_DATA";
  structure.components[0]!.assignmentAggregationConfirmed = undefined;

  assert.equal(evaluateAssessmentSchemeReadiness(structure).ready, false);
  assert.equal(
    publishableAssessmentSchemeSchema.safeParse(structure).success,
    false,
  );

  structure.components[0]!.platformDataMode = "ATTENDANCE";
  assert.equal(evaluateAssessmentSchemeReadiness(structure).ready, true);
  assert.equal(
    publishableAssessmentSchemeSchema.safeParse(structure).success,
    true,
  );
});

test("空课程引导页与子页步骤条严格采用「教学大纲 → 创建班级 → 考核方案 → 知识图谱」顺序", () => {
  const progress = buildCourseSetupProgress({
    courseId: "course-order",
    status: "ACTIVE",
    activeClassroomCount: 0,
    activeStudentCount: 0,
    syllabus: null,
    publishedSyllabus: null,
    graph: null,
    assessment: null,
  });

  const onboardingHtml = renderToStaticMarkup(
    React.createElement(CourseEmptyOnboarding, {
      courseId: "course-order",
      courseName: "数据结构",
      progress,
    }),
  );
  const idxSyllabus = onboardingHtml.indexOf(
    "/teacher/courses/course-order/syllabus",
  );
  const idxClassrooms = onboardingHtml.indexOf(
    "/teacher/courses/course-order/classrooms",
  );
  const idxAssessment = onboardingHtml.indexOf(
    "/teacher/courses/course-order/assessment-scheme",
  );
  const idxGraph = onboardingHtml.indexOf(
    "/teacher/courses/course-order/knowledge-graph",
  );
  assert.ok(idxSyllabus > 0);
  assert.ok(idxSyllabus < idxClassrooms);
  assert.ok(idxClassrooms < idxAssessment);
  assert.ok(idxAssessment < idxGraph);
  assert.doesNotMatch(onboardingHtml, /解锁/u);
  assert.match(onboardingHtml, /课堂互动/u);
  assert.match(onboardingHtml, /题库与 AI 出题/u);
  assert.match(onboardingHtml, /下一步：01 教学大纲/u);

  // 3/4 仅剩 02 创建课程班级时，不再过时提示“继续配置考核方案”
  const almostDone = buildCourseSetupProgress({
    courseId: "course-order",
    status: "ACTIVE",
    activeClassroomCount: 0,
    activeStudentCount: 0,
    syllabus: { id: "s1", versionNumber: 1, parseStatus: "SUCCEEDED" },
    publishedSyllabus: {
      id: "ps1",
      syllabusId: "s1",
      versionNumber: 1,
      graphDraftStatus: "SUCCEEDED",
    },
    graph: {
      id: "g1",
      sourceSyllabusStructureId: "ps1",
      versionNumber: 1,
    },
    assessment: {
      sourcePublishedSyllabusStructureId: "ps1",
      versionNumber: 1,
    },
  });
  const almostDoneHtml = renderToStaticMarkup(
    React.createElement(CourseEmptyOnboarding, {
      courseId: "course-order",
      courseName: "数据结构",
      progress: almostDone,
    }),
  );
  assert.match(almostDoneHtml, /aria-valuenow="3"/u);
  assert.match(almostDoneHtml, /下一步：02 授课班级/u);
  assert.match(almostDoneHtml, /关联已有班级/u);
  assert.doesNotMatch(almostDoneHtml, /并继续配置考核方案/u);

  const stepperHtml = renderToStaticMarkup(
    React.createElement(CourseSetupSubpageStepper, {
      courseId: "course-order",
      currentStepId: "syllabus",
      progress,
    }),
  );
  const links = [
    ...stepperHtml.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/gu),
  ].filter(([, href]) => href.startsWith("/teacher/courses/course-order/"));
  assert.deepEqual(
    links.slice(0, 4).map(([, href]) => href.split("/").at(-1)),
    ["syllabus", "classrooms", "assessment-scheme", "knowledge-graph"],
  );
  assert.match(links[0][0], /aria-current="step"/u);
  assert.match(links[1][2], /授课班级/u);
});

test("四个建设工作区均已修复关键轮询、脏状态、刷新、统一弹窗与定位缺陷", async () => {
  const [
    syllabusCard,
    syllabusReview,
    classroomManager,
    graphWorkspace,
    assessmentWorkspace,
  ] = await Promise.all([
    readFile(
      new URL(
        "../../components/courses/course-syllabus-card.tsx",
        import.meta.url,
      ),
      "utf8",
    ),
    readFile(
      new URL(
        "../../components/courses/course-syllabus-review-panel.tsx",
        import.meta.url,
      ),
      "utf8",
    ),
    readFile(
      new URL(
        "../../components/courses/course-classroom-manager.tsx",
        import.meta.url,
      ),
      "utf8",
    ),
    readFile(
      new URL(
        "../../components/courses/knowledge-graph-workspace.tsx",
        import.meta.url,
      ),
      "utf8",
    ),
    readFile(
      new URL(
        "../../components/courses/assessment-scheme-workspace.tsx",
        import.meta.url,
      ),
      "utf8",
    ),
  ]);

  // 四个建设工作区彻底移除浏览器原生 window.confirm，改用统一 ConfirmDialog
  for (const source of [
    syllabusCard,
    syllabusReview,
    classroomManager,
    graphWorkspace,
    assessmentWorkspace,
  ]) {
    assert.doesNotMatch(source, /window\.confirm/u);
  }

  // 01 教学大纲：拖拽上传、无大纲 409 优雅空态、静默轮询防闪烁、发布后刷新步骤条、分段锚点导航、自适应简介与清晰表头、发布不变灰
  assert.match(syllabusCard, /onDrop=/u);
  assert.match(syllabusCard, /formatFileTypeLabel/u);
  assert.match(syllabusCard, /ConfirmDialog/u);
  assert.match(syllabusReview, /noSyllabusYet/u);
  assert.match(syllabusReview, /void load\(true\)/u);
  assert.match(syllabusReview, /router\.refresh\(\)/u);
  assert.match(syllabusReview, /aria-label="大纲审核分段导航"/u);
  assert.match(syllabusReview, /展开更多属性/u);
  assert.doesNotMatch(
    syllabusReview,
    /联动总占比|derivedShare|>\s*自动联动\s*</u,
  );
  assert.match(syllabusReview, /每列的课程目标占比须合计/u);
  assert.match(syllabusReview, /syncDerivedOverallRates\(structure\)/u);
  assert.match(syllabusReview, /去定位/u);
  assert.match(syllabusReview, /id="syllabus-review-navigation"/u);
  assert.doesNotMatch(syllabusReview, /CourseFeatureGuide/u);
  assert.doesNotMatch(syllabusReview, /data-guide-target="syllabus-side-nav"/u);
  assert.doesNotMatch(
    syllabusReview,
    /sticky top-\[calc\(var\(--dashboard-header-height/u,
  );
  assert.doesNotMatch(syllabusReview, /sticky bottom-3 z-20 mr-16/u);
  assert.doesNotMatch(assessmentWorkspace, /sticky bottom-3 z-20 mr-16/u);
  assert.match(syllabusReview, /AutoResizeTextarea/u);
  assert.match(syllabusReview, /4\. 实践教学项目/u);
  assert.match(syllabusReview, /<span>项目编码<\/span>/u);
  assert.match(syllabusReview, /<span>实践项目名称<\/span>/u);
  assert.match(syllabusReview, /<span>建议学时<\/span>/u);
  assert.match(syllabusReview, /<span>关联章节编码<\/span>/u);
  assert.match(syllabusReview, /materialTypeLabel/u);
  assert.match(syllabusReview, /ConfirmDialog/u);
  assert.match(syllabusReview, /确认已审核，保存并发布/u);
  assert.match(syllabusReview, /下一步：创建课程班级/u);

  // 02 课程班级：导入学生名单后自动切换为引导新建其他班级或下一步配置考核方案
  assert.match(classroomManager, /recentClassroom\.studentCount > 0/u);
  assert.match(classroomManager, /继续新建其他班级/u);

  // 03 考核方案：安全 requestApi、脏状态与离页保护、统一弹窗、实时权重合计、缺项精准定位、保存并发布、发布后刷新步骤条
  assert.match(assessmentWorkspace, /requestApi/u);
  assert.match(assessmentWorkspace, /beforeunload/u);
  assert.match(assessmentWorkspace, /ConfirmDialog/u);
  assert.match(assessmentWorkspace, /jumpToTarget/u);
  assert.match(assessmentWorkspace, /去定位/u);
  assert.match(assessmentWorkspace, /去完善/u);
  assert.match(assessmentWorkspace, /总评权重 \{readiness\.totalWeight\}%/u);
  assert.match(assessmentWorkspace, /保存并发布正式方案/u);
  assert.match(assessmentWorkspace, /router\.refresh\(\)/u);
  assert.match(assessmentWorkspace, /前往发布教学大纲/u);
  assert.match(assessmentWorkspace, /下一步：生成知识图谱/u);

  // 04 知识图谱：静默轮询不覆盖未保存编辑、保存前清错、发布后刷新步骤条、右侧三栏检查器、关系表头与统一弹窗
  assert.match(graphWorkspace, /dirtyRef\.current/u);
  assert.match(graphWorkspace, /silent: true/u);
  assert.match(graphWorkspace, /router\.refresh\(\)/u);
  assert.match(graphWorkspace, /lg:grid-cols-\[15rem_minmax\(0,1fr\)\]/u);
  assert.match(graphWorkspace, /ConfirmDialog/u);
  assert.match(graphWorkspace, /AutoResizeTextarea/u);
  assert.match(graphWorkspace, /<span>关系类型<\/span>/u);
  assert.match(graphWorkspace, /<span>起点知识点<\/span>/u);
  assert.match(graphWorkspace, /前往发布教学大纲/u);
  assert.match(graphWorkspace, /stepLabel="4 \/ 4"/u);
});

test("全平台文件上传组件均支持拖拽上传", async () => {
  const uploaderPaths = [
    "../../components/courses/course-syllabus-card.tsx",
    "../../components/courses/course-roster-import-wizard.tsx",
    "../../components/courses/gradebook-workspace.tsx",
    "../../components/exams/paper-upload.tsx",
    "../../components/questions/question-bulk-import.tsx",
    "../../components/questions/ai-question-workspace.tsx",
    "../../components/assignments/assignment-form.tsx",
    "../../components/assignments/submission-attachments.tsx",
    "../../components/quality-reports/quality-report-template-picker.tsx",
    "../../components/quality-reports/quality-report-workspace.tsx",
    "../../components/quality-reports/standalone-workspace.tsx",
    "../../components/questions/import/question-file-import.tsx",
    "../../components/admin/course-category-import-dialog.tsx",
    "../../components/admin/system-config/school-binding-settings.tsx",
  ];
  for (const relativePath of uploaderPaths) {
    const source = await readFile(
      new URL(relativePath, import.meta.url),
      "utf8",
    );
    assert.match(
      source,
      /FileDropzone|AttachmentDropZone|onDrop=/u,
      `${relativePath} 应支持拖拽上传`,
    );
  }
});
