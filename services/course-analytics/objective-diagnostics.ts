import "server-only";

import {
  AssignmentCategory,
  AttendanceSessionStatus,
  AttendanceStatus,
  CourseSurveyStatus,
  GradingStatus,
  KnowledgeGraphNodeType,
  MembershipStatus,
  Prisma,
} from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { COURSE_SURVEY_MIN_SAMPLE_SIZE } from "@/services/course-surveys/constants";
import {
  computeLiveGradebookOutcomes,
  computeLiveStudentGrade,
  roundHalfUp,
  type LiveComponentDefinition,
  type LiveItemEntryInput,
  type LiveOutcomeDefinition,
  type LiveOutcomeMappingDefinition,
} from "@/services/gradebook/live-table-calculation";
import { isFinalSubmission } from "./assignment-statistics";
import {
  objectiveEvidence,
  objectiveSources,
  aggregateProcessEvidence,
  averageNumbers,
  classifyStudentCause,
  computeDistributionBuckets,
  computeSpread,
  evaluateSurveyGap,
  normalizeThresholdIndex,
  type CourseObjectiveAnalytics,
  type MultiCourseObjectiveSummaryRow,
  type ObjectiveAssessmentBreakdown,
  type ObjectiveDefinition,
  type ObjectiveDiagnosticDetail,
  type ObjectiveDistribution,
  type ObjectiveMetricMode,
  type ObjectiveUnmetStudentItem,
  type ObjectiveWeakConcept,
  type ProcessEvidenceUnit,
  type StudentBehaviorMetrics,
} from "@/services/course-analytics/objective-calculations";
import {
  EFFECTIVE_SUBMISSION_STATUSES,
  assignmentReportingWhere,
  type AssignmentReportingSection,
  latestEffectiveSubmissions,
} from "@/services/assignments/reporting";

function extractSyllabusObjectives(
  structureJson: Prisma.JsonValue | null | undefined,
): ObjectiveDefinition[] {
  if (
    !structureJson ||
    typeof structureJson !== "object" ||
    Array.isArray(structureJson)
  ) {
    return [];
  }
  const raw = (structureJson as Record<string, unknown>).objectives;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const rec = item as Record<string, unknown>;
    const code =
      typeof rec.code === "string" && rec.code.trim() ? rec.code.trim() : null;
    if (!code) return [];
    const title =
      typeof rec.title === "string" && rec.title.trim()
        ? rec.title.trim()
        : code;
    const description =
      typeof rec.description === "string" ? rec.description.trim() : "";
    const rawThreshold =
      typeof rec.attainmentThreshold === "number"
        ? rec.attainmentThreshold
        : typeof rec.threshold === "number"
          ? rec.threshold
          : null;
    return [
      {
        code,
        title,
        description,
        thresholdIndex: normalizeThresholdIndex(rawThreshold),
      },
    ];
  });
}

function formatBehaviorSummary(behavior: StudentBehaviorMetrics, objCode: string) {
  const attendanceSummary =
    behavior.closedAttendanceCount === 0
      ? "暂无考勤记录"
      : behavior.absentCount > 0
        ? `缺勤 ${behavior.absentCount} 次${behavior.attendanceRate !== null ? ` (出勤 ${behavior.attendanceRate}%)` : ""}`
        : `出勤 ${behavior.attendanceRate ?? 100}%${behavior.lateLeaveCount > 0 ? ` (迟退 ${behavior.lateLeaveCount} 次)` : ""}`;

  const submissionSummary =
    behavior.missingSubmissionCount > 0
      ? `缺交 ${behavior.missingSubmissionCount} 次${behavior.lateSubmissionCount > 0 ? ` · 迟交 ${behavior.lateSubmissionCount} 次` : ""}`
      : behavior.lateSubmissionCount > 0
        ? `按时提交为主 · 迟交 ${behavior.lateSubmissionCount} 次`
        : "正式作业按时全交";

  const objWrong = behavior.wrongCountByObjective[objCode] ?? 0;
  const wrongSummary =
    objWrong > 0
      ? `本目标未克错题 ${objWrong} 道`
      : behavior.totalUnmasteredWrongCount > 0
        ? `课程待巩固错题 ${behavior.totalUnmasteredWrongCount} 道`
        : "暂无积压错题";

  return { attendanceSummary, submissionSummary, wrongSummary };
}

export async function getTeacherCourseObjectiveAnalytics(
  teacherId: string,
  courseId: string,
  classroomId?: string,
  options: { now?: Date; section?: AssignmentReportingSection } = {},
): Promise<CourseObjectiveAnalytics> {
  const now = options.now ?? new Date();
  const section = options.section ?? "ALL";
  const classroomScope: Prisma.ClassroomWhereInput = {
    teacherId,
    ...(classroomId ? { id: classroomId } : {}),
    ...(section === "CURRENT" ? { status: "ACTIVE" as const } : {}),
    ...(section === "HISTORY"
      ? {
          OR: [
            { status: { not: "ACTIVE" as const } },
            { assignments: { some: { teacherId, ...assignmentReportingWhere("HISTORY", now) } } },
          ],
        }
      : {}),
  };

  const course = await prisma.course.findFirst({
    where: { id: courseId, teacherId },
    select: {
      id: true,
      name: true,
      currentPublishedSyllabusStructureId: true,
      currentPublishedSyllabusStructure: {
        select: { id: true, structureJson: true },
      },
      currentPublishedAssessmentSchemeId: true,
      currentPublishedAssessmentScheme: {
        select: {
          id: true,
          sourcePublishedSyllabusStructureId: true,
          components: {
            where: { enabled: true },
            orderBy: { sortOrder: "asc" },
            select: {
              id: true,
              code: true,
              name: true,
              weight: true,
              enabled: true,
            },
          },
          outcomes: {
            orderBy: { sortOrder: "asc" },
            select: {
              id: true,
              code: true,
              title: true,
              description: true,
              attainmentThreshold: true,
            },
          },
          publishedAssessmentOutcomeMappings: {
            select: {
              componentId: true,
              outcomeId: true,
              allocationRate: true,
            },
          },
        },
      },
      currentPublishedKnowledgeGraphVersion: {
        select: {
          nodes: {
            where: { nodeType: KnowledgeGraphNodeType.KNOWLEDGE_POINT },
            select: { conceptId: true, code: true, name: true },
          },
        },
      },
      classrooms: {
        where: classroomScope,
        orderBy: [{ name: "asc" }, { id: "asc" }],
        select: {
          id: true,
          name: true,
          memberships: {
            where: { status: MembershipStatus.ACTIVE },
            select: {
              studentId: true,
              student: {
                select: {
                  id: true,
                  email: true,
                  profile: { select: { displayName: true, studentNo: true } },
                  studentIdentity: { select: { studentNo: true, name: true } },
                },
              },
            },
          },
        },
      },
    },
  });

  if (!course) {
    return {
      studentCount: 0,
      assessedCounts: {blended:0, process:0, formal:0},
      hasObjectives: false,
      surveySummary: {
        hasSurvey: false,
        responseCount: 0,
        eligibleCount: 0,
        suppressed: false,
        label: "暂无问卷数据",
      },
      classrooms: [],
      objectives: [],
      defaultFocusCode: null,
    };
  }

  // 合并大纲与考核方案中的 OBJ 定义（支持任意数量 OBJ）
  const scheme = course.currentPublishedAssessmentScheme;
  const objectiveMap = new Map<string, ObjectiveDefinition>();
  const outcomeIdByCode = new Map<string, string>();
  if (scheme) {
    for (const outcome of scheme.outcomes) {
      objectiveMap.set(outcome.code, {
        code: outcome.code,
        title: outcome.title,
        description: outcome.description,
        thresholdIndex: normalizeThresholdIndex(
          outcome.attainmentThreshold.toNumber(),
        ),
      });
      outcomeIdByCode.set(outcome.code, outcome.id);
    }
  }
  for (const item of extractSyllabusObjectives(
    course.currentPublishedSyllabusStructure?.structureJson,
  )) {
    if (!objectiveMap.has(item.code)) {
      objectiveMap.set(item.code, item);
    }
  }

  const objectives = [...objectiveMap.values()];
  const classrooms = course.classrooms;
  const classroomIds = classrooms.map((c) => c.id);

  const studentMetaById = new Map<
    string,
    { name: string; studentNo: string; classroomId: string; classroomName: string }
  >();
  const studentIdsByClassroom = new Map<string, string[]>();
  for (const cls of classrooms) {
    const ids: string[] = [];
    for (const member of cls.memberships) {
      ids.push(member.studentId);
      const stu = member.student;
      const name =
        stu.profile?.displayName?.trim() ||
        stu.studentIdentity?.name?.trim() ||
        stu.email?.split("@")[0] ||
        "学生";
      const studentNo =
        stu.studentIdentity?.studentNo?.trim() ||
        stu.profile?.studentNo?.trim() ||
        "—";
      studentMetaById.set(member.studentId, {
        name,
        studentNo,
        classroomId: cls.id,
        classroomName: cls.name,
      });
    }
    studentIdsByClassroom.set(cls.id, ids);
  }
  const allStudentIds = [...studentMetaById.keys()];
  const assessedCounts = {blended:0, process:0, formal:0};

  if (objectives.length === 0) {
    return {
      studentCount: allStudentIds.length, assessedCounts,
      hasObjectives: false,
      surveySummary: {
        hasSurvey: false,
        responseCount: 0,
        eligibleCount: allStudentIds.length,
        suppressed: false,
        label: "尚未配置课程大纲目标",
      },
      classrooms: classrooms.map((cls) => ({
        id: cls.id,
        name: cls.name,
        studentCount: cls.memberships.length,
        gradebookId: null,
      })),
      objectives: [],
      defaultFocusCode: null,
    };
  }

  // 并行加载：作业及作答、题目OBJ绑定、知识点OBJ映射、形成性评价数据、问卷、考勤、错题、知识点掌握度
  const [
    formalAssignments,
    questionObjectiveRows,
    conceptObjectiveLinks,
    gradebooks,
    surveys,
    attendanceRecords,
    wrongQuestions,
    conceptMasteryStates,
  ] = await Promise.all([
    classroomIds.length
      ? prisma.assignment.findMany({
          where: {
            teacherId,
            deletedAt: null,
            classroomId: { in: classroomIds },
            ...assignmentReportingWhere(section, now),
            OR: [
              { examSessionId: { not: null } },
              {
                category: {
                  in: [
                    AssignmentCategory.COURSE_ASSIGNMENT,
                    AssignmentCategory.COURSE_EXPERIMENT,
                  ],
                },
              },
              { courseObjectives: { some: {} } },
            ],
          },
          orderBy: [{ publishedAt: "asc" }, { createdAt: "asc" }],
          select: {
            id: true,
            title: true,
            classroomId: true,
            category: true,
            examSessionId: true,
            totalPoints: true,
            submissionTask: true,
            publishedAt: true,
            dueAt: true,
            createdAt: true,
            courseObjectives: {
              select: { objectiveCode: true, weight: true },
            },
            questions: {
              select: {
                id: true,
                questionId: true,
                points: true,
                conceptSnapshots: {
                  select: { conceptId: true },
                },
              },
            },
            submissions: {
              where: {
                studentId: { in: allStudentIds },
                status: { in: EFFECTIVE_SUBMISSION_STATUSES },
              },
              select: {
                id: true,
                assignmentId: true,
                studentId: true,
                attemptNumber: true,
                status: true,
                score: true,
                maxScore: true,
                submittedAt: true,
                answers: {
                  where: {
                    gradingStatus: {
                      in: [GradingStatus.AUTO_GRADED, GradingStatus.GRADED],
                    },
                  },
                  select: {
                    id: true,
                    assignmentQuestionId: true,
                    score: true,
                    maxScore: true,
                  },
                },
              },
            },
          },
        })
      : Promise.resolve([]),
    prisma.questionCourseObjective.findMany({
      where: { courseId },
      select: { questionId: true, objectiveCode: true },
    }),
    prisma.conceptObjectiveLink.findMany({
      where: { courseId },
      select: { conceptId: true, objectiveCode: true, source: true },
    }),
    scheme && classroomIds.length
      ? prisma.courseGradebook.findMany({
          where: {
            courseId,
            schemeId: scheme.id,
            classroomId: { in: classroomIds },
          },
          // 同一学生跨班有多份有效成绩时，每个目标仅保留最近更新台账中的有效值。
          orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
          select: {
            id: true,
            classroomId: true,
            gradeItems: {
              where: { enabled: true },
              select: {
                id: true,
                componentId: true,
                maxScore: true,
                itemWeight: true,
              },
            },
            gradeEntries: {
              where: { studentId: { in: allStudentIds } },
              select: {
                studentId: true,
                gradeItemId: true,
                revisions: {
                  orderBy: { revisionNumber: "desc" },
                  take: 1,
                  select: { status: true, score: true },
                },
              },
            },
            finalOverrides: {
              where: { studentId: { in: allStudentIds } },
              select: {
                studentId: true,
                revisions: {
                  orderBy: { revisionNumber: "desc" },
                  take: 1,
                  select: { status: true, score: true },
                },
              },
            },
          },
        })
      : Promise.resolve([]),
    classroomIds.length
      ? prisma.courseSurvey.findMany({
          where: {
            courseId,
            teacherId,
            classroomId: { in: classroomIds },
            status: {
              in: [CourseSurveyStatus.PUBLISHED, CourseSurveyStatus.CLOSED],
            },
          },
          orderBy: [{ createdAt: "desc" }],
          select: {
            id: true,
            classroomId: true,
            questions: {
              where: { outcomeCode: { not: null } },
              select: { id: true, outcomeCode: true },
            },
            responses: {
              select: {
                id: true,
                answers: {
                  where: { scaleValue: { not: null } },
                  select: { questionId: true, scaleValue: true },
                },
              },
            },
          },
        })
      : Promise.resolve([]),
    allStudentIds.length
      ? prisma.attendanceRecord.findMany({
          where: {
            studentId: { in: allStudentIds },
            session: {
              courseId,
              teacherId,
              classroomId: { in: classroomIds },
              status: AttendanceSessionStatus.CLOSED,
            },
          },
          select: { studentId: true, currentStatus: true },
        })
      : Promise.resolve([]),
    allStudentIds.length
      ? prisma.wrongQuestion.findMany({
          where: {
            studentId: { in: allStudentIds },
            isResolved: false,
            assignmentQuestion: {
              assignment: {
                teacherId,
                deletedAt: null,
                ...assignmentReportingWhere(section, now),
                classroom: { courseId },
                classroomId: { in: classroomIds },
              },
            },
          },
          select: {
            studentId: true,
            questionId: true,
            assignmentQuestion: {
              select: {
                assignmentId: true,
                conceptSnapshots: { select: { conceptId: true } },
              },
            },
          },
        })
      : Promise.resolve([]),
    allStudentIds.length
      ? prisma.studentCourseConceptMasteryState.findMany({
          where: { courseId, studentId: { in: allStudentIds } },
          select: {
            studentId: true,
            revisions: {
              orderBy: { revisionNumber: "desc" },
              take: 1,
              select: {
                entries: {
                  select: {
                    conceptId: true,
                    masteryScore: true,
                    evidenceCount: true,
                  },
                },
              },
            },
          },
        })
      : Promise.resolve([]),
  ]);

  // 1. 构建 Question -> OBJ 与 Concept -> OBJ 索引
  const objectivesByQuestionId = new Map<string, string[]>();
  for (const row of questionObjectiveRows) {
    const list = objectivesByQuestionId.get(row.questionId) ?? [];
    if (!list.includes(row.objectiveCode)) list.push(row.objectiveCode);
    objectivesByQuestionId.set(row.questionId, list);
  }

  const objectivesByConceptId = new Map<string, string[]>();
  const conceptsByObjectiveCode = new Map<string, Set<string>>();
  for (const link of conceptObjectiveLinks) {
    const list = objectivesByConceptId.get(link.conceptId) ?? [];
    if (!list.includes(link.objectiveCode)) list.push(link.objectiveCode);
    objectivesByConceptId.set(link.conceptId, list);

    const set = conceptsByObjectiveCode.get(link.objectiveCode) ?? new Set();
    set.add(link.conceptId);
    conceptsByObjectiveCode.set(link.objectiveCode, set);
  }

  const conceptMetaById = new Map<string, { code: string; name: string }>();
  for (const node of course.currentPublishedKnowledgeGraphVersion?.nodes ?? []) {
    if (!conceptMetaById.has(node.conceptId)) {
      conceptMetaById.set(node.conceptId, { code: node.code, name: node.name });
    }
  }

  // 2. 构建过程性证据单元 (ProcessEvidenceUnit) + 统计学生缺交/迟交行为
  const processUnits: ProcessEvidenceUnit[] = [];
  const missingByStudent = new Map<string, number>();
  const lateByStudent = new Map<string, number>();
  const assignmentObjMap = new Map<string, Array<{ code: string; weight: number }>>();

  for (const assignment of formalAssignments) {
    const assignObjs = assignment.courseObjectives.map((item) => ({
      code: item.objectiveCode,
      weight: item.weight.toNumber() > 0 ? item.weight.toNumber() : 1,
    }));
    assignmentObjMap.set(assignment.id, assignObjs);

    const latestByStudent =
      latestEffectiveSubmissions(assignment.submissions).get(assignment.id) ??
      new Map<string, (typeof assignment.submissions)[number]>();
    const classStudents = studentIdsByClassroom.get(assignment.classroomId) ?? [];
    const isPastDue = assignment.dueAt !== null && assignment.dueAt.getTime() < now.getTime();
    const isFormalTask =
      assignment.examSessionId !== null ||
      assignment.category !== AssignmentCategory.PRACTICE;

    if (isFormalTask && isPastDue) {
      for (const sid of classStudents) {
        const sub = latestByStudent.get(sid);
        if (!sub) {
          missingByStudent.set(sid, (missingByStudent.get(sid) ?? 0) + 1);
        } else if (
          sub.submittedAt &&
          assignment.dueAt &&
          sub.submittedAt.getTime() > assignment.dueAt.getTime()
        ) {
          lateByStudent.set(sid, (lateByStudent.get(sid) ?? 0) + 1);
        }
      }
    }

    const questionById = new Map(assignment.questions.map((q) => [q.id, q]));
    const dateIso = (
      assignment.dueAt ??
      assignment.publishedAt ??
      assignment.createdAt
    ).toISOString();

    for (const [studentId, sub] of latestByStudent) {
      // 与作业统计一致，待批改提交中的局部自动评分不计入过程达成。
      if (!isFinalSubmission(sub.status)) continue;
      const isDirectTask =
        assignment.questions.length === 0 || assignment.submissionTask !== null;
      if (isDirectTask) {
        if (
          assignObjs.length > 0 &&
          sub.score !== null
        ) {
          const maxScore =
            sub.maxScore?.toNumber() ?? assignment.totalPoints.toNumber();
          if (maxScore > 0) {
            processUnits.push({
              evidenceKey: `sub:${sub.id}`,
              studentId,
              classroomId: assignment.classroomId,
              assignmentId: assignment.id,
              assignmentTitle: assignment.title,
              assignmentDate: dateIso,
              earnedScore: sub.score.toNumber(),
              maxScore,
              objectives: assignObjs,
            });
          }
        }
        continue;
      }

      for (const ans of sub.answers) {
        if (ans.score === null) continue;
        const aq = questionById.get(ans.assignmentQuestionId);
        if (!aq) continue;

        // 优先级：题目直绑 OBJ -> 题目知识点映射 OBJ -> 作业级多选 OBJ
        const directCodes = objectivesByQuestionId.get(aq.questionId) ?? [];
        const conceptCodes = aq.conceptSnapshots.flatMap(
          (snap) => objectivesByConceptId.get(snap.conceptId) ?? [],
        );
        const resolvedCodes = [...new Set([...directCodes, ...conceptCodes])];
        const resolvedObjectives = resolvedCodes.length
          ? resolvedCodes.map((code) => ({ code, weight: 1 }))
          : assignObjs;

        if (!resolvedObjectives.length) continue;

        const maxScore = ans.maxScore.toNumber();
        if (maxScore <= 0) continue;

        processUnits.push({
          evidenceKey: `ans:${ans.id}`,
          studentId,
          classroomId: assignment.classroomId,
          assignmentId: assignment.id,
          assignmentTitle: assignment.title,
          assignmentDate: dateIso,
          earnedScore: ans.score.toNumber(),
          maxScore,
          objectives: resolvedObjectives,
        });
      }
    }
  }

  const processAgg = aggregateProcessEvidence(processUnits);

  // 3. 实时计算各班形成性评价数据正式考核达成度 (formal) 与考核分项均分
  const formalStudentIndex = new Map<string, Map<string, number>>();
  const gradebookIdByClassroom = new Map<string, string>();
  const componentScoresSum = new Map<string, { sum: number; count: number }>();

  if (scheme) {
    const liveComponents: LiveComponentDefinition[] = scheme.components.map(
      (comp) => ({
        id: comp.id,
        code: comp.code,
        name: comp.name,
        weight: comp.weight.toNumber(),
        enabled: comp.enabled,
      }),
    );
    const liveOutcomes: LiveOutcomeDefinition[] = scheme.outcomes.map((o) => ({
      id: o.id,
      code: o.code,
      title: o.title,
      attainmentThreshold: o.attainmentThreshold.toNumber(),
    }));
    const liveMappings: LiveOutcomeMappingDefinition[] =
      scheme.publishedAssessmentOutcomeMappings.map((m) => ({
        componentId: m.componentId,
        outcomeId: m.outcomeId,
        allocationRate: m.allocationRate.toNumber(),
      }));
    const outcomeCodeById = new Map(scheme.outcomes.map((o) => [o.id, o.code]));

    for (const gb of gradebooks) {
      gradebookIdByClassroom.set(gb.classroomId, gb.id);
      const itemById = new Map(gb.gradeItems.map((item) => [item.id, item]));
      const entriesByStudent = new Map<
        string,
        Record<string, LiveItemEntryInput[]>
      >();
      for (const entry of gb.gradeEntries) {
        const item = itemById.get(entry.gradeItemId);
        const latest = entry.revisions[0];
        if (!item || !latest) continue;
        const byComp = entriesByStudent.get(entry.studentId) ?? {};
        const list = byComp[item.componentId] ?? [];
        list.push({
          gradeItemId: item.id,
          maxScore: item.maxScore.toNumber(),
          itemWeight: item.itemWeight.toNumber(),
          status: latest.status,
          score: latest.score?.toNumber() ?? null,
        });
        byComp[item.componentId] = list;
        entriesByStudent.set(entry.studentId, byComp);
      }

      const overrideByStudent = new Map<
        string,
        { status: string; score: number | null }
      >();
      for (const ov of gb.finalOverrides) {
        const latest = ov.revisions[0];
        if (!latest) continue;
        overrideByStudent.set(ov.studentId, {
          status: latest.status,
          score: latest.score?.toNumber() ?? null,
        });
      }

      const clsStudents = studentIdsByClassroom.get(gb.classroomId) ?? [];
      const studentInputs = clsStudents.map((studentId) => {
        const preview = computeLiveStudentGrade({
          components: liveComponents,
          entriesByComponentId: entriesByStudent.get(studentId) ?? {},
          finalOverride: overrideByStudent.get(studentId) ?? null,
        });
        for (const [compId, snap] of Object.entries(preview.components)) {
          if (snap.status === "COMPLETE" && snap.score !== null) {
            const acc = componentScoresSum.get(compId) ?? { sum: 0, count: 0 };
            acc.sum += snap.score;
            acc.count += 1;
            componentScoresSum.set(compId, acc);
          }
        }
        return { studentId, components: preview.components };
      });

      const liveOutcomeTable = computeLiveGradebookOutcomes({
        sourcePublishedSyllabusStructureId:
          scheme.sourcePublishedSyllabusStructureId,
        components: liveComponents,
        outcomes: liveOutcomes,
        mappings: liveMappings,
        students: studentInputs,
      });

      for (const [studentId, outcomeMapById] of Object.entries(
        liveOutcomeTable.studentOutcomes,
      )) {
        const byCode = formalStudentIndex.get(studentId) ?? new Map<string, number>();
        for (const [outcomeId, cell] of Object.entries(outcomeMapById)) {
          const code = outcomeCodeById.get(outcomeId);
          if (code && cell.status === "INCLUDED" && cell.attainmentIndex !== null) {
            byCode.set(code, cell.attainmentIndex);
          }
        }
        formalStudentIndex.set(studentId, byCode);
      }
    }
  }

  // 4. 聚合问卷自评间接达成度 (CourseSurveyQuestion.outcomeCode)，严格遵守 5 份小样本匿名保护
  const surveyByClassroom = new Map<
    string,
    {
      responseCount: number;
      suppressed: boolean;
      byCode: Map<string, { sum: number; count: number }>;
    }
  >();
  let totalSurveyResponses = 0;
  const totalSurveyByCode = new Map<string, { sum: number; count: number }>();

  // 每个班取最新一份有问卷题目的问卷
  const latestSurveyByClassroom = new Map<string, (typeof surveys)[number]>();
  for (const survey of surveys) {
    if (!latestSurveyByClassroom.has(survey.classroomId)) {
      latestSurveyByClassroom.set(survey.classroomId, survey);
    }
  }

  for (const [clsId, survey] of latestSurveyByClassroom) {
    const qCodeById = new Map<string, string>();
    for (const q of survey.questions) {
      if (q.outcomeCode) qCodeById.set(q.id, q.outcomeCode);
    }
    const responseCount = survey.responses.length;
    totalSurveyResponses += responseCount;
    const suppressed =
      responseCount > 0 && responseCount < COURSE_SURVEY_MIN_SAMPLE_SIZE;
    const byCode = new Map<string, { sum: number; count: number }>();

    if (!suppressed && responseCount >= COURSE_SURVEY_MIN_SAMPLE_SIZE) {
      for (const resp of survey.responses) {
        for (const ans of resp.answers) {
          const code = qCodeById.get(ans.questionId);
          if (
            !code ||
            ans.scaleValue === null ||
            ans.scaleValue < 1 ||
            ans.scaleValue > 5
          ) {
            continue;
          }
          const clsAcc = byCode.get(code) ?? { sum: 0, count: 0 };
          clsAcc.sum += ans.scaleValue;
          clsAcc.count += 1;
          byCode.set(code, clsAcc);

          const allAcc = totalSurveyByCode.get(code) ?? { sum: 0, count: 0 };
          allAcc.sum += ans.scaleValue;
          allAcc.count += 1;
          totalSurveyByCode.set(code, allAcc);
        }
      }
    }
    surveyByClassroom.set(clsId, { responseCount, suppressed, byCode });
  }

  const courseHasSurvey = latestSurveyByClassroom.size > 0;
  const courseSurveySuppressed =
    totalSurveyResponses > 0 &&
    totalSurveyResponses < COURSE_SURVEY_MIN_SAMPLE_SIZE;
  const surveyLabel = !courseHasSurvey
    ? "暂未发布课程问卷"
    : courseSurveySuppressed
      ? `已收 ${totalSurveyResponses} 份（不足 ${COURSE_SURVEY_MIN_SAMPLE_SIZE} 份保护隐藏）`
      : `已回收 ${totalSurveyResponses} / ${allStudentIds.length} 份`;

  // 5. 构建学生行为指标（考勤 + 缺交/迟交 + 错题）
  const attendanceByStudent = new Map<
    string,
    { total: number; present: number; absent: number; lateLeave: number }
  >();
  for (const rec of attendanceRecords) {
    const acc = attendanceByStudent.get(rec.studentId) ?? {
      total: 0,
      present: 0,
      absent: 0,
      lateLeave: 0,
    };
    acc.total += 1;
    if (rec.currentStatus === AttendanceStatus.ABSENT) {
      acc.absent += 1;
    } else if (
      rec.currentStatus === AttendanceStatus.LATE ||
      rec.currentStatus === AttendanceStatus.EARLY_LEAVE
    ) {
      acc.lateLeave += 1;
      acc.present += 1;
    } else if (
      rec.currentStatus === AttendanceStatus.PRESENT ||
      rec.currentStatus === AttendanceStatus.LEAVE
    ) {
      acc.present += 1;
    }
    attendanceByStudent.set(rec.studentId, acc);
  }

  const wrongTotalByStudent = new Map<string, number>();
  const wrongByStudentObj = new Map<string, Record<string, number>>();
  const wrongStudentsByConcept = new Map<string, Set<string>>();

  for (const wq of wrongQuestions) {
    wrongTotalByStudent.set(
      wq.studentId,
      (wrongTotalByStudent.get(wq.studentId) ?? 0) + 1,
    );
    const codes = new Set<string>();
    if (wq.questionId) {
      for (const c of objectivesByQuestionId.get(wq.questionId) ?? []) {
        codes.add(c);
      }
    }
    if (wq.assignmentQuestion) {
      for (const snap of wq.assignmentQuestion.conceptSnapshots) {
        const s = wrongStudentsByConcept.get(snap.conceptId) ?? new Set();
        s.add(wq.studentId);
        wrongStudentsByConcept.set(snap.conceptId, s);
        for (const c of objectivesByConceptId.get(snap.conceptId) ?? []) {
          codes.add(c);
        }
      }
      if (codes.size === 0) {
        for (const ao of assignmentObjMap.get(wq.assignmentQuestion.assignmentId) ?? []) {
          codes.add(ao.code);
        }
      }
    }
    const perObj = wrongByStudentObj.get(wq.studentId) ?? {};
    for (const code of codes) {
      perObj[code] = (perObj[code] ?? 0) + 1;
    }
    wrongByStudentObj.set(wq.studentId, perObj);
  }

  const behaviorByStudent = new Map<string, StudentBehaviorMetrics>();
  for (const [studentId, meta] of studentMetaById) {
    const att = attendanceByStudent.get(studentId);
    const attendanceRate =
      att && att.total > 0 ? Math.round((att.present / att.total) * 100) : null;
    behaviorByStudent.set(studentId, {
      studentId,
      name: meta.name,
      studentNo: meta.studentNo,
      classroomId: meta.classroomId,
      classroomName: meta.classroomName,
      closedAttendanceCount: att?.total ?? 0,
      absentCount: att?.absent ?? 0,
      lateLeaveCount: att?.lateLeave ?? 0,
      attendanceRate,
      missingSubmissionCount: missingByStudent.get(studentId) ?? 0,
      lateSubmissionCount: lateByStudent.get(studentId) ?? 0,
      totalUnmasteredWrongCount: wrongTotalByStudent.get(studentId) ?? 0,
      wrongCountByObjective: wrongByStudentObj.get(studentId) ?? {},
    });
  }

  // 6. 聚合知识点掌握度 (Concept -> avg mastery & low student count)
  const conceptMasteryStats = new Map<
    string,
    { sum: number; count: number; lowCount: number }
  >();
  for (const state of conceptMasteryStates) {
    const entries = state.revisions[0]?.entries ?? [];
    for (const entry of entries) {
      if (entry.evidenceCount <= 0) continue;
      const score = entry.masteryScore.toNumber();
      const acc = conceptMasteryStats.get(entry.conceptId) ?? {
        sum: 0,
        count: 0,
        lowCount: 0,
      };
      acc.sum += score;
      acc.count += 1;
      if (score < 60) acc.lowCount += 1;
      conceptMasteryStats.set(entry.conceptId, acc);
    }
  }

  // 7. 预先计算每位学生在 3 种口径下的得分及未达标目标数（用于标注「偏科薄弱」vs「多目标待巩固」）
  const getStudentModeValue = (
    studentId: string,
    objCode: string,
    mode: ObjectiveMetricMode,
  ): number | null => {
    return objectiveEvidence(
      formalStudentIndex.get(studentId)?.get(objCode),
      processAgg.studentIndex.get(studentId)?.get(objCode),
    )[mode];
  };

  const unmetCountByModeStudent: Record<
    ObjectiveMetricMode,
    Map<string, number>
  > = {
    blended: new Map(),
    process: new Map(),
    formal: new Map(),
  };

  for (const mode of ["blended", "process", "formal"] as const) {
    for (const studentId of allStudentIds) {
      let unmet = 0;
      let assessed = false;
      for (const obj of objectives) {
        const val = getStudentModeValue(studentId, obj.code, mode);
        if (val !== null) {
          assessed = true;
          if (val < obj.thresholdIndex) unmet += 1;
        }
      }
      if (assessed) assessedCounts[mode] += 1;
      unmetCountByModeStudent[mode].set(studentId, unmet);
    }
  }

  // 8. 组装每个 OBJ 的完整诊断详情
  const unmetStudentSetsByObj = new Map<string, Set<string>>();

  const objectiveDetails: ObjectiveDiagnosticDetail[] = objectives.map((obj) => {
    const byMode: ObjectiveDiagnosticDetail["byMode"] = {
      blended: { all: null, byClassroom: {} },
      process: { all: null, byClassroom: {} },
      formal: { all: null, byClassroom: {} },
    };
    const spreadByMode: ObjectiveDiagnosticDetail["spreadByMode"] = {
      blended: null,
      process: null,
      formal: null,
    };
    const distributionByMode = {} as Record<
      ObjectiveMetricMode,
      ObjectiveDistribution
    >;
    const distributionByClassroom: Record<
      string,
      Record<ObjectiveMetricMode, ObjectiveDistribution>
    > = {};
    const unmetStudentsByMode = {} as Record<
      ObjectiveMetricMode,
      ObjectiveUnmetStudentItem[]
    >;
    const causeSummaryByMode = {} as Record<
      ObjectiveMetricMode,
      { cognitive: number; effort: number }
    >;

    for (const cls of classrooms) {
      distributionByClassroom[cls.id] = {} as Record<
        ObjectiveMetricMode,
        ObjectiveDistribution
      >;
    }

    for (const mode of ["blended", "process", "formal"] as const) {
      const classMeans: (number | null)[] = [];
      const unmetList: ObjectiveUnmetStudentItem[] = [];
      let cognitiveCount = 0;
      let effortCount = 0;

      for (const cls of classrooms) {
        const clsStudents = studentIdsByClassroom.get(cls.id) ?? [];
        const clsVals = clsStudents.map((sid) =>
          getStudentModeValue(sid, obj.code, mode),
        );
        const validClsVals = clsVals.filter((v): v is number => v !== null);
        const clsMean = averageNumbers(validClsVals);
        byMode[mode].byClassroom[cls.id] = clsMean;
        classMeans.push(clsMean);
        distributionByClassroom[cls.id][mode] = computeDistributionBuckets(
          clsVals,
          obj.thresholdIndex,
        );
      }

      const uniqueAllValues = [...allStudentIds].map((sid) =>
        getStudentModeValue(sid, obj.code, mode),
      );
      const validAll = uniqueAllValues.filter((v): v is number => v !== null);
      byMode[mode].all = averageNumbers(validAll);
      spreadByMode[mode] = computeSpread(classMeans);
      distributionByMode[mode] = computeDistributionBuckets(
        uniqueAllValues,
        obj.thresholdIndex,
      );

      for (const studentId of allStudentIds) {
        const val = getStudentModeValue(studentId, obj.code, mode);
        if (val === null || val >= obj.thresholdIndex) continue;
        const behavior = behaviorByStudent.get(studentId);
        if (!behavior) continue;
        const cause = classifyStudentCause(behavior);
        if (cause === "cognitive") cognitiveCount += 1;
        else effortCount += 1;

        const unmetTotal = unmetCountByModeStudent[mode].get(studentId) ?? 1;
        const { attendanceSummary, submissionSummary, wrongSummary } =
          formatBehaviorSummary(behavior, obj.code);

        unmetList.push({
          studentId,
          name: behavior.name,
          studentNo: behavior.studentNo,
          classroomId: behavior.classroomId,
          classroomName: behavior.classroomName,
          attainmentIndex: val,
          cause,
          unmetObjectiveCount: unmetTotal,
          scopeLabel:
            unmetTotal <= 1
              ? `偏科薄弱（仅 ${obj.code}）`
              : `多目标待巩固（${unmetTotal} 项）`,
          attendanceSummary,
          submissionSummary,
          wrongSummary,
        });
      }

      unmetList.sort((a, b) => a.attainmentIndex - b.attainmentIndex);
      unmetStudentsByMode[mode] = unmetList;
      causeSummaryByMode[mode] = {
        cognitive: cognitiveCount,
        effort: effortCount,
      };
      if (mode === "blended") {
        unmetStudentSetsByObj.set(
          obj.code,
          new Set(unmetList.map((item) => item.studentId)),
        );
      }
    }

    // 问卷间接达成汇总
    const surveyByCls: Record<string, number | null> = {};
    const surveySuppressedByCls: Record<string, boolean> = {};
    for (const cls of classrooms) {
      const clsSurvey = surveyByClassroom.get(cls.id);
      surveySuppressedByCls[cls.id] = clsSurvey?.suppressed ?? false;
      const acc = clsSurvey?.byCode.get(obj.code);
      surveyByCls[cls.id] =
        acc && acc.count > 0 ? roundHalfUp(acc.sum / acc.count / 5, 4) : null;
    }
    const allSurveyAcc = totalSurveyByCode.get(obj.code);
    const surveyAll =
      !courseSurveySuppressed && allSurveyAcc && allSurveyAcc.count > 0
        ? roundHalfUp(allSurveyAcc.sum / allSurveyAcc.count / 5, 4)
        : null;

    // 支撑考核组成拆解
    const assessments: ObjectiveAssessmentBreakdown[] = [];
    const outcomeId = outcomeIdByCode.get(obj.code);
    let courseWeight = 0;
    if (scheme && outcomeId) {
      const compById = new Map(scheme.components.map((c) => [c.id, c]));
      for (const mapping of scheme.publishedAssessmentOutcomeMappings) {
        if (mapping.outcomeId !== outcomeId) continue;
        const rate = mapping.allocationRate.toNumber();
        if (rate <= 0) continue;
        const comp = compById.get(mapping.componentId);
        if (!comp) continue;
        courseWeight += comp.weight.toNumber() * rate / 100;
        const stat = componentScoresSum.get(comp.id);
        const avgScore =
          stat && stat.count > 0 ? roundHalfUp(stat.sum / stat.count, 1) : null;
        assessments.push({
          id: comp.id,
          name: comp.name,
          weightLabel: `考核权重 ${comp.weight.toNumber()}% · 目标分配 ${rate}%`,
          allocationRate: rate,
          averageScore: avgScore,
          belowThreshold:
            avgScore !== null && avgScore < obj.thresholdIndex * 100,
          gradebookHref: `/teacher/courses/${courseId}/gradebook`,
        });
      }
    }

    // 关联薄弱知识点（按平均掌握度升序）
    const linkedConceptIds = [
      ...(conceptsByObjectiveCode.get(obj.code) ?? new Set<string>()),
    ];
    const weakConcepts: ObjectiveWeakConcept[] = linkedConceptIds
      .flatMap((conceptId) => {
        const meta = conceptMetaById.get(conceptId);
        if (!meta) return [];
        const stat = conceptMasteryStats.get(conceptId);
        const avgMastery =
          stat && stat.count > 0 ? Math.round(stat.sum / stat.count) : null;
        const wrongCount = wrongStudentsByConcept.get(conceptId)?.size ?? 0;
        return [
          {
            conceptId,
            code: meta.code,
            name: meta.name,
            averageMastery: avgMastery,
            lowStudentCount: stat?.lowCount ?? 0,
            wrongStudentCount: wrongCount,
          },
        ];
      })
      .sort(
        (a, b) =>
          (a.averageMastery ?? 999) - (b.averageMastery ?? 999) ||
          b.wrongStudentCount - a.wrongStudentCount,
      );

    const trendByClassroom: Record<string, ObjectiveDiagnosticDetail["trend"]> = {};
    for (const cls of classrooms) {
      trendByClassroom[cls.id] =
        processAgg.trendByClassroomObjective.get(cls.id)?.get(obj.code) ?? [];
    }

    // 生成自然语言洞察提示（优先提示 OBE 主客观虚高，其次提示班际差距或成因占比）
    const directAll = byMode.blended.all;
    const gap = evaluateSurveyGap(
      directAll,
      surveyAll,
      obj.thresholdIndex,
      courseSurveySuppressed,
    );
    const cog = causeSummaryByMode.blended.cognitive;
    const eff = causeSummaryByMode.blended.effort;
    let correlationTip = "数据持续积累中，可结合过程作业与形成性评价考核动态观察。";
    if (gap.kind === "overconfident" && directAll !== null && surveyAll !== null) {
      correlationTip = `OBE 虚高提示：客观达成 ${directAll.toFixed(2)}，但学生问卷自评达 ${surveyAll.toFixed(2)}（${gap.label}），建议通过专项诊断题校准认知偏差。`;
    } else if (
      spreadByMode.blended !== null &&
      spreadByMode.blended >= 0.12
    ) {
      correlationTip = `班际差异显著：各教学班在本目标上的极差达 ${spreadByMode.blended.toFixed(2)}，建议重点对比落后班级的薄弱知识点与作业完成度。`;
    } else if (cog + eff > 0) {
      correlationTip = `未达标成因拆解：当前 ${cog + eff} 名未达标学生中，${cog} 人属「理解困难型」（满勤按时交但失分），${eff} 人属「投入不足型」（存在缺勤或作业缺交）。`;
    } else if (directAll !== null && directAll >= obj.thresholdIndex) {
      correlationTip = `当前客观达成 ${directAll.toFixed(2)}（高于大纲阈值 ${obj.thresholdIndex.toFixed(2)}），整体表现稳健。`;
    }

    return {
      code: obj.code,
      title: obj.title,
      description: obj.description,
      thresholdIndex: obj.thresholdIndex,
      courseWeight,
      sourceCounts: objectiveSources(allStudentIds, obj.code, formalStudentIndex, processAgg.studentIndex),
      byMode,
      spreadByMode,
      survey: {
        all: surveyAll,
        byClassroom: surveyByCls,
        responseCount: totalSurveyResponses,
        suppressed: courseSurveySuppressed,
        suppressedByClassroom: surveySuppressedByCls,
      },
      trend: processAgg.trendByObjective.get(obj.code) ?? [],
      trendByClassroom,
      distributionByMode,
      distributionByClassroom,
      assessments,
      weakConcepts,
      unmetStudentsByMode,
      causeSummaryByMode,
      correlationTip,
    };
  });

  // 补充跨 OBJ 共现短板提示（当未达标重合度 >= 60% 且样本 >= 3 时附加提示）
  for (const detail of objectiveDetails) {
    const currentSet = unmetStudentSetsByObj.get(detail.code);
    if (!currentSet || currentSet.size < 3) continue;
    for (const other of objectiveDetails) {
      if (other.code === detail.code) continue;
      const otherSet = unmetStudentSetsByObj.get(other.code);
      if (!otherSet || otherSet.size < 3) continue;
      let overlap = 0;
      for (const sid of currentSet) {
        if (otherSet.has(sid)) overlap += 1;
      }
      const ratio = overlap / currentSet.size;
      if (ratio >= 0.6) {
        detail.correlationTip = `${detail.correlationTip} 跨目标关联：${detail.code} 未达标学生中有 ${Math.round(ratio * 100)}% 同步在 ${other.code} 待巩固。`;
        break;
      }
    }
  }

  // 默认聚焦达成度距阈值最薄弱的 OBJ
  const defaultFocus =
    [...objectiveDetails].sort((a, b) => {
      const aDelta =
        a.byMode.blended.all !== null
          ? a.byMode.blended.all - a.thresholdIndex
          : Number.POSITIVE_INFINITY;
      const bDelta =
        b.byMode.blended.all !== null
          ? b.byMode.blended.all - b.thresholdIndex
          : Number.POSITIVE_INFINITY;
      return aDelta - bDelta;
    })[0]?.code ?? null;

  return {
    studentCount: allStudentIds.length,
    assessedCounts,
    hasObjectives: true,
    surveySummary: {
      hasSurvey: courseHasSurvey,
      responseCount: totalSurveyResponses,
      eligibleCount: allStudentIds.length,
      suppressed: courseSurveySuppressed,
      label: surveyLabel,
    },
    classrooms: classrooms.map((cls) => ({
      id: cls.id,
      name: cls.name,
      studentCount: cls.memberships.length,
      gradebookId: gradebookIdByClassroom.get(cls.id) ?? null,
    })),
    objectives: objectiveDetails,
    defaultFocusCode: defaultFocus,
  };
}

export async function getTeacherMultiCourseObjectiveOverview(
  teacherId: string,
  options: { now?: Date; section?: AssignmentReportingSection } = {},
): Promise<MultiCourseObjectiveSummaryRow[]> {
  const courses = await prisma.course.findMany({
    where: { teacherId, status: { not: "ARCHIVED" } },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    select: {
      id: true,
      name: true,
      courseNo: true,
      term: true,
    },
  });

  const rows = await Promise.all(
    courses.map(async (course): Promise<MultiCourseObjectiveSummaryRow> => {
      const diag = await getTeacherCourseObjectiveAnalytics(
        teacherId,
        course.id,
        undefined,
        options,
      );
      const studentCount = diag.studentCount;
      const evals = diag.objectives.map((obj) => {
        const val = obj.byMode.blended.all;
        return {
          obj,
          val,
          delta: val !== null ? roundHalfUp(val - obj.thresholdIndex, 4) : null,
          attained: val !== null && val >= obj.thresholdIndex,
        };
      });
      const attainedCount = evals.filter((e) => e.attained).length;
      const weakest =
        [...evals].sort((a, b) => {
          const ad = a.delta ?? Number.POSITIVE_INFINITY;
          const bd = b.delta ?? Number.POSITIVE_INFINITY;
          return ad - bd;
        })[0] ?? null;
      const spreads = diag.objectives
        .map((o) => o.spreadByMode.blended)
        .filter((s): s is number => s !== null);
      const maxSpread = spreads.length ? Math.max(...spreads) : null;

      return {
        courseId: course.id,
        courseName: course.name,
        courseNo: course.courseNo,
        term: course.term,
        classroomCount: diag.classrooms.length,
        studentCount,
        objectiveCount: diag.objectives.length,
        attainedObjectiveCount: attainedCount,
        thresholdIndex: weakest?.obj.thresholdIndex ?? null,
        weakestObjective: weakest
          ? {
              code: weakest.obj.code,
              title: weakest.obj.title,
              directIndex: weakest.val,
              surveyIndex: weakest.obj.survey.all,
              surveySuppressed: weakest.obj.survey.suppressed,
              delta: weakest.delta,
            }
          : null,
        maxClassroomSpread: maxSpread,
        causeSummary: weakest
          ? weakest.obj.causeSummaryByMode.blended
          : { cognitive: 0, effort: 0 },
      };
    }),
  );

  // 优先将存在未达标短板 OBJ 的课程排在前面
  return rows.sort((a, b) => {
    const ad = a.weakestObjective?.delta ?? Number.POSITIVE_INFINITY;
    const bd = b.weakestObjective?.delta ?? Number.POSITIVE_INFINITY;
    return ad - bd;
  });
}
