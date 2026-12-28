import { canManageAccreditation } from "./access";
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
import seed from "./seed.json";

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
function initial(name: string): State {
  return { ...createPlan(seed), name };
}
const isCollegeManager = (
  user: AuthenticatedUser,
  college: { managerIds: string[] },
) => user.role === Role.ADMIN || college.managerIds.includes(user.id);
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
  const manager = collegeManager || row.managerIds.includes(user.id);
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
  if (cycle.locked)
    return {
      state: next,
      problems: [] as string[],
      sources: cycle.sourceVersions ?? [],
    };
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
      course: { select: { id: true, teacherId: true } },
      classroom: { select: { courseId: true, teacherId: true, id: true } },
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
    await workspace(tx, user, schoolId, workspaceId);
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
            isCollegeManager(user, college) || w.managerIds.includes(user.id),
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
    const staff = await tx.user.findMany({
      where: {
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
    const ownBooks = await tx.courseGradebook.findMany({
      where: {
        course: {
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
      .map((c) => ({ id: c.id, name: c.name, managerIds: c.managerIds }));
    const base = {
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
        state: live.state,
        cycleId: active,
        report,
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
        check(input.action === "manual");
        await requireOwnedCourse(tx, user, schoolId, courseId);
      }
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
      if (input.action === "workspace" || input.action === "collegeManagers") {
        const college = await tx.accreditationCollege.findFirst({
          where: { id: input.collegeId, schoolId },
        });
        check(college, "学院不存在", 404);
        if (input.action === "collegeManagers") {
          check(user.role === Role.ADMIN);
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
            data: json(initial(input.name)),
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
        await teachers(tx, schoolId, input.userIds);
      } else if (input.action === "plan") {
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
        check(!cycle.locked || input.action === "export", "该批次已归档", 409);
        cycle.bindings ??= {};
        if (input.action === "export" || input.action === "archive") {
          const live = await liveState(tx, state, cycle.id, schoolId);
          const report = cycle.archivedReport ?? evaluate(live.state, cycle.id);
          if (live.problems.length) {
            report.ready = false;
            report.minimum = null;
          }
          if (input.action === "export") {
            exported = { report, sources: live.sources };
          } else {
            check(
              report.ready && !live.problems.length,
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
          if (input.action === "binding") {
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
            locked: cycle.locked,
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
  check(input.action === "manual", "课程端只允许提交本人课程目标结果");
  return applyAction(user, input, courseId);
}
