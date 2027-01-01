import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { PrismaClient, type Role } from "@prisma/client";
import { SESSION_COOKIE_NAME } from "@/services/auth/constants";
import {
  verifyStandaloneSyllabusReference,
  STANDALONE_SYLLABUS_JOB_TYPE,
} from "@/services/quality-reports/standalone-syllabus";
import { assertIsolatedIntegrationEnvironment } from "../integration/database";
import { verifySupervision } from "./supervision-http";
import type { SchoolGovernanceOverview } from "@/services/accreditation/school-overview-types";
import type { readAccreditation } from "@/services/accreditation/service";
import { collegeTasks } from "@/components/accreditation/college-review-inbox";
import type { ReviewDiff } from "@/services/accreditation/review-comparison";
import { compareRequirements } from "@/services/accreditation/reference-report";
import {
  resultSide,
  storedChoices,
} from "@/services/accreditation/cohort-results";

assertIsolatedIntegrationEnvironment("HTTP_INTEGRATION_SCHEMA");
const db = new PrismaClient();
const port = Number(process.env.ACCREDITATION_HTTP_TEST_PORT ?? 13491);
const origin = "http://127.0.0.1:" + port;
const api = "/api/accreditation";
type Payload = Awaited<ReturnType<typeof readAccreditation>>;

async function session(userId: string) {
  const token = randomBytes(32).toString("base64url");
  await db.authSession.create({
    data: {
      userId,
      tokenHash: createHash("sha256").update(token).digest("hex"),
      expiresAt: new Date(Date.now() + 300000),
    },
  });
  return SESSION_COOKIE_NAME + "=" + token;
}

async function request<T = { id: string }>(
  cookie: string,
  body?: unknown,
  status = 200,
  path = api,
): Promise<T> {
  const response = await fetch(origin + path, {
    method: body ? "POST" : "GET",
    headers: { cookie, origin, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const result = await response.json();
  assert.equal(
    response.status,
    status,
    path + " " + (result.error ?? "unexpected response"),
  );
  assert.equal(result.success, status === 200);
  return result.data;
}

async function createResultSource(
  teacherId: string,
  courseId: string,
  studentId: string,
) {
  const common = {
    courseId,
    structureJson: {},
    sourceFingerprint: "a".repeat(64),
  };
  const draft = await db.assessmentSchemeDraft.create({
    data: { ...common, createdById: teacherId },
  });
  const review = await db.assessmentSchemeReviewRevision.create({
    data: {
      ...common,
      draftId: draft.id,
      editedById: teacherId,
      revisionNumber: 1,
    },
  });
  const scheme = await db.publishedAssessmentScheme.create({
    data: {
      ...common,
      reviewRevisionId: review.id,
      publishedById: teacherId,
      versionNumber: 1,
      calculationRuleVersion: "test",
    },
  });
  const schemeId = scheme.id;
  const outcome = await db.publishedCourseOutcome.create({
    data: {
      schemeId,
      code: "CO1",
      title: "目标一",
      description: "测试",
      attainmentThreshold: 60,
      sortOrder: 1,
      sourceJson: {},
    },
  });
  const room = await db.classroom.create({
    data: { teacherId, courseId, name: "汇总班", joinCode: randomUUID() },
  });
  const book = await db.courseGradebook.create({
    data: { courseId, schemeId, classroomId: room.id, createdById: teacherId },
  });
  const gradebookId = book.id;
  const state = await db.studentCourseGradeState.create({
    data: { gradebookId, studentId },
  });
  const revision = await db.studentCourseGradeRevision.create({
    data: {
      stateId: state.id,
      gradebookId,
      schemeId,
      studentId,
      revisionNumber: 1,
      inputFingerprint: "b".repeat(64),
      calculationRuleVersion: "test",
      status: "COMPLETE",
      effectiveStatus: "SCORED",
      effectiveScore: 75,
      calculatedById: teacherId,
      componentResultsJson: {},
      inputSnapshotJson: {},
    },
  });
  async function publish(versionNumber: number) {
    const publication = await db.gradebookPublication.create({
      data: {
        gradebookId,
        versionNumber,
        inputFingerprint: String(versionNumber).repeat(64),
        publishedById: teacherId,
      },
    });
    await db.courseGradebook.update({
      where: { id: gradebookId },
      data: { currentPublicationId: publication.id },
    });
    return publication.id;
  }
  async function calculate(
    gradebookPublicationId: string,
    versionNumber: number,
    value: number,
  ) {
    return db.courseOutcomeAttainmentRun.create({
      data: {
        gradebookId,
        courseId,
        schemeId,
        classroomId: room.id,
        gradebookPublicationId,
        versionNumber,
        inputFingerprint: String(versionNumber).repeat(64),
        calculationRuleVersion: "test",
        inputSnapshotJson: {},
        generatedById: teacherId,
        results: {
          create: {
            outcomeId: outcome.id,
            outcomeCode: "CO1",
            outcomeTitle: "目标一",
            threshold: 60,
            attainmentIndex: value,
            meanScore: value * 100,
            attained: value >= 0.6,
            participantCount: 1,
            excludedCount: 0,
            students: {
              create: {
                studentId,
                gradeRevisionId: revision.id,
                status: "INCLUDED",
                score: value * 100,
                attained: value >= 0.6,
                evidenceJson: [{
                  componentId: "example",
                  componentWeight: "40.0000",
                  allocationRate: "50.0000",
                  componentStatus: "COMPLETE",
                  componentScore: (value * 100).toFixed(4),
                }],
              },
            },
          },
        },
      },
    });
  }
  return { gradebookId, publish, calculate };
}

async function exercise() {
  const [admin, teacher, student] = await Promise.all(
    ["admin", "teacher", "student"].map((name) =>
      db.user.findUniqueOrThrow({ where: { email: name + "@example.com" } }),
    ),
  );
  assert.ok(admin.schoolId && admin.schoolId === teacher.schoolId);
  const other = await db.school.create({
    data: { name: "外校", key: randomUUID() },
  });
  const staff = (role: Role = "TEACHER", schoolId = admin.schoolId) =>
    db.user.create({
      data: { role, schoolId, passwordHash: teacher.passwordHash },
    });
  const [college, major, outsider, external] = await Promise.all([
    staff(),
    staff(),
    staff("ADMIN", other.id),
    staff("TEACHER", other.id),
  ]);
  const [a, t, s, c, m, o] = await Promise.all(
    [admin, teacher, student, college, major, outsider].map((user) =>
      session(user.id),
    ),
  );
  await request("", undefined, 401);
  await request(s, undefined, 403);
  await request(t, undefined, 403);
  await request(a, { action: "college", name: "", managerIds: [] }, 422);
  await request(
    a,
    { action: "college", name: "学院", managerIds: [external.id] },
    422,
  );
  assert.equal(
    (
      await fetch(origin + api, {
        method: "POST",
        headers: { cookie: a, origin: "https://example.invalid" },
        body: "{}",
      })
    ).status,
    403,
  );
  const otherReviewer = await staff();
  const reviewer = await session(otherReviewer.id);
  const collegeInput = {
    action: "college",
    name: "工程学院",
    managerIds: [college.id, otherReviewer.id],
  };
  const { id: collegeId } = await request(a, collegeInput);
  await request(a, collegeInput, 409);
  const create = { action: "workspace", name: "计算机", collegeId };
  const { id: workspaceId } = await request(c, create);
  await request(c, create, 409);
  const reason = "专项测试";
  const cycleId = "2026";
  const scoped = { workspaceId, cycleId, reason };
  const grant = {
    ...scoped,
    action: "managers",
    revision: 0,
    userIds: [major.id],
  };
  await request(c, grant, 403);
  await request(a, {
    action: "roster",
    collegeId,
    userIds: [major.id, teacher.id],
    reason,
  });
  await request(c, { ...grant, expires: "2000-01-01" }, 422);
  await request(c, grant);
  await request(m, { ...grant, revision: 1 }, 403);
  await request(o, undefined, 404, api + "?workspaceId=" + workspaceId);
  await request(o, { ...grant, revision: 1 }, 404);
  const traceUrl = api + "/trace?workspaceId=" + workspaceId;
  await request("", undefined, 401, traceUrl);
  await request(s, undefined, 403, traceUrl);
  await request(t, undefined, 403, traceUrl);
  await request(o, undefined, 404, traceUrl);
  await request(m, undefined, 422, traceUrl + "&cycleId=2026");
  await request(m, undefined, 404, traceUrl + "&eventId=not-found");
  await request(m, undefined, 404, traceUrl + "&cycleId=missing&address=test");
  const initial = await request<Payload>(m);
  assert.equal(initial.workspace?.state.points.length, 31);
  assert.equal(initial.workspace?.state.courses.length, 55);
  assert.equal(initial.workspace?.report.ready, false);
  await verifySupervision(db, request, { a, m, c, t, o, s }, { collegeId, workspaceId, cycleId });
  const landing = await fetch(origin + "/teacher", {
    headers: { cookie: m },
    redirect: "manual",
  });
  const location = landing.headers.get("location");
  if (location)
    assert.equal(new URL(location, origin).pathname, "/teacher/accreditation");
  else {
    const html = await landing.text();
    assert.ok(
      html.includes("NEXT_REDIRECT;replace;/teacher/accreditation;") ||
        html.includes("url=/teacher/accreditation"),
      "纯管理账号应跳转至专业评价",
    );
  }
  const page = await fetch(origin + "/teacher/accreditation/overview", {
    headers: { cookie: m },
  });
  assert.equal(page.status, 200);
  assert.ok((await page.text()).includes("毕业要求达成度"));
  const course = await db.course.findFirstOrThrow({
    where: { teacherId: teacher.id, courseNo: "PYTHON-2026" },
  });
  const courseApi = "/api/teacher/courses/" + course.id + "/accreditation";
  const plan = {
    name: "计算机",
    version: "v1",
    source: "测试方案",
    threshold: 0.6,
    confirmed: true,
    requirements: ["工程知识"],
    courses: [
      {
        name: course.name,
        teacherId: teacher.id,
        sourceCourseId: course.id,
        goals: [{ id: "G1", name: "程序设计基础" }],
      },
    ],
    points: [
      {
        id: "1-1",
        description: "应用",
        supports: [
          { course: course.name, weight: 1, goals: [{ id: "G1", weight: 1 }] },
        ],
      },
    ],
  };
  const referenceReport = [{ id: 1, name: "工程知识", value: 0.75 }];
  await request(m, {
    ...scoped,
    action: "plan",
    importDocument: true,
    plan: { ...plan, referenceReport },
    revision: 1,
  });
  assert.deepEqual(
    (await request<Payload>(m)).workspace?.state.referenceReport,
    referenceReport,
  );
  await request(m, undefined, 404, courseApi);
  await request(s, undefined, 403, courseApi);
  await request("", undefined, 401, courseApi);
  await request(
    t,
    undefined,
    404,
    "/api/teacher/courses/missing/accreditation",
  );
  const tasks = await request<{ items: unknown[] }>(
    t,
    undefined,
    200,
    courseApi,
  );
  assert.equal(tasks.items.length, 1);
  assert.doesNotMatch(
    JSON.stringify(tasks),
    /requirements|report|managerIds|studentId/,
  );
  const manual = {
    ...scoped,
    action: "manual",
    targetCourse: course.name,
    scores: { G1: 0 },
    revision: 2,
  };
  await request(t, manual, 403);
  await request(t, { ...manual, scores: { G1: null } }, 422, courseApi);
  await request(t, manual, 200, courseApi);
  await request(t, manual, 409, courseApi);
  // 方案保存即可试算，正式最低达成度要等达成度报告发布。
  const objectiveUrl = (revision:number,goal="G1")=> api+"/objective?"+new URLSearchParams({
    workspaceId,cycleId,course:course.name,goal,revision:String(revision)
  });
  const pending = (await request<Payload>(m)).workspace!;
  const manualEvidence=await request<{label:string;score:number}>(m,undefined,200,objectiveUrl(3));
  assert.equal(manualEvidence.score,0);
  assert.equal(manualEvidence.label,"单课手工报送");
  await request("",undefined,401,objectiveUrl(3));
  await request(s,undefined,403,objectiveUrl(3));
  await request(o,undefined,403,objectiveUrl(3));
  await request(m,undefined,404,objectiveUrl(3,"missing"));
  await request(m,undefined,409,objectiveUrl(2));
  assert.equal(pending.report.minimum, null);
  assert.equal(pending.report.requirements[0].value, 0);
  assert.equal(
    compareRequirements(
      pending.report.requirements,
      pending.state.referenceReport,
    )[0].difference,
    -0.75,
  );
  // 兼任另一专业管理员不赋予当前专业管理权限。
  const teacherOptions = await request<{ id: string }[]>(
    m,
    undefined,
    200,
    api + "?workspaceId=" + workspaceId + "&teacherId=" + teacher.id,
  );
  assert.deepEqual(
    teacherOptions.map((x) => x.id),
    [course.id],
  );
  const second = await request(c, { ...create, name: "电子" });
  await request(c, { ...grant, workspaceId: second.id, userIds: [teacher.id] });
  await request(t, { ...manual, revision: 3 }, 404);
  await request(t, undefined, 404, api + "?workspaceId=" + workspaceId);
  await request(m, undefined, 404, api + "?workspaceId=" + second.id);
  const source = await createResultSource(teacher.id, course.id, student.id);
  const binding = {
    ...scoped,
    action: "binding",
    targetCourse: course.name,
    goalMap: { G1: "CO1" },
    gradebookIds: [source.gradebookId],
    revision: 3,
  };
  await request(m, binding);
  await request(t, { ...manual, revision: 4 }, 409, courseApi);
  const patch = {
    ...scoped,
    action: "patchCourseObj",
    revision: 4,
    targetCourse: course.name,
    objectives: [{ id: "G1", name: "程序设计基础", score: 0.3, alpha: 1 }],
  };
  await request(m, patch, 409);
  await request(m, { ...manual, revision: 4, replaceBinding: true }, 409);
  await request(c, { ...manual, revision: 4 }, 409);
  const archive = { ...scoped, action: "archive", revision: 4 };
  await request(m, archive, 409);
  await source.calculate(await source.publish(1), 1, 0.75);
  const current = await request<Payload>(m);
  assert.equal(current.workspace?.report.minimum, null);
  assert.equal(current.workspace?.report.requirements[0].value, 0.75);
  type TraceResult={kind:string;score:number;classes:{participants:number;students:{score:number;parts:{effective:number;score:number}[]}[]}[]};
  for(const actor of [m,c]){
    const detail=await request<TraceResult>(actor,undefined,200,objectiveUrl(4));
    assert.equal(detail.kind,"platform");
    assert.equal(detail.score,0.75);
    assert.equal(detail.classes[0].participants,1);
    const item=detail.classes[0].students[0];
    assert.equal(item.score,75);
    assert.equal(item.parts[0].effective,20);
    assert.equal(item.parts[0].score,75);
    assert.ok(!JSON.stringify(detail).includes(student.id));
    assert.doesNotMatch(JSON.stringify(detail),/studentId|gradeRevisionId|studentNo|evidenceJson/);
  }
  assert.equal(
    compareRequirements(
      current.workspace!.report.requirements,
      current.workspace!.state.referenceReport,
    )[0].status,
    "matched",
  );
  assert.ok(!JSON.stringify(current).includes(student.id));
  const next = await source.publish(2);
  const stale = await request<Payload>(m);
  assert.equal(stale.workspace?.report.ready, false);
  assert.equal(stale.workspace?.report.minimum, null);
  assert.equal(stale.workspace?.sourceProblems.length, 1);
  await request(c,undefined,409,objectiveUrl(4));
  await request(m, archive, 409);
  await source.calculate(next, 2, 0.85);
  const decision = {
    ...scoped,
    action: "decision",
    approve: true,
    revision: 4,
  };
  await request(m, decision, 409);
  await request(c, decision, 409);
  // 旧版 confirmed=true 也只保存资料，不创建方案审批。
  assert.equal(pending.state.confirmed,false);
  assert.deepEqual(pending.approvalEntries,[]);
  await request(m, { ...scoped, action: "patchPoint", revision: 4,
    pointId: "1-1", supports: [{course:course.name,weight:1}] });
  const review = {
    ...scoped,
    action: "review",
    approve: true,
    courses: [course.name],
    revision: 5,
  };

  const key = current.workspace!.state.cycles[0].exceptions![0].key;
  const verification = {
    ...scoped,
    action: "verifyStudent",
    revision: 5,
    key,
    confirmed: true,
  };
  await request(c, review, 409);
  await request(m, verification, 409);
  const activeRow = (await request<Payload>(m)).workspace!.state.cycles[0]
    .exceptions![0];
  assert.notEqual(activeRow.key, key);
  await request(m, { ...verification, key: activeRow.key });
  await request(m, { ...review, revision: 6 }, 403);
  await request(c, { ...review, revision: 6 }, 409);
  const action=(step:string,revision:number)=>({...scoped,action:"workflow",step,revision});
  const compareDashboards = async () => {
    const path = api + "?" + new URLSearchParams({ workspaceId, cycleId });
    const [major, college] = await Promise.all([m, c].map(cookie => request<Payload>(cookie, undefined, 200, path)));
    const find = (payload: Payload) => payload.summaries.find(r => r.id === workspaceId && r.cycleId === cycleId)!;
    const batch = find(major);
    assert.deepEqual(find(college), batch);
    const dashboard = await request<SchoolGovernanceOverview>(
      a, undefined, 200, "/api/admin/governance/overview?cycleName=" + encodeURIComponent(batch.name),
    );
    const school = dashboard.colleges.find(r => r.id === collegeId)?.majors.find(r => r.id === workspaceId)?.activeCycle;
    assert.ok(school);
    assert.equal(school.id, batch.cycleId);
    assert.equal(school.version, batch.version);
    assert.equal(school.phase, batch.phase);
    assert.equal(school.reviewProgress, batch.progress);
    assert.equal(school.totalCourses, batch.total);
    assert.equal(school.receivedCourses, batch.received);
    assert.equal(school.returnedCourses, batch.returnedCourses);
    assert.equal(school.boundCourses, batch.automatic);
    assert.equal((school.directCourses ?? 0) + (school.manualOrReportCourses ?? 0) +
      (school.collaborationCourses ?? 0), batch.received);
    assert.deepEqual(school.steps, batch.steps);
    return school;
  };
  assert.equal((await compareDashboards()).steps.reviewStage, "未送审");
  const progressPath=api+"/progress?"+new URLSearchParams({workspaceId,cycleId});
  await request("",undefined,401,progressPath);
  await request(o,undefined,404,progressPath);
  await request(c,action("submit",6),403);
  const feed=await fetch(origin+progressPath,{headers:{cookie:m},signal:AbortSignal.timeout(12000)});
  assert.equal(feed.status,200);
  const reader=feed.body!.getReader();
  const readEvent=async()=>new TextDecoder().decode((await reader.read()).value);
  assert.match(await readEvent(),/data: 6/);
  await request(m,action("submit",6));
  assert.match(await readEvent(),/data: changed/);
  await reader.cancel();
  await request(m,action("submit",7),409);
  await request(m,action("accept",7),403);
  await request(c,action("publish",7),409);
  await request(m,action("withdraw",7));
  await request(m,action("submit",8));
  await request(c,action("accept",9));
  await request(m,action("withdraw",10),409);
  await request(c,action("accept",10),409);
  await request(c,{...action("return",10),pointId:"9-9"},409);
  await request(c,{...action("return",10),issues:[{step:1,reason:"退回培养方案"}]},422);
  await request(c,{...action("return",10),pointId:"1-1",reason:"补充支撑依据"});
  const returnedBatch=(await request<Payload>(m)).workspace!;
  assert.equal(returnedBatch.state.cycles[0].attainment?.returnPoint,"1-1");
  assert.equal(returnedBatch.state.cycles[0].scores[course.name].G1,0.85);
  assert.equal(returnedBatch.state.confirmed,false);
  const collegeDashboard=await request<Payload>(c,undefined,200,api+"?workspaceId="+second.id);
  const followUp=collegeTasks(collegeDashboard,collegeId).filter(t=>t.workspace===workspaceId && t.cycle===cycleId);
  assert.equal(followUp.length,1);
  assert.equal(followUp[0].type,"达成度报告");
  assert.equal(followUp[0].returned,true);
  assert.equal(followUp[0].reason,"补充支撑依据");
  assert.equal(followUp[0].point,"1-1");
  assert.deepEqual(collegeTasks(collegeDashboard,"unknown-college"),[]);
  const returnedAtCollege=collegeDashboard.summaries
    .find(r=>r.id===workspaceId && r.cycleId===cycleId)!;
  assert.equal(returnedAtCollege.reportReturn,returnedBatch.state.cycles[0].reportReturnReason);
  assert.equal(returnedAtCollege.returnPoint,"1-1");
  assert.equal(returnedAtCollege.reviewVersion,2);
  assert.equal(returnedAtCollege.phase,"已退回");
  assert.equal((await compareDashboards()).phase, "已退回");
  await request(m,{...action("submit",11),reason:"已核对原始证据"});
  await request(c,action("accept",12));
  await request(c,action("publish",13),409);
  await request(c,{...action("confirm",13),requirements:[2]},409);
  await request(c,{...action("confirm",13),requirements:[1]});
  await request(c,{...action("confirm",14),requirements:[1]},409);
  await request(m,action("publish",14),403);
  for(const who of [m,c]) {
    const snapshot=await request<Payload>(who,undefined,200,api+"?workspaceId="+workspaceId);
    const pending=snapshot.summaries.find(r=>r.id===workspaceId&&r.cycleId===cycleId)!;
    assert.equal(pending.progress,"待发布");
    assert.equal(pending.confirmedCount,1);
    assert.equal(pending.reviewed, 0);
    assert.equal(pending.pendingReview, 1);
    assert.equal(pending.returnedCourses, 0);
    assert.equal(snapshot.workspace?.statuses[course.name], "待复核");
    assert.deepEqual(snapshot.workspace?.state.cycles[0].reviews, {});
    assert.equal(pending.reviewVersion,3);
    assert.equal(pending.reportReturn,undefined);
    assert.equal(snapshot.workspace?.state.cycles[0].reportReturnReason,undefined);
  }
  assert.equal((await compareDashboards()).reviewProgress, "待发布");
  await request(c,action("publish",14));
  assert.equal((await compareDashboards()).minimumAttainment, 0.85);
  const afterPublication = await request<Payload>(m);
  assert.equal(afterPublication.summaries.find(r=>r.id===workspaceId&&r.cycleId===cycleId)?.pendingReview, 0);
  const published=afterPublication.workspace!;
  assert.equal(published.state.cycles[0].locked,false);
  assert.equal(published.report.minimum,0.85);
  assert.equal(published.statuses[course.name], "通过");
  assert.equal(published.state.cycles[0].reviews?.[course.name]?.status, "通过");
  assert.deepEqual(published.approvalEntries[0].courses, [course.name]);
  const publishedAudit=published.approvalEntries;
  assert.equal(publishedAudit[0].label,"审核通过并发布");
  assert.equal(publishedAudit[0].version,3);
  assert.ok(publishedAudit.some(e=>e.label==="提交毕业要求达成度审核"));
  assert.ok(publishedAudit.some(e=>e.label==="退回补正 · 指标点 1-1"&&e.version===2));
  assert.ok(publishedAudit.every(e=>!("snapshot" in e)));
  const lastSubmit=publishedAudit.find(e=>e.version===3&&e.label==="重新提交毕业要求达成度审核")!;
  const comparison=(eventId:string,cycle=cycleId,ws=workspaceId)=>api+"/comparison?"+new URLSearchParams({workspaceId:ws,cycleId:cycle,eventId});
  const compareReport=comparison(lastSubmit.id);
  const reportDiff=await request<ReviewDiff>(m,undefined,200,compareReport);
  assert.ok(reportDiff.available);
  assert.ok(reportDiff.rows.some(r=>r.group==="OBJ 成绩"&&r.before==="0.85"&&r.after==="0.85"&&r.status==="未变"));
  assert.ok(!JSON.stringify(reportDiff).includes(student.id));
  assert.deepEqual(reportDiff,await request<ReviewDiff>(c,undefined,200,compareReport));
  await request("",undefined,401,compareReport);
  await request(o,undefined,404,compareReport);
  await request(c,undefined,404,comparison(publishedAudit[0].id));
  await request(c,undefined,404,comparison(lastSubmit.id,cycleId,second.id));
  await request(m,undefined,422,api+"/comparison");
  await request(a,{...archive,revision:15},403);
  await request(m,{...archive,revision:15},409);
  await request(c,{...archive,revision:15});
  await source.publish(3);
  const locked = await request<Payload>(m);
  assert.equal(locked.workspace?.report.minimum, 0.85);
  assert.equal((await request<TraceResult>(m,undefined,200,objectiveUrl(16))).score,0.85);
  assert.equal(locked.workspace?.state.cycles[0].locked, true);
  assert.deepEqual(locked.workspace?.state.referenceReport, referenceReport);
  assert.deepEqual(
    locked.workspace?.state.cycles[0].snapshot?.plan.referenceReport,
    referenceReport,
  );
  await request(m, { ...manual, revision: 16 }, 409);
  await request(m, { ...scoped, action: "plan", plan, revision: 16 }, 409);
  const compareExport = { ...scoped, action: "export", revision: 16, comparisonCycleId: "other-workspace-cycle" };
  await request("", compareExport, 401);
  await request(o, compareExport, 404);
  await request(m, compareExport, 404);
  await request(m, { ...compareExport, comparisonCycleId: cycleId }, 422);
  const exported = await request<{ report: { minimum: number } }>(m, {
    ...scoped,
    action: "export",
    revision: 16,
  });
  assert.equal(exported.report.minimum, 0.85);
  assert.equal(
    await db.accreditationEvent.count({
      where: { workspaceId, action: "archive" },
    }),
    1,
  );
  await request(c, { ...grant, userIds: [], revision: 17 }, 409);
  await request(c, { ...grant, userIds: [teacher.id], revision: 17 });
  await request(m, undefined, 403);
  const frozen = await request<Payload>(
    c,
    undefined,
    200,
    api + "?workspaceId=" + workspaceId,
  );
  assert.ok(!JSON.stringify(frozen).includes(student.id));
  assert.equal(
    frozen.workspace?.state.cycles[0].snapshot?.plan.points[0].supports[0]
      .weight,
    1,
  );
  const clone = {
    ...scoped,
    action: "cycle",
    copyFromCycleId: cycleId,
    revision: 18,
    name: "2027级",
  };
  await request("", clone, 401);
  await request(c, clone, 403);
  await request(m, clone, 403); // 专业管理员已移交给 t。
  await request(a, clone, 403);
  await request(o, clone, 404);
  await request(t, { ...clone, copyFromCycleId: "missing" }, 404);
  await request(t, { ...clone, name: "2025级" }, 422);
  await request(t, { ...clone, name: "26 级" }, 409);
  const created = await request<{ createdCycleId: string }>(t, clone);
  await request(t, clone, 409);
  await request(t, { ...clone, revision: 19 }, 409);
  const nextCycle = (
    await request<Payload>(
      c,
      undefined,
      200,
      api + "?workspaceId=" + workspaceId,
    )
  ).workspace!.state.cycles[1].id;
  await request(
    c,
    {
      ...scoped,
      action: "mapping",
      revision: 19,
      targetCourse: course.name,
      mappings: [{ pointId: "1-1", goals: [{ id: "G1", weight: 1 }] }],
    },
    409,
  );
  assert.equal(nextCycle, created.createdCycleId);
  const cloned = (await request<Payload>(
    t, undefined, 200, api+"?workspaceId="+workspaceId+"&cycleId="+nextCycle,
  )).workspace!;
  const newBatch = cloned.state.cycles.find(item=>item.id===nextCycle)!;
  assert.deepEqual(newBatch.scores,{});
  assert.deepEqual(newBatch.submitted,{});
  assert.deepEqual(newBatch.bindings,{});
  assert.equal(newBatch.attainment,undefined);
  assert.equal(cloned.state.threshold,plan.threshold);
  assert.equal(cloned.state.version,plan.version);
  assert.equal(cloned.state.confirmed,false);
  assert.equal(cloned.state.courses[0].sourceCourseId,undefined);
  assert.deepEqual(cloned.state.courses[0].goals,[]);
  assert.deepEqual(cloned.state.points[0].supports[0].goals,[]);
  assert.equal(cloned.approvalEntries.length,0);
  await request(c,undefined,404,comparison(lastSubmit.id,nextCycle));
  await request(c, { ...patch, cycleId: nextCycle, revision: 19 });
  const afterNext = await request<Payload>(
    c,
    undefined,
    200,
    api + "?workspaceId=" + workspaceId + "&cycleId=2026",
  );
  assert.equal(afterNext.workspace?.report.minimum, 0.85);
  const nextData = await request<Payload>(
    c,
    undefined,
    200,
    api + "?workspaceId=" + workspaceId + "&cycleId=" + nextCycle,
  );
  assert.equal(nextData.workspace?.state.referenceReport, undefined);
  assert.equal(
    afterNext.workspace?.state.cycles[0].scores[course.name].G1,
    0.85,
  );
  const reimport = {
    ...scoped,
    action: "plan",
    importDocument: true,
    resetDownstream: true,
    revision: 20,
    plan: { ...plan, source: "新版培养方案.docx", confirmed: false },
  };
  // 归档批次不可重传；替换下一届方案也不得修改该归档。
  await request(c, reimport, 409);
  await request(c, { ...reimport, cycleId: nextCycle });
  const replaced = await request<Payload>(
    c,
    undefined,
    200,
    api + "?workspaceId=" + workspaceId + "&cycleId=2026",
  );
  assert.deepEqual(
    replaced.workspace?.state.cycles[0],
    afterNext.workspace?.state.cycles[0],
  );
  assert.deepEqual(replaced.workspace?.report, afterNext.workspace?.report);
  assert.deepEqual(replaced.workspace?.state.cycles[1].scores, {});

  // Exercise the archive policy against published cohorts in the isolated test schema.
  const held=await request(c,{...create,name:"暂缓归档验证"});
  const heldCycles=["2024级","2025级"].map(name=>({...locked.workspace!.state.cycles[0],id:name.slice(0,4),name,locked:false,archivedAt:undefined}));
  await db.accreditationWorkspace.update({where:{id:held.id},data:{data:JSON.parse(JSON.stringify({...locked.workspace!.state,cycles:heldCycles}))}});
  for(const batch of heldCycles){
    await request(c,{...archive,workspaceId:held.id,cycleId:batch.id,revision:0},409);
    const checkHeld=await request<Payload>(c,undefined,200,api+"?workspaceId="+held.id+"&cycleId="+batch.id);
    assert.equal(checkHeld.workspace!.state.cycles.find(x=>x.id===batch.id)?.locked,false);
    assert.equal(checkHeld.workspace!.report.minimum,0.85);
    await request(c,{action:"archiveHistoricalCycle",workspaceId,reason,revision:21,name:batch.name,requirements:[{id:1,name:"工程知识",value:0.85}]},409);
  }

  const blankInput = { action: "cycle", workspaceId, name: "2028级", reason, revision: 21 };
  const blank = await request<{createdCycleId:string}>(t,blankInput);
  const blankURL = api+"?workspaceId="+workspaceId+"&cycleId="+blank.createdCycleId;
  const fresh = (await request<Payload>(t,undefined,200,blankURL)).workspace!;
  assert.match(fresh.state.source,/空白初始方案/);
  assert.equal(fresh.state.version,"2028版");
  assert.equal(fresh.report.ready,false);
  assert.equal(fresh.state.referenceReport,undefined);
  await request(t,{...blankInput,revision:22,name:"2029级",copyFromCycleId:blank.createdCycleId},422);
  await request(t,{...reimport,revision:22,cycleId:blank.createdCycleId,resetDownstream:false});
  const uploaded=(await request<Payload>(t,undefined,200,blankURL)).workspace!;
  assert.equal(uploaded.state.source,"新版培养方案.docx");
  assert.deepEqual(uploaded.state.cycles[0],replaced.workspace!.state.cycles[0]);
  assert.deepEqual(uploaded.state.cycles[1],replaced.workspace!.state.cycles[1]);
  const pair = await request<{report:{minimum:number|null};comparisonReport:{minimum:number|null}}>(t,{
    ...scoped, action:"export", cycleId:blank.createdCycleId, comparisonCycleId:cycleId, revision:uploaded.revision
  });
  assert.equal(pair.report.minimum,uploaded.report.minimum);
  assert.equal(pair.comparisonReport.minimum,0.85);
  const afterExport=(await request<Payload>(t,undefined,200,blankURL)).workspace!;
  assert.deepEqual(afterExport.state.cycles,uploaded.state.cycles);

  {
    // 新版第 2 项对应旧版第 1 项，互换后可检验届次和要求编号是否一并反转。
    const currentId = blank.createdCycleId;
    await request(t, {
      ...reimport,
      cycleId: currentId,
      revision: afterExport.revision,
      plan: {
        ...reimport.plan,
        version: "v2",
        requirements: ["问题分析", "工程基础知识"],
        points: [
          { ...plan.points[0], description: "识别复杂问题" },
          { ...plan.points[0], id: "2-1" },
        ],
      },
    });
    const readPair = async (id: string) => {
      const url = api + "?" + new URLSearchParams({ workspaceId, cycleId: id });
      const { workspace } = await request<Payload>(t, undefined, 200, url);
      assert.ok(workspace);
      return workspace;
    };
    const before = await readPair(currentId);
    const historical = await readPair(cycleId);
    const choices = (view: typeof before, otherId: string) => {
      const { state } = view;
      const leftCycle = state.cycles.find((batch) => batch.id === view.cycleId);
      const rightCycle = state.cycles.find((batch) => batch.id === otherId);
      assert.ok(leftCycle && rightCycle);
      return storedChoices(
        state,
        resultSide(state, leftCycle, view.report),
        resultSide(state, rightCycle),
      );
    };
    const unchanged = (view: typeof before, original: typeof before) => {
      // 包括两届成绩、方案、审核记录、冻结快照及各届 updatedAt。
      assert.deepEqual(view.state.cycles, original.state.cycles);
      assert.deepEqual(view.state.approval, original.state.approval);
      assert.deepEqual(view.approvalEntries, original.approvalEntries);
      assert.deepEqual(view.report, original.report);
    };
    const save = {
      ...scoped,
      action: "saveComparisonMapping",
      cycleId: currentId,
      comparisonCycleId: cycleId,
      requirementId: 2,
      comparisonRequirementId: 1,
      revision: before.revision,
    };
    assert.deepEqual(choices(before, cycleId), []);
    await request("", save, 401);
    await request(s, save, 403);
    await request(m, save, 403); // 专业权限已移交。
    await request(a, save, 403);
    await request(o, save, 404);
    await request(t, { ...save, workspaceId: held.id }, 404);
    await request(t, { ...save, comparisonCycleId: currentId }, 422);
    await request(t, { ...save, comparisonCycleId: "missing" }, 404);
    await request(t, { ...save, requirementId: 0 }, 422);
    await request(t, { ...save, requirementId: 3 }, 422);
    await request(t, { ...save, comparisonRequirementId: 2 }, 422);

    await request(t, save);
    await request(t, { ...save, comparisonRequirementId: null }, 409);
    const saved = await readPair(currentId);
    const reverse = await readPair(cycleId);
    assert.equal(saved.revision, before.revision + 1);
    assert.ok(saved.state.comparisonMappings?.length);
    assert.deepEqual(choices(saved, cycleId), [{ left: 2, right: 1 }]);
    assert.deepEqual(choices(reverse, currentId), [{ left: 1, right: 2 }]);
    assert.deepEqual(choices(saved, nextCycle), []);
    unchanged(saved, before);
    unchanged(reverse, historical);

    const exclude = {
      ...save,
      cycleId,
      comparisonCycleId: currentId,
      requirementId: 1,
      comparisonRequirementId: null,
      revision: reverse.revision,
    };
    await request(t, exclude);
    const excluded = await readPair(cycleId);
    const mirrored = await readPair(currentId);
    assert.deepEqual(choices(excluded, currentId), [{ left: 1, right: null }]);
    assert.deepEqual(choices(mirrored, cycleId), [{ left: null, right: 1 }]);
    unchanged(excluded, historical);
    unchanged(mirrored, before);

    await request(t, { ...exclude, reset: true, revision: excluded.revision });
    const cleared = await readPair(currentId);
    const restoredHistory = await readPair(cycleId);
    assert.deepEqual(choices(cleared, cycleId), []);
    assert.deepEqual(choices(restoredHistory, currentId), []);
    unchanged(cleared, before);
    unchanged(restoredHistory, historical);
  }

  const sec = await request(c, { ...create, name: "信息安全" });
  const secData = await request<Payload>(
    c,
    undefined,
    200,
    api + "?workspaceId=" + sec.id,
  );
  assert.equal(secData.workspace?.state.courses.length, 54);
  assert.equal(
    secData.workspace?.state.points.flatMap((p) => p.supports).length,
    110,
  );
  const object = { ...scoped, workspaceId: second.id, revision: 1 };
  await request(c, {
    ...object,
    action: "plan",
    plan: { ...plan, name: "电子" },
  });
  await request(c, {
    ...object,
    revision: 2,
    action: "remind",
    targetCourse: course.name,
  });
  await request(c, {
    ...object,
    revision: 3,
    action: "task",
    targetCourse: course.name,
    due: "2030-01-01",
  });
  const changes = await request<Payload>(
    c,
    undefined,
    200,
    api + "?workspaceId=" + second.id,
  );
  const taskId = changes.workspace?.state.cycles[0].tasks?.[0].id;
  assert.ok(taskId);
  await request(
    t,
    {
      ...object,
      revision: 4,
      action: "feedback",
      targetCourse: course.name,
      taskId,
    },
    200,
    courseApi,
  );
  await request(c, {
    ...object,
    revision: 5,
    action: "accept",
    targetCourse: course.name,
    taskId,
  });
  await request(
    c,
    {
      ...object,
      revision: 6,
      action: "importScores",
      rows: [{ course: course.name, scores: { bad: 0.5 } }],
    },
    422,
  );
  await request(c, {
    ...object,
    revision: 6,
    action: "importScores",
    rows: [{ course: course.name, scores: { G1: 0.5 } }],
  });
  const reviewImport = {
    ...object,
    revision: 7,
    action: "review",
    approve: false,
    courses: [course.name],
  };
  await request(c, reviewImport, 403);
  await request(a, reviewImport, 403);
  await request(reviewer, reviewImport);
  const returned = await request<{
    items: { workspaceId: string; status: string; review: string }[];
  }>(t, undefined, 200, courseApi);
  const entry = returned.items.find((x) => x.workspaceId === second.id);
  assert.equal(entry?.status, "退回");
  assert.equal(entry?.review, reason);
  await request(
    t,
    { ...manual, workspaceId: second.id, revision: 8 },
    200,
    courseApi,
  );
  const corrected = await request<Payload>(
    c,
    undefined,
    200,
    api + "?workspaceId=" + second.id,
  );
  assert.equal(corrected.workspace?.statuses[course.name], "待复核");
  assert.ok(
    await db.notification.count({
      where: { recipientId: teacher.id, title: "专业评价 · 课程报送提醒" },
    }),
  );
  const trial = { ...scoped, workspaceId: sec.id };
  const trialPlan = {
    ...plan,
    name: "信息安全",
    confirmed: false,
    points: [...plan.points, { ...plan.points[0], id: "1-2" }],
  };
  await request(c, { ...trial, action: "plan", plan: trialPlan, revision: 0 });
  const otherTeacher = await staff();
  await request(
    c,
    {
      ...trial,
      action: "syncCourseSyllabus",
      teacherId: otherTeacher.id,
      targetCourse: course.name,
      revision: 1,
    },
    403,
  );
  await request(
    c,
    {
      ...trial,
      action: "patchPoint",
      pointId: "1-1",
      supports: [{ course: course.name, weight: 0.9999 }],
      revision: 1,
    },
    422,
  );
  const mapping = {
    ...trial,
    action: "mapping",
    targetCourse: course.name,
    revision: 1,
  };
  await request(
    c,
    {
      ...mapping,
      mappings: [{ pointId: "1-1", goals: [{ id: "G1", weight: 0.9999 }] }],
    },
    422,
  );
  const getTrial = () =>
    request<Payload>(c, undefined, 200, api + "?workspaceId=" + sec.id);
  await request(c, {...trial,action:"finalizePlan",mode:"lock",revision:1},409);
  await request(reviewer,{...trial,action:"decision",approve:true,revision:1},409);
  assert.equal((await getTrial()).workspace?.revision,1);
  // 专业方案配置可以直接修改，不经过审批或撤回。
  await request(c,{...trial,action:"plan",revision:1,plan:{...trialPlan,threshold:0.65}});
  // 追溯只投影方案差异。授权同一学院的其他专业也不能用事件 ID 跨专业取数。
  const trail = api + "/trace?workspaceId=" + sec.id;
  const log = await request<{ events: { id: string; cycleId: string; action: string }[] }>(
    c, undefined, 200, trail,
  );
  const event = log.events.find(e => e.action === "plan" && e.cycleId === cycleId);
  assert.ok(event);
  await request(c, undefined, 404, traceUrl + "&eventId=" + event.id);
  type TraceResponse = { proofs: import("@/services/accreditation/evaluation-trace").TraceProof[] };
  const detail = await request<TraceResponse>(c, undefined, 200, trail + "&eventId=" + event.id);
  const threshold = detail.proofs.find(p => p.row.field === "threshold");
  assert.ok(threshold?.row.right);
  assert.equal(threshold.row.right.value, 0.65);
  const linkedTrace = await request<TraceResponse>(
    c, undefined, 200, trail + "&cycleId=" + cycleId + "&address=" + encodeURIComponent(threshold.row.right.address),
  );
  assert.ok(linkedTrace.proofs.some(p => p.eventId === event.id));
  assert.doesNotMatch(JSON.stringify([log, detail, linkedTrace]), /"(snapshot|teacherId|scores|exceptions|submitted|bindings|included)":/);
  await request(c,{...trial,action:"plan",revision:2,plan:trialPlan});
  assert.deepEqual((await getTrial()).workspace?.approvalEntries,[]);
  await request(c, {
    ...trial,
    action: "patchPoint",
    pointId: "1-1",
    supports: [{ course: course.name, weight: 1 }],
    revision: 3,
  });
  assert.equal((await getTrial()).workspace?.state.confirmed, false);
  await request(c, {
    ...trial,
    action: "syncCourseSyllabus",
    targetCourse: course.name,
    goals: [...plan.courses[0].goals, { id: "G2", name: "实践" }],
    revision: 4,
  });
  assert.deepEqual(
    (await getTrial()).workspace?.state.points[0].supports[0].goals,
    [],
  );
  const conflicting = [0.2, 0.6].map((weight, i) => ({
    pointId: "1-" + (i + 1),
    goals: [
      { id: "G1", weight },
      { id: "G2", weight: 1 - weight },
    ],
  }));
  await request(c,{...mapping,mappings:conflicting,revision:5},422);
  const mappings=["G2","G1"].map((id,i)=>({pointId:"1-"+(i+1),goals:[{id,weight:1}]}));
  await request(c, { ...mapping, mappings, revision: 5 });
  const objectives = [
    { id: "G1", name: "程序设计基础", score: 0.8 },
    { id: "G2", name: "实践", score: 0.7 },
  ];
  await request(c, {
    ...trial,
    action: "patchCourseObjBatch",
    revision: 6,
    items: [{ targetCourse: course.name, objectives }],
  });
  assert.deepEqual(
    (await getTrial()).workspace?.state.points.map((p) => p.supports[0].goals),
    mappings.map((x) => x.goals),
  );
  const owner = await staff();
  const restore = {
    ...trial,
    action: "restoreReferenceReport",
    revision: 7,
    requirements: trialPlan.requirements,
    referenceReport,
  };
  await request(c, { ...restore, requirements: ["其他要求"] }, 422);
  await request(c, restore);
  await request(c, { ...restore, revision: 8 }, 409);
  const restored = (await getTrial()).workspace!;
  assert.deepEqual(restored.state.referenceReport, referenceReport);
  assert.deepEqual(
    restored.state.points.map((p) => p.supports[0].goals),
    mappings.map((x) => x.goals),
  );
  const compare = (w: typeof restored) =>
    compareRequirements(w.report.requirements, w.state.referenceReport)[0];
  assert.equal(compare(restored).difference, -0.05);
  await request(c, {
    ...trial,
    action: "patchCourseObjBatch",
    revision: 8,
    items: [
      {
        targetCourse: course.name,
        objectives: objectives.map((o) => ({ ...o, score: 0.85 })),
      },
    ],
  });
  const updated = (await getTrial()).workspace!;
  assert.deepEqual(updated.state.referenceReport, referenceReport);
  assert.equal(compare(updated).difference, 0.1);
  const syllabus = {
    ...trial,
    action: "importSyllabi",
    revision: 9,
    items: [
      {
        course: course.name,
        file: "课程教学大纲.docx",
        targets: [
          { id: "G1", name: "程序设计基础", points: ["1-1"], evidence: "1.1" },
          { id: "G2", name: "实践", points: ["1-2"], evidence: "1.2" },
        ],
      },
    ],
  };
  await request(
    c,
    { ...syllabus, items: [...syllabus.items, ...syllabus.items] },
    422,
  );
  await request(c, syllabus);
  // 显式申请替换也不能使用与已上传大纲不一致的目标集。
  await request(c, {
    ...trial,
    action: "patchCourseObjBatch",
    revision: 10,
    items: [{ targetCourse: course.name, replaceGoals: true, objectives: [{ ...objectives[0], alpha: 1 }] }],
  }, 409);
  const linked = (await getTrial()).workspace!;
  assert.deepEqual(
    linked.state.points.map((p) => p.supports[0].goals),
    [[{ id: "G1", weight: 1 }], [{ id: "G2", weight: 1 }]],
  );
  assert.equal(linked.state.threshold, plan.threshold);
  assert.deepEqual(
    linked.state.points.map((p) => p.supports[0].weight),
    [1, 1],
  );
  assert.deepEqual(
    linked.report.points.map((p) => p.value),
    [0.85, 0.85],
  );
  // 仅在隔离测试库模拟旧版本遗留的方案送审锁。重新核对大纲无需先撤回。
  const legacyPlan = structuredClone(linked.state);
  const old = legacyPlan.cycles.find(row=>row.id===cycleId)!;
  old.plan!.confirmed = true;
  old.planApproval = {by:"legacy-major",status:"待审核",reason:"历史记录"};
  await db.accreditationWorkspace.update({where:{id:sec.id},data:{data:JSON.parse(JSON.stringify(legacyPlan))}});
  await request(c,{...syllabus,revision:10});
  assert.deepEqual((await getTrial()).workspace!.state.cycles[0].scores,linked.state.cycles[0].scores);
  // 同名课程也必须重新上传大纲和质量报告，未确认、保存失败及重复请求均不得改动原数据。
  const replacement = {
    ...trial,
    action: "plan",
    importDocument: true,
    resetDownstream: true,
    revision: 11,
    plan: {
      ...trialPlan,
      source: "重传培养方案.docx",
      courses: [{ name: course.name, goals: [], syllabusTargets: [] }],
      points: trialPlan.points.map((point) => ({
        ...point,
        supports: [{ course: course.name, weight: 1, goals: [] }],
      })),
    },
  };
  const readTrialRow = () =>
    db.accreditationWorkspace.findUniqueOrThrow({ where: { id: sec.id } });
  const beforeReplace = await readTrialRow();
  await request(c, { ...replacement, resetDownstream: false }, 409);
  await request(c, { ...replacement, importDocument: false }, 422);
  await request(c, { ...replacement, cycleId: undefined }, 422);
  await request(c, {
    ...replacement,
    plan: { ...replacement.plan, courses: [{ name: "不存在的课程", goals: [] }] },
  }, 422);
  assert.deepEqual(await readTrialRow(), beforeReplace);
  await request(c, replacement);
  await request(c, replacement, 409);
  const reset = (await getTrial()).workspace!;
  const resetCycle = reset.state.cycles.find((item) => item.id === cycleId)!;
  assert.equal(reset.state.approval, undefined);
  assert.equal(reset.state.referenceReport, undefined);
  assert.equal(reset.state.confirmed, false);
  assert.deepEqual(reset.state.courses[0].syllabusTargets, []);
  assert.deepEqual(reset.state.courses[0].goals, []);
  assert.deepEqual(resetCycle.scores, {});
  assert.deepEqual(resetCycle.submitted, {});
  assert.deepEqual(resetCycle.reviews, {});
  assert.ok(reset.report.points.every((point) => point.value === null));

  // Update one cell and undo it without replacing the course or another point.
  await request(c, {
    ...trial, action: "patchCourseObjBatch", revision: reset.revision,
    items: [{ targetCourse: course.name, objectives }],
  });
  const beforeCell = (await getTrial()).workspace!;
  const singleCell = {
    ...mapping, revision: beforeCell.revision, mappings: [mappings[0]],
  };
  await request(c, singleCell);
  const editedCell = (await getTrial()).workspace!;
  const expectedPoints = structuredClone(beforeCell.state.points);
  expectedPoints[0].supports[0].goals = mappings[0].goals;
  assert.deepEqual(editedCell.state.points, expectedPoints);
  assert.deepEqual(editedCell.state.courses, beforeCell.state.courses);
  const undoCell = { ...singleCell, revision: editedCell.revision, undoLast: true };
  await request(reviewer, undoCell, 409);
  await request(c, { ...undoCell, mappings: [mappings[1]] }, 409);
  await request(c, undoCell);
  const undoneCell = (await getTrial()).workspace!;
  assert.deepEqual(undoneCell.state.points, beforeCell.state.points);
  assert.deepEqual(
    undoneCell.state.cycles.map(batch => [batch.scores, batch.submitted]),
    beforeCell.state.cycles.map(batch => [batch.scores, batch.submitted]),
  );
  await request(c, undoCell, 409);
  await request(c, { ...undoCell, revision: undoneCell.revision }, 409);

  // 第四步必须整批保存，非法的第二行不能留下第一行或清除原成绩。
  const pointReview = {
    ...trial,
    action: "reviewPoints",
    revision: undoneCell.revision,
    edits: [
      { pointId: "1-1", course: course.name, goalId: "G2", weight: 1 },
      { pointId: "1-2", course: course.name, goalId: "G1", weight: 1 },
    ],
  };
  for (const change of [{ weight: 0.8 }, { goalId: "UNKNOWN" }]) {
    await request(c, {
      ...pointReview,
      edits: [pointReview.edits[0], { ...pointReview.edits[1], ...change }],
    }, 422);
  }
  await request(o, pointReview, 404);
  const afterFailure = (await getTrial()).workspace!;
  assert.equal(afterFailure.revision, undoneCell.revision);
  assert.deepEqual(afterFailure.state.points, undoneCell.state.points);
  await request(c, pointReview);
  await request(c, pointReview, 409);
  const checked = (await getTrial()).workspace!;
  assert.equal(checked.revision, undoneCell.revision + 1);
  assert.deepEqual(
    checked.state.points.map((p) => p.supports[0].goals),
    mappings.map((x) => x.goals),
  );
  assert.deepEqual(
    checked.state.cycles.map((batch) => [batch.scores, batch.submitted]),
    undoneCell.state.cycles.map((batch) => [batch.scores, batch.submitted]),
  );
  assert.deepEqual(checked.report.points.map((p) => p.value), [0.7, 0.8]);

  const receiver = await session(owner.id);
  const destination = await request(a, {
    action: "college",
    name: "协作测试学院",
    managerIds: [owner.id],
  });
  const project = await request(receiver, {
    action: "workspace",
    name: "协作测试",
    collegeId: destination.id,
  });
  const scope = { ...scoped, workspaceId: project.id };
  await request(receiver, {
    ...scope,
    action: "plan",
    revision: 0,
    plan: {
      ...plan,
      name: "协作测试",
      confirmed: false,
      courses: [{ name: course.name, goals: plan.courses[0].goals }],
    },
  });
  const application = {
    ...scope,
    action: "cooperate",
    targetCourse: course.name,
    collegeId,
    revision: 1,
  };
  await request(receiver, { ...application, collegeId: destination.id }, 422);
  await request(receiver, application);
  const ticket = (await request<Payload>(c)).inbox.find(
    (x) => x.workspaceId === project.id,
  )!;
  assert.ok(ticket);
  const resolution = {
    ...scope,
    action: "resolveCooperation",
    requestId: ticket.requestId,
    decision: "approve",
    sourceCourseId: course.id,
    revision: 2,
  };
  await request(receiver, resolution, 403);
  await request(c, undefined, 404, api + "?workspaceId=" + project.id);
  await request(c, resolution);
  const assigned = async () =>
    (
      await request<{ items: { workspaceId: string }[] }>(
        t,
        undefined,
        200,
        courseApi,
      )
    ).items.some((x) => x.workspaceId === project.id);
  assert.equal(await assigned(), true);
  await request(t, { ...manual, ...scope, revision: 3 }, 200, courseApi);
  await request(receiver, { ...resolution, revision: 4, decision: "cancel" });
  assert.equal(await assigned(), false);
  await request(t, { ...manual, ...scope, revision: 5 }, 404, courseApi);
  console.log(
    "Verified cross-college granting, teacher scope, revocation and per-person reconciliation",
  );
  const file = { fileVersionId: course.id, checksumSha256: "d".repeat(64) };
  const job = await db.backgroundJob.create({
    data: {
      type: STANDALONE_SYLLABUS_JOB_TYPE,
      status: "SUCCEEDED",
      requestedById: teacher.id,
      idempotencyKey: randomUUID(),
      inputFingerprint: "a".repeat(64),
      input: {},
      result: { ...file, provider: "mock" },
    },
  });
  await assert.rejects(
    verifyStandaloneSyllabusReference(teacher.id, { ...file, jobId: job.id }),
    /测试解析结果/,
  );
  await db.backgroundJob.update({
    where: { id: job.id },
    data: { result: { ...file, provider: "openai-compatible" } },
  });
  assert.equal(
    (
      await verifyStandaloneSyllabusReference(teacher.id, {
        ...file,
        jobId: job.id,
      })
    ).provider,
    "openai-compatible",
  );
  // A new cohort goes directly from a draft to result review, with no plan decision or course review.
  const direct = await request(c,{...create,name:"达成度直审"});
  await request(c,{...grant,workspaceId:direct.id});
  const draftScope={...scoped,workspaceId:direct.id};
  await request(m,{...draftScope,action:"plan",revision:1,plan:{...plan,confirmed:false,
    name:"达成度直审",courses:[{name:course.name,goals:plan.courses[0].goals},{name:"非支撑选修课",goals:[]}]}});
  await request(m,{...patch,...draftScope,revision:2});
  const directStep=(step:string,revision:number)=>({...draftScope,action:"workflow",step,revision});
  await request(m,directStep("submit",3));
  await request(m,{...draftScope,action:"plan",revision:4,plan:{...plan,confirmed:false,name:"达成度直审"}},409);
  await request(m,{...draftScope,action:"finalizePlan",mode:"unlock",revision:4},409);
  await request(c,directStep("accept",4));
  await request(c, { ...directStep("publish", 5), requirements: [1] }, 409);
  await request(c,{...directStep("confirm",5),requirements:[1],reason:"下学期补充练习后复查"});
  await request(c,directStep("publish",6));
  const actual = (await request<Payload>(m,undefined,200,api+"?workspaceId="+direct.id)).workspace!;
  assert.equal(actual.report.minimum,0.3);
  assert.ok(actual.state.cycles[0].snapshot?.plan.courses.some(c=>c.name==="非支撑选修课"));
  assert.equal(actual.statuses[course.name], "通过");
  assert.equal(actual.state.cycles[0].scores[course.name].G1,0.3);
  assert.equal(actual.state.cycles[0].locked,false);
  assert.ok(!actual.approvalEntries.some(e=>e.label.startsWith("方案")));
  assert.equal(actual.state.cycles[0].planApproval,undefined);
  assert.equal(actual.state.cycles[0].snapshot?.approval,undefined);

  // 旧版发布、归档时没有逐门记录。重新开放时即使残留有效的旧记录，也不能作为本次通过依据。
  const original = actual.state.cycles[0];
  const legacy = {
    ...original,
    reviews: undefined,
    attainment: undefined,
    snapshot: undefined,
  };
  const legacyCycles = [
    { ...legacy, id: "2025", name: "2025级", locked: false },
    { ...legacy, id: "2023", name: "2023级", locked: true, phase: undefined },
    {
      ...legacy,
      id: "2024",
      name: "2024级",
      phase: undefined,
      archivedReport: undefined,
      reviews: original.reviews,
    },
  ];
  const beforeLegacyRead = await db.accreditationWorkspace.update({
    where: { id: direct.id },
    data: {
      data: JSON.parse(JSON.stringify({
        ...actual.state,
        cycles: [original, ...legacyCycles],
      })),
    },
  });
  for (const item of legacyCycles) {
    const url = api + "?workspaceId=" + direct.id + "&cycleId=" + item.id;
    const result = await request<Payload>(m, undefined, 200, url);
    const summary = result.summaries.find(
      (row) => row.id === direct.id && row.cycleId === item.id,
    );
    const open = item.id === "2024";
    assert.equal(result.workspace?.statuses[course.name], open ? "待复核" : "通过");
    assert.equal(summary?.reviewed, open ? 0 : 1);
    assert.deepEqual(
      result.workspace?.state.cycles.find((row) => row.id === item.id)?.scores,
      original.scores,
    );
  }
  assert.deepEqual(
    await db.accreditationWorkspace.findUniqueOrThrow({ where: { id: direct.id } }),
    beforeLegacyRead,
  );

  // 撤销只作用于选定的已发布批次，原成绩和审核事件在再次送审后仍可查。
  const readDirect = async (id = cycleId) => {
    const payload = await request<Payload>(m, undefined, 200, api + "?workspaceId=" + direct.id + "&cycleId=" + id);
    assert.ok(payload.workspace);
    return payload.workspace;
  };
  const revoke = { ...directStep("unpublish", 7), reason: "需要调整教学大纲" };
  await request(m, revoke, 403);
  await request(a, revoke, 403);
  await request(c, { ...revoke, cycleId: "2023" }, 409);
  await request(c, { ...revoke, cycleId: "2024" }, 409);
  await request(c, { ...revoke, revision: 6 }, 409);
  await request(c, revoke);
  await request(c, directStep("unpublish", 8), 409);
  const reopened = await readDirect();
  const editable = reopened.state.cycles.find(row => row.id === cycleId);
  assert.ok(editable);
  assert.equal(editable.phase, undefined);
  assert.equal(editable.locked, false);
  assert.equal(editable.snapshot, undefined);
  assert.equal(editable.archivedReport, undefined);
  assert.equal(editable.plan?.confirmed, false);
  assert.deepEqual(editable.scores, original.scores);
  assert.deepEqual(editable.submitted, original.submitted);
  assert.deepEqual(editable.retainedResults, []);
  assert.deepEqual(editable.attainment?.confirmed, []);
  assert.equal(editable.attainment?.acceptedAt, undefined);
  assert.equal(reopened.statuses[course.name], "待复核");
  assert.equal(reopened.approvalEntries[0].label, "撤销发布");
  assert.equal(reopened.approvalEntries[0].reason, revoke.reason);
  assert.equal(reopened.approvalEntries[0].role, "院级管理员");
  assert.deepEqual(reopened.approvalEntries.slice(1), actual.approvalEntries);
  assert.equal(reopened.state.cycles.find(row => row.id === "2025")?.phase, "已发布");
  const revisedPlan = {
    ...plan, name: "达成度直审", source: "修改版方案.docx", confirmed: false,
    courses: [{ name: course.name, goals: [], syllabusTargets: [] }],
    points: [{ id: "1-1", description: "应用", supports: [{course:course.name,weight:1,goals:[]}] }],
  };
  await request(m, { ...draftScope, revision: 8, action: "plan", importDocument: true,
    resetDownstream: true, plan: revisedPlan });
  await request(m, { ...draftScope, revision: 9, action: "importSyllabi", items: [{
    course: course.name, file: "修改版大纲.docx",
    targets: [{id:"G1",name:"程序设计基础",points:["1-1"],evidence:"1.1"}],
  }] });
  const reuploaded = await readDirect();
  assert.deepEqual(reuploaded.state.cycles[0].scores, original.scores);
  assert.equal(reuploaded.state.courses[0].syllabusName, "修改版大纲.docx");
  assert.equal(reuploaded.state.source, "修改版方案.docx");
  assert.deepEqual(reuploaded.approvalEntries, reopened.approvalEntries);
  await request(m, directStep("submit",10));
  await request(c, directStep("publish",11),409);
  await request(c, directStep("accept",11));
  await request(c, {...directStep("confirm",12), requirements:[1], reason:"重新核查改进措施"});
  await request(c, directStep("publish",13));
  const nextRelease = await readDirect();
  assert.equal(nextRelease.approvalEntries[0].version, 2);
  assert.equal(nextRelease.report.minimum, 0.3);
  assert.deepEqual(nextRelease.approvalEntries.slice(-reopened.approvalEntries.length), reopened.approvalEntries);
  await request(c, {...directStep("unpublish",14),cycleId:"2025"});
  const legacyDraft = (await readDirect("2025")).state.cycles.find(row=>row.id==="2025");
  assert.ok(legacyDraft);
  assert.equal(legacyDraft.phase,undefined);
  assert.equal(legacyDraft.archivedReport,undefined);
  assert.deepEqual(legacyDraft.scores,original.scores);
  assert.deepEqual(legacyDraft.retainedResults,[]);
  console.log("Unpublish passed: college only, legacy, audit, plan/outline re-upload and V2 publication");

  // Validate per-issue resolution and history on an independent version.
  await request(c, directStep("unpublish", 15));
  await request(m, directStep("submit", 16));
  const issues = [
    {step: 2, course: course.name, reason: "补充大纲考核依据"},
    {step: 4, course: course.name, pointId: "1-1", reason: "复核权重"},
  ];
  await request(c, {...directStep("return", 17), issues});
  const response = {
    ...draftScope, revision: 18, action: "explainCorrection", version: 3, index: 1,
    reason: "本项仅有一门支撑课程，核对权重为 100%。",
  };
  await request(a, response, 403);
  await request(c, response, 403);
  await request(m, {...response, version: 2}, 409);
  await request(m, {...response, index: 5}, 409);
  await request(m, directStep("submit", 18), 409);
  await request(m, response);
  await request(m, response, 409);
  await request(m, directStep("submit", 19), 409);
  await request(m, {
    ...draftScope, revision: 19, action: "importSyllabi", items: [{
      course: course.name, file: "补正大纲.docx",
      targets: [{id: "G1", name: "程序设计基础", points: ["1-1"], evidence: "1.1 期末考核"}],
    }],
  });
  const fixed = await readDirect();
  assert.deepEqual(fixed.state.cycles[0].scores, original.scores);
  await request(m, directStep("submit", 20));
  const submittedAgain = await readDirect();
  const nextRound = submittedAgain.state.cycles.find(row=>row.id===cycleId)?.attainment;
  assert.equal(nextRound?.version,4);
  assert.equal(nextRound?.returnIssues,undefined);
  assert.deepEqual(nextRound?.confirmed,[]);
  assert.deepEqual(submittedAgain.approvalEntries[1].issues,issues);
  assert.equal(submittedAgain.approvalEntries[0].resolutions?.[0].status,"已保存");
  assert.equal(submittedAgain.approvalEntries[0].resolutions?.[1].explanation,response.reason);
  assert.deepEqual(submittedAgain.approvalEntries.slice(-nextRelease.approvalEntries.length),nextRelease.approvalEntries);
  console.log("Return item responses, version isolation, permissions and history passed.");


  // The college's open dashboard receives a change from a different major.
  const extra = await request(c,{...create,name:"方案复审"});
  await request(c,{...grant,workspaceId:extra.id});
  const ps={...scoped, workspaceId:extra.id};
  const extraPage=api+"?workspaceId="+extra.id+"&cycleId="+cycleId;
  const sample={...plan,name:"方案复审",confirmed:false,courses:[{name:course.name,goals:plan.courses[0].goals}]};
  await request(m,{...ps,action:"plan",revision:1,plan:sample});
  const collegeFeed=await fetch(origin+progressPath+"&scope=college",{headers:{cookie:c},signal:AbortSignal.timeout(12000)});
  const events=collegeFeed.body!.getReader();
  assert.match(new TextDecoder().decode((await events.read()).value),/data: \d+/);
  await request(m,{...ps,action:"plan",revision:2,plan:{...sample,threshold:0.71,confirmed:true}});
  assert.match(new TextDecoder().decode((await events.read()).value),/data: changed/);
  await events.cancel();
  await request(m,{...ps,action:"finalizePlan",mode:"lock",revision:3},409);
  await request(c,{...ps,action:"decision",revision:3,approve:false,reason:"请调整达标阈值"},409);
  const left=await request<Payload>(m,undefined,200,extraPage);
  assert.equal(left.workspace!.state.threshold,0.71);
  assert.deepEqual(left.workspace!.approvalEntries,[]);
  assert.equal(await db.notification.count({where:{sourceId:extra.id,title:{startsWith:"毕业要求评价 · 方案"}}}),0);
  // 历史方案审批与对比仍可追溯，但不列为当前待办，也不能继续审批。
  const history = structuredClone(left.workspace!.state);
  const legacyBatch = history.cycles.find(item=>item.id===cycleId)!;
  for(const [i,status] of (["待审核","已退回","待审核"] as const).entries()){
    legacyBatch.plan!.threshold = i===2?0.71:0.65;
    legacyBatch.plan!.confirmed = status==="待审核";
    legacyBatch.planApproval={status,by:"legacy",reason:"历史审批"};
    await db.accreditationEvent.create({data:{workspaceId:extra.id,actorId:"legacy",
      action:status==="待审核"?"finalizePlan":"decision",reason:"历史审批",
      createdAt:new Date(Date.now()-5000+i*1000),
      snapshot:JSON.parse(JSON.stringify({cycleId,after:history}))}});
  }
  await db.accreditationWorkspace.update({where:{id:extra.id},data:{data:JSON.parse(JSON.stringify(history))}});
  const allBatches=await request<Payload>(c,undefined,200,api+"?workspaceId="+workspaceId+"&cycleId="+nextCycle);
  assert.deepEqual(collegeTasks(allBatches,collegeId).filter(t=>t.workspace===extra.id),[]);
  const overviewUrl = "/api/admin/governance/overview?cycleName="+encodeURIComponent("2026级");
  await request("",undefined,401,overviewUrl);
  await request(c,undefined,403,overviewUrl);
  await request(m,undefined,403,overviewUrl);
  const schoolOverview=await request<{
    colleges:{id:string;majors:{id:string;planStatus:string}[]}[];
    anomalies:{workspaceId?:string;kind:string}[];
  }>(a,undefined,200,overviewUrl);
  const schoolRow=schoolOverview.colleges.find(row=>row.id===collegeId)?.majors.find(row=>row.id===extra.id);
  assert.equal(schoolRow?.planStatus, "已配置");
  assert(!schoolOverview.anomalies.some(row=>row.kind==="PLAN_UNCONFIRMED"));
  const resubmitted=(await request<Payload>(c,undefined,200,extraPage)).workspace!;
  assert.deepEqual(resubmitted.approvalEntries.map(e=>e.label),["方案送审","方案退回","方案送审"]);
  const planUrl=comparison(resubmitted.approvalEntries[0].id,cycleId,extra.id);
  const delta=await request<ReviewDiff>(c,undefined,200,planUrl);
  assert.ok(delta.rows.some(r=>r.item==="达标阈值"&&r.status==="修改"&&r.after==="0.71"));
  assert.deepEqual(delta,await request<ReviewDiff>(m,undefined,200,planUrl));
  await request(c,{...ps,action:"decision",revision:3,approve:true},409);
  await request(m,{...ps,action:"plan",revision:3,plan:{...sample,threshold:0.72}});
  const saved=(await request<Payload>(m,undefined,200,extraPage)).workspace!;
  assert.equal(saved.state.threshold,0.72);
  assert.deepEqual(saved.approvalEntries,resubmitted.approvalEntries);
  // 文件导入无需教师。旧页面带来的教师字段也不应触发建课或清空真实关联。
  const standalone = await request(c, { ...create, name: "文件导入回归" });
  const files = { ...scoped, workspaceId: standalone.id };
  await request(c, { ...grant, workspaceId: standalone.id });
  await request(m, {
    ...files,
    action: "plan",
    revision: 1,
    plan: {
      ...sample,
      name: "文件导入回归",
      courses: [{ ...sample.courses[0], teacher: "模拟" }],
    },
  });
  const readCourse = async () =>
    (await request<Payload>(m, undefined, 200, api + "?workspaceId=" + standalone.id + "&cycleId=" + cycleId))
      .workspace!.state.courses[0];
  const upload = {
    ...files,
    action: "syncCourseSyllabus",
    targetCourse: course.name,
    syllabusName: "教学大纲.docx",
  };
  const before = await db.course.count();
  await request(m, { ...upload, revision: 2 });
  const imported = await readCourse();
  assert.equal(imported.teacher, "");
  assert.equal(imported.teacherId, "");
  assert.ok(!imported.sourceCourseId);
  assert.equal(imported.syllabusName, upload.syllabusName);
  await request(m, { ...upload, revision: 3, teacherId: teacher.id });
  assert.ok(!(await readCourse()).sourceCourseId);
  assert.equal((await readCourse()).teacherId, "");
  const link = {
    ...files,
    action: "syncCourseSyllabus",
    targetCourse: course.name,
    revision: 4,
    syncToTeacherCourse: true,
  };
  await request(m, link, 422);
  await request(m, { ...link, teacherId: otherTeacher.id }, 403);
  await request(m, { ...link, teacherId: teacher.id });
  const connected = await readCourse();
  assert.equal(connected.sourceCourseId, course.id);
  assert.equal(connected.teacherId, teacher.id);
  await request(m, {
    ...upload,
    revision: 5,
    syllabusName: "新版大纲.docx",
    teacherId: "",
    syncToTeacherCourse: false,
  });
  const refreshed = await readCourse();
  assert.equal(refreshed.syllabusName, "新版大纲.docx");
  assert.equal(refreshed.sourceCourseId, connected.sourceCourseId);
  assert.equal(refreshed.teacherId, connected.teacherId);
  assert.equal(await db.course.count(), before);
  console.log("File import, opt-in course association and re-upload passed.");
  console.log("College and major review passed: multi-batch events, returns, V2/V3 comparisons, permissions and unchanged history.");
  console.log(
    "Accreditation HTTP passed: permissions, course reporting, published revisions, archive, export and mock exclusion.",
  );
}

async function main() {
  const server = spawn(
    process.execPath,
    [
      resolve("node_modules/next/dist/bin/next"),
      "start",
      "-H",
      "127.0.0.1",
      "-p",
      String(port),
    ],
    { windowsHide: true, stdio: "inherit" },
  );
  try {
    for (let i = 0; i < 60; i++) {
      if (server.exitCode !== null) throw new Error("Test server stopped");
      const ready = await fetch(origin + "/login").catch(() => null);
      if (ready?.ok) return await exercise();
      await new Promise((done) => setTimeout(done, 250));
    }
    throw new Error("Test server not ready");
  } finally {
    server.kill();
    await db.$disconnect();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
