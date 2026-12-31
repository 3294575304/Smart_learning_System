import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  allocationRows,
  updateAllocation,
} from "@/components/courses/syllabus-allocation";
import type { SyllabusParseOutput } from "@/services/syllabus-parsing/schemas";

test("分值表和百分比表按同一目标顺序显示，修改后保存各自的原始单位", () => {
  const draft = {
    assessmentMethod: "FORWARD_DECOMPOSITION",
    objectives: [{ code: "A" }, { code: "B" }, { code: "C" }],
    assessments: [{ code: "exam", name: "期末考试", weight: 60 }],
    objectiveAssessmentMappings: [],
    forwardAssessmentTable: {
      items: [
        {
          code: "exam",
          name: "期末考试",
          points: 60,
          objectivePoints: [39, 10.8, 10.2],
        },
      ],
      objectiveTotals: [39, 10.8, 10.2],
    },
  } as unknown as SyllabusParseOutput;
  assert.deepEqual(
    allocationRows(draft)[0]?.rates.map((n) => Math.round(n ?? 0)),
    [65, 18, 17],
  );
  updateAllocation(draft, "exam", 0, 60);
  updateAllocation(draft, "exam", 1, 23);
  assert.deepEqual(
    draft.forwardAssessmentTable?.objectiveTotals,
    [36, 13.8, 10.2],
  );
  draft.assessmentMethod = "REVERSE_MATRIX";
  updateAllocation(draft, "exam", 2, 17);
  updateAllocation(draft, "exam", 0, 60);
  assert.deepEqual(allocationRows(draft)[0]?.rates, [60, null, 17]);
  updateAllocation(draft, "exam", 1, 23);
  assert.deepEqual(allocationRows(draft)[0]?.rates, [60, 23, 17]);
});

test("教学大纲审核界面包含来源、保存、发布、脏状态和历史提示", async () => {
  const source = await readFile(
    new URL(
      "../../components/courses/course-syllabus-review-panel.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(source, /教学大纲解析与审核/u);
  assert.match(source, /第 \{ref\.page\} 页/u);
  assert.match(source, /保存审核稿/u);
  assert.match(source, /发布课程大纲结构/u);
  assert.match(source, /有未保存修改/u);
  assert.match(source, /beforeunload/u);
  assert.match(source, /当前正式版本来自旧教学大纲文件/u);
  assert.match(source, /发布后可继续配置考核方案与知识图谱/u);
  assert.match(source, /教学大纲版本历史/u);
  assert.match(source, /版本历史/u);
  assert.match(source, /解析成功/u);
  assert.match(source, /解析失败/u);
  assert.doesNotMatch(source, /历史解析稿与正式版本/u);
  assert.match(source, /实践教学项目/u);
  assert.match(source, /structure\.practiceItems\.length/u);
  assert.match(source, /实践项目学时/u);
  assert.match(source, /关联章节编码/u);
  assert.match(source, /知识点描述/u);
  assert.doesNotMatch(source, /总体比例|知识点重要程度|重要程度/u);
  assert.match(source, /展开知识点/u);
  assert.match(source, /全部展开知识点/u);
  assert.match(source, /具体内容边界、操作要点或教学要求/u);
  assert.match(source, /课程目标在各考核方式中占比/u);
  assert.match(source, /allocationRows\(structure\)/u);
  assert.doesNotMatch(source, />\s*考核内容\s*<\/th>/u);
  assert.match(source, /各考核方式占总成绩权重/u);
  assert.match(source, /<tbody[^>]*>\s*\{structure\.objectives\.map/u);
  assert.match(source, /每列的课程目标占比须合计/u);
  assert.doesNotMatch(source, />\s*分组\s*<|占该项|联动总占比/u);
  assert.match(source, /课程目标达成度计算/u);
  assert.match(source, /useState<ParseState \| null>\(null\)/u);
  assert.match(source, /useEffect\(\(\) => \{\s+void load\(\)/u);
  assert.match(source, /currentPublishedSyllabusStructureId/u);
  assert.match(source, /isCurrentReviewPublished \? "已发布" : statusLabel/u);
  assert.match(source, /const refreshed = await load\(\)/u);
  assert.doesNotMatch(source, /localStorage|sessionStorage/u);
});

test("教学大纲使用独立工作区并从课程详情提供入口", async () => {
  const page = await readFile(
    new URL(
      "../../app/(protected)/teacher/courses/[courseId]/syllabus/page.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  const courseDetail = await readFile(
    new URL(
      "../../app/(protected)/teacher/courses/[courseId]/page.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(page, /教学大纲解析与审核/u);
  assert.match(page, /CourseSyllabusCard/u);
  assert.match(page, /CourseSyllabusReviewPanel/u);
  assert.match(page, /requirePageRole\(Role\.TEACHER\)/u);
  assert.match(page, /getTeacherCourse\(teacher\.id, courseId\.data\)/u);
  assert.match(page, /ResourceNotFoundError/u);
  assert.match(courseDetail, /CourseWorkspaceNavigation/u);
  const navigation = await readFile(
    new URL(
      "../../components/courses/course-setup-checklist.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(
    courseDetail,
    /<CourseSetupChecklist\s+courseId=\{course\.id\}/u,
  );
  assert.match(navigation, /title: "教学大纲"/u);
  assert.doesNotMatch(
    navigation,
    /title: "上传教学大纲"|title: "审核并发布大纲"/u,
  );
  assert.match(navigation, /path: "syllabus"/u);
  assert.ok(navigation.includes("`/teacher/courses/${courseId}/${path}`"));
});

test("方案 A：版本历史收进标题栏右上角抽屉，展示中文化状态、时间戳与正式版只读摘要", async () => {
  const source = await readFile(
    new URL(
      "../../components/courses/course-syllabus-review-panel.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  assert.doesNotMatch(source, /历史解析稿与正式版本/u);
  assert.match(source, /aria-label="教学大纲版本历史"/u);
  assert.match(source, /版本历史/u);
  assert.match(source, /正式版本（\{state\.published\.history\.length\}）/u);
  assert.match(source, /解析记录（\{state\.history\.length\}）/u);
  assert.match(source, /parseDraftStatusMeta/u);
  assert.match(source, /解析成功/u);
  assert.match(source, /解析失败/u);
  assert.match(source, /formatHistoryTimestamp/u);
  assert.match(source, /查看摘要/u);
  assert.match(source, /快照摘要：/u);
});
