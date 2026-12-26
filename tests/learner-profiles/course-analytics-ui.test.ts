import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("学情分析按全课统计并保留课程权限与最近作业入口", async () => {
  const [
    legacyPage,
    resultsPage,
    service,
    assignmentService,
    view,
    workbench,
    navigation,
    filters,
    reporting,
  ] = await Promise.all([
    readFile(
      new URL(
        "../../app/(protected)/teacher/courses/[courseId]/analytics/page.tsx",
        import.meta.url,
      ),
      "utf8",
    ),
    readFile(
      new URL(
        "../../app/(protected)/teacher/results/page.tsx",
        import.meta.url,
      ),
      "utf8",
    ),
    readFile(
      new URL("../../services/course-analytics/service.ts", import.meta.url),
      "utf8",
    ),
    readFile(
      new URL("../../services/assignment-results/service.ts", import.meta.url),
      "utf8",
    ),
    readFile(
      new URL(
        "../../components/courses/teacher-course-analytics.tsx",
        import.meta.url,
      ),
      "utf8",
    ),
    readFile(
      new URL(
        "../../components/courses/course-objective-workbench.tsx",
        import.meta.url,
      ),
      "utf8",
    ),
    readFile(
      new URL(
        "../../components/courses/course-workspace-navigation.tsx",
        import.meta.url,
      ),
      "utf8",
    ),
    readFile(
      new URL(
        "../../components/assignment-results/overview-filters.tsx",
        import.meta.url,
      ),
      "utf8",
    ),
    readFile(
      new URL("../../services/assignments/reporting.ts", import.meta.url),
      "utf8",
    ),
  ]);

  assert.match(legacyPage, /requirePageRole\(Role\.TEACHER\)/u);
  assert.match(legacyPage, /courseIdSchema\.safeParse/u);
  assert.match(
    legacyPage,
    /redirect\("\/teacher\/results\?" \+ query\.toString\(\)\)/u,
  );
  assert.doesNotMatch(legacyPage, /query\.set\("classroomId", classroomId\)/u);
  assert.match(resultsPage, /requirePageRole\(Role\.TEACHER\)/u);
  assert.match(resultsPage, /getTeacherCourseAnalytics\(/u);
  assert.match(
    resultsPage,
    /TeacherCourseAnalyticsView[\s\S]*data=\{analytics\}/u,
  );
  assert.match(filters, /courseId: nextCourseId/u);
  assert.doesNotMatch(filters, /name="classroomId"/u);
  assert.doesNotMatch(filters, /name="section"/u);
  assert.match(resultsPage, /courseId: firstValue\(rawQuery\.courseId\)/u);
  assert.match(
    resultsPage,
    /classroomId: firstValue\(rawQuery\.classroomId\)/u,
  );
  assert.match(
    resultsPage,
    /if \(parsedQuery\.courseId && !selectedCourse\) notFound\(\)/u,
  );
  assert.match(
    resultsPage,
    /if \(parsedQuery\.classroomId && !selectedClassroom\) notFound\(\)/u,
  );
  assert.match(resultsPage, /getTeacherReportingScope/u);
  assert.match(resultsPage, /classroomId: undefined/u);
  assert.match(resultsPage, /请选择课程/u);
  assert.match(service, /where: \{ id: courseId, teacherId \}/u);
  assert.match(
    service,
    /status: "ACTIVE"[\s\S]*?classroomId \? \{ id: classroomId \} : \{\}/u,
  );
  assert.match(service, /status: MembershipStatus\.ACTIVE/u);
  assert.match(service, /teacherId,[\s\S]*?classroom: \{[\s\S]*?courseId/u);
  assert.match(
    service,
    /AssignmentStatus\.PUBLISHED[\s\S]*?AssignmentStatus\.CLOSED/u,
  );
  for (const status of ["SUBMITTED", "PENDING_REVIEW", "GRADED", "PUBLISHED"]) {
    assert.ok(reporting.includes(`"${status}"`));
  }
  assert.match(service, /calculateCourseAssignmentStatistics/u);
  assert.match(service, /assignmentStatistics,/u);
  assert.match(assignmentService, /query\.courseId/u);
  assert.match(assignmentService, /query\.classroomId/u);
  assert.match(resultsPage, /page: 1,[\s\S]*?pageSize: 5/u);
  assert.match(
    resultsPage,
    /listTeacherResultsOverview\(teacherId, query, now, true\)/u,
  );
  assert.match(
    resultsPage,
    /recentAssignments=\{recentResults\?\.items \?\? \[\]\}/u,
  );
  assert.match(resultsPage, /<h1 className="tt-h1">学情分析<\/h1>/u);
  assert.doesNotMatch(
    view,
    /assignmentParams\.set\("classroomId", classroomId\)/u,
  );
  assert.match(
    view,
    /new URLSearchParams\(\{ courseId: data\.course\.id \}\)/u,
  );
  assert.match(
    view,
    /const allAssignmentsHref = `\/teacher\/assignments\?\$\{assignmentParams\.toString\(\)\}`;/u,
  );
  assert.match(view, /href=\{withOrigin\(allAssignmentsHref\)\}/u);
  assert.match(view, /暂无已评分任务/u);
  assert.match(view, /暂无有效学生/u);
  assert.match(view, /aria-labelledby="score-trend-heading"/u);
  assert.match(view, /在线任务提交率/u);
  assert.match(view, /作业与考试得分率/u);
  assert.match(view, /学生作业与考试均分分布/u);
  assert.match(view, /未评分/u);
  assert.doesNotMatch(
    view,
    /本阶段教学待办|系统按课程建设、学习证据和结课评价|当前课程关键环节均已完成/u,
  );
  assert.match(view, /章节掌握度/u);
  assert.match(
    view,
    /<CourseAttentionConcepts[\s\S]*?concepts=\{data\.attentionConcepts\}\s+expanded/u,
  );
  assert.doesNotMatch(
    view,
    /withClassroomQuery\(courseBase \+ path, classroomId\)/u,
  );
  assert.match(view, /courseSectionHref\("\/profiles"\)/u);
  assert.match(view, /courseSectionHref\("\/gradebook"\)/u);
  assert.match(view, /courseSectionHref\("\/surveys"\)/u);
  assert.match(view, /courseSectionHref\("\/quality-report"\)/u);
  assert.match(
    view,
    /withAnalyticsOrigin\(href, \{[\s\S]*?section: data\.reportingSection/u,
  );
  assert.match(workbench, /教学质量报告/u);
  assert.match(workbench, /课程学习情况/u);
  assert.match(workbench, /课程目标达成分析/u);
  assert.match(
    workbench,
    /setAssessmentDrawerOpen\(true\)[\s\S]*?>\s*考核构成\s*<\/button>/u,
  );
  assert.match(workbench, /薄弱知识点/u);
  assert.match(workbench, /缺交\/逾期/u);
  assert.match(navigation, /title: "学情分析"/u);
  assert.match(navigation, /path: "analytics"/u);
  assert.match(navigation, /title: "结课问卷"[\s\S]*?path: "surveys"/u);
  assert.match(
    navigation,
    /title: "教学质量报告"[\s\S]*?path: "quality-report"/u,
  );
  assert.match(
    navigation,
    /group\.title === "教学管理" && path === "analytics"/u,
  );
  assert.match(navigation, /`\/teacher\/results\?courseId=/u);
});
