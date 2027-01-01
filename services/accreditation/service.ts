import { traceEvents, type TraceQuery } from "./trace-events";
import { objectiveEvidence, type ObjectiveQuery } from "./objective-evidence";
import { hasSimulation } from "./publication-simulation";
import { createHash } from "node:crypto";
import { canManageAccreditation, grantEnd, validGrant } from "./access";
import { assertRole } from "@/services/auth/policy";
import "server-only";
import { blankEvaluationPlan, createEvaluationCycle, isEvaluationReadOnly } from "./evaluation-cycles";
import { planStatusLabel } from "./plan-status";
import { compareSubmissions, reviewPairs } from "./review-comparison";
import { notifyProgress } from "./progress-events";
import { correctionRows,correctionEvidence,correctionTargetValid,correctionLink,setCorrection } from "./corrections";
import { archivePaused, submissionIssues, transition } from "./attainment-review";
import { getFiveStepSummary } from "./five-step-summary";
import { evaluationPhase, reportReviewProgress } from "./evaluation-scope";
import { courseDataSummary, recordCourseCorrection } from "./course-data";
import { requiredCourses, reviewBlock, type ApprovalEntry } from "./approval-flow";
import { AuditAction, AuditTargetType, Prisma, Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireUserSchoolId } from "@/services/schools/tenant";
import type { AuthenticatedUser } from "@/services/auth/types";
import { AccreditationError } from "./errors";
import { applyComparisonMapping, cohortInfo } from "./cohort-results";
import { applyPointReview } from "./point-review";
import { fillCertainMappings, inspectMappings, seedSyllabusGoals, syllabusGoals } from "./goal-matching";
import { carryCourseResults, retainIncompatibleGrades, savedResult } from "./carry-course-results";
import { mergeDraftCourses, sameResults } from "./course-merge";
import { reviewCourseName } from "./course-name-actions";
import { createPlan, evaluate, isSingleGoal, validatePlan } from "./calculation.mjs";
import { aggregatePublishedResults } from "./aggregate.mjs";
import {
  previewMinimum,
  summarizeDataSourceBreakdown,
  isCourseApproved,
  needsPlanReplacement,
  matchImportedCourseName,
  normalizeCourseName,
  resolveCyclePlan,
} from "./helpers";
import {
  courseSourceChanged,
  planSchema,
  type Plan,
  type State,
  type Action,
} from "./schemas";
import seed from "./computer.json";
import security from "./security.json";
import type { Cycle } from "./schemas";
// P0-03: 届次独立培养方案辅助函数（优先采用届次自有 plan，未物化时平滑回退至工作区顶层）
function extractPlanFromState(state: State): Plan {
  return planSchema.parse(
    structuredClone({
      name: state.name,
      version: state.version,
      source: state.source,
      planOriginal: state.planOriginal,
      referenceReport: state.referenceReport,
      threshold: state.threshold,
      confirmed: state.confirmed,
      requirements: state.requirements,
      points: state.points,
      courses: state.courses,
    }),
  );
}
function cycleEffectivePlan(state: State, cycle?: Cycle): Plan {
  return resolveCyclePlan(state, cycle);
}
const isCycleFrozen = isEvaluationReadOnly;

// 仅对数据库读取的工作副本补齐旧草稿；三端复用，绝不回写或整理已冻结的方案。
export function prepareCycleForRead(state: State, batch: Cycle) {
  if (isCycleFrozen(batch)) return;
  const plan = cycleEffectivePlan(state,batch);
  if (!batch.plan && !inspectMappings(plan).some(row=>!row.support.goals.length && row.course?.goals.length) &&
      new Set(plan.courses.map(c=>normalizeCourseName(c.name))).size===plan.courses.length) return;
  if (!batch.plan) {
    batch.plan = extractPlanFromState(state);
    batch.planApproval = state.approval;
  }
  mergeDraftCourses(batch.plan,batch);
  fillCertainMappings(batch.plan);
}

// P0-08: 校级默认对学生姓名与学号脱敏（例：张三（20260001） -> 张*（2026****01））
export function maskStudentPerson(person: string): string {
  const trimmed = person.trim();
  if (!trimmed) return trimmed;
  const match = trimmed.match(/^(.+?)[（(]([^）)]+)[）)]$/u);
  const maskName = (name: string) => {
    const chars = Array.from(name.trim());
    if (chars.length <= 1) return "*";
    return chars[0] + "*".repeat(chars.length - 1);
  };
  const maskNo = (no: string) => {
    const s = no.trim();
    if (s.length <= 4) return "*".repeat(s.length);
    if (s.length <= 6) return s.slice(0, 2) + "***" + s.slice(-1);
    return s.slice(0, 4) + "****" + s.slice(-2);
  };
  if (match) {
    return `${maskName(match[1]!)}（${maskNo(match[2]!)}）`;
  }
  return maskName(trimmed);
}

function roster(audit: Prisma.JsonValue): string[] {
  if (!Array.isArray(audit)) return [];
  const record = [...audit]
    .reverse()
    .find(
      (x) =>
        x &&
        typeof x === "object" &&
        !Array.isArray(x) &&
        x.action === "roster",
    ) as { userIds?: string[] } | undefined;
  return record?.userIds ?? [];
}
// An explicit current college overrides stale membership entries from the legacy roster.
function scopedTeacher(college: {
  id: string;
  audit: Prisma.JsonValue;
}): Prisma.UserWhereInput {
  return {
    role: "TEACHER",
    status: "ACTIVE",
    deletedAt: null,
    OR: [
      { collegeId: college.id },
      { collegeId: null, id: { in: roster(college.audit) } },
    ],
  };
}
function fingerprint(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
function signature(state: Plan, name: string) {
  const c = state.courses.find((x) => x.name === name);
  return fingerprint([
    c?.name,
    c?.teacherId,
    c?.sourceCourseId,
    c?.goals.map((g) => [g.id, g.name]),
  ]);
}
function grantFor(c: Cycle, name: string) {
  return c.collaborations?.find(
    (x) => x.course === name && x.status === "已通过",
  );
}
function stamp(c: Cycle, name: string, sources: unknown) {
  return JSON.stringify([
    c.submitted[name],
    ...(c.exceptions ?? [])
      .filter((x) => x.course === name)
      .map((x) => x.key)
      .sort(),
    Object.entries(c.scores[name] ?? {}).sort(),
    Array.isArray(sources)
      ? sources
          .filter((s) => s.targetCourse === name)
          .map((s) => s.runId)
          .sort()
      : [],
  ]);
}
function courseStatus(cycle: Cycle, name: string, sources: unknown) {
  if (!cycle.submitted[name]) return "待报送";
  if (isCourseApproved(cycle, name)) return "通过";
  const review = cycle.reviews?.[name];
  return review?.status === "退回" && review.stamp === stamp(cycle, name, sources)
    ? "退回"
    : "待复核";
}

function statuses(c: Cycle, s: Plan, sources: unknown) {
  return Object.fromEntries(
    s.courses.map(({ name }) => [name, courseStatus(c, name, sources)]),
  );
}

type Tx = Prisma.TransactionClient;
function check(
  ok: unknown,
  message = "无权访问该认证资源",
  status: 403 | 404 | 409 | 422 = 403,
): asserts ok {
  if (!ok) throw new AccreditationError(message, status);
}
const json = (data: unknown) =>
  JSON.parse(JSON.stringify(data)) as Prisma.InputJsonValue;
const decode = (value: Prisma.JsonValue) => value as unknown as State;
function initial(
  name: string,
  template?: "blank" | "computer" | "security",
): State {
  if (template === "blank") {
    return {
      ...blankEvaluationPlan(name, "2026版"),
      cycles: [
        {
          id: "2026",
          name: "2026级",
          scores: {},
          submitted: {},
          bindings: {},
          locked: false,
        },
      ],
      audit: [],
    };
  }
  const useSecurity = template
    ? template === "security"
    : name.includes("信息安全");
  return {
    ...createPlan(useSecurity ? security : seed),
    name,
    source:
      (useSecurity ? "信息安全" : "计算机科学与技术") +
      " · 2026 版人才培养方案 · 表 1 / 表 2",
  };
}
const isCollegeManager = (
  user: AuthenticatedUser,
  college: { managerIds: string[]; audit: Prisma.JsonValue },
) =>
  user.role === Role.ADMIN ||
  (college.managerIds.includes(user.id) && validGrant(college.audit));
async function teachers(tx: Tx, schoolId: string, ids: string[]) {
  const distinct = [...new Set(ids)];
  const count = await tx.user.count({
    where: {
      id: { in: distinct },
      schoolId,
      role: Role.TEACHER,
      status: "ACTIVE",
      deletedAt: null,
    },
  });
  check(count === distinct.length, "授权对象必须是本校有效教师", 422);
}
async function workspace(
  tx: Tx,
  user: AuthenticatedUser,
  schoolId: string,
  id: string,
  courseId?: string,
  review?: Extract<Action, { action: "resolveCooperation" }>,
  contributionCycleId?: string,
) {
  const row = await tx.accreditationWorkspace.findFirst({
    where: { id, college: { schoolId } },
    include: { college: true },
  });
  check(row, "认证资源不存在", 404);
  const state = decode(row.data);
  const collegeManager = isCollegeManager(user, row.college);
  const manager =
    collegeManager ||
    (row.managerIds.includes(user.id) && validGrant(row.college.audit, row.id));
  if (courseId) {
    const batch = state.cycles.find((item) => item.id === contributionCycleId);
    check(batch, "课程填报任务不存在", 404);
    check(
      cycleEffectivePlan(state, batch).courses.some(
        (c) => c.teacherId === user.id && c.sourceCourseId === courseId,
      ) ||
        batch.collaborations?.some(
          (x) =>
            x.status === "已通过" &&
            x.teacherId === user.id &&
            x.sourceCourseId === courseId,
        ),
      "课程填报任务不存在",
      404,
    );
  } else if (review && review.decision === "confirmHome") {
    check(collegeManager, "仅申请方学院院级管理员可确认跨院协作");
  } else if (review && review.decision !== "cancel") {
    const ticket = state.cycles
      .find((x) => x.id === review.cycleId)
      ?.collaborations?.find((x) => x.id === review.requestId);
    const source =
      ticket &&
      (await tx.accreditationCollege.findFirst({
        where: { schoolId, id: ticket.collegeId },
      }));
    check(source && isCollegeManager(user, source), "仅协作学院负责人可审批");
  } else {
    check(manager, "认证资源不存在", 404);
  }
  return { row, state, collegeManager };
}

// Batch-read the same database and current GradebookPublication used by Smart Learning.
export async function liveState(
  tx: Tx | typeof prisma,
  state: State,
  cycleId: string,
  schoolId: string,
  college: { id: string; audit: Prisma.JsonValue },
  visibleCourses?: Set<string>,
) {
  const next = {
      ...state,
      cycles: state.cycles.map((c) =>
        c.id === cycleId ? structuredClone(c) : c,
      ),
    },
    cycle = next.cycles.find((c) => c.id === cycleId);
  check(cycle, "评价批次不存在", 404);
  if (cycle.locked || cycle.phase === "已发布")
    return {
      state: next,
      problems: [] as string[],
      sources: cycle.sourceVersions ?? [],
    };
  cycle.cohort = [];
  cycle.exceptions = [];
  const included: Record<string, string[]> = {};
  const bindings = Object.fromEntries(
      Object.entries(cycle.bindings ?? {}).filter(
        ([name]) => !visibleCourses || visibleCourses.has(name),
      ),
    ),
    ids = [...new Set(Object.values(bindings).flatMap((b) => b.gradebookIds))];
  if (!ids.length)
    return { state: next, problems: [] as string[], sources: [] };
  const books = await tx.courseGradebook.findMany({
    where: {
      id: { in: ids },
      course: { teacher: { schoolId, ...scopedTeacher(college) } },
    },
    select: {
      id: true,
      currentPublicationId: true,
      course: { select: { id: true, teacherId: true, term: true } },
      classroom: {
        select: {
          courseId: true,
          teacherId: true,
          id: true,
          name: true,
          memberships: {
            where: { status: "ACTIVE" },
            select: {
              studentId: true,
              student: {
                select: {
                  profile: { select: { displayName: true, studentNo: true } },
                },
              },
            },
          },
          _count: { select: { memberships: { where: { status: "ACTIVE" } } } },
        },
      },
    },
  });
  const publications = books.flatMap((b) =>
    b.currentPublicationId ? [b.currentPublicationId] : [],
  );
  const runs = await tx.courseOutcomeAttainmentRun.findMany({
    where: {
      gradebookId: { in: ids },
      gradebookPublicationId: { in: publications },
    },
    orderBy: { calculatedAt: "desc" },
    include: {
      results: {
        include: {
          students: {
            select: {
              studentId: true,
              status: true,
              student: {
                select: {
                  profile: { select: { displayName: true, studentNo: true } },
                },
              },
            },
          },
        },
      },
    },
  });
  const problems: string[] = [],
    sources: {
      targetCourse: string;
      runId: string;
      gradebookId: string;
      publicationId: string;
      ruleVersion: string;
    }[] = [];
  const supportNames = new Set(requiredCourses(cycleEffectivePlan(next, cycle)));
  for (const [name, binding] of Object.entries(bindings)) {
    delete cycle.scores[name];
    delete cycle.submitted[name];
    const target = cycleEffectivePlan(next, cycle).courses.find(
      (c) => c.name === name,
    );
    try {
      check(target && target.goals.length, "课程目标尚未配置", 422);
      const selected = binding.gradebookIds.map((id) => {
        const book = books.find((b) => b.id === id);
        check(
          book &&
            (!target.sourceCourseId ||
              book.course.id === target.sourceCourseId) &&
            book.classroom.courseId === book.course.id &&
            book.course.teacherId === target.teacherId &&
            book.classroom.teacherId === target.teacherId,
          "源课程或班级归属已变化",
          422,
        );
        const run = runs.find(
          (r) =>
            r.gradebookId === id &&
            r.courseId === book.course.id &&
            r.classroomId === book.classroom.id &&
            r.gradebookPublicationId === book.currentPublicationId,
        );
        check(run, "尚无当前正式成绩版本的课程目标达成度", 422);
        return { book, run };
      });
      check(
        new Set(selected.map((x) => x.book.classroom.id)).size ===
          selected.length,
        "同一班级不能选多个成绩台账重复汇总",
        422,
      );
      for (const { book, run } of selected) {
        const active = new Set(
          book.classroom.memberships.map((x) => x.studentId),
        );
        const people = new Map(
          book.classroom.memberships.map((x) => [
            x.studentId,
            x.student.profile,
          ]),
        );
        const results = run.results
          .filter((r) => Object.values(binding.goalMap).includes(r.outcomeCode))
          .sort((a, b) => a.outcomeCode.localeCompare(b.outcomeCode))
          .map((r) => {
            for (const x of r.students)
              people.set(x.studentId, x.student.profile);
            return {
              code: r.outcomeCode,
              status: new Map(r.students.map((x) => [x.studentId, x.status])),
            };
          });
        for (const [sid, profile] of people) {
          const issues = active.has(sid) ? [] : ["已不在当前班级名册"];
          for (const r of results) {
            const status = r.status.get(sid);
            if (status !== "INCLUDED")
              issues.push(
                r.code +
                  " · " +
                  (status === "EXCLUDED_EXEMPT"
                    ? "免修"
                    : status === "EXCLUDED_MISSING"
                      ? "缺成绩"
                      : "未列入正式结果"),
              );
          }
          if (issues.length)
            cycle.exceptions.push({
              key: fingerprint([cycle.id, name, run.id, sid, issues]),
              course: name,
              classroom: book.classroom.name,
              person:
                [profile?.displayName, profile?.studentNo]
                  .filter(Boolean)
                  .join(" · ") || "学生 " + fingerprint(sid).slice(0, 8),
              issues,
            });
        }
      }
      const values: Record<string, number> = {};
      for (const goal of target.goals) {
        const code = binding.goalMap[goal.id];
        check(code, "目标映射缺失", 422);
        const rows = selected.map(({ run }) => {
          const result = run.results.find((r) => r.outcomeCode === code);
          check(result, "正式方案的源目标编号已变化，请重新映射", 422);
          return {
            attainmentIndex: result.attainmentIndex?.toString() ?? null,
            participantCount: result.participantCount,
            studentIds: result.students
              .filter((s) => s.status === "INCLUDED")
              .map((s) => s.studentId),
          };
        });
        try {
          values[goal.id] = aggregatePublishedResults(rows).value;
          included[JSON.stringify([name, goal.id])] = rows.flatMap(
            (r) => r.studentIds,
          );
        } catch (error) {
          throw new AccreditationError(
            error instanceof Error ? error.message : "参评数据不完整",
          );
        }
      }
      cycle.cohort.push(
        ...selected.map(({ book, run }) => ({
          course: name,
          className: book.classroom.name,
          term: book.course.term,
          count: book.classroom._count.memberships,
          goals: run.results
            .filter((r) =>
              Object.values(binding.goalMap).includes(r.outcomeCode),
            )
            .map((r) => ({
              code: r.outcomeCode,
              participants: r.participantCount,
              value: r.attainmentIndex?.toString() ?? null,
            })),
        })),
      );
      cycle.scores[name] = values;
      cycle.submitted[name] = new Date(
        Math.max(...selected.map(({ run }) => run.calculatedAt.getTime())),
      ).toISOString();
      selected.forEach(({ run }) =>
        sources.push({
          targetCourse: name,
          runId: run.id,
          gradebookId: run.gradebookId,
          publicationId: run.gradebookPublicationId,
          ruleVersion: run.calculationRuleVersion,
        }),
      );
    } catch (error) {
      if (!(error instanceof AccreditationError)) throw error;
      // 单课证据和教师端仍报告具体错误。整批评价时，未参与支撑的缺项只在材料提示中显示。
      if (visibleCourses || !target || supportNames.has(name)) {
        problems.push(name + "：" + error.message);
      }
    }
  }
  return { state: next, problems, sources, included };
}

// 校级、院级及专业端读取同一份批次数据。旧草稿只在内存中补齐，已发布的成绩保持冻结。
export async function resolveEvaluationBatches(
  tx: Tx | typeof prisma,
  state: State,
  schoolId: string,
  college: { id: string; audit: Prisma.JsonValue },
  onlyId?: string,
) {
  const resolved = new Map<Cycle, Awaited<ReturnType<typeof liveState>>>();
  for (const [index, batch] of state.cycles.entries()) {
    if (onlyId !== undefined && batch.id !== onlyId) continue;
    prepareCycleForRead(state, batch);
    if (batch.locked || batch.phase === "已发布" || batch.phase === "历史补录" ||
        !Object.keys(batch.bindings ?? {}).length) continue;
    const result = await liveState(tx, state, batch.id, schoolId, college);
    const current = result.state.cycles[index];
    state.cycles[index] = current;
    resolved.set(current, result);
  }
  return resolved;
}

export function evaluationBatchSummary(state: State, cycle: Cycle, sources?: unknown) {
  const plan = cycle.snapshot?.plan ?? cycleEffectivePlan(state, cycle);
  const steps = getFiveStepSummary(state, cycle);
  const currentStatuses = statuses(cycle, plan, sources ?? cycle.sourceVersions ?? []);
  const collection = courseDataSummary(plan, cycle, currentStatuses, steps);
  const required = [...collection.required];
  const valid = required.filter(name => collection.matches(name, "已收齐"));
  const breakdown = summarizeDataSourceBreakdown({
    ...plan, courses: plan.courses.filter(c => collection.matches(c.name, "已收齐")),
  }, cycle);
  return {
    steps,
    phase: evaluationPhase(cycle),
    progress: reportReviewProgress(cycle, plan.requirements.length),
    version: cohortInfo(state, cycle).version,
    total: collection.counts.全部,
    received: collection.counts.已收齐,
    returnedCourses: collection.counts.需补正,
    automatic: required.filter(name => cycle.bindings?.[name]).length,
    directCourses: breakdown.directCount,
    manualOrReportCourses: breakdown.manualOrReportCount,
    collaborationCourses: breakdown.collaborationCount,
    // 兼容旧接口的课程计数，院级报告待办仅按批次阶段统计。
    reviewed: valid.filter(name => currentStatuses[name] === "通过").length,
    pendingReview: valid.filter(name => currentStatuses[name] === "待复核").length,
  };
}

export async function readObjectiveEvidence(user:AuthenticatedUser,input:ObjectiveQuery) {
  check(user.role===Role.TEACHER && await canManageAccreditation(user));
  return prisma.$transaction(async tx=>{
    const schoolId=await requireUserSchoolId(user.id,tx);
    const {row,state}=await workspace(tx,user,schoolId,input.workspaceId);
    check(row.revision===input.revision,"批次数据已更新，请刷新后查看",409);
    const batch=state.cycles.find(c=>c.id===input.cycleId);
    check(batch,"评价批次不存在",404);
    const plan=batch.snapshot?.plan??cycleEffectivePlan(state,batch);
    const course=plan.courses.find(c=>c.name===input.course);
    check(course && course.goals.some(g=>g.id===input.goal),"课程目标不存在",404);
    const live=await liveState(tx,state,batch.id,schoolId,row.college,new Set([course.name]));
    check(!live.problems.length,live.problems[0]??"成绩来源已变化",409);
    const cycle=live.state.cycles.find(c=>c.id===batch.id)!;
    return objectiveEvidence(tx,input,cycle,live.sources,schoolId,course.teacherId);
  },{timeout:20000});
}

export async function readTeacherCourseOptions(
  user: AuthenticatedUser,
  workspaceId: string,
  teacherId: string,
  cycleId?: string,
) {
  check(await canManageAccreditation(user));
  return prisma.$transaction(async (tx) => {
    const schoolId = await requireUserSchoolId(user.id, tx);
    const { row, state } = await workspace(tx, user, schoolId, workspaceId);
    const batch = cycleId
      ? state.cycles.find((item) => item.id === cycleId)
      : state.cycles[0];
    check(batch, "评价批次不存在", 404);
    const { courses } = cycleEffectivePlan(state, batch);
    check(
      courses.some((c) => c.teacherId === teacherId),
      "教师不在本院授权范围",
    );
    return tx.course.findMany({
      where: {
        teacherId,
        OR: courses
          .filter((c) => c.teacherId === teacherId)
          .map((c) =>
            c.sourceCourseId ? { id: c.sourceCourseId } : { name: c.name },
          ),
        teacher: { schoolId, ...scopedTeacher(row.college) },
      },
      select: { id: true, name: true, term: true, teacherId: true },
    });
  });
}

function readApprovalEntries(tx:Tx,workspaceId:string,active:string) {
  return tx.$queryRaw<ApprovalEntry[]>`
      SELECT id, "actorId", "createdAt", reason,
        COALESCE(snapshot->>'approvalLabel', CASE action
          WHEN 'workflow' THEN CASE (
            SELECT item->>'phase' FROM jsonb_array_elements(snapshot->'after'->'cycles') item
            WHERE item->>'id' = ${active} LIMIT 1)
              WHEN '已退回' THEN '报告退回' WHEN '已发布' THEN '报告发布' WHEN '院级审核' THEN
                CASE WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(snapshot->'before'->'cycles') item
                  WHERE item->>'id' = ${active} AND item->>'phase' IS DISTINCT FROM '院级审核')
                  THEN '报告送审' ELSE '历史报告流转' END
              ELSE '历史报告流转' END
          -- Legacy decisions did not include approvalLabel. Use only the matching
          -- cycle's own decision, falling back to the root solely for shared plans.
          WHEN 'finalizePlan' THEN COALESCE((
            SELECT CASE
              WHEN effective.approval->>'status' = '待审核' THEN '方案送审'
              WHEN effective.plan->>'confirmed' = 'false' AND effective.approval->>'status' IS NULL THEN '方案撤回'
              ELSE '方案定版或撤回' END
            FROM jsonb_array_elements(snapshot->'after'->'cycles') item,
            LATERAL (SELECT
              CASE WHEN item ? 'plan' THEN item->'planApproval' ELSE snapshot->'after'->'approval' END AS approval,
              CASE WHEN item ? 'plan' THEN item->'plan' ELSE snapshot->'after' END AS plan) effective
            WHERE item->>'id' = ${active} LIMIT 1), '方案定版或撤回')
          WHEN 'decision' THEN CASE (
            SELECT CASE WHEN item ? 'plan' THEN item->'planApproval'->>'status'
              ELSE snapshot->'after'->'approval'->>'status' END
            FROM jsonb_array_elements(snapshot->'after'->'cycles') item
            WHERE item->>'id' = ${active} LIMIT 1)
            WHEN '已退回' THEN '方案退回' WHEN '已通过' THEN '方案通过' ELSE '方案审批' END
          WHEN 'review' THEN '课程数据补正'
          WHEN 'archive' THEN '归档' ELSE '历史审核' END) AS label,
        snapshot->'reviewCourses' AS courses, snapshot->'returnIssues' AS issues,
        snapshot->'resolvedIssues' AS resolutions,
        (snapshot->>'reviewVersion')::int AS version, snapshot->>'reviewerRole' AS role
      FROM "AccreditationEvent"
      WHERE "workspaceId" = ${workspaceId} AND snapshot->>'cycleId' = ${active}
        AND (action IN ('decision','review','workflow','archive','finalizePlan') OR snapshot ? 'approvalLabel')
      ORDER BY "createdAt" DESC, id DESC`;
}

export async function readEvaluationTrace(user: AuthenticatedUser, query: TraceQuery) {
  check(await canManageAccreditation(user));
  return prisma.$transaction(async (tx) => {
    const schoolId = await requireUserSchoolId(user.id, tx);
    const { state } = await workspace(tx, user, schoolId, query.workspaceId);
    if ("cycleId" in query)
      check(state.cycles.some((cycle) => cycle.id === query.cycleId), "评价批次不存在", 404);
    return traceEvents(tx, schoolId, query);
  }, { timeout: 20000 });
}

export async function readReviewComparison(user:AuthenticatedUser, workspaceId:string,cycleId:string,eventId:string){
  check(await canManageAccreditation(user));
  return prisma.$transaction(async tx=>{
    const schoolId=await requireUserSchoolId(user.id,tx);
    const {state}=await workspace(tx,user,schoolId,workspaceId);
    check(state.cycles.some(c=>c.id===cycleId),"评价批次不存在",404);
    // Resolve both submission IDs server-side. A client cannot pair different
    // batches, requests, review types or arbitrary edit events.
    const entries=await readApprovalEntries(tx,workspaceId,cycleId);
    const pair=reviewPairs(entries).find(p=>p.after.id===eventId);
    check(pair,"找不到该批次两次相邻的送审记录",404);
    const events=await tx.accreditationEvent.findMany({
      where:{workspaceId,id:{in:[pair.before.id,pair.after.id]},snapshot:{path:["cycleId"],equals:cycleId}},
      select:{id:true,snapshot:true}
    });
    const snapshot=(id:string)=>events.find(e=>e.id===id)?.snapshot;
    return compareSubmissions(snapshot(pair.before.id),snapshot(pair.after.id),cycleId);
  },{timeout:20000});
}

export async function readAccreditation(
  user: AuthenticatedUser,
  selectedId?: string,
  cycleId?: string,
  revealReason?: string,
) {
  check(await canManageAccreditation(user), "仅学院或专业管理员可访问认证管理");
  return prisma.$transaction(async (tx) => {
    const schoolId = await requireUserSchoolId(user.id, tx);
    const colleges = await tx.accreditationCollege.findMany({
      where: { schoolId },
      select: {
        id: true,
        name: true,
        audit: true,
        managerIds: true,
        workspaces: {
          select: { id: true, name: true, managerIds: true },
          orderBy: { createdAt: "asc" },
        },
      },
      orderBy: { createdAt: "asc" },
    });
    const accessible = colleges.flatMap((college) =>
      college.workspaces
        .filter(
          (w) =>
            isCollegeManager(user, college) ||
            (w.managerIds.includes(user.id) && validGrant(college.audit, w.id)),
        )
        .map((w) => ({
          id: w.id,
          name: w.name,
          collegeId: college.id,
          collegeName: college.name,
        })),
    );
    const id = selectedId ?? accessible[0]?.id;
    if (id)
      check(
        accessible.some((w) => w.id === id),
        "认证资源不存在",
        404,
      );
    const selected = id ? await workspace(tx, user, schoolId, id) : null;
    check(
      selected ||
        user.role === Role.ADMIN ||
        colleges.some((c) => isCollegeManager(user, c)),
    );
    const selectedBatch = selected?.state.cycles.find(c => c.id === (cycleId ?? selected.state.cycles[0]?.id));
    const selectedCourses = selected ? cycleEffectivePlan(selected.state, selectedBatch).courses : [];
    const pool = [
      ...new Set([
        ...colleges
          .filter(
            (c) =>
              isCollegeManager(user, c) || c.id === selected?.row.collegeId,
          )
          .flatMap((c) => [
            ...roster(c.audit),
            ...c.managerIds,
            ...c.workspaces
              .filter((w) => isCollegeManager(user, c) || w.id === id)
              .flatMap((w) => w.managerIds),
          ]),
        ...(selectedCourses.map((c) => c.teacherId) ?? []),
      ]),
    ];
    const staff = await tx.user.findMany({
      where: {
        ...(user.role === Role.ADMIN
          ? {}
          : {
              OR: [
                { id: { in: pool } },
                ...(selected ? [{ collegeId: selected.row.collegeId }] : []),
              ],
            }),
        schoolId,
        role: Role.TEACHER,
        status: "ACTIVE",
        deletedAt: null,
      },
      select: {
        id: true,
        username: true,
        collegeId: true,
        profile: { select: { displayName: true } },
      },
      orderBy: { createdAt: "asc" },
    });
    const assignedTeacherIds = [
      ...new Set(
        selectedCourses.map((c) => c.teacherId).filter(Boolean) ?? [],
      ),
    ];
    const sourceCourses = await tx.course.findMany({
      where: {
        OR: (selectedCourses ?? [])
          .filter((c) => c.teacherId)
          .map((c) => ({
            teacherId: c.teacherId,
            ...(c.sourceCourseId ? { id: c.sourceCourseId } : { name: c.name }),
          })),
        teacherId: { in: assignedTeacherIds },
        teacher: {
          schoolId,
          ...(selected ? scopedTeacher(selected.row.college) : {}),
        },
      },
      select: { id: true, name: true, term: true, teacherId: true },
    });
    const linked =
      selectedCourses.flatMap((c) =>
        c.sourceCourseId ? [c.sourceCourseId] : [],
      ) ?? [];
    const ownBooks = await tx.courseGradebook.findMany({
      where: {
        course: {
          id: { in: linked },
          teacherId: { in: assignedTeacherIds },
          teacher: {
            schoolId,
            ...(selected ? scopedTeacher(selected.row.college) : {}),
          },
        },
        classroom: { teacherId: { in: assignedTeacherIds } },
      },
      select: {
        id: true,
        currentPublicationId: true,
        course: {
          select: { id: true, name: true, term: true, teacherId: true },
        },
        classroom: { select: { name: true } },
        scheme: {
          select: {
            outcomes: {
              select: { code: true, title: true },
              orderBy: { sortOrder: "asc" },
            },
          },
        },
      },
    });
    const collegeOptions = colleges
      .filter((c) => isCollegeManager(user, c))
      .map((c) => ({
        id: c.id,
        name: c.name,
        managerIds: c.managerIds,
        staffIds: roster(c.audit),
        expires: grantEnd(c.audit),
      }));
    const rows = await tx.accreditationWorkspace.findMany({
      where: { id: { in: accessible.map((w) => w.id) } },
      select: { id: true, data: true, managerIds: true },
    });
    // Resolve each bound batch once. Reuse it for the overview, instance list and detail.
    const resolved = new Map<Cycle, Awaited<ReturnType<typeof liveState>>>();
    const states = new Map<string,State>();
    for(const r of rows) {
      const state = r.id === selected?.row.id ? selected.state : decode(r.data);
      states.set(r.id,state);
      const college = colleges.find(c => c.workspaces.some(w => w.id === r.id));
      check(college);
      for (const [current, result] of await resolveEvaluationBatches(tx, state, schoolId, college))
        resolved.set(current, result);
    }
    const summaries = rows.flatMap((r) => {
      const s = states.get(r.id)!;
      return s.cycles.map((c) => {
        const effPlan = c.snapshot?.plan ?? cycleEffectivePlan(s, c);
        let minimumAttainment: number | null = null;
        try {
          const rep = c.archivedReport ?? evaluate(s, c.id);
          minimumAttainment = previewMinimum(rep);
        } catch {
          minimumAttainment = null;
        }
        const summary = evaluationBatchSummary(s, c, resolved.get(c)?.sources);
        const { steps } = summary;
        const hasPlan = c.phase !== "历史补录" && steps.planUploaded;
        const planIssues = !hasPlan ? 0 : steps.invalidMappings.length + effPlan.points.reduce((acc, pt) => {
          const sum = pt.supports.reduce((w, sup) => w + sup.weight, 0);
          const badWeight =
            !pt.supports.length || Math.abs(sum - 1) > 1e-6 ? 1 : 0;
          const pendingLevels = pt.supports.filter(
            (sup) => sup.level === "待核对",
          ).length;
          return acc + badWeight + pendingLevels;
        }, 0);
        return {
          id: r.id,
          cycleId: c.id,
          name: c.name,
          ...summary,
          reviewVersion: c.attainment?.version,
          requirementCount: hasPlan ? effPlan.requirements.length : c.archivedReport?.requirements.length ?? 0,
          confirmedCount: c.attainment?.confirmed.length ?? 0,
          returnPoint: c.phase === "已退回" ? c.attainment?.returnPoint : undefined,
          reportReturn: c.phase === "已退回" ? c.reportReturnReason : undefined,
          managers: r.managerIds,
          plan: planStatusLabel(steps, c.phase),
          planIssues,
          pointCount: hasPlan ? effPlan.points.length : 0,
          threshold: effPlan.threshold,
          minimumAttainment,
          trial: hasPlan && minimumAttainment !== null && !steps.reportPublished,
        };
      });
    });
    const partners = colleges.map((c) => ({ id: c.id, name: c.name }));
    const managed = colleges.filter((c) => isCollegeManager(user, c));
    const pending = managed.length
      ? await tx.accreditationWorkspace.findMany({
          where: {
            college: { schoolId },
            data: {
              path: ["cycles"],
              array_contains: [{ collaborations: [{ status: "待审批" }] }],
            },
          },
          select: {
            id: true,
            name: true,
            revision: true,
            data: true,
            college: { select: { name: true } },
          },
        })
      : [];
    const inbox = pending.flatMap((w) =>
      decode(w.data).cycles.flatMap((c) =>
        (c.collaborations ?? [])
          .filter(
            (t) =>
              t.status === "待审批" &&
              managed.some((m) => m.id === t.collegeId),
          )
          .map((t) => ({
            workspaceId: w.id,
            revision: w.revision,
            cycleId: c.id,
            label: [w.college.name, w.name, c.name].join(" / "),
            course: t.course,
            collegeId: t.collegeId,
            reason: t.reason,
            requestId: t.id,
            self: t.by === user.id,
          })),
      ),
    );
    const offerings = await Promise.all(
      managed
        .filter((m) => inbox.some((t) => t.collegeId === m.id))
        .map(async (m) => ({
          collegeId: m.id,
          courses: await tx.course
            .findMany({
              where: { teacher: { schoolId, ...scopedTeacher(m) } },
              select: {
                id: true,
                name: true,
                term: true,
                teacher: {
                  select: {
                    username: true,
                    profile: { select: { displayName: true } },
                  },
                },
              },
              orderBy: { name: "asc" },
            })
            .then((rows) =>
              rows.map((x) => ({
                id: x.id,
                label: [
                  x.name,
                  x.term,
                  x.teacher.profile?.displayName ?? x.teacher.username,
                ].join(" · "),
              })),
            ),
        })),
    );
    const base = {
      partners,
      inbox,
      offerings,
      summaries,
      user: {
        id: user.id,
        role: user.role,
        name: user.displayName ?? user.email ?? "用户",
      },
      colleges: collegeOptions,
      workspaces: accessible,
      teachers: staff.map((t) => ({
        id: t.id,
        name: t.profile?.displayName ?? t.username ?? t.id,
      })),
      gradebooks: ownBooks,
      sourceCourses,
    };
    if (!selected) return { ...base, workspace: null };
    const { row, state, collegeManager } = selected;
    const active = cycleId ?? state.cycles[0]?.id;
    check(active, "尚无评价批次", 422);
    const cycle = state.cycles.find(c => c.id===active);
    check(cycle,"评价批次不存在",404);
    const currentLive = resolved.get(cycle);
    const live = {state, sources: currentLive?.sources ?? cycle.sourceVersions ?? [], problems: currentLive?.problems ?? []};
    const report = cycle.archivedReport ?? evaluate(state, active);
    if (live.problems.length) {
      report.ready = false;
      report.minimum = null;
    }
    // P0-08: 校级管理员默认对学生具名异常脱敏；专项查阅实名须提供依据并自动留痕审计
    let studentNamesMasked = false;
    if (
      user.role === Role.ADMIN &&
      cycle?.exceptions &&
      cycle.exceptions.length > 0
    ) {
      if (revealReason?.trim()) {
        await tx.auditLog.create({
          data: {
            actorId: user.id,
            action: AuditAction.GRADE_EXPORT_DOWNLOADED,
            targetType: AuditTargetType.USER,
            targetId: row.id,
            summary: `校级专项查阅学生异常实名（${row.name} / ${cycle.name}，共 ${cycle.exceptions.length} 条）：${revealReason.trim()}`,
          },
        });
        await tx.accreditationEvent.create({
          data: {
            workspaceId: row.id,
            actorId: user.id,
            action: "inspectStudentExceptions",
            reason: revealReason.trim(),
            snapshot: json({
              cycleId: cycle.id,
              count: cycle.exceptions.length,
              revealed: true,
            }),
          },
        });
      } else {
        studentNamesMasked = true;
        cycle.exceptions = cycle.exceptions.map((item) => ({
          ...item,
          person: maskStudentPerson(item.person),
        }));
      }
    }
    // Project only this batch's audit metadata. Never send historical score snapshots to the client.
    const approvalEntries = await readApprovalEntries(tx,row.id,active);
    const events = await tx.accreditationEvent.findMany({
      where: { workspaceId: row.id },
      orderBy: { createdAt: "desc" },
      take: 40,
      select: {
        id: true,
        actorId: true,
        action: true,
        reason: true,
        createdAt: true,
      },
    });
    return {
      ...base,
      workspace: {
        id: row.id,
        hasSimulation: user.role === Role.TEACHER && await hasSimulation(row.id, active),
        revision: row.revision,
        managerIds: row.managerIds,
        collegeManager,
        manager: true,
        expires: grantEnd(row.college.audit, row.id),
        staffIds: [
          ...new Set([
            ...roster(row.college.audit),
            ...staff
              .filter((t) => t.collegeId === row.collegeId)
              .map((t) => t.id),
          ]),
        ],
        state: {
          ...live.state,
          ...(cycle?.plan ? cycle.plan : {}),
          // 历史方案审批仅在原始审计记录中展示，不影响当前批次的编辑和报送。
          approval: undefined,
          confirmed: !!cycle.locked || cycle.phase === "已发布",
          ...cycle?.snapshot?.plan,
          // 顶层方案可能属于别的届次，不得回退到它的原件或表 6。
          planOriginal: (cycle.snapshot?.plan ?? cycleEffectivePlan(state, cycle)).planOriginal,
          referenceReport: (cycle.snapshot?.plan ?? cycleEffectivePlan(state, cycle)).referenceReport,
          cycles: live.state.cycles.map(batch => ({
            ...batch,
            // Never inherit another selected batch's plan when comparing legacy cycles.
            ...(!batch.plan && cycle.plan && batch.id!==active ? {plan: extractPlanFromState(state),planApproval:state.approval} : {}),
            ...(batch.snapshot ? {snapshot:{...batch.snapshot,included:{}}} : {}),
            ...(batch.id !== active && user.role===Role.ADMIN ? {exceptions:batch.exceptions?.map(e=>({...e,person:maskStudentPerson(e.person)}))} : {}),
          })),
        },
        cycleId: active,
        studentNamesMasked,
        report,
        statuses: statuses(cycle!, cycle.snapshot?.plan ?? cycleEffectivePlan(state, cycle), live.sources),
        sourceProblems: live.problems,
        events,
        approvalEntries,
      },
    };
  }, {timeout: 20000});
}

export async function schoolProgressScope(user: AuthenticatedUser) {
  check(user.role===Role.ADMIN,"仅校级管理员可查看全校进度",403);
  const schoolId=await requireUserSchoolId(user.id);
  const workspaces=await prisma.accreditationWorkspace.findMany({
    where:{college:{schoolId}},select:{id:true,revision:true},
  });
  return {ids:workspaces.map(w=>w.id),revision:workspaces.reduce((n,w)=>n+w.revision,0)};
}

export async function readProgressRevision(user: AuthenticatedUser,id:string,cycleId:string,includeCollege=false){
  check(await canManageAccreditation(user));
  return prisma.$transaction(async tx=>{
    const schoolId=await requireUserSchoolId(user.id,tx);
    const {row,state,collegeManager}=await workspace(tx,user,schoolId,id);
    check(state.cycles.some(c=>c.id===cycleId),"评价批次不存在",404);
    const ids=includeCollege && collegeManager
      ? (await tx.accreditationWorkspace.findMany({where:{collegeId:row.collegeId},select:{id:true}})).map(w=>w.id)
      : [row.id];
    return {revision:row.revision,ids};
  });
}

export async function requirePlanWorkspace(
  user: AuthenticatedUser,
  workspaceId: string,
) {
  await prisma.$transaction(async (tx) => {
    await workspace(tx, user, await requireUserSchoolId(user.id, tx), workspaceId);
  });
}

export async function mutateAccreditation(
  user: AuthenticatedUser,
  input: Action,
) {
  check(await canManageAccreditation(user), "仅学院或专业管理员可访问认证管理");
  const result=await applyAction(user,input);
  if ("workspaceId" in input && input.workspaceId) notifyProgress(input.workspaceId);
  return result;
}
async function applyAction(
  user: AuthenticatedUser,
  input: Action,
  courseId?: string,
) {
  return prisma.$transaction(
    async (tx) => {
      const schoolId = await requireUserSchoolId(user.id, tx);
      if (courseId) {
        check(input.action === "manual" || input.action === "feedback");
        await requireOwnedCourse(tx, user, schoolId, courseId);
      }
      if (
        (input.action === "collegeManagers" || input.action === "managers") &&
        input.expires
      )
        check(
          Date.parse(input.expires + "T23:59:59.999+08:00") > Date.now(),
          "授权日期已过期",
          422,
        );
      if (input.action === "college") {
        check(user.role === Role.ADMIN);
        await teachers(tx, schoolId, input.managerIds);
        return tx.accreditationCollege.create({
          data: {
            schoolId,
            name: input.name,
            managerIds: [...new Set(input.managerIds)],
            createdById: user.id,
            audit: json([
              {
                at: new Date().toISOString(),
                by: user.id,
                action: "create",
                managerIds: input.managerIds,
              },
            ]),
          },
        });
      }
      if (
        input.action === "roster" ||
        input.action === "workspace" ||
        input.action === "collegeManagers"
      ) {
        const college = await tx.accreditationCollege.findFirst({
          where: { id: input.collegeId, schoolId },
        });
        check(college, "学院不存在", 404);
        if (input.action === "roster") {
          check(user.role === Role.ADMIN);
          check(
            !(await tx.user.count({
              where: {
                schoolId,
                id: { in: input.userIds },
                collegeId: { not: college.id },
              },
            })),
            "请先完成原学院的课程与权限交接",
            409,
          );
          await teachers(tx, schoolId, input.userIds);
          const members = await tx.accreditationWorkspace.findMany({
            where: { collegeId: college.id },
            select: { data: true, managerIds: true },
          });
          const removed = roster(college.audit).filter(
            (id) => !input.userIds.includes(id),
          );
          check(
            !members.some((w) =>
              removed.some(
                (id) =>
                  w.managerIds.includes(id) ||
                  decode(w.data).courses.some((c) => c.teacherId === id),
              ),
            ),
            "请先交接专业权限和课程",
            409,
          );
          const updatedCollege = await tx.accreditationCollege.update({
            where: { id: college.id },
            data: {
              audit: json([
                ...(Array.isArray(college.audit) ? college.audit : []),
                {
                  action: "roster",
                  by: user.id,
                  at: new Date().toISOString(),
                  userIds: input.userIds,
                  reason: input.reason,
                },
              ]),
            },
          });
          if (input.userIds.length > 0) {
            await tx.user.updateMany({
              where: {
                id: { in: input.userIds },
                schoolId,
                role: Role.TEACHER,
              },
              data: { collegeId: college.id },
            });
          }
          if (removed.length > 0) {
            await tx.user.updateMany({
              where: {
                id: { in: removed },
                schoolId,
                role: Role.TEACHER,
                collegeId: college.id,
              },
              data: { collegeId: null },
            });
          }
          return updatedCollege;
        }
        if (input.action === "collegeManagers") {
          check(user.role === Role.ADMIN);
          check(
            !college.managerIds.length || input.managerIds.length,
            "请先选定接任院级管理员",
            409,
          );
          await teachers(tx, schoolId, input.managerIds);
          return tx.accreditationCollege.update({
            where: { id: college.id },
            data: {
              managerIds: [...new Set(input.managerIds)],
              audit: json([
                ...(Array.isArray(college.audit) ? college.audit : []),
                {
                  at: new Date().toISOString(),
                  by: user.id,
                  action: "managers",
                  expires: input.expires,
                  before: college.managerIds,
                  after: input.managerIds,
                  reason: input.reason,
                },
              ]),
            },
          });
        }
        check(isCollegeManager(user, college), "学院不存在", 404);
        const existing = await tx.accreditationWorkspace.findFirst({
          where: { collegeId: college.id, name: input.name },
          select: { id: true },
        });
        check(!existing, "本学院已存在同名专业，请使用不同的版本名称", 409);
        return tx.accreditationWorkspace.create({
          data: {
            collegeId: college.id,
            name: input.name,
            data: json(initial(input.name, input.template)),
            createdById: user.id,
          },
        });
      }
      const { row, state, collegeManager } = await workspace(
        tx,
        user,
        schoolId,
        input.workspaceId,
        courseId,
        input.action === "resolveCooperation" ? input : undefined,
        "cycleId" in input ? input.cycleId : undefined,
      );
      check(row.revision === input.revision, "数据已更新，请刷新后重试", 409);
      if (input.action === "decision" || input.action === "finalizePlan") {
        throw new AccreditationError("培养方案由专业自行维护，无需院级审核。请刷新页面后继续。", 409);
      }
      if (input.action === "plan" && input.plan.confirmed) {
        // 兼容旧版上传表单，不能由客户端将方案或达成度报告置为已通过。
        if (!input.cycleId) {
          check(state.cycles.length === 1, "请明确选择评价批次", 422);
          input.cycleId = state.cycles[0].id;
        }
        input.plan.confirmed = false;
      }
      const before = json(state);
      const originalBatch="cycleId" in input && input.cycleId ? state.cycles.find(c=>c.id===input.cycleId):undefined;
      const originalIssues=originalBatch ? correctionRows(originalBatch):[];
      const evidence=originalBatch&&originalIssues.length
        ?originalIssues.map(({issue})=>correctionEvidence(cycleEffectivePlan(state,originalBatch),originalBatch,issue)):[];
      if(input.action==="explainCorrection") {
        check(user.role===Role.TEACHER&&row.managerIds.includes(user.id)&&validGrant(row.college.audit,row.id),
          "仅本专业管理员可填写补正说明",403);
      }
      let createdCycleId: string | undefined;
      let approvalLabel = "";
      let reviewScores: Cycle["scores"] | undefined;
      const previousMappings: {
        pointId: string;
        goals: { id: string; weight: number }[];
        equalObjFallback?: boolean;
      }[] = [];
      const importedCourses = input.action === "plan" && input.importDocument
        ? input.plan.courses.map(c => c.name) : undefined;
      // Keep the original aliases and values in the existing audit snapshot.
      if ("cycleId" in input && input.cycleId && !courseId && !importedCourses &&
          (["plan","importSyllabi","patchCourseObj","patchCourseObjBatch","patchPoint","importScores"].includes(input.action) || (input.action==="workflow" && input.step==="submit"))) {
        const batch=state.cycles.find(c=>c.id===input.cycleId);
        if(batch && !isCycleFrozen(batch)){
          if(input.action==="workflow"&&!batch.plan)batch.plan=extractPlanFromState(state);
          const candidate=batch.plan??extractPlanFromState(state);
          const merged=mergeDraftCourses(candidate,batch);
          if(input.action==="workflow")fillCertainMappings(candidate);
          if(merged.size&&!batch.plan){
            batch.plan=candidate;
            batch.planApproval=state.approval;
            batch.planVersion=candidate.version;
          }
        }
      }
      const frozen = state.cycles.some((c) => isCycleFrozen(c));
      const requireMutablePlan = () =>
        check(!frozen, "已有批次送审或冻结，修改共用方案请先创建新版本", 409);
      // P0-03: 按届次解析可编辑方案作用域；当指定 cycleId 时，仅检查该届次自身是否冻结，
      // 自动物化该届次独立 plan，彻底避免历史已归档届次锁死当前在评届次的方案修改。
      const resolveMutablePlanScope = (targetCycleId?: string) => {
        if (!targetCycleId) {
          requireMutablePlan();
          return {
            plan: state as Plan,
            scopedCycle: undefined as Cycle | undefined,
            affectedCycles: () => state.cycles.filter((c) => !c.plan),
          };
        }
        const scopedCycle = state.cycles.find((c) => c.id === targetCycleId);
        check(scopedCycle, "评价届次不存在", 404);
        check(
          !isCycleFrozen(scopedCycle),
          `届次「${scopedCycle.name}」已送审、发布或归档，不可修改其培养方案`,
          409,
        );
        if (!scopedCycle.plan) {
          scopedCycle.plan = extractPlanFromState(state);
          scopedCycle.planVersion = scopedCycle.plan.version;
          scopedCycle.planApproval = state.approval
            ? structuredClone(state.approval)
            : undefined;
        }
        return {
          plan: scopedCycle.plan,
          scopedCycle,
          affectedCycles: () => [scopedCycle],
        };
      };
      const invalidateScope = (
        scope: ReturnType<typeof resolveMutablePlanScope>,
        names: Set<string>,
      ) => {
        scope.plan.confirmed = false;
        for (const c of scope.affectedCycles())
          for (const name of names) delete c.reviews?.[name];
      };
      const member = async (id: string) => {
        check(
          await tx.user.count({
            where: { schoolId, ...scopedTeacher(row.college), id },
          }),
          "教师不属于当前学院，不能分配课程",
        );
      };
      let exported:
        { report: ReturnType<typeof evaluate>; sources: unknown;
          comparisonCycleId?: string; comparisonReport?: ReturnType<typeof evaluate> } | undefined;
      function validateReportPlan(plan: ReturnType<typeof planSchema.parse>) {
        try {
          validatePlan({ ...plan, confirmed: true });
        } catch (e) {
          throw new AccreditationError(
            e instanceof Error ? e.message : "培养方案错误",
            422,
          );
        }
        for (const point of plan.points)
          for (const support of point.supports)
            check(
              isSingleGoal(support.goals),
              point.id +
                " · " +
                support.course +
                " 需选择一个 OBJ，请到指标点管理核对",
              422,
            );
      }
      const SCHOOL_DIRECT_GOVERNANCE_ACTIONS = new Set([
        "emergencyIntervention",
        "managers",
        "export",
        "archiveHistoricalCycle",
      ]);
      const isSchoolEmergencyWrite =
        user.role === Role.ADMIN &&
        !SCHOOL_DIRECT_GOVERNANCE_ACTIONS.has(input.action);
      if (isSchoolEmergencyWrite) {
        const grant = state.emergencyGrant;
        const active =
          Boolean(grant) &&
          grant!.by === user.id &&
          Date.parse(grant!.until) > Date.now();
        check(
          active,
          "校级单专业穿透默认只读，请先点击顶部「解锁应急干预」填写原因并开启 30 分钟应急窗口后再修改",
          403,
        );
      }
      if (input.action === "emergencyIntervention") {
        check(user.role === Role.ADMIN, "仅校级管理员可执行应急干预开关", 403);
        if (input.mode === "unlock") {
          state.emergencyGrant = {
            by: user.id,
            until: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
            reason: input.reason,
          };
        } else {
          delete state.emergencyGrant;
        }
      } else if (input.action === "saveComparisonMapping") {
        // 允许核对已发布和已归档的届次，不修改两届的数据与审批状态。
        applyComparisonMapping(state, input);
      } else if (input.action === "managers") {
        check(collegeManager);
        check(
          !row.managerIds.length || input.userIds.length,
          "请先选定接任专业管理员",
          409,
        );
        check(
          user.role === Role.ADMIN ||
            input.userIds.every(
              (id) =>
                roster(row.college.audit).includes(id) ||
                row.managerIds.includes(id),
            ),
          "只能授权本院教师",
        );
        await teachers(tx, schoolId, input.userIds);
        await tx.accreditationCollege.update({
          where: { id: row.collegeId },
          data: {
            audit: json([
              ...(Array.isArray(row.college.audit) ? row.college.audit : []),
              {
                action: "professionalGrant",
                workspaceId: row.id,
                by: user.id,
                at: new Date().toISOString(),
                expires: input.expires,
                managerIds: input.userIds,
              },
            ]),
          },
        });
      } else if (input.action === "restoreReferenceReport") {
        const { plan } = resolveMutablePlanScope(input.cycleId);
        check(!plan.referenceReport?.length, "当前届次已有原表 6，请刷新后查看", 409);
        check(
          input.requirements.length === plan.requirements.length &&
            input.requirements.every((name, i) => name === plan.requirements[i]) &&
            input.referenceReport.every((row) => row.id <= plan.requirements.length),
          "原文档的毕业要求与当前方案不一致，请选择本届次的原申请书",
          422,
        );
        plan.referenceReport = input.referenceReport;
      } else if (input.action === "plan") {
        const scope = resolveMutablePlanScope(input.cycleId);
        const target = scope.scopedCycle;
        if (input.importDocument) {
          check(target, "上传培养方案必须指定评价批次", 422);
          check(
            !target.snapshot && !target.archivedAt && !target.archivedReport && target.phase !== "历史补录",
            "历史归档不可替换培养方案",
            409,
          );
          check(
            input.resetDownstream || !needsPlanReplacement(state, target),
            "请确认替换培养方案并重置当前批次的后续数据",
            409,
          );
          check(
            !Object.keys(target.bindings ?? {}).length,
            "当前批次有正式成绩绑定，请先解除绑定再替换培养方案",
            409,
          );
          check(
            !target.collaborations?.some((t) => t.status === "已通过" || t.status === "待审批"),
            "请先结束当前批次的跨院协作再替换培养方案",
            409,
          );
          mergeDraftCourses(input.plan);
        } else {
          check(!input.resetDownstream, "只有上传培养方案时可重置后续数据", 422);
        }
        const assigned = [
          ...new Set(
            input.plan.courses.map((c) => c.teacherId).filter(Boolean),
          ),
        ];
        check(
          (await tx.user.count({
            where: {
              schoolId,
              ...scopedTeacher(row.college),
              id: { in: assigned },
            },
          })) === assigned.length,
          "课程教师不属于当前学院",
        );
        try {
          validatePlan(input.plan);
          // Legacy mappings may be carried through unrelated edits, never created anew.
          for (const {point, support} of inspectMappings(input.plan)) {
            if (!support.goals.length || isSingleGoal(support.goals)) continue;
            const old = scope.plan.points.find(p=>p.id===point.id)?.supports.find(s=>s.course===support.course);
            check(!input.importDocument && old && JSON.stringify(old.goals)===JSON.stringify(support.goals),
              point.id+" · "+support.course+" 只能选择一个 OBJ",422);
          }
        } catch (error) {
          throw new AccreditationError(
            error instanceof Error ? error.message : "培养方案无效",
            422,
          );
        }
        await teachers(
          tx,
          schoolId,
          input.plan.courses.map((c) => c.teacherId).filter(Boolean),
        );
        const linkedCourses = input.plan.courses.filter(
          (c) => c.sourceCourseId,
        );
        const existing = await tx.course.findMany({
          where: {
            id: {
              in: linkedCourses.flatMap((c) =>
                c.sourceCourseId ? [c.sourceCourseId] : [],
              ),
            },
            teacher: { schoolId },
          },
          select: { id: true, teacherId: true, name: true },
        });
        check(
          linkedCourses.every((c) =>
            existing.some(
              (r) =>
                r.id === c.sourceCourseId &&
                r.teacherId === c.teacherId &&
                (r.name === c.name ||
                  scope.plan.courses.some(
                    (old) =>
                      old.name === c.name && old.sourceCourseId === r.id,
                  )),
            ),
          ),
          "关联课程须属于所分配教师",
          422,
        );
        if (!input.importDocument) {
          for (const cycle of scope.affectedCycles())
            for (const old of scope.plan.courses) {
              const next = input.plan.courses.find((c) => c.name === old.name);
              if (courseSourceChanged(old, next)) {
                check(
                  !cycle.bindings?.[old.name],
                  "不能在修改方案时移除正式成绩绑定：" + old.name,
                  409,
                );
                if (cycle.retainedResults && cycle.scores[old.name]) {
                  cycle.retainedResults.push(savedResult(cycle, scope.plan, old.name));
                }
                delete cycle.authors?.[old.name];
                delete cycle.scores[old.name];
                delete cycle.submitted[old.name];
                delete (cycle.bindings ?? {})[old.name];
              }
            }
        }
        const parsedPlan = planSchema.parse(input.plan);
        if (!input.importDocument && !parsedPlan.planOriginal) {
          // 常规编辑保留相同来源的原件，变更来源时清掉旧引用。
          parsedPlan.planOriginal =
            parsedPlan.source === scope.plan.source ? scope.plan.planOriginal : undefined;
        }
        fillCertainMappings(parsedPlan);
        // 常规编辑只更新方案。明确替换文档时按新文档核对，旧版仍保存在审计快照中。
        if (scope.plan.referenceReport && !input.importDocument) {
          parsedPlan.referenceReport = scope.plan.referenceReport;
          check(
            parsedPlan.referenceReport.every((row) => row.id <= parsedPlan.requirements.length),
            "毕业要求已变更，请导入对应的原文档",
            422,
          );
        }
        if (input.importDocument && target) {
          // 仅重建目标批次，保留策略来自服务端批次，不能由上传文件指定。
          const replacement: Cycle = {
            id: target.id,
            name: target.name,
            locked: false,
            collaborations: target.collaborations,
            attainment: target.attainment,
            phase: target.phase,
            submittedBy: target.submittedBy,
            reportReturnReason: target.reportReturnReason,
            tasks: target.tasks,
            plan: parsedPlan,
            planVersion: parsedPlan.version,
            planApproval: target.planApproval,
            scores: {},
            submitted: {},
            bindings: {},
            reviews: {},
          };
          carryCourseResults(target, scope.plan, replacement, parsedPlan);
          if (replacement.attainment) {
            replacement.attainment = {...replacement.attainment,confirmed:[]};
            const point = replacement.attainment.returnPoint;
            if (point && !parsedPlan.points.some(p=>p.id===point)) delete replacement.attainment.returnPoint;
          }
          state.cycles[state.cycles.indexOf(target)] = replacement;
        } else {
          Object.assign(scope.plan, parsedPlan);
          if (target) target.planVersion = parsedPlan.version;
          for (const c of scope.affectedCycles()) {
            c.reviews = {};
            if(c.phase!=="已退回") c.phase = undefined;
          }
        }
      } else if (input.action === "reviewCourseName") {
        const scope = resolveMutablePlanScope(input.cycleId);
        const batch = scope.scopedCycle;
        check(
          batch && !batch.snapshot && !batch.archivedReport && !batch.archivedAt &&
          batch.phase !== "历史补录",
          "请在可编辑的方案草稿中核对课程名称", 409,
        );
        const action = reviewCourseName(scope.plan, batch, input);
        if (action === "merge") {
          invalidateScope(scope, new Set([input.from, input.to]));
          if (batch.attainment) batch.attainment.confirmed = [];
        }
      } else if(input.action==="importSyllabi"){
        const scope = resolveMutablePlanScope(input.cycleId);
        check(
          !scope.scopedCycle?.archivedReport && !scope.scopedCycle?.snapshot,
          "请在可编辑的方案草稿中上传大纲",
          409,
        );
        const names = new Set<string>();
        const affected = new Set<string>();
        const choices = new Map<string, Map<string, string>>();
        for (const item of input.items) {
          const course = scope.plan.courses.find((c) => c.name === item.course);
          check(
            course && !names.has(item.course),
            "课程不存在或重复，请核对大纲归属",
            422,
          );
          check(
            new Set(item.targets.map((t) => t.id)).size === item.targets.length,
            "大纲目标编号重复：" + item.course,
            422,
          );
          for (const batch of scope.affectedCycles()) retainIncompatibleGrades(batch,scope.plan,course,item.targets);
          // Only rebuild unbound provisional goals after isolating incompatible results.
          if (course.syllabusTargets && !course.sourceCourseId &&
            !scope.affectedCycles().some(c => c.bindings?.[item.course] ||
              c.submitted[item.course] || Object.keys(c.scores[item.course] ?? {}).length)) {
            course.goals = [];
          }
          course.syllabusTargets = item.targets;
          seedSyllabusGoals(course);
          const selected = new Map<string, string>();
          for (const { pointId, goalId } of item.choices ?? []) {
            const point = scope.plan.points.find(p => p.id === pointId);
            check(
              !selected.has(pointId) && point?.supports.some(s => s.course === course.name) &&
              syllabusGoals(course, pointId, goalId).length === 1,
              item.course + " · " + pointId + " 请选择大纲中对应的一个 OBJ", 422,
            );
            selected.set(pointId, goalId);
          }
          choices.set(item.course, selected);
          course.syllabusName = item.file;
          course.syllabusUploadedAt = new Date().toISOString();
          names.add(item.course);
          affected.add(item.course);
        }
        for (const point of scope.plan.points)
          for (const support of point.supports) {
            const course = scope.plan.courses.find(
              (c) => c.name === support.course,
            );
            const expected =
              course && names.has(course.name)
                ? syllabusGoals(course, point.id, choices.get(course.name)?.get(point.id))
                : [];
            if (!names.has(support.course)) continue;
            // Keep unresolved legacy choices visible until a reviewer selects one.
            if (!expected.length && support.goals.length > 1 &&
                support.goals.every(g=>course?.goals.some(t=>t.id===g.id))) continue;
            support.goals = expected;
            delete support.equalObjFallback;
          }
        fillCertainMappings(scope.plan);
        invalidateScope(scope, affected);
      } else if (input.action === "syncCourseSyllabus") {
        const scope = resolveMutablePlanScope(input.cycleId);
        const course = scope.plan.courses.find(
          (c) => c.name === input.targetCourse,
        );
        check(course, "支撑课程不存在：" + input.targetCourse, 404);

        const previous = structuredClone(course);
        if (input.category) {
          course.category = input.category;
        }
        if (input.syllabusName !== undefined) {
          course.syllabusName = input.syllabusName;
          course.syllabusUploadedAt = new Date().toISOString();
        }
        if (input.syllabusSummary !== undefined) {
          course.syllabusSummary = input.syllabusSummary;
        }
        if (input.goals && input.goals.length > 0) {
          for (const batch of scope.affectedCycles()) {
            if (batch.attainment?.revocationReason && !input.syncToTeacherCourse) {
              retainIncompatibleGrades(batch, scope.plan, course, input.goals);
            }
          }
          course.goals = input.goals;
          check(
            new Set(input.goals.map((g) => g.id)).size === input.goals.length,
            "目标编号重复",
            422,
          );
        }

        if (input.teacherId) await member(input.teacherId);
        // 文件上传只维护大纲。即使旧客户端回传了教师字段，也保留原有关联。
        if (input.syncToTeacherCourse === true) {
          check(input.teacherId, "请选择授课教师", 422);
          check(course.category !== "PUBLIC", "外院公共课无需关联本院平台课程", 422);
          const teacherRow = await tx.user.findFirst({
            where: {
              id: input.teacherId,
              schoolId,
              role: Role.TEACHER,
              status: "ACTIVE",
              deletedAt: null,
            },
            select: {
              id: true,
              username: true,
              profile: { select: { displayName: true } },
            },
          });
          check(teacherRow, "所选任课教师不存在或未启用", 422);
          course.teacherId = teacherRow.id;
          course.teacher =
            teacherRow.profile?.displayName ||
            teacherRow.username ||
            teacherRow.id;

          // 规则：先查找该教师是否已有同名课程（Bind-or-Create 避免重复建课）
          const candidates = await tx.course.findMany({
            take: 2,
            where: {
              teacherId: teacherRow.id,
              name: course.name,
            },
            select: { id: true },
          });
          check(
            candidates.length <= 1,
            "存在多门同名教学课程，请先明确关联的课程",
            409,
          );
          const existingCourse = candidates[0];
          if (existingCourse) {
            course.sourceCourseId = existingCourse.id;
          } else {
            const template = await tx.courseTemplate.findFirst({
              where: {
                isActive: true,
                OR: [{ schoolId }, { schoolId: null, isBuiltin: true }],
              },
              orderBy: [{ schoolId: "desc" }, { createdAt: "asc" }],
              select: { id: true },
            });
            check(
              template,
              "系统尚无可用课程模板，请先联系管理员初始化课程模板",
              422,
            );

            const normalizedName = course.name.trim().toLowerCase();
            let category = await tx.questionCourseCategory.findFirst({
              where: { schoolId, normalizedName },
              select: { id: true, courseNo: true },
            });
            if (!category) {
              const shortCode =
                "ACC-" +
                Array.from(course.name)
                  .reduce(
                    (acc, ch) => (acc * 31 + ch.charCodeAt(0)) % 999983,
                    17,
                  )
                  .toString(36)
                  .toUpperCase()
                  .slice(0, 6);
              category = await tx.questionCourseCategory.create({
                data: {
                  schoolId,
                  collegeId: row.collegeId,
                  name: course.name.slice(0, 100),
                  normalizedName: normalizedName.slice(0, 100),
                  courseNo: shortCode,
                  isActive: true,
                },
                select: { id: true, courseNo: true },
              });
            }

            const termLabel =
              scope.scopedCycle?.name ??
              state.cycles.find((c) => !c.locked)?.name ??
              scope.plan.version ??
              "2026级";
            const createdCourse = await tx.course.create({
              data: {
                templateId: template.id,
                questionCategoryId: category.id,
                teacherId: teacherRow.id,
                courseNo:
                  category.courseNo ||
                  "ACC-" + crypto.randomUUID().slice(0, 6).toUpperCase(),
                term: termLabel.slice(0, 50),
                name: course.name.slice(0, 100),
                description: `[专业下发] 由「${scope.plan.name} · ${scope.plan.version}」培养方案关联教学大纲自动同步创建${course.syllabusName ? `（大纲：${course.syllabusName}）` : ""}`,
                status: "ACTIVE",
              },
              select: { id: true },
            });
            course.sourceCourseId = createdCourse.id;

            await tx.notification.create({
              data: {
                recipientId: teacherRow.id,
                type: "COURSE_ANNOUNCEMENT",
                sourceType: "COURSE",
                sourceId: createdCourse.id,
                title: `专业下发课程：${course.name}`,
                content: `专业管理员已按《${scope.plan.name} · ${scope.plan.version}》培养方案为您创建并关联课程《${course.name}》，请前往「课程管理」完善教学大纲与班级信息。`,
                actionUrl: `/teacher/courses/${createdCourse.id}`,
                deduplicationKey:
                  "accreditation-sync:" + crypto.randomUUID(),
              },
            });
          }
        }
        if (courseSourceChanged(previous, course)) {
          for (const batch of scope.affectedCycles()) {
            check(
              !batch.bindings?.[course.name] && !batch.submitted[course.name],
              "该课程已有报送或正式绑定，不能通过同步大纲覆盖",
              409,
            );
          }
          for (const pt of scope.plan.points)
            for (const sup of pt.supports)
              if (sup.course === course.name) {
                sup.goals = [];
                delete sup.equalObjFallback;
              }
          invalidateScope(scope, new Set([course.name]));
        }
      } else if (input.action === "mapping") {
        const scope = resolveMutablePlanScope(input.cycleId);
        check(!scope.scopedCycle?.snapshot && !scope.scopedCycle?.archivedReport &&
          scope.scopedCycle?.phase !== "历史补录", "归档届次不可修改目标映射", 409);
        const target = scope.plan.courses.find(
          (c) => c.name === input.targetCourse,
        );
        check(target, "课程不存在", 404);
        if (!target.goals.length) {
          seedSyllabusGoals(target);
          if (target.goals.length) fillCertainMappings(scope.plan);
        }
        // Undo only the caller's immediately preceding edit. Never trust a client
        // to supply old (possibly empty) weights or restore an entire workspace.
        let restore: typeof previousMappings | undefined;
        if (input.undoLast) {
          const last = await tx.accreditationEvent.findFirst({
            where: { workspaceId: row.id, action: "mapping" },
            orderBy: { createdAt: "desc" },
            select: { actorId: true, snapshot: true },
          });
          const snapshot = last?.snapshot as {
            mappingRevision?: number; cycleId?: string; targetCourse?: string;
            previousMappings?: typeof previousMappings;
          } | undefined;
          check(last?.actorId === user.id && snapshot?.mappingRevision === row.revision &&
            snapshot.cycleId === input.cycleId && snapshot.targetCourse === target.name &&
            snapshot.previousMappings?.length === input.mappings.length,
            "只能撤销本人最近一次权重保存，请刷新后核对", 409);
          restore = snapshot.previousMappings;
        }
        const seen = new Set<string>();
        for (const item of input.mappings) {
          const sup = scope.plan.points
            .find((pt) => pt.id === item.pointId)
            ?.supports.find((t) => t.course === target.name);
          check(sup && !seen.has(item.pointId), "指标点重复或无对应课程", 422);
          seen.add(item.pointId);
          if (restore) {
            const saved = restore.find(entry => entry.pointId === item.pointId);
            check(saved, "撤销范围与上次修改不一致", 409);
            sup.goals = saved.goals;
            if (saved.equalObjFallback === undefined) delete sup.equalObjFallback;
            else sup.equalObjFallback = saved.equalObjFallback;
            continue;
          }
          check(
            isSingleGoal(item.goals) && target.goals.some(g=>g.id===item.goals[0].id),
            item.pointId + " 只能选择本课程的一个 OBJ",
            422,
          );
          previousMappings.push({pointId: item.pointId, goals: sup.goals, equalObjFallback: sup.equalObjFallback});
          sup.goals = item.goals;
          delete sup.equalObjFallback;
        }
        invalidateScope(scope, new Set([target.name]));
      } else if (input.action === "reviewPoints") {
        const scope = resolveMutablePlanScope(input.cycleId);
        const batch = scope.scopedCycle;
        check(batch && !batch.snapshot && !batch.archivedReport && batch.phase !== "历史补录",
          "已冻结的评价不可修改", 409);
        mergeDraftCourses(scope.plan, {
          ...batch,
          scores: { ...batch.scores },
          submitted: { ...batch.submitted },
          authors: { ...batch.authors },
        });
        const editedCourses = new Set(input.edits.map(edit => edit.course));
        for (const course of scope.plan.courses)
          if (editedCourses.has(course.name)) seedSyllabusGoals(course);
        const review = applyPointReview(scope.plan, input.edits);
        check(!review.invalidWeights.length,
          "指标点 " + review.invalidWeights.join("、") + " 的支撑权重合计须为 100%", 422);
        scope.plan.points = review.points;
        invalidateScope(scope, review.affected);
      } else if (input.action === "patchPoint") {
        const scope = resolveMutablePlanScope(input.cycleId);
        const point = scope.plan.points.find((p) => p.id === input.pointId);
        check(point, "观测点不存在", 404);
        const weightSum = input.supports.reduce((sum, s) => sum + s.weight, 0);
        check(
          Math.abs(weightSum - 1) <= 1e-6,
          `观测点 ${input.pointId} 权重合计须为 1.00，当前为 ${weightSum.toFixed(2)}`,
          422,
        );
        check(
          new Set(input.supports.map((t) => t.course)).size ===
            input.supports.length,
          "同一指标不能重复添加课程",
          422,
        );
        invalidateScope(
          scope,
          new Set([...point.supports, ...input.supports].map((t) => t.course)),
        );
        point.supports = input.supports.map((nextSupport) => {
          const prev = point.supports.find(
            (s) => s.course === nextSupport.course,
          );
          if (!scope.plan.courses.some((c) => c.name === nextSupport.course)) {
            scope.plan.courses.push({
              name: nextSupport.course,
              teacher: "",
              teacherId: "",
              goals: [],
            });
          }
          return {
            course: nextSupport.course,
            weight: nextSupport.weight,
            originalWeight: prev?.originalWeight ?? nextSupport.weight,
            level: nextSupport.level ?? prev?.level,
            page: prev?.page ?? point.page,
            goals: prev?.goals ?? [],
            equalObjFallback: prev?.equalObjFallback,
          };
        });
      } else if (input.action === "batchEqualizeZeroWeights") {
        const scope = resolveMutablePlanScope(input.cycleId);
        const zeroPoints = scope.plan.points.filter(
          (pt) =>
            pt.supports.length > 0 &&
            pt.supports.reduce((sum, s) => sum + s.weight, 0) <= 1e-6,
        );
        check(zeroPoints.length > 0, "当前方案没有权重和为 0 的观测点", 422);
        const affectedCourses = new Set<string>();
        for (const pt of zeroPoints) {
          const count = pt.supports.length;
          const baseW = Math.floor(100 / count) / 100;
          const rem = Number((1 - baseW * count).toFixed(2));
          pt.supports = pt.supports.map((s, idx) => {
            affectedCourses.add(s.course);
            return {
              ...s,
              weight: Number((idx === 0 ? baseW + rem : baseW).toFixed(2)),
              originalWeight: s.originalWeight ?? 0,
              level: s.level === "待核对" ? undefined : s.level,
            };
          });
        }
        invalidateScope(scope, affectedCourses);
      } else if (input.action === "cycle") {
        check(!collegeManager && user.role===Role.TEACHER, "仅专业管理员可新建评价", 403);
        const created = createEvaluationCycle(state, input);
        if (input.plan && created.plan) {
          mergeDraftCourses(created.plan);
          fillCertainMappings(created.plan);
        }
        state.cycles.push(created);
        createdCycleId = created.id;
      } else if (input.action === "archiveHistoricalCycle") {
        check(!archivePaused({id:"",name:input.name}), "2024、2025 级暂不归档，不能冻结为历史批次",409);
        check(
          collegeManager && user.role === Role.TEACHER,
          "历史届次补录须由院级管理员审核冻结",
          403,
        );
        check(
          !state.cycles.some((c) => c.name === input.name),
          `历史届次「${input.name}」已存在，请勿重复补录`,
          409,
        );
        const archivedAtIso = input.archivedDate
          ? new Date(input.archivedDate).toISOString()
          : new Date().toISOString();
        const reqRows = input.requirements.map((r) => ({
          id: r.id,
          name: r.name,
          value: Number(r.value.toFixed(4)),
          minimum: r.minimum ?? [],
          points: [] as string[],
        }));
        const minVal = Math.min(...reqRows.map((r) => r.value));
        state.cycles.push({
          id: crypto.randomUUID(),
          name: input.name,
          locked: true,
          phase: "历史补录",
          scores: {},
          submitted: {},
          bindings: {},
          archivedAt: archivedAtIso,
          archivedReport: {
            ready: true,
            minimum: Number(minVal.toFixed(4)),
            issues: 0,
            requirements: reqRows,
            points: [],
          },
          sourceVersions: {
            historicalImport: true,
            verifiedBy: user.id,
            planVersion: input.planVersion || input.name,
            sourceDocument: input.sourceDocument || "历史归档快照补录",
          },
        });
      } else {
        const cycle = state.cycles.find((c) => c.id === input.cycleId);
        check(cycle, "批次不存在", 404);
        const batchPlan = cycleEffectivePlan(state, cycle);
        const followup =
          input.action === "task" ||
          input.action === "accept" ||
          input.action === "feedback";
        check(
          followup ||
            input.action === "export" ||
            (!cycle.locked &&
              (input.action === "archive" ||
                input.action === "workflow" ||
                (input.action === "review" &&
                  collegeManager &&
                  cycle.phase === "院级审核") ||
                !["院级审核", "已发布"].includes(cycle.phase ?? ""))),
          "本批次已送审或冻结",
          409,
        );
        async function notifyTeacher(
          name: string,
          title: string,
          reason: string,
        ) {
          const target = batchPlan.courses.find((c) => c.name === name);
          check(
            target?.teacherId && target.sourceCourseId,
            "请先关联教学课程",
            422,
          );
          const owned = await tx.course.findFirst({
            where: {
              id: target.sourceCourseId,
              teacherId: target.teacherId,
              teacher: { schoolId, status: "ACTIVE", deletedAt: null },
            },
            select: { id: true },
          });
          check(owned, "课程或教师已变更", 409);
          await tx.notification.create({
            data: {
              recipientId: target.teacherId,
              type: "COURSE_ANNOUNCEMENT",
              sourceType: "COURSE",
              sourceId: owned.id,
              title,
              content:
                state.name + " · " + cycle!.name + " · " + name + "：" + reason,
              actionUrl: "/teacher/courses/" + owned.id,
              deduplicationKey: "accreditation:" + crypto.randomUUID(),
            },
          });
        }
        cycle.bindings ??= {};
        if (input.action==="explainCorrection") {
          check(cycle.phase==="已退回"&&!cycle.snapshot&&!cycle.archivedReport&&cycle.attainment?.version===input.version,
            "退回版本已变更，请刷新本批次",409);
          const item=originalIssues[input.index];
          check(item,"本轮补正意见不存在",409);
          check(item.status!=="已保存","该项材料已更新，请在送审时补充说明",409);
          setCorrection(cycle,input.index,user.id,input.reason);
        } else if (input.action === "cooperate") {
          const course = batchPlan.courses.find(
            (x) => x.name === input.targetCourse,
          );
          check(
            course?.goals.length &&
              !course.teacherId &&
              !course.sourceCourseId &&
              !cycle.submitted[course.name] &&
              !cycle.bindings[course.name],
            "请选择已配置目标、未分配教师且未报送的课程",
            409,
          );
          check(
            input.collegeId !== row.collegeId &&
              (await tx.accreditationCollege.count({
                where: { schoolId, id: input.collegeId },
              })),
            "请选择本校其他学院",
            422,
          );
          check(
            !cycle.collaborations?.some(
              (x) =>
                x.course === course.name &&
                ["待本院确认", "待审批", "已通过"].includes(x.status),
            ),
            "已存在协作申请",
            409,
          );
          const nowIso = new Date().toISOString();
          (cycle.collaborations ??= []).push({
            id: crypto.randomUUID(),
            course: course.name,
            collegeId: input.collegeId,
            reason: input.reason,
            by: user.id,
            // P0-05: 专业管理员发起须先经本院院级管理员确认；院级/校级发起则直接提交协作学院审批
            status: collegeManager ? "待审批" : "待本院确认",
            ...(collegeManager
              ? { homeConfirmedBy: user.id, homeConfirmedAt: nowIso }
              : {}),
            ...(input.classroomIds?.length
              ? { classroomIds: [...new Set(input.classroomIds)] }
              : {}),
            at: nowIso,
            signature: signature(batchPlan, course.name),
          });
        } else if (input.action === "resolveCooperation") {
          const t = cycle.collaborations?.find((x) => x.id === input.requestId);
          check(
            t &&
              ((input.decision === "confirmHome" &&
                t.status === "待本院确认") ||
                ((input.decision === "approve" ||
                  input.decision === "return") &&
                  t.status === "待审批") ||
                (input.decision === "cancel" &&
                  ["待本院确认", "待审批", "已通过"].includes(t.status))),
            "申请状态已变化",
            409,
          );
          if (input.decision !== "cancel")
            check(t.by !== user.id, "申请人不能自审");
          if (input.decision === "confirmHome") {
            check(collegeManager, "仅申请方学院院级管理员可确认跨院协作");
            Object.assign(t, {
              status: "待审批" as const,
              homeConfirmedBy: user.id,
              homeConfirmedAt: new Date().toISOString(),
              decision: input.reason,
            });
          } else {
            if (input.decision === "approve") {
              check(
                t.signature === signature(batchPlan, t.course) &&
                  !cycle.submitted[t.course] &&
                  !cycle.bindings[t.course],
                "目标或报送状态已变化，请退回重申",
                409,
              );
              const source = await tx.accreditationCollege.findFirst({
                where: { id: t.collegeId, schoolId },
              });
              check(source && input.sourceCourseId, "请选择协作课程", 422);
              const course = await tx.course.findFirst({
                where: {
                  id: input.sourceCourseId,
                  teacher: { schoolId, ...scopedTeacher(source) },
                },
                select: {
                  id: true,
                  teacherId: true,
                  name: true,
                  term: true,
                  classrooms: { select: { id: true, name: true } },
                },
              });
              check(course, "课程不属于协作学院");
              let scopedClassrooms: { id: string; name: string }[] = [];
              if (input.classroomIds?.length) {
                const uniqueClassIds = [...new Set(input.classroomIds)];
                scopedClassrooms = course.classrooms.filter((cls) =>
                  uniqueClassIds.includes(cls.id),
                );
                check(
                  scopedClassrooms.length === uniqueClassIds.length,
                  "所选教学班不属于该协作课程",
                  422,
                );
              }
              Object.assign(t, {
                sourceCourseId: course.id,
                teacherId: course.teacherId,
                sourceName: course.name + " · " + course.term,
                ...(scopedClassrooms.length > 0
                  ? {
                      classroomIds: scopedClassrooms.map((cls) => cls.id),
                      classroomNames: scopedClassrooms.map((cls) => cls.name),
                    }
                  : {}),
              });
            }
            if (
              input.decision === "cancel" &&
              t.status === "已通过" &&
              cycle.submitted[t.course]
            ) {
              check(collegeManager, "撤销已报送协作需院级审核");
              delete cycle.scores[t.course];
              delete cycle.submitted[t.course];
              delete cycle.authors?.[t.course];
              delete cycle.reviews?.[t.course];
            }
            Object.assign(t, {
              status:
                input.decision === "approve"
                  ? "已通过"
                  : input.decision === "cancel"
                    ? "已撤销"
                    : "已退回",
              reviewer: user.id,
              decidedAt: new Date().toISOString(),
              decision: input.reason,
            });
          }
        } else if (input.action === "verifyStudent") {
          const live = await liveState(
            tx,
            state,
            cycle.id,
            schoolId,
            row.college,
          );
          const item = live.state.cycles
            .find((x) => x.id === cycle.id)
            ?.exceptions?.find((x) => x.key === input.key);
          check(item, "名单或正式版本已变化，请刷新", 409);
          (cycle.checks ??= {})[item.key] = {
            by: user.id,
            at: new Date().toISOString(),
            confirmed: input.confirmed,
            reason: input.reason,
          };
          delete cycle.reviews?.[item.course];
        } else if (input.action === "remind") {
          await notifyTeacher(
            input.targetCourse,
            "专业评价 · 课程报送提醒",
            input.reason,
          );
        } else if (
          input.action === "task" ||
          input.action === "accept" ||
          input.action === "feedback"
        ) {
          const target = batchPlan.courses.find(
            (x) => x.name === input.targetCourse,
          );
          check(
            target?.teacherId && target.sourceCourseId,
            "请先分配教师和教学课程",
            422,
          );
          cycle.tasks ??= [];
          if (input.action === "task")
            check(target.goals.length, "请先配置课程目标", 422);
          if (input.action === "task")
            await notifyTeacher(
              target.name,
              "专业评价 · 改进任务",
              input.due + " " + input.reason,
            );
          if (input.action === "task")
            cycle.tasks.push({
              id: crypto.randomUUID(),
              description: input.reason,
              due: input.due,
              course: target.name,
            });
          else {
            const task = cycle.tasks.find(
              (t) => t.id === input.taskId && t.course === target.name,
            );
            check(task && !task.done, "任务不存在或已验收", 409);
            if (input.action === "feedback") {
              check(
                courseId &&
                  target.teacherId === user.id &&
                  target.sourceCourseId === courseId,
              );
              task.feedback = input.reason;
            } else {
              check(task.feedback && target.teacherId !== user.id);
              task.done = true;
            }
          }
        } else if (
          input.action === "patchCourseObj" ||
          input.action === "patchCourseObjBatch"
        ) {
          const effPlan = cycleEffectivePlan(state, cycle);
          const incoming = input.action === "patchCourseObj" ? [input] : input.items;
          const items = new Map<string, (typeof incoming)[number]>();
          const names = effPlan.courses.map(c=>c.name);
          for(const item of incoming){
            const name=matchImportedCourseName(item.targetCourse,names).matched;
            check(name,"课程不存在或名称有歧义，请核对："+item.targetCourse,422);
            const previous=items.get(name);
            check(!previous||sameResults(previous.objectives,item.objectives),"同名课程的目标编号或成绩不一致，请人工核对："+name,409);
            items.set(name,{...item,targetCourse:name});
          }
          for (const { targetCourse: name, objectives } of items.values()) {
            const course = effPlan.courses.find((c) => c.name === name);
            check(course, "课程不存在", 404);
            check(
              !cycle.bindings?.[name],
              "已绑定平台正式成绩，请在来源核对后单独更换：" + name,
              409,
            );
            check(
              new Set(objectives.map((g) => g.id)).size === objectives.length,
              "目标编号重复",
              422,
            );
            const item = items.get(name)!;
            const replace = "replaceGoals" in item && item.replaceGoals === true;
            if (replace) {
              const targets = course.syllabusTargets ?? [];
              check(!course.sourceCourseId &&
                !cycle.snapshot && !cycle.archivedReport &&
                targets.length === objectives.length &&
                objectives.every(g => targets.some(t => t.id === g.id)),
                "仅可按当前草稿中已核对的大纲更新目标：" + name, 409);
            }
            if (!course.goals.length || replace) {
              const scope = resolveMutablePlanScope(cycle.id);
              if (replace) {
                for (const point of scope.plan.points) {
                  for (const support of point.supports) {
                    if (support.course !== name) continue;
                    support.goals = [];
                    delete support.equalObjFallback;
                  }
                }
              }
              const scopedCourse = scope.plan.courses.find(
                (c) => c.name === name,
              )!;
              scopedCourse.goals = objectives.map(({ id, name }) => ({
                id,
                name,
              }));
              invalidateScope(scope, new Set([name]));
            } else {
              check(
                course.goals.length === objectives.length &&
                  objectives.every((g) =>
                    course.goals.some((old) => old.id === g.id),
                  ),
                "目标编号与课程不一致，请先核对大纲：" + name,
                422,
              );
            }
            // Report percentages describe a course, never overwrite point-specific shares.
            recordCourseCorrection(cycle, name);
            if(cycle.reviews?.[name]?.status !== "退回" && cycle.submitted[name] && Object.keys(cycle.scores[name]??{}).length===objectives.length && objectives.every(g=>cycle.scores[name]?.[g.id]===g.score)) continue;
            cycle.scores[name] = Object.fromEntries(
              objectives.map((g) => [g.id, g.score]),
            );
            cycle.submitted[name] = new Date().toISOString();
            (cycle.authors ??= {})[name] = user.id;
            delete cycle.reviews?.[name];
          }
        } else if (input.action === "importScores") {
          const effPlan = cycleEffectivePlan(state, cycle);
          const planCourseNames = effPlan.courses.map((x) => x.name);
          const resolvedCourses = new Set<string>();
          for (const r of input.rows) {
            const { matched } = matchImportedCourseName(r.course, planCourseNames);
            const targetName = matched ?? r.course;
            check(!resolvedCourses.has(targetName), "课程重复：" + targetName, 422);
            resolvedCourses.add(targetName);
            const c = effPlan.courses.find((x) => x.name === targetName);
            check(
              c &&
                c.goals.length &&
                c.goals.length === Object.keys(r.scores).length &&
                c.goals.every((g) => typeof r.scores[g.id] === "number"),
              "课程或目标与方案不一致：" + r.course,
              422,
            );
            check(
              !cycle.bindings[targetName],
              "请先核对平台正式绑定：" + targetName,
              409,
            );
            recordCourseCorrection(cycle, targetName);
            cycle.scores[targetName] = r.scores;
            cycle.submitted[targetName] = new Date().toISOString();
            (cycle.authors ??= {})[targetName] = user.id;
            delete cycle.reviews?.[targetName];
          }
        } else if (input.action === "review" || input.action === "workflow") {
          const live = await liveState(
            tx,
            state,
            cycle.id,
            schoolId,
            row.college,
          );
          const current = live.state.cycles.find((x) => x.id === cycle.id)!;
          const effPlanForCycle = cycleEffectivePlan(state, cycle);
          const status = statuses(current, effPlanForCycle, live.sources);
          if (input.action === "review") {
            check(!cycle.attainment || cycle.phase!=="院级审核","请在毕业要求达成度审核中按要求复核或退回",409);
            check(collegeManager, "请由院级管理员退回补正");
            check(!input.approve, "请在达成度报告中核对毕业要求并统一发布", 409);
            approvalLabel = "课程退回";
            if (cycle.phase === "院级审核") {
              check(cycle.submittedBy !== user.id,"不能退回本人提交的报告",403);
              cycle.phase = "已退回";
              cycle.reportReturnReason = input.reason;
              approvalLabel = "课程及报告退回";
            }
            check(
              new Set(input.courses).size === input.courses.length,
              "请勿重复选择同一课程",
              422,
            );
            for (const name of input.courses) {
              const course = effPlanForCycle.courses.find((c) => c.name === name);
              check(course && current.submitted[name], "请先完成课程报送", 409);
              check(
                user.id !== course.teacherId &&
                  user.id !== cycle.authors?.[name],
                "本人授课或导入的数据，请由其他管理员处理",
              );
              if (course.sourceCourseId)
                await notifyTeacher(name, "专业评价 · 退回补正", input.reason);
              (cycle.reviews ??= {})[name] = {
                by: user.id,
                status: "退回",
                reason: input.reason,
                stamp: stamp(current, name, live.sources),
              };
            }
          } else {
            const majorAction = input.step === "submit" || input.step === "withdraw";
            if (majorAction) {
              check(user.role === Role.TEACHER && row.managerIds.includes(user.id) && validGrant(row.college.audit, row.id),
                "请由本专业管理员提交或撤回达成度审核");
            } else {
              check(collegeManager && user.role === Role.TEACHER, "请由本院管理员审核毕业要求达成度");
              check(cycle.submittedBy !== user.id, "不能审核本人提交的达成度", 403);
            }
            if (input.step==="submit" && originalIssues.length) {
              const outstanding=originalIssues.filter(r=>r.status==="待处理");
              check(!outstanding.length,"还有 "+outstanding.length+" 项退回意见未处理，请保存修改或逐项说明保留依据",409);
            }
            const effPlan = effPlanForCycle;
            const report = evaluate(live.state, cycle.id);
            if (input.step === "return") {
              for (const issue of input.issues ?? []) {
                check(issue.step !== 1, "培养方案无需院级审核。请在评价数据核对中指出需补正的指标点。", 422);
                if (issue.step===2 || issue.step===3) check(issue.course,"请选择需补正的课程",422);
                if (issue.step===4) check(issue.pointId,"请选择需补正的指标点",422);
                if (!issue.course) continue;
                check(effPlan.courses.some(c=>c.name===issue.course),"补正课程不属于当前批次",409);
                if (issue.pointId) check(effPlan.points.some(p=>p.id===issue.pointId &&
                  p.supports.some(s=>s.course===issue.course)),"补正课程与指标点不对应",409);
              }
            }
            const required = requiredCourses(effPlan);
            const sourceStamp = createHash("sha256").update(JSON.stringify(
              required.map(name=>[name,stamp(current,name,live.sources)])
            )).digest("hex");
            if (input.step === "unpublish" && !cycle.plan && !cycle.snapshot) {
              // 早期已发布批次仅有共用方案和正式报告，恢复时先独立出该届方案。
              cycle.plan = extractPlanFromState(state);
            }
            if (input.step === "submit" || input.step === "confirm" || input.step === "publish") {
              const issues = submissionIssues(effPlan,current,report,live.problems,status);
              check(!issues.length, issues.join("、"), 409);
              for (const t of cycle.collaborations ?? []) {
                check(
                  t.status !== "待本院确认" && t.status !== "待审批",
                  "尚有跨院申请待本院确认或待协作学院审批",
                  409,
                );
                if (t.status === "已通过")
                  check(
                    cycle.authors?.[t.course] === t.teacherId &&
                      (await validCollaboration(tx, batchPlan, t, schoolId)),
                    "请核对跨院教师、课程目标及报送记录",
                    409,
                  );
              }
              // P0-07: 强制拦截未处理的原始培养方案特殊异常（如附表待核对支撑等级）
              const unresolvedSupports = effPlan.points.flatMap((pt) =>
                pt.supports
                  .filter((s) => s.level === "待核对")
                  .map((s) => `${pt.id}（${s.course}）`),
              );
              check(
                unresolvedSupports.length === 0,
                `存在未完成核对确认的培养方案异常项：${unresolvedSupports.slice(0, 5).join("、")}，请先完成核对后再提交发布`,
                409,
              );
              validateReportPlan(effPlan);
              const assigned = [
                ...new Set(
                  effPlan.courses.map((c) => c.teacherId).filter(Boolean),
                ),
              ];
              check(
                (await tx.user.count({
                  where: {
                    schoolId,
                    ...scopedTeacher(row.college),
                    id: { in: assigned },
                  },
                })) === assigned.length,
                "教师归属已变化，请核对后重新报送",
                409,
              );

            }
            if (input.step==="submit" || (input.step==="accept" && !cycle.attainment)) {
              // 以此批次的方案作为报告依据，锁定范围由达成度流程控制。
              cycle.plan ??= extractPlanFromState(state);
              cycle.plan.confirmed=false;
              cycle.planVersion=cycle.plan.version;
              cycle.retainedResults ??= [];
              cycle.reviews = Object.fromEntries(Object.entries(cycle.reviews ?? {}).filter(([name])=>!required.includes(name)));
            }
            // Preserve only the aggregate OBJ results used for this submission.
            if (input.step==="submit") reviewScores=current.scores;
            approvalLabel=transition(cycle,input,report,user.id,sourceStamp);
            if (input.step === "confirm" || input.step === "publish") {
              const courses = input.step === "publish"
                ? required
                : new Set(effPlan.points
                    .filter(p => input.requirements?.includes(Number(p.id.split("-")[0])))
                    .flatMap(p => p.supports.map(s => s.course)));
              for (const name of courses) {
                const course = effPlan.courses.find(c => c.name === name);
                check(course, "支撑课程不存在：" + name, 409);
                const block = reviewBlock(course, current, user.id, live.problems);
                check(!block, name + " · " + block, 409);
              }
            }
            if (input.step === "publish") {
              check(cycle.plan && cycle.submittedBy, "缺少报告所用方案或提交人，请退回专业重新核对", 409);
              // 发布使用实时成绩快照，课程审核结果和正式报告必须同一事务生效。
              // 非支撑课不随本轮报告审核。保留原记录，未同步成功的非支撑课不覆盖原成绩。
              for (const name of Object.keys(current.bindings ?? {})) {
                if (required.includes(name) || current.submitted[name]) continue;
                if (cycle.scores[name]) current.scores[name] = cycle.scores[name];
                if (cycle.submitted[name]) current.submitted[name] = cycle.submitted[name];
              }
              current.reviews = { ...current.reviews, ...Object.fromEntries(required.map(name => [name, {
                by: user.id,
                status: "通过" as const,
                reason: input.reason,
                stamp: stamp(current, name, live.sources),
              }])) };
              cycle.plan.confirmed=true;
              // Use the validated live scores while retaining all original scores of unbound courses.
              Object.assign(current,{plan:cycle.plan, phase:"已发布", attainment:cycle.attainment});
              const official=evaluate(live.state,cycle.id);
              check(official.ready,"结果尚未就绪，请核对后发布",409);
              Object.assign(cycle,current,{
                phase:"已发布",
                snapshot:{plan:planSchema.parse(cycle.plan),formula:"weighted-obj-min-v1",
                  publishedAt:new Date().toISOString(),publishedBy:user.id,
                  included:live.included ?? {}},
                archivedReport:official,sourceVersions:live.sources,
              });
            }
          }
        } else if (input.action === "export" || input.action === "archive") {
          const live = await liveState(
            tx,
            state,
            cycle.id,
            schoolId,
            row.college,
          );
          const report = cycle.archivedReport ?? evaluate(live.state, cycle.id);
          if (live.problems.length) {
            report.ready = false;
            report.minimum = null;
          }
          if (input.action === "export") {
            const current = live.state.cycles.find((x) => x.id === cycle.id)!;
            exported = {
              report: Object.assign({}, report, {
                scores: current.scores,
                statuses: statuses(
                  current,
                  cycleEffectivePlan(state, cycle),
                  live.sources,
                ),
              }),
              sources: live.sources,
            };
            // 在同一授权范围和事务内读取两届结果，导出记录同时保留被比较的届次。
            if (input.comparisonCycleId) {
              check(input.format === "report" && input.comparisonCycleId !== cycle.id,
                "请选择两个不同的评价届次", 422);
              const other = state.cycles.find(c => c.id === input.comparisonCycleId);
              check(other, "对比届次不存在", 404);
              const comparison = await liveState(tx, state, other.id, schoolId, row.college);
              const otherReport = other.archivedReport ?? evaluate(comparison.state, other.id);
              exported.comparisonCycleId = other.id;
              exported.comparisonReport = comparison.problems.length
                ? { ...otherReport, ready: false, minimum: null } : otherReport;
            }
          } else {
            check(!archivePaused(cycle), "2024、2025 级暂不归档，成绩和评价记录保留",409);
            check(
              collegeManager && user.role === Role.TEACHER &&
                cycle.phase === "已发布" &&
                report.ready &&
                !live.problems.length,
              "方案或课程结果未齐备，不能归档",
              409,
            );
            Object.assign(
              cycle,
              live.state.cycles.find((c) => c.id === cycle.id),
              {
                locked: true,
                archivedReport: report,
                sourceVersions: live.sources,
                archivedAt: new Date().toISOString(),
              },
            );
          }
        } else {
          const effPlanForManual = cycleEffectivePlan(state, cycle);
          const target = effPlanForManual.courses.find(
            (c) => c.name === input.targetCourse,
          );
          check(target, "支撑课程不存在", 404);
          const cross = grantFor(cycle, target.name);
          if (cross)
            check(
              input.action === "manual" &&
                courseId &&
                courseId === cross.sourceCourseId &&
                user.id === cross.teacherId &&
                (await validCollaboration(tx, batchPlan, cross, schoolId)),
              "仅限已授权的跨院教师报送",
            );
          if (target.teacherId) await member(target.teacherId);
          if (courseId) {
            check(
              cross ||
                (target.teacherId === user.id &&
                  target.sourceCourseId === courseId),
              "课程填报任务不存在",
              404,
            );
            check(
              !cycle.bindings[target.name],
              "该任务由正式成绩自动汇总，请联系专业管理员调整数据来源",
              409,
            );
          }
          if (input.action === "manual" && cycle.bindings[target.name])
            check(
              !courseId && collegeManager && input.replaceBinding,
              "替换正式绑定须由院级或校级管理员明确确认并留存依据",
              409,
            );
          delete cycle.reviews?.[target.name];
          (cycle.authors ??= {})[target.name] = user.id;
          if (input.action === "binding") {
            check(target.sourceCourseId, "请先关联教学课程", 422);
            check(
              new Set(input.gradebookIds).size === input.gradebookIds.length,
              "成绩台账重复",
              422,
            );
            const count = await tx.courseGradebook.count({
              where: {
                id: { in: input.gradebookIds },
                course: {
                  teacherId: target.teacherId,
                  teacher: { schoolId },
                  ...(target.sourceCourseId
                    ? { id: target.sourceCourseId }
                    : {}),
                },
                classroom: { teacherId: target.teacherId },
              },
            });
            check(
              count === input.gradebookIds.length,
              "源课程或班级不可访问",
              404,
            );
            check(
              target.goals.length &&
                Object.keys(input.goalMap).length === target.goals.length &&
                target.goals.every((g) => input.goalMap[g.id]),
              "请完善课程目标映射",
              422,
            );
            check(
              new Set(Object.values(input.goalMap)).size ===
                Object.values(input.goalMap).length,
              "源目标不能重复映射",
              422,
            );
            cycle.bindings[target.name] = {
              gradebookIds: input.gradebookIds,
              goalMap: input.goalMap,
            };
            delete cycle.scores[target.name];
            delete cycle.submitted[target.name];
          } else {
            check(
              target.goals.length &&
                target.goals.every(
                  (g) => typeof input.scores[g.id] === "number",
                ),
              "全部课程目标达成度必须完整",
              422,
            );
            check(
              Object.keys(input.scores).every((id) =>
                target.goals.some((g) => g.id === id),
              ),
              "存在未定义目标",
              422,
            );
            recordCourseCorrection(cycle, target.name);
            cycle.scores[target.name] = input.scores;
            cycle.submitted[target.name] = new Date().toISOString();
            delete cycle.bindings[target.name];
          }
        }
      }
      if (
        input.action === "patchCourseObj" ||
        input.action === "patchCourseObjBatch" || input.action === "patchPoint" ||
        input.action === "syncCourseSyllabus"
      ) {
        const plan = input.cycleId
          ? state.cycles.find(c=>c.id===input.cycleId)?.plan
          : state;
        if (plan) fillCertainMappings(plan);
      }
      for (const batch of state.cycles)
        for (const t of batch.collaborations ?? []) {
          if (t.status === "已通过" || t.status === "待审批")
            check(
              signature(cycleEffectivePlan(state, batch), t.course) === t.signature &&
                !batch.bindings[t.course] &&
                (!batch.submitted[t.course] ||
                  (t.status === "已通过" &&
                    batch.authors?.[t.course] === t.teacherId)),
              "跨院协作期间请勿替换课程、目标或报送来源",
              409,
            );
        }
      const batchId = "cycleId" in input ? input.cycleId : createdCycleId;
      const batch = state.cycles.find(c => c.id === batchId);
      if (batch?.phase==="已退回" && originalIssues.length && input.action!=="explainCorrection" &&
          input.action!=="workflow" && input.action!=="export") {
        const plan=cycleEffectivePlan(state,batch);
        for(const {index,issue} of originalIssues){
          if(!correctionTargetValid(plan,issue))continue;
          const saved=correctionEvidence(plan,batch,issue);
          if(saved!==undefined && saved!==evidence[index] &&
            (issue.step!==3 || (issue.course && batch.submitted[issue.course])))
            setCorrection(batch,index,user.id);
        }
      }
      if (batch && input.action !== "export" && input.action !== "saveComparisonMapping")
        batch.updatedAt = new Date().toISOString();
      const update = await tx.accreditationWorkspace.updateMany({
        where: { id: row.id, revision: input.revision },
        data: {
          name: state.name,
          data: json(state),
          revision: { increment: 1 },
          ...(input.action === "managers"
            ? { managerIds: [...new Set(input.userIds)] }
            : {}),
        },
      });
      check(update.count === 1, "数据更新冲突，请刷新后重试", 409);
      if (input.action === "archive") approvalLabel = "归档";
      if (batch && approvalLabel && approvalLabel !== "课程复核通过") {
        const toCollege = input.action === "workflow" && ["submit","withdraw"].includes(input.step);
        const recipients = toCollege ? row.college.managerIds : row.managerIds;
        if (validGrant(row.college.audit, toCollege ? undefined : row.id)) {
          const users = await tx.user.findMany({
            where: { schoolId, status: "ACTIVE", role: Role.TEACHER, deletedAt: null,
              id: { in: recipients, not: user.id } },
            select: { id: true },
          });
          const section = toCollege ? "approval" : "wizard";
          const query = new URLSearchParams({ workspaceId: row.id, cycleId: batch.id });
          if (!toCollege) {
              if (input.action==="workflow" && input.step==="return") {
                for (const [key,value] of Object.entries(correctionLink(batch))) if(value) query.set(key,value);
              } else query.set("step",input.action==="workflow" && input.step==="unpublish"?"1":"5");
          }
          const identity = [batch.name, state.name, cycleEffectivePlan(state,batch).version+"培养方案",
            batch.attainment ? "达成度 V"+batch.attainment.version : ""].filter(Boolean).join(" · ");
          if (users.length) await tx.notification.createMany({
            data: users.map(({id}) => ({
              recipientId: id, type: "SYSTEM_ANNOUNCEMENT" as const, sourceType: "ANNOUNCEMENT" as const,
              sourceId: row.id, title: "毕业要求评价 · " + approvalLabel,
              content: identity + " · " + approvalLabel + "，请查看审批进度及意见。",
              actionUrl: "/teacher/accreditation/" + section + "?" + query,
              deduplicationKey: "accreditation:" + row.id + ":" + (row.revision + 1),
            })),
          });
        }
      }
      await tx.accreditationEvent.create({
        data: {
          workspaceId: row.id,
          actorId: user.id,
          action: input.action,
          reason:
            isSchoolEmergencyWrite && !input.reason.startsWith("[校级应急干预]")
              ? `[校级应急干预] ${input.reason}`.slice(0, 2000)
              : input.reason,
          snapshot: json({
            before,
            after: state,
            ...(reviewScores ? { reviewScores } : {}),
            ...(approvalLabel ? { approvalLabel, reviewVersion: batch?.attainment?.version, reviewerRole: user.role===Role.ADMIN?"校级管理员":collegeManager?"院级管理员":"专业管理员" } : {}),
            ...(input.action === "workflow" && input.step === "return" ? {returnIssues: input.issues} : {}),
            ...(input.action === "review" ? {reviewCourses: input.courses} : {}),
            ...(input.action==="workflow"&&input.step==="submit"&&originalIssues.length
              ?{resolvedIssues:originalIssues.map(({issue,response,status})=>({...issue,status,explanation:response?.reason}))}:{}),
            ...(input.action==="explainCorrection"?{issueIndex:input.index,reviewVersion:input.version}:{}),
            ...(input.action === "workflow" && input.step === "publish" && batch?.plan
              ? { reviewCourses: requiredCourses(batch.plan) } : {}),
            ...(previousMappings.length ? {previousMappings, mappingRevision: row.revision + 1} : {}),
            ...(importedCourses ? { importedCourses } : {}),
            ...(input.action === "reviewCourseName" ? {
              nameReview: {from: input.from, to: input.to, decision: input.decision},
            } : {}),
            ...(input.action === "plan" && input.resetDownstream ? { resetDownstream: true } : {}),
            ...(batchId ? { cycleId: batchId } : {}),
            ...(input.action === "saveComparisonMapping" ? {
              comparisonCycleId: input.comparisonCycleId,
              requirementId: input.requirementId,
              comparisonRequirementId: input.comparisonRequirementId,
              reset: !!input.reset,
            } : {}),
            ...("targetCourse" in input
              ? { targetCourse: input.targetCourse }
              : {}),
            ...(input.action === "export"
              ? { format: input.format, ...exported }
              : {}),
            ...(input.action === "managers"
              ? {
                  managerIdsBefore: row.managerIds,
                  managerIdsAfter: input.userIds,
                }
              : {}),
          }),
        },
      });
      return { id: row.id, createdCycleId, report: exported?.report, comparisonReport: exported?.comparisonReport };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}

async function validCollaboration(
  tx: Tx,
  state: Plan,
  t: import("./schemas").Collaboration,
  schoolId: string,
) {
  const source = await tx.accreditationCollege.findFirst({
    where: { id: t.collegeId, schoolId },
  });
  return !!(
    source &&
    t.teacherId &&
    t.sourceCourseId &&
    t.signature === signature(state, t.course) &&
    (await tx.course.count({
      where: {
        id: t.sourceCourseId,
        teacherId: t.teacherId,
        teacher: { schoolId, ...scopedTeacher(source) },
      },
    }))
  );
}
async function requireOwnedCourse(
  tx: Tx,
  user: AuthenticatedUser,
  schoolId: string,
  courseId: string,
) {
  const course = await tx.course.findFirst({
    where: { id: courseId, teacherId: user.id, teacher: { schoolId } },
    select: { id: true },
  });
  check(course, "课程不存在", 404);
}

// Course-facing payload deliberately contains no graduate requirements or reports.
export async function readCourseContributions(
  user: AuthenticatedUser,
  courseId: string,
) {
  assertRole(user, [Role.TEACHER]);
  return prisma.$transaction(async (tx) => {
    const schoolId = await requireUserSchoolId(user.id, tx);
    await requireOwnedCourse(tx, user, schoolId, courseId);
    const rows = await tx.accreditationWorkspace.findMany({
      where: {
        college: { schoolId },
        OR: [
          {
            data: {
              path: ["courses"],
              array_contains: [
                { teacherId: user.id, sourceCourseId: courseId },
              ],
            },
          },
          {
            data: {
              path: ["cycles"],
              array_contains: [
                { plan: { courses: [{ teacherId: user.id, sourceCourseId: courseId }] } },
              ],
            },
          },
          {
            data: {
              path: ["cycles"],
              array_contains: [
                {
                  collaborations: [
                    {
                      teacherId: user.id,
                      sourceCourseId: courseId,
                      status: "已通过",
                    },
                  ],
                },
              ],
            },
          },
        ],
      },
      select: {
        id: true,
        name: true,
        data: true,
        revision: true,
        college: { select: { id: true, audit: true } },
      },
    });
    const items = [];
    for (const row of rows) {
      const state = decode(row.data);
      for (const batch of state.cycles) {
        const plan = cycleEffectivePlan(state, batch);
        const targets = plan.courses.filter(
          (c) => c.teacherId === user.id && c.sourceCourseId === courseId,
        );
        for (const t of batch.collaborations ?? [])
          if (
            t.status === "已通过" &&
            t.teacherId === user.id &&
            t.sourceCourseId === courseId &&
            (await validCollaboration(tx, plan, t, schoolId))
          ) {
            const course = plan.courses.find((x) => x.name === t.course);
            if (course) targets.push(course);
          }
        if (!targets.length) continue;
        const live = await liveState(
          tx,
          state,
          batch.id,
          schoolId,
          row.college,
          new Set(targets.map((c) => c.name)),
        );
        const cycle = live.state.cycles.find((c) => c.id === batch.id);
        check(cycle, "评价批次不存在", 404);
        for (const course of targets) {
          const status = courseStatus(cycle, course.name, live.sources);
          const review = cycle.reviews?.[course.name];
          items.push({
            workspaceId: row.id,
            workspaceName: row.name,
            revision: row.revision,
            cycleId: cycle.id,
            cycleName: cycle.name,
            locked:
              cycle.locked ||
              cycle.phase === "院级审核" ||
              cycle.phase === "已发布",
            tasks: cycle.tasks?.filter((t) => t.course === course.name) ?? [],
            phase: cycle.locked ? "已归档" : cycle.phase,
            review:
              review?.status === status && review.stamp === stamp(cycle, course.name, live.sources)
                ? review.reason
                : undefined,
            status,
            targetCourse: course.name,
            goals: course.goals,
            scores: cycle.scores[course.name] ?? {},
            submitted: cycle.submitted[course.name] ?? null,
            automatic: !!cycle.bindings?.[course.name],
            problems: live.problems.filter((x) =>
              x.startsWith(course.name + "："),
            ),
          });
        }
      }
    }
    return { items };
  });
}
export async function submitCourseContribution(
  user: AuthenticatedUser,
  courseId: string,
  input: Action,
) {
  assertRole(user, [Role.TEACHER]);
  check(
    input.action === "manual" || input.action === "feedback",
    "课程端只允许提交本人课程目标结果",
  );
  return applyAction(user, input, courseId);
}
