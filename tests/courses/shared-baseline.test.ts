import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { NotificationPriority } from "@prisma/client";

import {
  buildCourseSetupProgress,
  type CourseSetupInput,
} from "../../services/courses/setup-progress";
import {
  assessmentSchemeContentFingerprint,
  buildSharedAssetSyncNotification,
  canonicalJsonContentEqual,
  decideAssessmentAutoSync,
  resolveSyllabusMetadataForSharedImport,
  summarizeAssessmentStructure,
  summarizeKnowledgeGraphStructure,
  summarizeSyllabusStructure,
} from "../../services/courses/shared-baseline-helpers";

function sampleAssessment(weights: [number, number, number] = [30, 20, 50]) {
  return {
    outcomes: [
      {
        code: "CO1",
        title: "掌握基础语法",
        description: "能够编写结构化 Python 程序",
        attainmentThreshold: 60,
        sortOrder: 1,
        sourceRefs: [{ page: 1, quote: "目标1", verified: true }],
      },
    ],
    components: [
      {
        code: "REGULAR",
        name: "平时成绩",
        type: "REGULAR_PERFORMANCE",
        fullScore: 100,
        weight: weights[0],
        sourceType: "PLATFORM_ASSIGNMENT",
        sortOrder: 1,
        enabled: true,
        description: null,
        sourceRefs: [{ page: 2, verified: true }],
        mappings: [
          { objectiveCode: "CO1", allocationRate: 100, sourceRefs: [] },
        ],
        rubricBands: [],
      },
      {
        code: "LAB",
        name: "实验成绩",
        type: "COURSE_EXPERIMENT",
        fullScore: 100,
        weight: weights[1],
        sourceType: "MANUAL",
        sortOrder: 2,
        enabled: true,
        description: null,
        sourceRefs: [],
        mappings: [
          { objectiveCode: "CO1", allocationRate: 100, sourceRefs: [] },
        ],
        rubricBands: [],
      },
      {
        code: "FINAL",
        name: "期末考试",
        type: "FINAL_EXAM",
        fullScore: 100,
        weight: weights[2],
        sourceType: "MANUAL",
        sortOrder: 3,
        enabled: true,
        description: null,
        sourceRefs: [],
        mappings: [
          { objectiveCode: "CO1", allocationRate: 100, sourceRefs: [] },
        ],
        rubricBands: [],
      },
    ],
    warnings: [],
  };
}

function emptyCourseInput(
  overrides: Partial<CourseSetupInput> = {},
): CourseSetupInput {
  return {
    courseId: "course-b",
    status: "ACTIVE",
    activeClassroomCount: 0,
    activeStudentCount: 0,
    syllabus: null,
    publishedSyllabus: null,
    graph: null,
    assessment: null,
    sharedBaseline: {
      syllabus: {
        structureId: "pub-syl-1",
        syllabusId: "syl-1",
        versionNumber: 2,
        sourceCourseId: "course-a",
        sourceCourseName: "Python 程序设计",
        sourceTerm: "2026-2027-1",
        teacherName: "张老师",
        originalFileName: "python-syllabus.pdf",
        updatedAt: "2026-12-01T08:00:00.000Z",
        objectiveCount: 4,
        chapterCount: 6,
        assessmentCount: 3,
      },
      assessment: {
        schemeId: "pub-scheme-1",
        versionNumber: 1,
        sourceCourseId: "course-a",
        sourceCourseName: "Python 程序设计",
        sourceTerm: "2026-2027-1",
        teacherName: "张老师",
        updatedAt: "2026-12-01T08:10:00.000Z",
        componentSummary: "平时成绩 30% · 实验成绩 20% · 期末考试 50%",
        components: [
          { name: "平时成绩", weight: 30 },
          { name: "实验成绩", weight: 20 },
          { name: "期末考试", weight: 50 },
        ],
      },
      knowledgeGraph: {
        graphVersionId: "pub-graph-1",
        versionNumber: 2,
        sourceCourseId: "course-a",
        sourceCourseName: "Python 程序设计",
        sourceTerm: "2026-2027-1",
        teacherName: "张老师",
        updatedAt: "2026-12-01T08:20:00.000Z",
        chapterCount: 6,
        knowledgePointCount: 42,
        edgeCount: 54,
        confirmedBindingCount: 38,
      },
    },
    ...overrides,
  };
}

test("考核方案内容指纹忽略来源引用差异，但精确检测权重微调", () => {
  const base = sampleAssessment([30, 20, 50]);
  const sameContentDifferentRef = sampleAssessment([30, 20, 50]);
  sameContentDifferentRef.outcomes[0].sourceRefs = [];
  const customized = sampleAssessment([20, 30, 50]);

  assert.equal(
    assessmentSchemeContentFingerprint(base),
    assessmentSchemeContentFingerprint(sameContentDifferentRef),
  );
  assert.notEqual(
    assessmentSchemeContentFingerprint(base),
    assessmentSchemeContentFingerprint(customized),
  );
  assert.equal(canonicalJsonContentEqual({ a: 1, b: 2 }, { b: 2, a: 1 }), true);
});

test("考核方案自动同步策略：未改权重且无台账时自动追加同步，自定义权重或有台账时受保护仅通知", () => {
  const base = sampleAssessment([30, 20, 50]);
  const customized = sampleAssessment([20, 30, 50]);

  assert.deepEqual(
    decideAssessmentAutoSync({
      targetSharedFromSchemeId: "scheme-a-v1",
      targetStructureJson: base,
      sourceBaseStructureJson: base,
      hasGradebooks: false,
    }),
    { action: "AUTO_SYNC" },
  );

  assert.deepEqual(
    decideAssessmentAutoSync({
      targetSharedFromSchemeId: "scheme-a-v1",
      targetStructureJson: customized,
      sourceBaseStructureJson: base,
      hasGradebooks: false,
    }),
    { action: "NOTIFY_CUSTOMIZED", reason: "CUSTOMIZED_WEIGHTS" },
  );

  assert.deepEqual(
    decideAssessmentAutoSync({
      targetSharedFromSchemeId: "scheme-a-v1",
      targetStructureJson: base,
      sourceBaseStructureJson: base,
      hasGradebooks: true,
    }),
    { action: "NOTIFY_CUSTOMIZED", reason: "GRADEBOOK_EXISTS" },
  );

  assert.deepEqual(
    decideAssessmentAutoSync({
      targetSharedFromSchemeId: null,
      targetStructureJson: base,
      sourceBaseStructureJson: null,
      hasGradebooks: false,
    }),
    { action: "NOTIFY_CUSTOMIZED", reason: "INDEPENDENT_SCHEME" },
  );
});

test("共享资产摘要与页数元数据回退解析准确", () => {
  const syl = summarizeSyllabusStructure({
    objectives: [{ code: "CO1" }, { code: "CO2" }],
    chapters: [{ code: "CH1" }, { code: "CH2" }, { code: "CH3" }],
    assessments: [{ code: "A1" }],
  });
  assert.deepEqual(syl, {
    objectiveCount: 2,
    chapterCount: 3,
    assessmentCount: 1,
  });

  const assess = summarizeAssessmentStructure(sampleAssessment([30, 20, 50]));
  assert.equal(
    assess.componentSummary,
    "平时成绩 30% · 实验成绩 20% · 期末考试 50%",
  );

  const graph = summarizeKnowledgeGraphStructure({
    nodes: [
      { type: "COURSE" },
      { type: "CHAPTER" },
      { type: "CHAPTER" },
      { type: "KNOWLEDGE_POINT" },
      { type: "KNOWLEDGE_POINT" },
      { type: "KNOWLEDGE_POINT" },
    ],
    edges: [{}, {}, {}, {}],
  });
  assert.deepEqual(graph, {
    chapterCount: 2,
    knowledgePointCount: 3,
    edgeCount: 4,
  });

  const fallbackMeta = resolveSyllabusMetadataForSharedImport(null, {
    courseInfo: { sourceRefs: [{ page: 4 }] },
    objectives: [{ sourceRefs: [{ page: 7 }] }],
  });
  assert.equal(fallbackMeta.pageCount, 7);
});

test("站内同步通知区分普通自动同步与重要自定义保护提醒，并具备确定性去重键", () => {
  const autoSynced = buildSharedAssetSyncNotification({
    assetType: "syllabus",
    mode: "AUTO_SYNCED",
    courseName: "Python 程序设计",
    targetCourseId: "course-b",
    updaterName: "张老师",
    sourceVersionNumber: 3,
    targetVersionNumber: 2,
    sourceAssetId: "pub-syl-3",
  });
  assert.equal(autoSynced.priority, NotificationPriority.NORMAL);
  assert.equal(autoSynced.actionUrl, "/teacher/courses/course-b/syllabus");
  assert.equal(
    autoSynced.deduplicationKey,
    "shared-sync:syllabus:pub-syl-3:course-b",
  );
  assert.match(autoSynced.content, /历史版本/);

  const protectedNotif = buildSharedAssetSyncNotification({
    assetType: "assessment",
    mode: "CUSTOMIZED_PROTECTED",
    courseName: "Python 程序设计",
    targetCourseId: "course-b",
    updaterName: "张老师",
    sourceVersionNumber: 2,
    sourceAssetId: "pub-scheme-2",
    extraSummary: "平时成绩 35% · 实验成绩 15% · 期末考试 50%",
    protectedReason: "CUSTOMIZED_WEIGHTS",
  });
  assert.equal(protectedNotif.priority, NotificationPriority.IMPORTANT);
  assert.equal(
    protectedNotif.actionUrl,
    "/teacher/courses/course-b/assessment-scheme",
  );
  assert.match(protectedNotif.title, /未自动覆盖/);
  assert.match(protectedNotif.content, /已自定义/);
});

test("存在同校共享资产时仍完整保留 4 步开课引导，仅切换提示与微标，班级步骤保持独立", () => {
  const initial = buildCourseSetupProgress(emptyCourseInput());
  assert.equal(initial.completedCount, 0);
  assert.equal(initial.totalCount, 4);
  assert.equal(initial.needsInitialOnboarding, true);
  assert.equal(initial.nextStep?.id, "syllabus");

  const sylStep = initial.steps.find((s) => s.id === "syllabus");
  const classStep = initial.steps.find((s) => s.id === "classrooms");
  const assessStep = initial.steps.find((s) => s.id === "assessment");
  const graphStep = initial.steps.find((s) => s.id === "graph");

  assert.equal(sylStep?.state, "pending");
  assert.equal(sylStep?.action, "核对已有大纲");
  assert.equal(sylStep?.sharedAsset?.badgeLabel, "已有共享大纲");
  assert.match(sylStep?.detail ?? "", /张老师.*第 2 版/);

  assert.equal(classStep?.state, "pending");
  assert.equal(classStep?.sharedAsset, undefined);

  assert.equal(assessStep?.state, "blocked");
  assert.equal(assessStep?.sharedAsset?.badgeLabel, "已有共享方案");
  assert.equal(graphStep?.state, "blocked");
  assert.equal(graphStep?.sharedAsset?.badgeLabel, "已有共享图谱");

  // 发布本课大纲后，考核方案和知识图谱变为 pending 且按钮切换为核对入口
  const afterSyllabus = buildCourseSetupProgress(
    emptyCourseInput({
      syllabus: { id: "syl-b-1", versionNumber: 1, parseStatus: "SUCCEEDED" },
      publishedSyllabus: {
        id: "pub-syl-b-1",
        syllabusId: "syl-b-1",
        versionNumber: 1,
        graphDraftStatus: null,
      },
    }),
  );
  assert.equal(afterSyllabus.completedCount, 1);
  const sylAfter = afterSyllabus.steps.find((s) => s.id === "syllabus");
  const assessAfter = afterSyllabus.steps.find((s) => s.id === "assessment");
  const graphAfter = afterSyllabus.steps.find((s) => s.id === "graph");
  assert.equal(sylAfter?.state, "complete");
  assert.equal(sylAfter?.sharedAsset, null);
  assert.equal(assessAfter?.state, "pending");
  assert.equal(assessAfter?.action, "核对考核方案");
  assert.equal(graphAfter?.state, "pending");
  assert.equal(graphAfter?.action, "核对知识图谱");
});

test("前端新建课程弹窗、引导页与三大工作区均已接入共享资产入口", () => {
  const root = process.cwd();
  const formSrc = readFileSync(
    path.join(root, "components/courses/course-form.tsx"),
    "utf8",
  );
  const onboardingSrc = readFileSync(
    path.join(root, "components/courses/course-empty-onboarding.tsx"),
    "utf8",
  );
  const syllabusPageSrc = readFileSync(
    path.join(
      root,
      "app/(protected)/teacher/courses/[courseId]/syllabus/page.tsx",
    ),
    "utf8",
  );
  const assessmentPageSrc = readFileSync(
    path.join(
      root,
      "app/(protected)/teacher/courses/[courseId]/assessment-scheme/page.tsx",
    ),
    "utf8",
  );
  const graphPageSrc = readFileSync(
    path.join(
      root,
      "app/(protected)/teacher/courses/[courseId]/knowledge-graph/page.tsx",
    ),
    "utf8",
  );

  const syllabusCardSrc = readFileSync(
    path.join(root, "components/courses/course-syllabus-card.tsx"),
    "utf8",
  );
  const assessmentWorkspaceSrc = readFileSync(
    path.join(root, "components/courses/assessment-scheme-workspace.tsx"),
    "utf8",
  );
  const graphWorkspaceSrc = readFileSync(
    path.join(root, "components/courses/knowledge-graph-workspace.tsx"),
    "utf8",
  );
  const sharedBaselineServiceSrc = readFileSync(
    path.join(root, "services/courses/shared-baseline.ts"),
    "utf8",
  );

  assert.match(formSrc, /shared-summary/);
  assert.match(formSrc, /本校已有共享课程资产/);
  assert.match(onboardingSrc, /sharedAsset/);

  // 打开大纲页只读取候选，不自动创建文件或草稿
  assert.doesNotMatch(
    syllabusPageSrc,
    /ensureSharedSyllabusPreloadedForCourse|importSharedSyllabusToCourse/,
  );
  assert.match(syllabusPageSrc, /sharedSyllabus=/);
  assert.doesNotMatch(syllabusPageSrc, /<SharedCourseAssetBanner/);
  assert.match(assessmentPageSrc, /ensureSharedAssessmentPreloadedForCourse/);
  assert.match(assessmentPageSrc, /sharedBaseline\?\.assessment/);
  assert.match(graphPageSrc, /ensureSharedKnowledgeGraphPreloadedForCourse/);
  assert.match(graphPageSrc, /sharedBaseline\?\.knowledgeGraph/);

  assert.match(syllabusCardSrc, /共享大纲已载入 · 待审核发布/);
  assert.match(syllabusCardSrc, /variant="inline"/);
  for (const workspaceSrc of [assessmentWorkspaceSrc, graphWorkspaceSrc]) {
    assert.match(workspaceSrc, /同校共享预载 · 待审核发布/);
    assert.match(workspaceSrc, /variant="inline"/);
  }
  assert.match(sharedBaselineServiceSrc, /onlyWhenEmpty/);
  assert.match(sharedBaselineServiceSrc, /localLink/);
});

test("共享来源必须处于有效状态且与目标课程同名", async () => {
  const { isMatchingCourseSource: match } =
    await import("../../services/courses/shared-source");
  assert.equal(match({ name: "555", status: "ARCHIVED" }, "C语言"), false);
  assert.equal(match({ name: "C语言", status: "ARCHIVED" }, "C语言"), false);
  assert.equal(match({ name: "Python", status: "ACTIVE" }, "C语言"), false);
  assert.equal(match({ name: "Ｃ 语言", status: "ACTIVE" }, "C语言"), true);
});
