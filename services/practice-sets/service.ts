import { activeCourse } from "@/services/courses/active-enrollment";
import "server-only";
import {
  managementView,
  practiceManagementSelect,
  readPracticeManagement,
} from "./management";
import type { PracticeManagementView } from "./management-schemas";
import { buildPracticeSet } from "./grouping";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ResourceNotFoundError } from "@/services/auth/policy";
import type { AuthenticatedUser } from "@/services/auth/types";
import { assertCanAccessRecommendation } from "@/services/recommendations/policy";
import { expireStudentRecommendations } from "@/services/recommendations/repository";
import { recommendationIdSchema } from "@/services/recommendations/schemas";
import {
  practiceSetQuerySchema,
  type PracticeSet,
  type PracticeSetList,
} from "./types";

const setQuestionSelect =
  Prisma.validator<Prisma.PersonalizedRecommendationSelect>()({
    id: true,
    cycleKey: true,
    status: true,
    assignedPoints: true,
    score: true,
    maxScore: true,
    programmingAttempts: {
      orderBy: { revisionNumber: "desc" },
      take: 1,
      select: { status: true },
    },
    createdAt: true,
    historicalCourse: { select: { id: true, name: true } },
    courseCycle: {
      select: {
        course: { select: { id: true, name: true } },
        requestSnapshot: true,
      },
    },
    conceptSnapshots: { select: { resolvedNode: { select: { name: true } } } },
    question: {
      select: {
        status: true,
        deletedAt: true,
        title: true,
        type: true,
        graphBindings: {
          select: { courseId: true, sourceNode: { select: { name: true } } },
        },
        knowledgePointLinks: {
          select: { knowledgePoint: { select: { name: true } } },
        },
      },
    },
  });
function managedSet(
  set: PracticeSet,
  management: PracticeManagementView,
): PracticeSet {
  const ended = Boolean(management.endedAt || management.trashedAt);
  return {
    ...set,
    title: management.title ?? set.title,
    management,
    status: ended && set.status === "ACTIVE" ? "EXPIRED" : set.status,
    questions: set.questions.map((q) => ({
      ...q,
      readOnly: ended || q.readOnly,
    })),
  };
}
export async function listPracticeSets(
  actor: AuthenticatedUser,
  rawQuery: unknown,
): Promise<PracticeSetList> {
  assertCanAccessRecommendation(actor, actor.id);
  const query = practiceSetQuerySchema.parse(rawQuery);
  if (query.courseId) {
    const allowed = await prisma.course.findFirst({
      where: {
        id: query.courseId,
        ...activeCourse(actor.id),
      },
      select: { id: true },
    });
    if (!allowed) throw new ResourceNotFoundError("课程不存在或无权访问");
  }
  await expireStudentRecommendations(actor.id, new Date());
  const [records, metadata, cycles] = await Promise.all([
    prisma.personalizedRecommendation.findMany({
      where: {
        studentId: actor.id,
        ...(query.courseId
          ? {
              OR: [
                { courseCycle: { is: { courseId: query.courseId } } },
                { historicalCourseId: query.courseId },
              ],
            }
          : {}),
      },
      orderBy: [{ priority: "desc" }, { id: "asc" }],
      select: { ...setQuestionSelect, cycleKey: true },
    }),
    prisma.practiceSetManagement.findMany({
      where: { studentId: actor.id },
      select: { ...practiceManagementSelect, cycleKey: true },
    }),
    prisma.course.findMany({
      where: {
        ...activeCourse(actor.id),
      },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);
  const groups = new Map<string, typeof records>();
  for (const record of records) {
    const rows = groups.get(record.cycleKey) ?? [];
    rows.push(record);
    groups.set(record.cycleKey, rows);
  }
  const byKey = new Map(metadata.map((row) => [row.cycleKey, row]));
  const keyword = query.keyword?.toLocaleLowerCase();
  const sets = [...groups]
    .filter(([key]) => !byKey.get(key)?.purgedAt)
    .map(([key, rows]) =>
      managedSet(
        {
          ...buildPracticeSet(rows),
          generatedAt: new Date(
            Math.max(...rows.map((row) => row.createdAt.getTime())),
          ).toISOString(),
        },
        managementView(byKey.get(key) ?? null),
      ),
    );
  const matches = (set: PracticeSet) =>
    !keyword ||
    [
      set.title,
      set.courseName,
      ...set.knowledgePoints,
      ...set.questions.map((q) => q.title),
    ].some((value) => value.toLocaleLowerCase().includes(keyword));
  sets.sort(
    (a, b) =>
      b.generatedAt.localeCompare(a.generatedAt) || a.id.localeCompare(b.id),
  );
  // 同一天同名练习从最早一组起编号，切换分区、筛选和翻页时保持一致。
  const batches = new Map<string, PracticeSet[]>();
  const day = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai" });
  for (const set of sets) {
    if (set.management?.title) continue;
    const key = JSON.stringify([
      set.courseId,
      day.format(new Date(set.generatedAt)),
      set.title,
      set.knowledgePoints.slice(0, 2),
    ]);
    const batch = batches.get(key) ?? [];
    batch.push(set);
    batches.set(key, batch);
  }
  for (const batch of batches.values())
    if (batch.length > 1)
      batch.forEach((set, i) => {
        set.batchNumber = batch.length - i;
      });
  const sectionOf = (set: PracticeSet) =>
    set.management?.trashedAt
      ? "TRASH"
      : set.status === "ACTIVE"
        ? "ACTIVE"
        : "HISTORY";
  const counts = { ACTIVE: 0, HISTORY: 0, TRASH: 0 };
  const matchingSets = sets.filter(
    (set) => matches(set) && (!query.kind || query.kind === set.kind),
  );
  for (const set of matchingSets) counts[sectionOf(set)]++;
  const section =
    query.section ??
    (query.status && query.status !== "ACTIVE" ? "HISTORY" : "ACTIVE");
  const filtered = matchingSets.filter(
    (set) =>
      sectionOf(set) === section &&
      (!query.status || set.status === query.status),
  );
  const page = Math.min(
    query.page,
    Math.max(1, Math.ceil(filtered.length / 20)),
  );
  return {
    items: filtered.slice((page - 1) * 20, page * 20),
    courses: cycles,
    total: filtered.length,
    section,
    counts,
    page,
    nextPage: page * 20 < filtered.length ? page + 1 : null,
  };
}

export async function getPracticeSet(
  actor: AuthenticatedUser,
  rawId: unknown,
): Promise<PracticeSet> {
  assertCanAccessRecommendation(actor, actor.id);
  const id = recommendationIdSchema.parse(rawId);
  const anchor = await prisma.personalizedRecommendation.findFirst({
    where: { id, studentId: actor.id },
    select: { cycleKey: true },
  });
  if (!anchor) throw new ResourceNotFoundError("练习组不存在");
  const management = await readPracticeManagement(actor.id, anchor.cycleKey);
  await expireStudentRecommendations(actor.id, new Date());
  const records = await prisma.personalizedRecommendation.findMany({
    where: { studentId: actor.id, cycleKey: anchor.cycleKey },
    orderBy: [{ priority: "desc" }, { id: "asc" }],
    select: setQuestionSelect,
  });
  return managedSet(buildPracticeSet(records), management);
}
