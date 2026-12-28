import { canManageAccreditation, grantEnd, validGrant } from "./access";
import { assertRole } from "@/services/auth/policy";
import "server-only";
import { Prisma, Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireUserSchoolId } from "@/services/schools/tenant";
import type { AuthenticatedUser } from "@/services/auth/types";
import { AccreditationError } from "./errors";
import { createPlan, evaluate, validatePlan } from "./calculation.mjs";
import { aggregatePublishedResults } from "./aggregate.mjs";
import {
  courseSourceChanged,
  planSchema,
  type State,
  type Action,
} from "./schemas";
import seed from "./computer.json";
import security from "./security.json";
import type { Cycle } from "./schemas";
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
function stamp(c: Cycle, name: string, sources: unknown) {
  return JSON.stringify([
    c.submitted[name],
    Object.entries(c.scores[name] ?? {}).sort(),
    Array.isArray(sources)
      ? sources
          .filter((s) => s.targetCourse === name)
          .map((s) => s.runId)
          .sort()
      : [],
  ]);
}
function statuses(c: Cycle, s: State, sources: unknown) {
  return Object.fromEntries(
    s.courses.map(({ name }) => {
      const r = c.reviews?.[name];
      return [
        name,
        !c.submitted[name]
          ? "待报送"
          : c.locked
            ? "通过"
            : r && r.stamp === stamp(c, name, sources)
              ? r.status
              : "待复核",
      ];
    }),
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
function initial(name: string, template?: "computer" | "security"): State {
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
    check(
      state.courses.some(
        (c) => c.teacherId === user.id && c.sourceCourseId === courseId,
      ),
      "课程填报任务不存在",
      404,
    );
  } else {
    check(manager, "认证资源不存在", 404);
  }
  return { row, state, collegeManager };
}

// Batch-read the same database and current GradebookPublication used by Smart Learning.
async function liveState(
  tx: Tx,
  state: State,
  cycleId: string,
  schoolId: string,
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
  const bindings = Object.fromEntries(
      Object.entries(cycle.bindings ?? {}).filter(
        ([name]) => !visibleCourses || visibleCourses.has(name),
      ),
    ),
    ids = [...new Set(Object.values(bindings).flatMap((b) => b.gradebookIds))];
  if (!ids.length)
    return { state: next, problems: [] as string[], sources: [] };
  const books = await tx.courseGradebook.findMany({
    where: { id: { in: ids }, course: { teacher: { schoolId } } },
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
            where: { status: "INCLUDED" },
            select: { studentId: true },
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
  for (const [name, binding] of Object.entries(bindings)) {
    delete cycle.scores[name];
    delete cycle.submitted[name];
    const target = next.courses.find((c) => c.name === name);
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
            studentIds: result.students.map((s) => s.studentId),
          };
        });
        try {
          values[goal.id] = aggregatePublishedResults(rows).value;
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
      problems.push(name + "：" + error.message);
    }
  }
  return { state: next, problems, sources };
}

export async function readTeacherCourseOptions(
  user: AuthenticatedUser,
  workspaceId: string,
  teacherId: string,
) {
  check(await canManageAccreditation(user));
  return prisma.$transaction(async (tx) => {
    const schoolId = await requireUserSchoolId(user.id, tx);
    const { row, state, collegeManager } = await workspace(
      tx,
      user,
      schoolId,
      workspaceId,
    );
    check(
      user.role === Role.ADMIN ||
        roster(row.college.audit).includes(teacherId) ||
        state.courses.some((c) => c.teacherId === teacherId) ||
        (collegeManager && row.college.managerIds.includes(teacherId)),
      "教师不在本院授权范围",
    );
    return tx.course.findMany({
      where: {
        teacherId,
        teacher: {
          schoolId,
          role: Role.TEACHER,
          status: "ACTIVE",
          deletedAt: null,
        },
      },
      select: { id: true, name: true, term: true, teacherId: true },
    });
  });
}

export async function readAccreditation(
  user: AuthenticatedUser,
  selectedId?: string,
  cycleId?: string,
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
        ...(selected?.state.courses.map((c) => c.teacherId) ?? []),
      ]),
    ];
    const staff = await tx.user.findMany({
      where: {
        ...(user.role === Role.ADMIN ? {} : { id: { in: pool } }),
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
      orderBy: { createdAt: "asc" },
    });
    const assignedTeacherIds = [
      ...new Set(
        selected?.state.courses.map((c) => c.teacherId).filter(Boolean) ?? [],
      ),
    ];
    const sourceCourses = await tx.course.findMany({
      where: {
        teacherId: { in: assignedTeacherIds },
        teacher: {
          schoolId,
          role: Role.TEACHER,
          status: "ACTIVE",
          deletedAt: null,
        },
      },
      select: { id: true, name: true, term: true, teacherId: true },
    });
    const linked =
      selected?.state.courses.flatMap((c) =>
        c.sourceCourseId ? [c.sourceCourseId] : [],
      ) ?? [];
    const ownBooks = await tx.courseGradebook.findMany({
      where: {
        course: {
          id: { in: linked },
          teacherId: { in: assignedTeacherIds },
          teacher: { schoolId },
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
    const summaries = rows.flatMap((r) => {
      const s = decode(r.data);
      return s.cycles.map((c) => ({
        id: r.id,
        cycleId: c.id,
        name: c.name,
        version: s.version,
        managers: r.managerIds,
        plan: s.approval?.status ?? "草稿",
        phase: c.locked ? "已归档" : (c.phase ?? "采集中"),
        total: s.courses.length,
        received: s.courses.filter(
          (t) => c.submitted[t.name] || c.bindings?.[t.name],
        ).length,
        automatic: Object.keys(c.bindings ?? {}).length,
      }));
    });
    const base = {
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
    const live = await liveState(tx, state, active, schoolId);
    const cycle = live.state.cycles.find((c) => c.id === active);
    const report = cycle?.archivedReport ?? evaluate(live.state, active);
    if (live.problems.length) {
      report.ready = false;
      report.minimum = null;
    }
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
        revision: row.revision,
        managerIds: row.managerIds,
        collegeManager,
        manager: true,
        expires: grantEnd(row.college.audit, row.id),
        staffIds: roster(row.college.audit),
        state: live.state,
        cycleId: active,
        report,
        statuses: statuses(cycle!, state, live.sources),
        sourceProblems: live.problems,
        events,
      },
    };
  });
}

export async function mutateAccreditation(
  user: AuthenticatedUser,
  input: Action,
) {
  check(await canManageAccreditation(user), "仅学院或专业管理员可访问认证管理");
  return applyAction(user, input);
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
              where: { id: { in: input.userIds }, schoolId, role: Role.TEACHER },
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
      );
      check(row.revision === input.revision, "数据已更新，请刷新后重试", 409);
      const before = json(state);
      let exported:
        { report: ReturnType<typeof evaluate>; sources: unknown } | undefined;
      if (input.action === "managers") {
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
      } else if (input.action === "decision") {
        check(collegeManager);
        check(state.approval?.status === "待审核", "方案尚未提交", 409);
        check(state.approval.by !== user.id, "不能审核本人提交的方案");
        state.approval = {
          status: input.approve ? "已通过" : "已退回",
          by: user.id,
          reason: input.reason,
        };
      } else if (input.action === "plan") {
        check(
          !state.cycles.some(
            (c) => c.phase === "院级审核" || c.phase === "已发布",
          ),
          "送审或发布后不能修改方案",
          409,
        );
        check(
          user.role === Role.ADMIN ||
            input.plan.courses.every(
              (c) =>
                !c.teacherId ||
                roster(row.college.audit).includes(c.teacherId) ||
                state.courses.some((old) => old.teacherId === c.teacherId),
            ),
          "只能分配本院教师",
        );
        check(
          !state.cycles.some((c) => c.locked),
          "已归档版本不能修改，请新建专业版本",
          409,
        );
        try {
          validatePlan(input.plan);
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
          select: { id: true, teacherId: true },
        });
        check(
          linkedCourses.every((c) =>
            existing.some(
              (row) =>
                row.id === c.sourceCourseId && row.teacherId === c.teacherId,
            ),
          ),
          "关联课程须属于所分配教师",
          422,
        );
        for (const cycle of state.cycles)
          for (const old of state.courses) {
            const next = input.plan.courses.find((c) => c.name === old.name);
            if (courseSourceChanged(old, next)) {
              delete cycle.scores[old.name];
              delete cycle.submitted[old.name];
              delete (cycle.bindings ?? {})[old.name];
            }
          }
        Object.assign(state, planSchema.parse(input.plan));
        state.approval = input.plan.confirmed
          ? { status: "待审核", by: user.id, reason: input.reason }
          : undefined;
        for (const c of state.cycles) {
          c.reviews = {};
          c.phase = undefined;
        }
      } else if (input.action === "finalizePlan") {
        check(
          !state.cycles.some(
            (c) => c.locked || c.phase === "已发布" || c.phase === "院级审核",
          ),
          "批次已送审、发布或归档，方案已冻结不可变更定版状态",
          409,
        );
        if (input.mode === "lock") {
          const badPoints = state.points.filter(
            (pt) =>
              Math.abs(
                pt.supports.reduce((sum, s) => sum + s.weight, 0) - 1,
              ) > 0.0005,
          );
          check(
            badPoints.length === 0,
            `仍有 ${badPoints.length} 个观测点权重和不为 1.00（${badPoints.map((p) => p.id).join("、")}），请先修正后再定版`,
            422,
          );
          const missingReq = state.requirements.findIndex(
            (_, idx) =>
              !state.points.some((pt) => Number(pt.id.split("-")[0]) === idx + 1),
          );
          check(
            missingReq === -1,
            `毕业要求 ${missingReq + 1} 尚无关联观测点，暂不可定版`,
            422,
          );
          state.confirmed = true;
          state.approval = {
            status: "已通过",
            by: user.id,
            reason: input.reason,
          };
        } else {
          state.confirmed = false;
          state.approval = undefined;
        }
      } else if (input.action === "syncCourseSyllabus") {
        check(
          !state.cycles.some(
            (c) => c.locked || c.phase === "已发布" || c.phase === "院级审核",
          ),
          "批次已送审、发布或归档，不可变更教学大纲或下发课程",
          409,
        );
        const course = state.courses.find((c) => c.name === input.targetCourse);
        check(course, "支撑课程不存在：" + input.targetCourse, 404);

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
          course.goals = input.goals;
          // 同步默认均分 alpha 至尚未配置目标映射的观测点支撑项
          const count = input.goals.length;
          const baseWeight = Number((1 / count).toFixed(4));
          const defaultGoals = input.goals.map((g, idx) => ({
            id: g.id,
            weight:
              idx === count - 1
                ? Number((1 - baseWeight * (count - 1)).toFixed(4))
                : baseWeight,
          }));
          for (const pt of state.points) {
            for (const sup of pt.supports) {
              if (sup.course === course.name && sup.goals.length === 0) {
                sup.goals = defaultGoals;
              }
            }
          }
        }

        if (input.teacherId !== undefined) {
          if (!input.teacherId) {
            course.teacherId = "";
            course.teacher = "";
            course.sourceCourseId = undefined;
          } else {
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
              teacherRow.profile?.displayName || teacherRow.username || teacherRow.id;

            const effectiveCategory = course.category ?? "CORE";
            if (
              input.syncToTeacherCourse !== false &&
              effectiveCategory !== "PUBLIC"
            ) {
              // 规则：先查找该教师是否已有同名课程（Bind-or-Create 避免重复建课）
              const existingCourse = await tx.course.findFirst({
                where: {
                  teacherId: teacherRow.id,
                  name: course.name,
                },
                select: { id: true },
              });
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
                check(template, "系统尚无可用课程模板，请先联系管理员初始化课程模板", 422);

                const normalizedName = course.name.trim().toLowerCase();
                let category = await tx.questionCourseCategory.findFirst({
                  where: { schoolId, normalizedName },
                  select: { id: true, courseNo: true },
                });
                if (!category) {
                  const shortCode =
                    "ACC-" +
                    Array.from(course.name)
                      .reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) % 999983, 17)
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
                  state.cycles.find((c) => !c.locked)?.name ??
                  state.version ??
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
                    description: `[专业下发] 由「${state.name} · ${state.version}」培养方案关联教学大纲自动同步创建${course.syllabusName ? `（大纲：${course.syllabusName}）` : ""}`,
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
                    content: `专业管理员已按《${state.name} · ${state.version}》培养方案为您创建并关联课程《${course.name}》，请前往「课程管理」完善教学大纲与班级信息。`,
                    actionUrl: `/teacher/courses/${createdCourse.id}`,
                    deduplicationKey: "accreditation-sync:" + crypto.randomUUID(),
                  },
                });
              }
            }
          }
        }
      } else if (input.action === "patchPoint") {
        check(
          !state.cycles.some(
            (c) => c.locked || c.phase === "已发布" || c.phase === "院级审核",
          ),
          "批次已送审、发布或归档，不可局部修订观测点权重",
          409,
        );
        const point = state.points.find((p) => p.id === input.pointId);
        check(point, "观测点不存在", 404);
        const weightSum = input.supports.reduce((sum, s) => sum + s.weight, 0);
        check(
          Math.abs(weightSum - 1) <= 0.0005,
          `观测点 ${input.pointId} 权重合计须为 1.00，当前为 ${weightSum.toFixed(2)}`,
          422,
        );
        point.supports = input.supports.map((nextSupport) => {
          const prev = point.supports.find(
            (s) => s.course === nextSupport.course,
          );
          if (!state.courses.some((c) => c.name === nextSupport.course)) {
            state.courses.push({
              name: nextSupport.course,
              teacher: "",
              teacherId: "",
              goals: [],
            });
          }
          return {
            course: nextSupport.course,
            weight: Number(nextSupport.weight.toFixed(4)),
            originalWeight: prev?.originalWeight ?? nextSupport.weight,
            level: prev?.level,
            page: prev?.page ?? point.page,
            goals: prev?.goals ?? [],
          };
        });
      } else if (input.action === "cycle") {
        check(
          !state.cycles.some((c) => c.name === input.name),
          "评价批次已存在",
          409,
        );
        state.cycles.push({
          id: crypto.randomUUID(),
          name: input.name,
          scores: {},
          submitted: {},
          bindings: {},
          locked: false,
        });
      } else {
        const cycle = state.cycles.find((c) => c.id === input.cycleId);
        check(cycle, "批次不存在", 404);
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
                !["院级审核", "已发布"].includes(cycle.phase ?? ""))),
          "本批次已送审或冻结",
          409,
        );
        async function notifyTeacher(
          name: string,
          title: string,
          reason: string,
        ) {
          const target = state.courses.find((c) => c.name === name);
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
        if (input.action === "remind") {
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
          const target = state.courses.find(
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
        } else if (input.action === "patchCourseObj") {
          const course = state.courses.find(
            (c) => c.name === input.targetCourse,
          );
          check(course, "支撑课程不存在：" + input.targetCourse, 404);
          const alphaSum = input.objectives.reduce(
            (sum, obj) => sum + obj.alpha,
            0,
          );
          check(
            Math.abs(alphaSum - 1) <= 0.005,
            `课程目标分配比例 α 合计须为 1.00，当前为 ${alphaSum.toFixed(2)}`,
            422,
          );
          const uniqueIds = new Set(input.objectives.map((o) => o.id));
          check(
            uniqueIds.size === input.objectives.length,
            "课程目标编号不能重复",
            422,
          );
          // 1. 局部更新本课程的 OBJ 列表
          course.goals = input.objectives.map((o) => ({
            id: o.id,
            name: o.name,
          }));
          // 2. 同步本课程在所有关联观测点中的 OBJ 分配比例 α（不影响其他课程）
          for (const pt of state.points) {
            for (const sup of pt.supports) {
              if (sup.course === course.name) {
                sup.goals = input.objectives.map((o) => ({
                  id: o.id,
                  weight: Number(o.alpha.toFixed(4)),
                }));
              }
            }
          }
          // 3. 写入本批次该课程的 OBJ 达成度分值（仅影响该课）
          delete (cycle.bindings ?? {})[course.name];
          cycle.scores[course.name] = Object.fromEntries(
            input.objectives.map((o) => [o.id, Number(o.score.toFixed(4))]),
          );
          cycle.submitted[course.name] = new Date().toISOString();
          (cycle.authors ??= {})[course.name] = user.id;
          delete cycle.reviews?.[course.name];
        } else if (input.action === "patchCourseObjBatch") {
          const nowIso = new Date().toISOString();
          for (const item of input.items) {
            const course = state.courses.find(
              (c) => c.name === item.targetCourse,
            );
            check(course, "支撑课程不存在：" + item.targetCourse, 404);
            const alphaSum = item.objectives.reduce(
              (sum, obj) => sum + obj.alpha,
              0,
            );
            check(
              Math.abs(alphaSum - 1) <= 0.005,
              `《${item.targetCourse}》课程目标分配比例 α 合计须为 1.00，当前为 ${alphaSum.toFixed(2)}`,
              422,
            );
            const uniqueIds = new Set(item.objectives.map((o) => o.id));
            check(
              uniqueIds.size === item.objectives.length,
              `《${item.targetCourse}》课程目标编号不能重复`,
              422,
            );
            course.goals = item.objectives.map((o) => ({
              id: o.id,
              name: o.name,
            }));
            for (const pt of state.points) {
              for (const sup of pt.supports) {
                if (sup.course === course.name) {
                  sup.goals = item.objectives.map((o) => ({
                    id: o.id,
                    weight: Number(o.alpha.toFixed(4)),
                  }));
                }
              }
            }
            delete (cycle.bindings ?? {})[course.name];
            cycle.scores[course.name] = Object.fromEntries(
              item.objectives.map((o) => [o.id, Number(o.score.toFixed(4))]),
            );
            cycle.submitted[course.name] = nowIso;
            (cycle.authors ??= {})[course.name] = user.id;
            delete cycle.reviews?.[course.name];
          }
        } else if (input.action === "importScores") {
          check(
            new Set(input.rows.map((r) => r.course)).size === input.rows.length,
            "课程重复",
            422,
          );
          for (const r of input.rows) {
            const c = state.courses.find((x) => x.name === r.course);
            check(
              c &&
                c.goals.length &&
                c.goals.length === Object.keys(r.scores).length &&
                c.goals.every((g) => typeof r.scores[g.id] === "number"),
              "课程或目标与方案不一致：" + r.course,
              422,
            );
            check(
              !cycle.bindings[r.course],
              "请先核对平台正式绑定：" + r.course,
              409,
            );
            cycle.scores[r.course] = r.scores;
            cycle.submitted[r.course] = new Date().toISOString();
            (cycle.authors ??= {})[r.course] = user.id;
            delete cycle.reviews?.[r.course];
          }
        } else if (input.action === "review" || input.action === "workflow") {
          const live = await liveState(tx, state, cycle.id, schoolId);
          const current = live.state.cycles.find((x) => x.id === cycle.id)!;
          const status = statuses(current, state, live.sources);
          if (input.action === "review") {
            check(
              new Set(input.courses).size === input.courses.length,
              "请勿重复复核同一课程",
              422,
            );
            for (const name of input.courses) {
              const course = state.courses.find((c) => c.name === name);
              check(course && current.submitted[name], "请先完成课程报送", 409);
              check(
                user.id !== course.teacherId &&
                  user.id !== cycle.authors?.[name],
                "请由其他管理员复核本人课程或导入结果",
              );
              if (!input.approve && course.sourceCourseId)
                await notifyTeacher(name, "专业评价 · 退回补正", input.reason);
              (cycle.reviews ??= {})[name] = {
                by: user.id,
                status: input.approve ? "通过" : "退回",
                reason: input.reason,
                stamp: stamp(current, name, live.sources),
              };
            }
          } else {
            const submitting = input.step === "submit";
            check(
              submitting
                ? !cycle.phase || cycle.phase === "已退回"
                : cycle.phase === "院级审核",
              "评价阶段已变化",
              409,
            );
            if (!submitting)
              check(
                collegeManager && cycle.submittedBy !== user.id,
                "须由其他院级或校级管理员审核",
              );
            if (input.step === "return") cycle.phase = "已退回";
            else {
              const report = evaluate(live.state, cycle.id);
              check(
                state.approval?.status === "已通过" &&
                  report.ready &&
                  !live.problems.length &&
                  state.points.every((p) =>
                    p.supports.every((c) => status[c.course] === "通过"),
                  ),
                "请先完成方案审批、课程复核并处理来源变更",
                409,
              );
              if (submitting) {
                cycle.phase = "院级审核";
                cycle.submittedBy = user.id;
              } else
                Object.assign(cycle, current, {
                  phase: "已发布",
                  archivedReport: report,
                  sourceVersions: live.sources,
                });
            }
          }
        } else if (input.action === "export" || input.action === "archive") {
          const live = await liveState(tx, state, cycle.id, schoolId);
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
                statuses: statuses(current, state, live.sources),
              }),
              sources: live.sources,
            };
          } else {
            check(
              collegeManager &&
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
          const target = state.courses.find(
            (c) => c.name === input.targetCourse,
          );
          check(target, "支撑课程不存在", 404);
          if (courseId) {
            check(
              target.teacherId === user.id &&
                target.sourceCourseId === courseId,
              "课程填报任务不存在",
              404,
            );
            check(
              !cycle.bindings[target.name],
              "该任务由正式成绩自动汇总，请联系专业管理员调整数据来源",
              409,
            );
          }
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
            cycle.scores[target.name] = input.scores;
            cycle.submitted[target.name] = new Date().toISOString();
            delete cycle.bindings[target.name];
          }
        }
      }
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
      await tx.accreditationEvent.create({
        data: {
          workspaceId: row.id,
          actorId: user.id,
          action: input.action,
          reason: input.reason,
          snapshot: json({
            before,
            after: state,
            ...("cycleId" in input ? { cycleId: input.cycleId } : {}),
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
      return { id: row.id, report: exported?.report };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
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
        data: {
          path: ["courses"],
          array_contains: [{ teacherId: user.id, sourceCourseId: courseId }],
        },
      },
      select: { id: true, name: true, data: true, revision: true },
    });
    const items = [];
    for (const row of rows) {
      const state = decode(row.data);
      const targets = state.courses.filter(
        (c) => c.teacherId === user.id && c.sourceCourseId === courseId,
      );
      if (!targets.length) continue;
      for (const batch of state.cycles) {
        const live = await liveState(
          tx,
          state,
          batch.id,
          schoolId,
          new Set(targets.map((c) => c.name)),
        );
        const cycle = live.state.cycles.find((c) => c.id === batch.id);
        check(cycle, "评价批次不存在", 404);
        for (const course of targets)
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
              cycle.reviews?.[course.name]?.stamp ===
              stamp(cycle, course.name, live.sources)
                ? cycle.reviews?.[course.name]?.reason
                : undefined,
            status: statuses(cycle, state, live.sources)[course.name],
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
