import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("自主练习先展示筛选结果，再提供生成入口", async () => {
  const page = await readFile(
    "app/(protected)/student/recommendations/page.tsx",
    "utf8",
  );
  const groupedResults = page.indexOf("<PracticeSetCenter");
  const generationHeading = page.indexOf('id="generate-practice-heading"');
  const center = await readFile(
    "components/recommendations/course-practice-center.tsx",
    "utf8",
  );
  const practiceGenerator = page.indexOf("<CoursePracticeCenter");

  assert.ok(groupedResults >= 0 && groupedResults < generationHeading);
  assert.doesNotMatch(page, /<RecommendationCard|查看下一页推荐/);
  assert.ok(generationHeading < practiceGenerator);
  assert.match(
    center,
    /<GenerateRecommendationsForm[\s\S]*?initialClassroomId=\{course.classroomId\}/,
  );
  assert.doesNotMatch(
    center,
    /高级筛选|课程目标|objectiveCode|initialObjectiveCode/u,
  );
  assert.doesNotMatch(page, /objectiveCode|initialObjectiveCode/u);
});

test("自主练习标题区不重复显示返回学习主页链接", async () => {
  const page = await readFile(
    "app/(protected)/student/recommendations/page.tsx",
    "utf8",
  );

  assert.match(page, /<StudentPageHeader[\s\S]*?title="自主练习"/);
  assert.doesNotMatch(page, /返回学习主页/);
});
