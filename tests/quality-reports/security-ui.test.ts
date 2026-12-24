import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("报告接口强制教师身份、课程归属和私有无缓存下载", async () => {
  const [collectionRoute, downloadRoute, reviewRoute, service] =
    await Promise.all([
      readFile(
        "app/api/teacher/courses/[courseId]/quality-reports/route.ts",
        "utf8",
      ),
      readFile(
        "app/api/teacher/courses/[courseId]/quality-reports/[reportId]/download/route.ts",
        "utf8",
      ),
      readFile(
        "app/api/teacher/courses/[courseId]/quality-reports/[reportId]/review/route.ts",
        "utf8",
      ),
      readFile("services/quality-reports/service.ts", "utf8"),
    ]);
  assert.match(
    collectionRoute,
    /requireAuthenticatedUser\(\[Role\.TEACHER\]\)/u,
  );
  assert.ok(downloadRoute.includes('"Cache-Control": "private, no-store"'));
  assert.match(reviewRoute, /requireAuthenticatedUser\(\[Role\.TEACHER\]\)/u);
  // 下载前必须按归属取报告：课程报告查课程归属，独立报告查发起人，两条分支都不能少。
  assert.match(
    service,
    /where: \{[\s\S]{0,200}?id: reportId,[\s\S]{0,80}?courseId,[\s\S]{0,200}?course: \{ teacherId \}/u,
  );
  assert.match(service, /requestedById: teacherId/u);
  assert.match(service, /isolatedFromFormalGradebook: true/u);
  assert.match(service, /QUALITY_REPORT_DOWNLOADED/u);
});

test("两个入口分别说明成绩来源和导入影响，共用报告审核与下载流程", async () => {
  const [course, standalone, editor] = await Promise.all(
    ["quality-report-workspace", "standalone-workspace", "review-editor"].map(
      (name) => readFile("components/quality-reports/" + name + ".tsx", "utf8"),
    ),
  );
  const flow = await readFile(
    "components/quality-reports/report-flow.tsx",
    "utf8",
  );
  assert.match(flow, /数据核对/u);
  assert.doesNotMatch(course, /无需发布即可出报告|确认正文即可下载正式 Word/u);
  assert.doesNotMatch(editor, /四项内容核对/u);
  assert.match(course, /boundGradebook\?\.gradeSummary/u);
  assert.match(course, /关联问卷|学生评价|问卷/u);
  assert.ok(standalone.includes("上传成绩文件"));
  assert.match(standalone, /上传数据仅用于本次报告，不影响平台既有成绩/u);
  for (const source of [course, standalone]) {
    for (const token of [
      "progress",
      "生成失败",
      "<ReviewEditor",
      "进入审核",
      "下载正式 DOCX",
      "下载成绩工作簿",
    ]) {
      assert.ok(source.includes(token), token);
    }
  }
  for (const token of [
    "AI 分析初稿",
    "全文预览",
    "确认全文并生成正式 DOCX",
    "全文审核已完成",
    "完成并查看生成记录",
    "download?artifact=docx",
  ]) {
    assert.ok(editor.includes(token), token);
  }
});

test("审核统计只返回班级汇总数值", async () => {
  const { reviewStats } =
    await import("../../services/quality-reports/review-stats");
  assert.equal(reviewStats(null), null);
  assert.deepEqual(
    reviewStats({
      mean: 0,
      passRate: 0,
      excellentRate: null,
      participantCount: 10,
      students: [{ name: "示例" }],
    }),
    { mean: 0, passRate: 0, excellentRate: null, participantCount: 10 },
  );
});
