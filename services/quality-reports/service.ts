import {evaluationClassroom} from "@/services/gradebook/classroom-scope";
import { scrubSensitiveText } from "@/services/ai/privacy";
import {
  matchHistoryValues,
  comparisonText,
  previousValues,
  teachingNotes,
} from "./history";
import type { HistorySelection } from "./schemas";
import { manualSurveySnapshot } from "./manual-survey";
import { withClassroomVersions } from "./classroom-versions";
import { reviewStats } from "./review-stats";
import type { z } from "zod";
import { reportStudents, reportTotal } from "./grade-summary";
import "server-only";

import { createHash, randomUUID } from "node:crypto";
import path from "node:path";

import {
  AuditAction,
  AuditTargetType,
  BackgroundJobStatus,
  GradeValueStatus,
  MembershipStatus,
  OutcomeStudentStatus,
  Prisma,
  QualityReportReviewStatus,
  QualityReportSourceType,
  QualityReportStatus,
} from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { writeGovernanceAuditLog } from "@/services/audit/repository";
import type { AuditRequestContext } from "@/services/audit/types";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { getTeacherCourseClassroom } from "@/services/courses/classroom-context";
import {
  claimBackgroundJobById,
  completeBackgroundJob,
  createBackgroundJob,
  failBackgroundJob,
  heartbeatBackgroundJob,
} from "@/services/background-jobs/repository";
import { backgroundJobFingerprint } from "@/services/background-jobs/fingerprint";
import {
  buildDeterministicNarrative,
  calculateQualityReportStatistics,
} from "@/services/quality-reports/calculation";
import {
  DEFAULT_REPORT_TEMPLATE_NAME,
  QUALITY_REPORT_JOB_TYPE,
  QUALITY_REPORT_MAX_SOURCE_BYTES,
  QUALITY_REPORT_PROMPT_VERSION,
  QUALITY_REPORT_RULE_VERSION,
  QUALITY_REPORT_TEMPLATE_CHECKSUM,
  QUALITY_REPORT_TEMPLATE_VERSION,
} from "@/services/quality-reports/constants";
import { buildQualityReportDocx } from "@/services/quality-reports/docx-writer";
import { resolveReportTemplate } from "@/services/quality-reports/template-service";
import { buildGradeComposition } from "@/services/quality-reports/presentation";
import { QualityReportOperationError } from "@/services/quality-reports/errors";
import {
  calculateUploadedOutcomeAttainment,
  matchFormalComponentsToReportComponents,
  remapOutcomeAllocations,
} from "@/services/quality-reports/outcome-calculation";
import {
  qualityReportPlatformInputSchema,
  qualityReportNarrativeSchema,
  qualityReportReviewSchema,
  qualityReportSourceSnapshotSchema,
  qualityReportSurveySnapshotSchema,
  qualityReportUploadMetadataSchema,
  type QualityReportSourceSnapshot,
} from "@/services/quality-reports/schemas";
import { parseUploadedGradeWorkbook } from "@/services/quality-reports/upload-parser";
import { buildGradeWorkbook, buildQualityReportWorkbook } from "@/services/quality-reports/xlsx-writer";
import { enhanceQualityReportNarrative } from "@/services/quality-reports/ai";
import { auditQualityReportDraft } from "@/services/quality-reports/quality-audit";
import { getStorageService } from "@/services/storage";
import {
  computeLiveGradebookOutcomes,
  roundHalfUp,
  computeLiveStudentGrade,
  type LiveItemEntryInput,
  type LiveStudentGradePreview,
} from "@/services/gradebook/live-table-calculation";
import {
  CLASSROOM_PARTICIPATION_BONUS_SOURCE_KEY,
} from "@/services/gradebook/constants";
import { studentGradeItems } from "@/services/gradebook/student-grade-items";
import {
  storedSyllabusParseOutputSchema,
  type SyllabusParseOutput,
} from "@/services/syllabus-parsing/schemas";

const json = (value: unknown) =>
  JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
const sha256 = (data: Buffer | string) =>
  createHash("sha256").update(data).digest("hex");

export interface ReportUploadFile {
  name: string;
  type: string;
  size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

function extensionFor(name: string): "xls" | "xlsx" | "csv" {
  const extension = path.extname(name).toLowerCase().slice(1);
  if (extension === "xls" || extension === "xlsx" || extension === "csv")
    return extension;
  throw new QualityReportOperationError(
    "成绩文件仅支持 XLS、XLSX 或 CSV。",
    400,
    "SOURCE_TYPE_INVALID",
  );
}

async function ownedCourse(teacherId: string, courseId: string) {
  const course = await prisma.course.findFirst({
    where: { id: courseId, teacherId },
    select: {
      id: true,
      name: true,
      questionCategoryId: true,
      courseNo: true,
      term: true,
      teacher: { select: { profile: { select: { displayName: true } } } },
      currentPublishedSyllabusStructure: {
        select: { id: true, versionNumber: true, structureJson: true },
      },
      currentPublishedAssessmentScheme: {
        select: {
          id: true,
          components: {
            where: { enabled: true },
            orderBy: { sortOrder: "asc" },
            select: {
              code: true,
              name: true,
              weight: true,
              sortOrder: true,
            },
          },
          outcomes: {
            orderBy: { sortOrder: "asc" },
            include: {
              mappings: {
                include: { component: { select: { code: true } } },
              },
            },
          },
        },
      },
    },
  });
  if (!course) throw new ResourceNotFoundError("课程不存在。");
  return course;
}

function parsedSyllabus(
  published:
    | { id: string; versionNumber: number; structureJson: Prisma.JsonValue }
    | null
    | undefined,
): SyllabusParseOutput | null {
  if (!published) return null;
  const result = storedSyllabusParseOutputSchema.safeParse(
    published.structureJson,
  );
  return result.success ? result.data : null;
}

function syllabusSnapshot(
  published:
    | { id: string; versionNumber: number; structureJson: Prisma.JsonValue }
    | null
    | undefined,
) {
  const structure = parsedSyllabus(published);
  if (!published || !structure) return null;
  const info = structure.courseInfo;
  return {
    publishedStructureId: published.id,
    versionNumber: published.versionNumber,
    courseName: info.courseName,
    courseCategory: info.courseCategory ?? null,
    courseNature: info.courseNature ?? null,
    credits: info.credits,
    teachingCollege: info.teachingCollege ?? null,
    applicableMajors: info.applicableMajors ?? null,
    objectiveCount: structure.objectives.length,
    assessmentCount: structure.assessments.length,
    teachingContent: structure.chapters.map((chapter) => chapter.title),
    assessmentDescriptions: structure.assessments.map(
      (item) => `${item.name}：${item.description ?? "评分标准待教师核实"}`,
    ),
    assessments: structure.assessments
      .filter((item) => item.weight !== null)
      .map((item) => ({
        code: item.code,
        name: item.name,
        weight: Number(item.weight) / 100,
      })),
  };
}

function resolvedMetadata(
  input: {
    courseNature: string;
    credits: number;
    majorClass: string;
    college: string;
    major: string;
    teachingMethodDetails: string;
    scoringCriteria: string;
  },
  structure: SyllabusParseOutput | null,
  classroomName: string,
) {
  const info = structure?.courseInfo;
  return {
    courseNature:
      input.courseNature ||
      info?.courseNature ||
      info?.courseCategory ||
      "未提供",
    credits: input.credits > 0 ? input.credits : (info?.credits ?? 0),
    majorClass: input.majorClass || classroomName,
    college: input.college || info?.teachingCollege || "",
    major: input.major || info?.applicableMajors || "",
    teachingMethodDetails: input.teachingMethodDetails,
    scoringCriteria: input.scoringCriteria,
  };
}

function syllabusOnlyOutcomes(structure: SyllabusParseOutput | null) {
  return (structure?.objectives ?? []).map((objective) => ({
    code: objective.code,
    title: objective.title,
    description: objective.description,
    threshold: null,
    attainmentIndex: null,
    participantCount: 0,
    componentAllocations: [],
    studentScores: [],
  }));
}

async function latestSurveySnapshot(
  courseId: string,
  classroomId: string | null,
  surveyId?: string,
) {
  if (!classroomId) return null;
  const survey = await prisma.courseSurvey.findFirst({
    where: {
      courseId,
      classroomId,
      status: "CLOSED",
      ...(surveyId ? { id: surveyId } : {}),
      summaryRevisions: { some: {} },
    },
    orderBy: [{ closedAt: "desc" }, { createdAt: "desc" }],
    select: {
      id: true,
      title: true,
      mode: true,
      summaryRevisions: {
        orderBy: { revisionNumber: "desc" },
        take: 1,
        select: {
          id: true,
          revisionNumber: true,
          responseCount: true,
          eligibleCount: true,
          isSuppressed: true,
          statisticsJson: true,
          themesJson: true,
          ruleVersion: true,
        },
      },
    },
  });
  const summary = survey?.summaryRevisions[0];
  if (!survey || !summary) return null;
  const statistics = summary.statisticsJson as Record<string, unknown>;
  const themes = summary.themesJson as Record<string, unknown>;
  return qualityReportSurveySnapshotSchema.parse({
    surveyId: survey.id,
    title: survey.title,
    mode: survey.mode,
    summaryRevisionId: summary.id,
    summaryRevisionNumber: summary.revisionNumber,
    responseCount: summary.responseCount,
    eligibleCount: summary.eligibleCount,
    responseRate: statistics.responseRate ?? 0,
    minSampleSize: statistics.minSampleSize ?? 5,
    isSuppressed: summary.isSuppressed,
    overallMean: statistics.overallMean ?? null,
    outcomes: statistics.outcomes ?? [],
    dimensions: statistics.dimensions ?? [],
    themes: themes.themes ?? [],
    themeNarrative: themes.narrative ?? "暂无可汇总的开放题主题。",
    ruleVersion: summary.ruleVersion,
  });
}

function componentResults(value: Prisma.JsonValue) {
  const parsed = Array.isArray(value) ? value : [];
  return parsed.flatMap((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const record = item as Record<string, unknown>;
    return typeof record.code === "string"
      ? [
          {
            code: record.code,
            status:
              typeof record.status === "string" ? record.status : "INCOMPLETE",
            score:
              typeof record.score === "string" ? Number(record.score) : null,
          },
        ]
      : [];
  });
}

export async function getTeacherQualityReportPlatformSource(
  teacherId: string,
  courseId: string,
  rawInput: unknown,
  includeStudentAttainment = false,
): Promise<QualityReportSourceSnapshot> {
  const input = qualityReportPlatformInputSchema.parse(rawInput);
  const gradebook = await prisma.courseGradebook.findFirst({
    where: {
      id: input.gradebookId,
      courseId,
      course: { teacherId },
      classroom: evaluationClassroom(teacherId,courseId),
    },
    include: {
      course: {
        select: {
          id: true,
          name: true,
          courseNo: true,
          term: true,
          teacher: { select: { profile: { select: { displayName: true } } } },
        },
      },
      classroom: { select: { id: true, name: true } },
      scheme: {
        include: {
          sourcePublishedSyllabusStructure: {
            select: { id: true, versionNumber: true, structureJson: true },
          },
          components: {
            where: { enabled: true },
            orderBy: { sortOrder: "asc" },
          },
          outcomes: {
            orderBy: { sortOrder: "asc" },
            include: {
              mappings: {
                include: { component: { select: { code: true } } },
              },
            },
          },
          publishedAssessmentOutcomeMappings: true,
        },
      },
      currentPublication: {
        include: {
          students: {
            orderBy: { student: { profile: { studentNo: "asc" } } },
            include: {
              student: {
                select: {
                  profile: { select: { studentNo: true, displayName: true } },
                },
              },
              gradeRevision: true,
            },
          },
        },
      },
    },
  });
  if (!gradebook) throw new ResourceNotFoundError("形成性评价数据不存在。");
  if (
    input.expectedPublicationId &&
    gradebook.currentPublication?.id !== input.expectedPublicationId
  )
    throw new QualityReportOperationError(
      "正式成绩版本已更新，请刷新后重新选择。",
      409,
      "GRADEBOOK_PUBLICATION_CHANGED",
    );

  const usePublishedSnapshot =
    Boolean(gradebook.currentPublication) && !input.useDraftSnapshot;

  let snapshotStudents: QualityReportSourceSnapshot["students"] = [];
  let snapshotOutcomes: QualityReportSourceSnapshot["outcomes"] = [];
  let outcomeAttainmentRunId: string | null = null;
  const syllabusStructure = parsedSyllabus(
    gradebook.scheme.sourcePublishedSyllabusStructure,
  );

  if (usePublishedSnapshot && gradebook.currentPublication) {
    const publicationStudents = [...gradebook.currentPublication.students];
    if (includeStudentAttainment) {
      const rosterOrder = await prisma.classMembership.findMany({
        where: {
          classroomId: gradebook.classroomId,
          status: MembershipStatus.ACTIVE,
        },
        orderBy: { joinedAt: "asc" },
        select: { studentId: true },
      });
      const positionByStudentId = new Map(
        rosterOrder.map(({ studentId }, index) => [studentId, index]),
      );
      publicationStudents.sort(
        (first, second) =>
          (positionByStudentId.get(first.studentId) ??
            Number.MAX_SAFE_INTEGER) -
          (positionByStudentId.get(second.studentId) ??
            Number.MAX_SAFE_INTEGER),
      );
    }
    const attainment = input.outcomeAttainmentRunId
      ? await prisma.courseOutcomeAttainmentRun.findFirst({
          where: {
            id: input.outcomeAttainmentRunId,
            gradebookId: gradebook.id,
            gradebookPublicationId: gradebook.currentPublication.id,
            course: { teacherId },
          },
          include: {
            results: {
              orderBy: { outcomeCode: "asc" },
              include: {
                students: {
                  where: { status: OutcomeStudentStatus.INCLUDED },
                  orderBy: { studentId: "asc" },
                  select: { score: true, studentId: true },
                },
              },
            },
          },
        })
      : await prisma.courseOutcomeAttainmentRun.findFirst({
          where: {
            gradebookId: gradebook.id,
            gradebookPublicationId: gradebook.currentPublication.id,
          },
          orderBy: { versionNumber: "desc" },
          include: {
            results: {
              orderBy: { outcomeCode: "asc" },
              include: {
                students: {
                  where: { status: OutcomeStudentStatus.INCLUDED },
                  orderBy: { studentId: "asc" },
                  select: { score: true, studentId: true },
                },
              },
            },
          },
        });
    if (input.outcomeAttainmentRunId && !attainment)
      throw new ResourceNotFoundError("课程目标达成度版本不存在。");
    outcomeAttainmentRunId = attainment?.id ?? null;

    snapshotStudents = publicationStudents.map((row) => ({
      studentId: row.studentId,
      studentNo: row.student.profile?.studentNo ?? row.studentId,
      displayName: row.student.profile?.displayName ?? "未命名学生",
      status: row.gradeRevision.effectiveStatus,
      componentScores: Object.fromEntries(
        componentResults(row.gradeRevision.componentResultsJson).map((item) => [
          item.code,
          item.score,
        ]),
      ),
      componentStatuses: Object.fromEntries(
        componentResults(row.gradeRevision.componentResultsJson).map((item) => [
          item.code,
          item.status,
        ]),
      ),
      totalScoreOverridden: (() => {
        const snapshot = row.gradeRevision.inputSnapshotJson;
        return (
          !!snapshot &&
          typeof snapshot === "object" &&
          !Array.isArray(snapshot) &&
          !!snapshot.override
        );
      })(),
      totalScore:
        row.gradeRevision.effectiveStatus === GradeValueStatus.SCORED &&
        row.gradeRevision.effectiveScore !== null
          ? Number(row.gradeRevision.effectiveScore)
          : null,
    }));

    const attainmentByOutcomeId = new Map(
      attainment?.results.map((result) => [result.outcomeId, result]) ?? [],
    );
    snapshotOutcomes = gradebook.scheme.outcomes.length
      ? gradebook.scheme.outcomes.map((outcome) => {
          const result = attainmentByOutcomeId.get(outcome.id);
          return {
            code: outcome.code,
            title: outcome.title,
            description: outcome.description,
            threshold: Number(outcome.attainmentThreshold) / 100,
            attainmentIndex:
              result?.meanScore === null || !result
                ? null
                : Number(result.meanScore) / 100,
            participantCount: result?.participantCount ?? 0,
            componentAllocations: outcome.mappings.map((mapping) => ({
              componentCode: mapping.component.code,
              allocationRate: Number(mapping.allocationRate) / 100,
            })),
            studentScores:
              result?.students.flatMap((student) =>
                student.score === null ? [] : [Number(student.score)],
              ) ?? [],
            ...(includeStudentAttainment && result
              ? {
                  studentScoresById: Object.fromEntries(
                    result.students.flatMap(({ studentId, score }) =>
                      score === null ? [] : [[studentId, Number(score)]],
                    ),
                  ),
                }
              : {}),
          };
        })
      : syllabusOnlyOutcomes(syllabusStructure);
  } else {
    // 草稿核对态取数：直接读取当前班级在读学生、分项最新修订与实时达成度，无需先向学生发布成绩。
    const [memberships, items, states, overrides] = await Promise.all([
      prisma.classMembership.findMany({
        where: {
          classroomId: gradebook.classroomId,
          status: MembershipStatus.ACTIVE,
        },
        orderBy: { joinedAt: "asc" },
        select: {
          studentId: true,
          student: {
            select: {
              profile: { select: { studentNo: true, displayName: true } },
            },
          },
        },
      }),
      prisma.gradeItem.findMany({
        where: { gradebookId: gradebook.id },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        include: {
          entries: {
            include: {
              revisions: { orderBy: { revisionNumber: "desc" }, take: 1 },
            },
          },
        },
      }),
      prisma.studentCourseGradeState.findMany({
        where: { gradebookId: gradebook.id },
        include: {
          revisions: { orderBy: { revisionNumber: "desc" }, take: 1 },
        },
      }),
      prisma.studentFinalGradeOverride.findMany({
        where: { gradebookId: gradebook.id },
        include: {
          revisions: { orderBy: { revisionNumber: "desc" }, take: 1 },
        },
      }),
    ]);

    if (memberships.length === 0) {
      throw new QualityReportOperationError(
        "当前班级暂无在读学生，无法生成报告。",
        409,
        "GRADEBOOK_GRADES_REQUIRED",
      );
    }

    const itemsByCompId = new Map<string, typeof items>();
    const bonusItemByCompId = new Map<string, (typeof items)[number]>();
    for (const item of items) {
      if (item.sourceKey === CLASSROOM_PARTICIPATION_BONUS_SOURCE_KEY) {
        bonusItemByCompId.set(item.componentId, item);
      }
    }
    for (const comp of gradebook.scheme.components) {
      const compItems = items.filter(
        (item) => item.componentId === comp.id && item.enabled,
      );
      itemsByCompId.set(comp.id, compItems);
    }

    const latestStateByStudent = new Map(
      states
        .filter((s) => s.revisions[0])
        .map((s) => [s.studentId, s.revisions[0]!] as const),
    );
    const overrideByStudent = new Map(
      overrides
        .filter((o) => o.revisions[0])
        .map((o) => [o.studentId, o.revisions[0]!] as const),
    );

    const liveByStudentId = new Map<string, LiveStudentGradePreview>();
    const liveInputs: Array<{
      studentId: string;
      components: LiveStudentGradePreview["components"];
    }> = [];

    for (const membership of memberships) {
      const entriesByComponentId: Record<string, LiveItemEntryInput[]> = {};
      const bonusByComponentId: Record<string, number> = {};

      for (const comp of gradebook.scheme.components) {
        const bonusRev = bonusItemByCompId
          .get(comp.id)
          ?.entries.find((e) => e.studentId === membership.studentId)
          ?.revisions[0];
        if (bonusRev?.status === "SCORED" && bonusRev.score !== null) {
          const pts = Number(bonusRev.score);
          if (Number.isFinite(pts) && pts > 0) {
            bonusByComponentId[comp.id] = pts;
          }
        }
        const compItems = studentGradeItems(itemsByCompId.get(comp.id) ?? [], comp.id, membership.studentId);
        entriesByComponentId[comp.id] = compItems.map((item) => {
          const rev = item.entries.find(
            (e) => e.studentId === membership.studentId,
          )?.revisions[0];
          return {
            gradeItemId: item.id,
            maxScore: item.maxScore.toString(),
            itemWeight: item.itemWeight.toString(),
            status: rev?.status ?? "NOT_ENTERED",
            score: rev?.score ? rev.score.toString() : null,
          };
        });
      }

      const savedState = latestStateByStudent.get(membership.studentId);
      const overrideRev = overrideByStudent.get(membership.studentId);
      const effectiveOverride =
        overrideRev &&
        !(
          overrideRev.sourceType === "TEMPLATE_IMPORT" &&
          overrideRev.status === GradeValueStatus.SCORED
        )
          ? {
              status: overrideRev.status,
              score: overrideRev.score ? Number(overrideRev.score) : null,
            }
          : null;

      const fallbackResults = Array.isArray(savedState?.componentResultsJson)
        ? (savedState.componentResultsJson as Array<{
            componentId: string;
            score: string | null;
            status: string;
          }>)
        : undefined;

      const live = computeLiveStudentGrade({
        components: gradebook.scheme.components.map((c) => ({
          id: c.id,
          code: c.code,
          name: c.name,
          weight: c.weight.toString(),
          enabled: c.enabled,
        })),
        entriesByComponentId,
        bonusByComponentId,
        fallbackComponentResults: fallbackResults,
        finalOverride: effectiveOverride,
      });

      liveByStudentId.set(membership.studentId, live);
      liveInputs.push({
        studentId: membership.studentId,
        components: live.components,
      });

      snapshotStudents.push({
        studentId: membership.studentId,
        studentNo:
          membership.student.profile?.studentNo ?? membership.studentId,
        displayName: membership.student.profile?.displayName ?? "未命名学生",
        status: live.effectiveStatus as GradeValueStatus,
        componentScores: Object.fromEntries(
          gradebook.scheme.components.map((c) => {
            const snap = live.components[c.id];
            return [
              c.code,
              snap?.status === "COMPLETE" && snap.score !== null
                ? snap.score
                : null,
            ];
          }),
        ),
        componentStatuses: Object.fromEntries(
          gradebook.scheme.components.map((c) => [
            c.code,
            live.components[c.id]?.status ?? "INCOMPLETE",
          ]),
        ),
        totalScoreOverridden: Boolean(effectiveOverride),
        totalScore:
          live.effectiveStatus === "SCORED" ? live.effectiveScore : null,
      });
    }

    const hasAnyGradeEvidence = snapshotStudents.some(
      (student) =>
        student.totalScore !== null ||
        Object.values(student.componentScores).some((score) => score !== null),
    );
    if (!hasAnyGradeEvidence) {
      throw new QualityReportOperationError(
        "当前形成性评价数据尚无可用成绩，请先在形成性评价数据录入、同步或导入成绩后再生成。",
        409,
        "GRADEBOOK_GRADES_REQUIRED",
      );
    }

    const liveOutcomes = computeLiveGradebookOutcomes({
      sourcePublishedSyllabusStructureId:
        gradebook.scheme.sourcePublishedSyllabusStructureId,
      components: gradebook.scheme.components.map((c) => ({
        id: c.id,
        code: c.code,
        name: c.name,
        weight: c.weight.toString(),
        enabled: c.enabled,
      })),
      outcomes: gradebook.scheme.outcomes.map((o) => ({
        id: o.id,
        code: o.code,
        title: o.title,
        attainmentThreshold: o.attainmentThreshold.toString(),
      })),
      mappings: gradebook.scheme.publishedAssessmentOutcomeMappings.map(
        (m) => ({
          componentId: m.componentId,
          outcomeId: m.outcomeId,
          allocationRate: m.allocationRate.toString(),
        }),
      ),
      students: liveInputs,
    });

    const liveSummaryById = new Map(
      liveOutcomes.outcomes.map((o) => [o.outcomeId, o]),
    );

    snapshotOutcomes = gradebook.scheme.outcomes.length
      ? gradebook.scheme.outcomes.map((outcome) => {
          const summary = liveSummaryById.get(outcome.id);
          const studentScoresById: Record<string, number> = {};
          const studentScores: number[] = [];
          for (const membership of memberships) {
            const cell =
              liveOutcomes.studentOutcomes[membership.studentId]?.[outcome.id];
            if (cell?.status === "INCLUDED" && cell.score !== null) {
              studentScores.push(cell.score);
              studentScoresById[membership.studentId] = cell.score;
            }
          }
          return {
            code: outcome.code,
            title: outcome.title,
            description: outcome.description,
            threshold: Number(outcome.attainmentThreshold) / 100,
            attainmentIndex: summary?.attainmentIndex ?? null,
            participantCount: summary?.participantCount ?? 0,
            componentAllocations: outcome.mappings.map((mapping) => ({
              componentCode: mapping.component.code,
              allocationRate: Number(mapping.allocationRate) / 100,
            })),
            studentScores,
            ...(includeStudentAttainment ? { studentScoresById } : {}),
          };
        })
      : syllabusOnlyOutcomes(syllabusStructure);
  }

  const attendance = await prisma.attendanceRecord.findMany({
    where: {
      session: {
        courseId,
        classroomId: gradebook.classroomId,
        status: "CLOSED",
      },
    },
    select: { currentStatus: true, sessionId: true },
  });
  const attended = attendance.filter((item) =>
    ["PRESENT", "LATE", "EARLY_LEAVE"].includes(item.currentStatus),
  ).length;
  const survey = input.surveySelection
    ? null
    : await latestSurveySnapshot(courseId, gradebook.classroomId);
  const metadata = resolvedMetadata(
    input,
    syllabusStructure,
    gradebook.classroom.name,
  );
  return qualityReportSourceSnapshotSchema.parse({
    course: {
      id: gradebook.course.id,
      name: gradebook.course.name,
      courseNo: gradebook.course.courseNo,
      term: gradebook.course.term,
      teacherName:
        gradebook.course.teacher.profile?.displayName ?? "未命名教师",
      ...metadata,
    },
    classroom: gradebook.classroom,
    sourceType: QualityReportSourceType.PLATFORM,
    components: gradebook.scheme.components.map((component) => ({
      id: component.id,
      code: component.code,
      name: component.name,
      weight: Number(component.weight) / 100,
    })),
    students: snapshotStudents,
    outcomes: snapshotOutcomes,
    attendance: {
      sessionCount: new Set(attendance.map((item) => item.sessionId)).size,
      presentRate: attendance.length ? attended / attendance.length : null,
    },
    survey,
    syllabus: syllabusSnapshot(
      gradebook.scheme.sourcePublishedSyllabusStructure,
    ),
    sourceReference: {
      gradebookId: gradebook.id,
      gradebookPublicationId: usePublishedSnapshot
        ? (gradebook.currentPublication?.id ?? null)
        : null,
      publicationVersion: usePublishedSnapshot
        ? (gradebook.currentPublication?.versionNumber ?? null)
        : "草稿核对版",
      publishedAt: usePublishedSnapshot
        ? (gradebook.currentPublication?.publishedAt.toISOString() ?? null)
        : new Date().toISOString(),
      isDraftSnapshot: !usePublishedSnapshot,
      outcomeAttainmentRunId,
      schemeId: gradebook.schemeId,
      publishedSyllabusStructureId:
        gradebook.scheme.sourcePublishedSyllabusStructure?.id ?? null,
    },
  });
}

async function uploadSource(
  teacherId: string,
  courseId: string,
  rawMetadata: unknown,
  file: ReportUploadFile,
) {
  const metadata = qualityReportUploadMetadataSchema.parse(rawMetadata);
  const course = await ownedCourse(teacherId, courseId);
  const extension = extensionFor(file.name);
  if (file.size <= 0 || file.size > QUALITY_REPORT_MAX_SOURCE_BYTES)
    throw new QualityReportOperationError(
      "成绩文件为空或超过 10 MB 限制。",
      400,
      "SOURCE_SIZE_INVALID",
    );
  const data = Buffer.from(await file.arrayBuffer());
  let classroom = {
    id: null as string | null,
    name: metadata.majorClass || "上传成绩班级",
  };
  if (metadata.classroomId) {
    const owned = await prisma.classroom.findFirst({
      where: { id: metadata.classroomId, courseId, teacherId },
      select: { id: true, name: true },
    });
    if (!owned) throw new ResourceNotFoundError("班级不存在。");
    classroom = owned;
  }
  const formalComponents =
    course.currentPublishedAssessmentScheme?.components.map((component) => ({
      code: component.code,
      name: component.name,
      weight: Number(component.weight) / 100,
      sortOrder: component.sortOrder,
    })) ?? [];
  if (!formalComponents.length)
    throw new QualityReportOperationError(
      "请先发布正式考核方案，再按该方案上传成绩文件。",
      409,
      "ASSESSMENT_SCHEME_REQUIRED",
    );
  const roster = classroom.id
    ? await prisma.classMembership.findMany({
        where: { classroomId: classroom.id },
        select: {
          studentId: true,
          student: {
            select: {
              profile: { select: { studentNo: true, displayName: true } },
            },
          },
        },
      })
    : null;
  const pending = classroom.id
    ? await prisma.studentIdentityClassroomAssignment.findMany({
        where: {
          classroomId: classroom.id,
          withdrawnAt: null,
          studentIdentity: { status: "PENDING", userId: null },
        },
        select: {
          studentIdentity: { select: { studentNo: true, name: true } },
        },
      })
    : [];
  const parsed = parseUploadedGradeWorkbook(extension, data, {
    components: formalComponents,
    classroomName: classroom.id ? classroom.name : undefined,
    roster:
      roster === null
        ? undefined
        : [
            ...roster.flatMap((member) =>
              member.student.profile?.studentNo
                ? [
                    {
                      studentNo: member.student.profile.studentNo,
                      displayName: member.student.profile.displayName ?? "",
                      studentId: member.studentId,
                    },
                  ]
                : [],
            ),
            ...pending.map(({ studentIdentity }) => ({
              studentNo: studentIdentity.studentNo,
              displayName: studentIdentity.name,
              studentId: null,
            })),
          ],
  });
  const survey = metadata.surveySelection
    ? null
    : await latestSurveySnapshot(courseId, classroom.id);
  const syllabusStructure = parsedSyllabus(
    course.currentPublishedSyllabusStructure,
  );
  const reportMetadata = resolvedMetadata(
    metadata,
    syllabusStructure,
    classroom.name,
  );
  const officialOutcomes = course.currentPublishedAssessmentScheme?.outcomes
    .length
    ? course.currentPublishedAssessmentScheme.outcomes.map((outcome) => ({
        code: outcome.code,
        title: outcome.title,
        description: outcome.description,
        threshold: Number(outcome.attainmentThreshold) / 100,
        attainmentIndex: null,
        participantCount: 0,
        componentAllocations: outcome.mappings.map((mapping) => ({
          componentCode: mapping.component.code,
          allocationRate: Number(mapping.allocationRate) / 100,
        })),
        studentScores: [],
      }))
    : syllabusOnlyOutcomes(syllabusStructure);
  const componentCodeMap = matchFormalComponentsToReportComponents(
    parsed.components,
    formalComponents,
  );
  const reportOutcomes = calculateUploadedOutcomeAttainment(
    parsed.components,
    parsed.students,
    componentCodeMap
      ? remapOutcomeAllocations(officialOutcomes, componentCodeMap)
      : officialOutcomes,
  );
  return {
    data,
    extension,
    fileName: file.name,
    mimeType:
      file.type ||
      (extension === "csv"
        ? "text/csv"
        : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
    checksum: sha256(data),
    snapshot: qualityReportSourceSnapshotSchema.parse({
      course: {
        id: course.id,
        name: course.name,
        courseNo: course.courseNo,
        term: course.term,
        teacherName: course.teacher.profile?.displayName ?? "未命名教师",
        ...reportMetadata,
      },
      classroom,
      sourceType: QualityReportSourceType.UPLOAD,
      ...parsed,
      students: reportStudents(parsed.students),
      outcomes: reportOutcomes,
      attendance: { sessionCount: 0, presentRate: null },
      survey,
      syllabus: syllabusSnapshot(course.currentPublishedSyllabusStructure),
      sourceReference: {
        fileName: file.name,
        checksumSha256: sha256(data),
        publishedSyllabusStructureId:
          course.currentPublishedSyllabusStructure?.id ?? null,
        schemeId: course.currentPublishedAssessmentScheme?.id ?? null,
        outcomeAttainmentRunId: null,
        outcomeCalculationSource: "UPLOAD_SNAPSHOT",
      },
    }),
  };
}

export async function queueReport(
  teacherId: string,
  courseId: string | null,
  source: QualityReportSourceSnapshot,
  context: AuditRequestContext,
  upload?: {
    data: Buffer;
    extension: "xls" | "xlsx" | "csv";
    fileName: string;
    mimeType: string;
    checksum: string;
  },
  attempt = 0,
  regenerate = false,
) {
  const inputFingerprint = backgroundJobFingerprint({
    source,
    templateVersion: QUALITY_REPORT_TEMPLATE_VERSION,
    promptVersion: QUALITY_REPORT_PROMPT_VERSION,
    ruleVersion: QUALITY_REPORT_RULE_VERSION,
    // 重新生成时给指纹掺一个随机值：表上有 (courseId, inputFingerprint) 唯一约束，
    // 不加盐会直接撞唯一键，最终又回到「复用旧版本」。
    ...(regenerate ? { regeneration: randomUUID() } : {}),
  });
  const standaloneKey =
    courseId === null ? sha256(`${teacherId}:${inputFingerprint}`) : null;
  // 成绩与模板完全一致时默认复用旧记录（避免重复跑同样的计算）。
  // 但改过模板 / 图表 / 规则之后想重新出一版时，必须能跳过这层复用，
  // 否则界面看起来「提交成功」，实际什么都没发生。
  const existing = regenerate
    ? null
    : await prisma.courseQualityReport.findFirst({
        where:
          courseId === null
            ? { standaloneKey, requestedById: teacherId }
            : { courseId, inputFingerprint },
        include: { backgroundJob: true },
      });
  if (existing) {
    // 只有「已成功」才是真正可复用；其它状态都必须保证有一个 worker 能领取的任务。
    if (existing.status === QualityReportStatus.SUCCEEDED)
      return { report: existing, reused: true, shouldExecute: false };

    const job = existing.backgroundJob;
    if (job?.status === BackgroundJobStatus.PENDING) {
      // 重试退避期间点按钮，用户期望的是「现在就再试一次」，把等待时间清零。
      if (job.nextAttemptAt.getTime() > Date.now())
        await prisma.backgroundJob.update({
          where: { id: job.id },
          data: { nextAttemptAt: new Date() },
        });
      return { report: existing, reused: true, shouldExecute: true };
    }
    if (job?.status === BackgroundJobStatus.RUNNING)
      // RUNNING 也可能是进程被杀后租约过期没人接，
      // 唤醒后由 worker 的「过期任务恢复」把它重新排进队列。
      return { report: existing, reused: true, shouldExecute: true };

    // 走到这里说明任务已失败/取消，或者任务与报告状态已经不一致
    // （例如任务租约过期被判失败，报告却停在 PROCESSING）。
    // 以前这里会拿同一个 idempotencyKey 走 upsert，命中那个 FAILED 任务、
    // 状态却没被重置，导致报告永远是 QUEUED、点多少次都不会执行。
    const retried = await prisma.$transaction(async (transaction) => {
      let jobId = job?.id ?? null;
      let reusedJob = false;
      if (jobId) {
        // 不能把 attemptCount 归零：库里的 BackgroundJobAttempt 行还在，
        // 归零后下次领取会用 attemptNumber=1 撞唯一键，任务永远领不走。
        // 正确做法是「保留已用次数、把上限往后放三次」。
        // 但表上还有 CHECK (maxAttempts <= 10)，借位不能无限续：
        // 剩余空间不够就另起一个新任务，历史 attempt 留作审计。
        const usedAttempts = await transaction.backgroundJobAttempt.count({
          where: { jobId },
        });
        if (usedAttempts + 3 <= 10) {
          reusedJob = true;
          await transaction.backgroundJob.update({
            where: { id: jobId },
            data: {
              status: BackgroundJobStatus.PENDING,
              currentLeaseId: null,
              attemptCount: usedAttempts,
              maxAttempts: usedAttempts + 3,
              progress: 0,
              errorCode: null,
              retryable: null,
              startedAt: null,
              completedAt: null,
              cancelRequestedAt: null,
              nextAttemptAt: new Date(),
            },
          });
        }
      }
      if (!reusedJob) {
        jobId = (
          await createBackgroundJob(
            {
              type: QUALITY_REPORT_JOB_TYPE,
              requestedById: teacherId,
              courseId,
              idempotencyKey: `${existing.id}:retry:${randomUUID()}`,
              input: { reportId: existing.id, context },
              maxAttempts: 3,
            },
            transaction,
          )
        ).id;
      }
      return transaction.courseQualityReport.update({
        where: { id: existing.id },
        data: {
          backgroundJobId: jobId,
          status: QualityReportStatus.QUEUED,
          errorCode: null,
          completedAt: null,
          notificationPending: false,
        },
        include: { backgroundJob: true },
      });
    });
    return { report: retried, reused: true, shouldExecute: true };
  }
  const storage = getStorageService();
  const sourceStorageKey = upload
    ? `quality-reports/${courseId ?? `standalone/${teacherId}`}/sources/${randomUUID()}.${upload.extension}`
    : null;
  if (upload && sourceStorageKey)
    await storage.save(sourceStorageKey, upload.data);
  try {
    const created = await prisma.$transaction(async (transaction) => {
      const latest = await transaction.courseQualityReport.findFirst({
        where:
          courseId === null
            ? { courseId: null, requestedById: teacherId }
            : { courseId },
        orderBy: { versionNumber: "desc" },
        select: { versionNumber: true },
      });
      let sourceFileVersionId: string | null = null;
      if (upload && sourceStorageKey) {
        const latestFile = await transaction.courseFileVersion.findFirst({
          where: {
            courseId,
            uploadedById: courseId === null ? teacherId : undefined,
            fileKind: "REPORT_GRADE_SOURCE",
            fileKey: "quality-report-grade-source",
          },
          orderBy: { versionNumber: "desc" },
          select: { versionNumber: true },
        });
        const sourceFile = await transaction.courseFileVersion.create({
          data: {
            courseId,
            uploadedById: teacherId,
            fileKind: "REPORT_GRADE_SOURCE",
            fileKey: "quality-report-grade-source",
            title: "教学质量报告成绩源",
            versionNumber: (latestFile?.versionNumber ?? 0) + 1,
            originalFileName: upload.fileName,
            storageKey: sourceStorageKey,
            mimeType: upload.mimeType,
            sizeBytes: upload.data.length,
            checksumSha256: upload.checksum,
            metadata: json({ isolatedFromFormalGradebook: true }),
          },
        });
        sourceFileVersionId = sourceFile.id;
      }
      const report = await transaction.courseQualityReport.create({
        data: {
          courseId,
          standaloneKey,
          standaloneVersion:
            courseId === null ? (latest?.versionNumber ?? 0) + 1 : null,
          classroomId: source.classroom.id,
          gradebookId:
            source.sourceType === QualityReportSourceType.PLATFORM
              ? String(source.sourceReference.gradebookId)
              : null,
          outcomeAttainmentRunId:
            source.sourceType === QualityReportSourceType.PLATFORM &&
            source.sourceReference.outcomeAttainmentRunId
              ? String(source.sourceReference.outcomeAttainmentRunId)
              : null,
          requestedById: teacherId,
          sourceFileVersionId,
          sourceType: source.sourceType,
          versionNumber: (latest?.versionNumber ?? 0) + 1,
          inputFingerprint,
          templateVersion: source.reportTemplate
            ? `custom:${source.reportTemplate.fileVersionId}`
            : QUALITY_REPORT_TEMPLATE_VERSION,
          templateChecksumSha256:
            source.reportTemplate?.checksumSha256 ??
            QUALITY_REPORT_TEMPLATE_CHECKSUM,
          calculationRuleVersion: QUALITY_REPORT_RULE_VERSION,
          promptVersion: QUALITY_REPORT_PROMPT_VERSION,
          sourceSnapshotJson: json(source),
        },
      });
      await writeGovernanceAuditLog(transaction, {
        actorId: teacherId,
        action: AuditAction.QUALITY_REPORT_GENERATION_REQUESTED,
        targetType: AuditTargetType.QUALITY_REPORT,
        targetId: report.id,
        summary: `请求生成课程教学质量分析报告 v${report.versionNumber}`,
        beforeData: null,
        afterData: {
          sourceType: source.sourceType,
          versionNumber: report.versionNumber,
        },
        context,
      });
      const job = await createBackgroundJob(
        {
          type: QUALITY_REPORT_JOB_TYPE,
          requestedById: teacherId,
          courseId,
          idempotencyKey: report.id,
          input: { reportId: report.id, context },
          maxAttempts: 3,
        },
        transaction,
      );
      return transaction.courseQualityReport.update({
        where: { id: report.id },
        data: { backgroundJobId: job.id },
        include: { backgroundJob: true },
      });
    });
    return { report: created, reused: false, shouldExecute: true };
  } catch (error) {
    if (sourceStorageKey) await storage.delete(sourceStorageKey);
    if (
      standaloneKey &&
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      const duplicate = await prisma.courseQualityReport.findFirst({
        where: { standaloneKey, requestedById: teacherId },
        include: { backgroundJob: true },
      });
      if (duplicate)
        return {
          report: duplicate,
          reused: true,
          shouldExecute: duplicate.status === QualityReportStatus.QUEUED,
        };
      if (attempt < 2)
        return queueReport(
          teacherId,
          courseId,
          source,
          context,
          upload,
          attempt + 1,
          regenerate,
        );
    }
    throw error;
  }
}

async function applyReportSurveySelection(
  courseId: string,
  source: QualityReportSourceSnapshot,
  selection: z.output<
    typeof qualityReportPlatformInputSchema
  >["surveySelection"],
  file: ReportUploadFile | null,
) {
  if (selection?.mode !== "UPLOAD" && file)
    throw new QualityReportOperationError("请选择上传问卷结果。", 400);
  if (!selection) return source;
  if (selection.mode === "MANUAL")
    return {
      ...source,
      survey: manualSurveySnapshot(selection.data, source.outcomes),
    };
  if (selection.mode === "NONE") return { ...source, survey: null };
  if (selection.mode === "UPLOAD") {
    const { readUploadedReportSurvey } = await import("./standalone");
    return {
      ...source,
      survey: await readUploadedReportSurvey(
        file,
        selection.mapping,
        source.outcomes,
      ),
    };
  }
  const survey = await latestSurveySnapshot(
    courseId,
    source.classroom.id,
    selection.surveyId,
  );
  if (!survey)
    throw new QualityReportOperationError(
      "所选问卷不属于当前教学班，或尚无可用汇总。",
      400,
    );
  return { ...source, survey };
}

function historyScope(teacherId: string, questionCategoryId: string) {
  return {
    requestedById: teacherId,
    status: QualityReportStatus.SUCCEEDED,
    reviewStatus: QualityReportReviewStatus.APPROVED,
    course: { teacherId, questionCategoryId },
    classroom: { teacherId },
  };
}

async function categoryHistoryOptions(
  teacherId: string,
  questionCategoryId: string,
) {
  // 先筛正式版再按课程和班级取最高版本，避免新草稿遮住可用的历史报告。
  const rows = await prisma.courseQualityReport.findMany({
    where: historyScope(teacherId, questionCategoryId),
    distinct: ["courseId", "classroomId"],
    orderBy: [{ versionNumber: "desc" }, { id: "desc" }],
    select: {
      id: true,
      courseId: true,
      classroomId: true,
      course: { select: { term: true, name: true, courseNo: true } },
      classroom: { select: { name: true } },
      createdAt: true,
      versionNumber: true,
    },
  });
  return rows
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .map((r) => ({
      id: r.id,
      label: [
        r.course?.term,
        r.course?.name,
        r.course?.courseNo,
        r.classroom?.name,
        "正式版 v" + r.versionNumber,
        r.createdAt.toISOString().slice(0, 10),
      ]
        .filter(Boolean)
        .join(" · "),
    }));
}

function standaloneHistoryScope(teacherId: string) {
  return {
    requestedById: teacherId,
    status: QualityReportStatus.SUCCEEDED,
    OR: [
      { courseId: null, standaloneKey: { not: null } },
      { course: { teacherId }, classroom: { teacherId } },
    ],
  };
}
export async function courseHistoryOptions(teacherId: string) {
  const rows = await prisma.courseQualityReport.findMany({
    where: { ...standaloneHistoryScope(teacherId), courseId: { not: null } },
    select: {
      id: true,
      course: { select: { name: true, term: true } },
      classroom: { select: { name: true } },
      versionNumber: true,
    },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return rows.map((r) => ({
    id: r.id,
    label: [
      r.course?.term,
      r.course?.name,
      r.classroom?.name,
      "v" + r.versionNumber,
    ].join(" · "),
  }));
}
export async function previewTeacherHistory(
  teacherId: string,
  courseId: string | null,
  reportId: string,
) {
  return readTeacherHistory(teacherId, courseId, reportId);
}
async function readTeacherHistory(
  teacherId: string,
  courseId: string | null,
  reportId: string,
) {
  const scope =
    courseId === null
      ? standaloneHistoryScope(teacherId)
      : historyScope(
          teacherId,
          (await ownedCourse(teacherId, courseId)).questionCategoryId,
        );
  const prior = await prisma.courseQualityReport.findFirst({
    where: { id: reportId, ...scope },
    select: {
      courseId: true,
      classroomId: true,
      versionNumber: true,
      sourceSnapshotJson: true,
      reviewedNarrativeJson: true,
      narrativeSnapshotJson: true,
    },
  });
  if (!prior) throw new ResourceNotFoundError("历史报告不可用。");
  if (
    courseId !== null &&
    (await prisma.courseQualityReport.findFirst({
      where: {
        ...scope,
        courseId: prior.courseId,
        classroomId: prior.classroomId,
        versionNumber: { gt: prior.versionNumber },
      },
      select: { id: true },
    }))
  )
    throw new QualityReportOperationError(
      "该班级已有更新的正式报告，请刷新后重新选择。",
      409,
    );
  const parsed = qualityReportSourceSnapshotSchema.safeParse(
    prior.sourceSnapshotJson,
  );
  if (!parsed.success)
    throw new QualityReportOperationError("历史报告数据不完整，请更换报告。");
  const surveys = new Map(
    calculateQualityReportStatistics(parsed.data).outcomes.map((item) => [
      item.code,
      item.surveyNormalized,
    ]),
  );
  const values = previousValues(parsed.data).map((item) => {
    const survey = surveys.get(item.code);
    return survey == null ? item : { ...item, survey };
  });
  const narrative = prior.reviewedNarrativeJson ?? prior.narrativeSnapshotJson;
  const measures =
    narrative &&
    typeof narrative === "object" &&
    !Array.isArray(narrative) &&
    typeof narrative.improvementMeasures === "string"
      ? narrative.improvementMeasures
      : "";
  const summary =
    narrative &&
    typeof narrative === "object" &&
    !Array.isArray(narrative) &&
    typeof narrative.courseSummary === "string"
      ? narrative.courseSummary
      : "";
  const notes = teachingNotes(
    "课程总结：\n" + summary + "\n持续改进措施：\n" + measures,
  );
  let problem = notes.problem;
  if (!problem) {
    const low = [...values].sort((a, b) => a.average - b.average)[0];
    const goal = parsed.data.outcomes.find((o) => o.code === low?.code);
    if (low && goal)
      problem =
        "上一轮“" +
        goal.title.slice(0, 55) +
        "”的平均达成度为" +
        low.average.toFixed(4) +
        (goal.threshold != null && low.average < goal.threshold
          ? "，未达到当轮阈值" + goal.threshold.toFixed(4) + "。"
          : "，需结合当轮评分记录分析。");
  }
  const identifiers = [
    parsed.data.course.teacherName,
    ...parsed.data.students.flatMap((s) => [s.displayName, s.studentNo]),
  ];
  const redact = (text: string) =>
    text
      .split("\n")
      .map((line) => scrubSensitiveText(line, identifiers))
      .join("\n")
      .slice(0, 3000);
  return {
    term: parsed.data.course.term,
    values,
    context: redact(notes.context),
    problem: redact(problem),
    action: redact(notes.action),
  };
}
export async function freezeHistory(
  teacherId: string,
  source: QualityReportSourceSnapshot,
  input?: HistorySelection,
  standalone = false,
) {
  if (!input) return source;
  let values, term, reportId;
  let problem = input.problem;
  if (input.mode === "PLATFORM") {
    const historyCourseId = standalone ? null : source.course.id;
    if (!standalone && !historyCourseId)
      throw new ResourceNotFoundError("课程不可用。");
    const prior = await readTeacherHistory(
      teacherId,
      historyCourseId,
      input.reportId,
    );
    reportId = input.reportId;
    term = prior.term;
    values = prior.values;
    problem ||= prior.problem;
  } else {
    term = input.term;
    values = input.values;
  }
  const matched = matchHistoryValues(source.outcomes, values);
  if (input.mode === "UPLOAD" && matched.length !== values.length)
    throw new QualityReportOperationError(
      "历史目标与当前课程不一致，请重新核对。",
    );
  if (!matched.length && !problem && !input.plan)
    throw new QualityReportOperationError(
      "没有可对比的目标，请补充上一轮问题或跳过历史报告。",
    );
  return {
    ...source,
    history: {
      ...(reportId ? { reportId } : {}),
      term,
      values: matched,
      problem,
      action: input.action,
      ...(input.plan ? { plan: input.plan } : {}),
      ...(input.result ? { result: input.result } : {}),
    },
  };
}

export async function queuePlatformQualityReport(
  teacherId: string,
  courseId: string,
  input: unknown,
  context: AuditRequestContext,
  surveyFile: ReportUploadFile | null = null,
) {
  const parsedInput = qualityReportPlatformInputSchema.parse(input);
  const reportTemplate = await resolveReportTemplate(
    teacherId,
    courseId,
    parsedInput,
  );
  const ownedGradebook = await prisma.courseGradebook.findFirst({
    where: {
      id: parsedInput.gradebookId,
      courseId,
      course: { teacherId },
      classroom: evaluationClassroom(teacherId,courseId),
    },
    select: { id: true, currentPublicationId: true },
  });
  if (!ownedGradebook)
    throw new ResourceNotFoundError("形成性评价数据不存在。");
  if (
    parsedInput.expectedPublicationId &&
    ownedGradebook.currentPublicationId !== parsedInput.expectedPublicationId
  )
    throw new QualityReportOperationError(
      "正式成绩版本已更新，请刷新后重新选择。",
      409,
      "GRADEBOOK_PUBLICATION_CHANGED",
    );
  const platform = await getTeacherQualityReportPlatformSource(
    teacherId,
    courseId,
    {
      ...parsedInput,
      expectedPublicationId: parsedInput.useDraftSnapshot
        ? undefined
        : (ownedGradebook.currentPublicationId ?? undefined),
    },
    true,
  );
  // 台账导出也读取平台数据，只在冻结报告时取整。
  const source = { ...platform, students: reportStudents(platform.students) };
  return queueReport(
    teacherId,
    courseId,
    await applyReportSurveySelection(
      courseId,
      {
        ...(await freezeHistory(
          teacherId,
          source,
          parsedInput.historySelection,
        )),
        ...(reportTemplate ? { reportTemplate } : {}),
      },
      parsedInput.surveySelection,
      surveyFile,
    ),
    context,
    undefined,
    0,
    parsedInput.regenerate,
  );
}

export async function queueUploadedQualityReport(
  teacherId: string,
  courseId: string,
  metadata: unknown,
  file: ReportUploadFile | null,
  context: AuditRequestContext,
  surveyFile: ReportUploadFile | null = null,
) {
  if (!file) throw new QualityReportOperationError("请选择成绩文件。");
  const parsedMetadata = qualityReportUploadMetadataSchema.parse(metadata);
  const reportTemplate = await resolveReportTemplate(
    teacherId,
    courseId,
    parsedMetadata,
  );
  const upload = await uploadSource(teacherId, courseId, metadata, file);
  return queueReport(
    teacherId,
    courseId,
    await applyReportSurveySelection(
      courseId,
      {
        ...(await freezeHistory(
          teacherId,
          upload.snapshot,
          parsedMetadata.historySelection,
        )),
        ...(reportTemplate ? { reportTemplate } : {}),
      },
      parsedMetadata.surveySelection,
      surveyFile,
    ),
    context,
    upload,
    0,
    parsedMetadata.regenerate,
  );
}

export async function processQualityReportJob(
  reportId: string,
  context: AuditRequestContext,
) {
  const report = await prisma.courseQualityReport.findUnique({
    where: { id: reportId },
  });
  if (!report?.backgroundJobId)
    throw new ResourceNotFoundError("报告生成任务不存在。");
  const claimed = await claimBackgroundJobById(report.backgroundJobId, {
    workerId: `quality-report-local-${process.pid}`,
    executorVersion: QUALITY_REPORT_RULE_VERSION,
    acceptedTypes: [QUALITY_REPORT_JOB_TYPE],
    leaseDurationMs: 120_000,
  });
  if (!claimed?.currentLeaseId) return null;
  return executeClaimedQualityReportJob(
    reportId,
    claimed.id,
    claimed.currentLeaseId,
    context,
  );
}

export async function executeClaimedQualityReportJob(
  reportId: string,
  backgroundJobId: string,
  leaseId: string,
  context: AuditRequestContext,
) {
  const report = await prisma.courseQualityReport.findFirst({
    where: { id: reportId, backgroundJobId },
  });
  if (!report)
    throw new ResourceNotFoundError("报告生成任务与业务记录不匹配。");
  const storage = getStorageService();
  let docxKey: string | null = null;
  let workbookKey: string | null = null;
  try {
    await prisma.courseQualityReport.update({
      where: { id: reportId },
      data: {
        status: QualityReportStatus.PROCESSING,
        startedAt: new Date(),
        errorCode: null,
      },
    });
    const source = qualityReportSourceSnapshotSchema.parse(
      report.sourceSnapshotJson,
    );
    const statistics = calculateQualityReportStatistics(source);
    const deterministicNarrative = buildDeterministicNarrative(
      source,
      statistics,
    );
    const narrativeExecution = await enhanceQualityReportNarrative(
      source,
      statistics,
      deterministicNarrative,
      backgroundJobId,
      report.requestedById,
    );
    const narrative = {
      ...narrativeExecution.output,
      improvementMeasures: comparisonText(
        source,
        narrativeExecution.output.improvementMeasures,
      ),
    };
    const qualityAudit = auditQualityReportDraft(
      source,
      statistics,
      narrative,
      {
        fallbackUsed: narrativeExecution.fallbackUsed,
        errorCode: narrativeExecution.errorCode,
      },
    );
    await heartbeatBackgroundJob(backgroundJobId, {
      leaseId,
      progress: 40,
      leaseDurationMs: 120_000,
    });
    const [docx, workbook] = await Promise.all([
      buildQualityReportDocx(source, statistics, narrative),
      Promise.resolve(
        buildQualityReportWorkbook(source, { includeAttainment: true }),
      ),
    ]);
    const reportScope = report.courseId ?? `standalone/${report.requestedById}`;
    docxKey = `quality-reports/${reportScope}/drafts/${report.id}-${leaseId}.docx`;
    workbookKey = `quality-reports/${reportScope}/outputs/${report.id}-${leaseId}.xlsx`;
    await storage.save(docxKey, docx);
    await storage.save(workbookKey, workbook);
    await heartbeatBackgroundJob(backgroundJobId, {
      leaseId,
      progress: 90,
      leaseDurationMs: 120_000,
    });
    await completeBackgroundJob(
      backgroundJobId,
      {
        leaseId,
        result: { reportId },
        resourceUsage: {
          docxBytes: docx.length,
          workbookBytes: workbook.length,
        },
      },
      async (transaction) => {
        const updated = await transaction.courseQualityReport.update({
          where: { id: reportId },
          data: {
            status: QualityReportStatus.SUCCEEDED,
            statisticsSnapshotJson: json(statistics),
            narrativeSnapshotJson: json({ ...narrative, qualityAudit }),
            aiStatus: narrativeExecution.fallbackUsed
              ? "FALLBACK"
              : "SUCCEEDED",
            aiProvider: narrativeExecution.provider,
            aiModel: narrativeExecution.model,
            docxStorageKey: docxKey,
            docxFileName: `${source.course.name}-教学质量分析报告-AI审核稿-v${report.versionNumber}.docx`,
            docxSizeBytes: docx.length,
            docxChecksumSha256: sha256(docx),
            workbookStorageKey: workbookKey,
            workbookFileName: `${source.course.name}-成绩计算-v${report.versionNumber}.xlsx`,
            workbookSizeBytes: workbook.length,
            workbookChecksumSha256: sha256(workbook),
            completedAt: new Date(),
            notificationPending: true,
          },
        });
        await writeGovernanceAuditLog(transaction, {
          actorId: report.requestedById,
          action: AuditAction.QUALITY_REPORT_GENERATED,
          targetType: AuditTargetType.QUALITY_REPORT,
          targetId: reportId,
          summary: `完成课程教学质量分析报告 v${report.versionNumber}`,
          beforeData: { status: QualityReportStatus.PROCESSING },
          afterData: {
            status: QualityReportStatus.SUCCEEDED,
            docxBytes: docx.length,
            workbookBytes: workbook.length,
            qualityAuditStatus: qualityAudit.status,
            qualityAuditCounts: qualityAudit.counts,
          },
          context,
        });
        return updated;
      },
    );
    return prisma.courseQualityReport.findUnique({
      where: { id: reportId },
      include: { backgroundJob: true },
    });
  } catch (error) {
    if (docxKey) await storage.delete(docxKey);
    if (workbookKey) await storage.delete(workbookKey);
    // 报告生成失败的原始原因（Python 缺依赖、字体缺失、超时）必须落日志，
    // 否则任务只会带着 QUALITY_REPORT_GENERATION_FAILED 反复重试，无法定位。
    console.error(
      JSON.stringify({
        event: "quality_report_generation_failed",
        reportId,
        backgroundJobId,
        error: error instanceof Error ? error.name : "UnknownError",
        message:
          error instanceof Error ? error.message.slice(0, 600) : String(error),
        code: (error as NodeJS.ErrnoException)?.code ?? null,
      }),
    );
    await failBackgroundJob(
      backgroundJobId,
      {
        leaseId,
        errorCode: "QUALITY_REPORT_GENERATION_FAILED",
        retryable: true,
        resourceUsage: {},
      },
      async (transaction, _job, willRetry) =>
        transaction.courseQualityReport.update({
          where: { id: reportId },
          data: {
            status: willRetry
              ? QualityReportStatus.QUEUED
              : QualityReportStatus.FAILED,
            errorCode: "QUALITY_REPORT_GENERATION_FAILED",
            completedAt: willRetry ? null : new Date(),
            notificationPending: !willRetry,
          },
        }),
    );
    throw error;
  }
}

export async function approveTeacherQualityReport(
  teacherId: string,
  courseId: string | null,
  reportId: string,
  rawInput: unknown,
  context: AuditRequestContext,
) {
  const input = qualityReportReviewSchema.parse(rawInput);
  const report = await prisma.courseQualityReport.findFirst({
    where: {
      id: reportId,
      courseId,
      ...(courseId === null
        ? { requestedById: teacherId }
        : { course: { teacherId } }),
    },
  });
  if (!report || report.status !== QualityReportStatus.SUCCEEDED)
    throw new ResourceNotFoundError("待审核报告不存在。");
  if (report.reviewStatus === QualityReportReviewStatus.APPROVED)
    return {
      report: {
        id: report.id,
        reviewStatus: report.reviewStatus,
        reviewedAt: report.reviewedAt,
      },
      reused: true,
    };
  const source = qualityReportSourceSnapshotSchema.parse(
    report.sourceSnapshotJson,
  );
  const statistics = calculateQualityReportStatistics(source);
  const baseline = buildDeterministicNarrative(source, statistics);
  const reviewedNarrative = qualityReportNarrativeSchema.parse({
    gradeAnalysis: input.gradeAnalysis,
    outcomeAnalysis: input.outcomeAnalysis,
    outcomeDetails: input.outcomeDetails,
    studentEvaluation: input.studentEvaluation,
    courseSummary: input.courseSummary,
    improvementMeasures: input.improvementMeasures,
  });
  const reviewedAudit = auditQualityReportDraft(source, statistics, {
    gradeComposition: baseline.gradeComposition,
    ...reviewedNarrative,
  });
  if (
    reviewedAudit.issues.some(
      (item) => item.code === "OUTCOME_ATTAINMENT_FORMULA_MISMATCH",
    )
  )
    throw new QualityReportOperationError(
      "课程目标达成度与报告模板 A/B 复算结果不一致，请核对成绩和目标分配后重新生成。",
      409,
      "OUTCOME_ATTAINMENT_FORMULA_MISMATCH",
    );
  const expectedCodes = statistics.outcomes.map((item) => item.code).sort();
  if (
    reviewedAudit.issues.some(
      (item) =>
        item.code === "ASSESSMENT_SYLLABUS_MISMATCH" ||
        item.code === "ASSESSMENT_WEIGHT_TOTAL_INVALID",
    )
  )
    throw new QualityReportOperationError(
      "成绩来源的考核名称或权重与正式教学大纲不一致，请修正后重新生成报告。",
      409,
      "ASSESSMENT_SYLLABUS_MISMATCH",
    );
  const reviewedCodes = reviewedNarrative.outcomeDetails
    .map((item) => item.code)
    .sort();
  if (
    expectedCodes.length !== reviewedCodes.length ||
    expectedCodes.some((code, index) => code !== reviewedCodes[index])
  )
    throw new QualityReportOperationError(
      "课程目标分析必须与本报告冻结的正式目标逐项对应。",
      400,
      "OUTCOME_REVIEW_SCOPE_INVALID",
    );
  const docx = await buildQualityReportDocx(
    source,
    statistics,
    {
      gradeComposition: baseline.gradeComposition,
      ...reviewedNarrative,
    },
    { reviewed: true },
  );
  const storage = getStorageService();
  const storageKey = `quality-reports/${courseId ?? `standalone/${teacherId}`}/approved/${reportId}-${randomUUID()}.docx`;
  await storage.save(storageKey, docx);
  try {
    const approved = await prisma.$transaction(async (transaction) => {
      const claimed = await transaction.courseQualityReport.updateMany({
        where: {
          id: reportId,
          reviewStatus: QualityReportReviewStatus.PENDING_REVIEW,
        },
        data: {
          reviewStatus: QualityReportReviewStatus.APPROVED,
          reviewedNarrativeJson: json({
            ...reviewedNarrative,
            qualityAudit: reviewedAudit,
          }),
          reviewedById: teacherId,
          reviewedAt: new Date(),
          reviewComment: input.reviewComment || null,
          approvedDocxStorageKey: storageKey,
          approvedDocxFileName: `${source.course.name}-教学质量分析报告-v${report.versionNumber}.docx`,
          approvedDocxSizeBytes: docx.length,
          approvedDocxChecksumSha256: sha256(docx),
        },
      });
      if (claimed.count !== 1)
        throw new QualityReportOperationError(
          "报告已被审核，请刷新后查看。",
          409,
          "REPORT_ALREADY_REVIEWED",
        );
      const updated = await transaction.courseQualityReport.findUniqueOrThrow({
        where: { id: reportId },
      });
      await writeGovernanceAuditLog(transaction, {
        actorId: teacherId,
        action: AuditAction.QUALITY_REPORT_APPROVED,
        targetType: AuditTargetType.QUALITY_REPORT,
        targetId: reportId,
        summary: `审核并确认课程教学质量分析报告 v${report.versionNumber}`,
        beforeData: {
          reviewStatus: QualityReportReviewStatus.PENDING_REVIEW,
        },
        afterData: {
          reviewStatus: QualityReportReviewStatus.APPROVED,
          approvedDocxChecksumSha256: sha256(docx),
        },
        context,
      });
      return updated;
    });
    return {
      report: {
        id: approved.id,
        reviewStatus: approved.reviewStatus,
        reviewedAt: approved.reviewedAt,
      },
      reused: false,
    };
  } catch (error) {
    await storage.delete(storageKey);
    throw error;
  }
}

export async function getTeacherQualityReports(
  teacherId: string,
  courseId: string,
  classroomId?: string,
) {
  const course = await ownedCourse(teacherId, courseId);
  await getTeacherCourseClassroom(teacherId, courseId, classroomId);
  const currentScheme = course.currentPublishedAssessmentScheme;
  const [gradebooks, reports, classrooms, surveys] = await Promise.all([
    prisma.courseGradebook.findMany({
      where: {
        courseId,
        course: { teacherId },
        classroom: evaluationClassroom(teacherId,courseId),
        ...(classroomId?{classroomId}:{}),
        schemeId: { in: currentScheme ? [currentScheme.id] : [] },
      },
      include: {
        classroom: {
          select: {
            id: true,
            name: true,
            memberships: {
              where: { status: MembershipStatus.ACTIVE },
              select: {
                studentId: true,
                student: {
                  select: {
                    profile: {
                      select: { displayName: true, studentNo: true },
                    },
                  },
                },
              },
            },
          },
        },
        scheme: {
          select: {
            versionNumber: true,
            sourcePublishedSyllabusStructureId: true,
            sourcePublishedSyllabusStructure: {
              select: { id: true, versionNumber: true, structureJson: true },
            },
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
        currentPublication: {
          select: { id: true, versionNumber: true, publishedAt: true },
        },
        outcomeAttainmentRuns: {
          orderBy: { versionNumber: "desc" },
          select: {
            id: true,
            versionNumber: true,
            gradebookPublicationId: true,
            calculatedAt: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.courseQualityReport.findMany({
      where: { courseId, ...(classroomId ? { classroomId } : {}) },
      orderBy: { versionNumber: "desc" },
      select: {
        id: true,
        versionNumber: true,
        sourceType: true,
        classroom: { select: { id: true, name: true } },
        status: true,
        reviewStatus: true,
        aiStatus: true,
        statisticsSnapshotJson: true,
        narrativeSnapshotJson: true,
        sourceSnapshotJson: true,
        reviewedNarrativeJson: true,
        reviewedAt: true,
        reviewComment: true,
        createdAt: true,
        backgroundJob: {
          select: { status: true, progress: true, errorCode: true },
        },
      },
    }),
    prisma.classroom.findMany({
      where: {
        ...evaluationClassroom(teacherId,courseId),
        ...(classroomId ? { id: classroomId } : {}),
      },
      select: { id: true, name: true },
      orderBy: [{ name: "asc" }, { id: "asc" }],
    }),
    prisma.courseSurvey.findMany({
      where: {
        courseId,
        classroom: evaluationClassroom(teacherId,courseId),
        ...(classroomId?{classroomId}:{}),
        status: "CLOSED",
        summaryRevisions: { some: {} },
      },
      select: { id: true, title: true, classroomId: true },
      orderBy: [{ closedAt: "desc" }, { id: "asc" }],
    }),
  ]);
  const gradebookIds = gradebooks.map((book) => book.id);
  const gradeStates = gradebookIds.length
    ? await prisma.studentCourseGradeState.findMany({
        where: { gradebookId: { in: gradebookIds } },
        select: {
          gradebookId: true,
          studentId: true,
          revisions: {
            orderBy: { revisionNumber: "desc" },
            take: 1,
            select: {
              effectiveStatus: true,
              effectiveScore: true,
              componentResultsJson: true,
            },
          },
        },
      })
    : [];
  const statesByBookId = new Map<string, typeof gradeStates>();
  for (const state of gradeStates) {
    const bucket = statesByBookId.get(state.gradebookId) ?? [];
    bucket.push(state);
    statesByBookId.set(state.gradebookId, bucket);
  }
  const structure = parsedSyllabus(course.currentPublishedSyllabusStructure);
  const historyOptions = await categoryHistoryOptions(
    teacherId,
    course.questionCategoryId,
  );
  return {
    historyOptions,
    currentSchemeId: currentScheme?.id ?? null,
    gradebooks: gradebooks.map(({ scheme, classroom, ...book }) => {
      const syllabus = scheme.sourcePublishedSyllabusStructure;
      const structure = parsedSyllabus(syllabus);
      const activeStudentIds = new Set(
        classroom.memberships.map((m) => m.studentId),
      );
      const bookStates = (statesByBookId.get(book.id) ?? []).filter((s) =>
        activeStudentIds.has(s.studentId),
      );
      const scores: number[] = [];
      let specialOrMissingCount = 0;
      const liveInputs: Array<{
        studentId: string;
        components: LiveStudentGradePreview["components"];
      }> = [];
      const componentNameById = new Map(
        scheme.components.map((c) => [c.id, c.name]),
      );
      const statusLabelMap: Record<string, string> = {
        NOT_ENTERED: "待补分",
        ABSENT: "缺考",
        DEFERRED: "缓考",
        LEAVE: "请假",
        EXEMPT: "免修",
        CHEATING: "违纪/作弊",
        OTHER: "异常",
      };
      const memberById = new Map(
        classroom.memberships.map((m) => [
          m.studentId,
          {
            studentId: m.studentId,
            studentNo: m.student.profile?.studentNo ?? "",
            studentName: m.student.profile?.displayName ?? "未命名学生",
          },
        ]),
      );
      const stateByStudentId = new Map(bookStates.map((s) => [s.studentId, s]));
      const anomalyStudents: Array<{
        studentId: string;
        studentNo: string;
        studentName: string;
        reasons: string[];
      }> = [];
      for (const st of bookStates) {
        const rev = st.revisions[0];
        if (!rev) continue;
        const memberInfo = memberById.get(st.studentId);
        const reasons: string[] = [];
        if (
          rev.effectiveStatus === GradeValueStatus.SCORED &&
          rev.effectiveScore !== null
        ) {
          const num = Number(rev.effectiveScore);
          if (Number.isFinite(num)) scores.push(reportTotal(num));
        } else {
          specialOrMissingCount += 1;
          reasons.push(
            `总评: ${statusLabelMap[rev.effectiveStatus] ?? "待补分"}`,
          );
        }
        const rawComps = Array.isArray(rev.componentResultsJson)
          ? (rev.componentResultsJson as Array<{
              componentId?: string;
              status?: string;
              score?: string | null;
            }>)
          : [];
        const compMap: LiveStudentGradePreview["components"] = {};
        for (const item of rawComps) {
          if (typeof item.componentId !== "string") continue;
          const num =
            item.score !== null && item.score !== undefined
              ? Number(item.score)
              : Number.NaN;
          const status =
            item.status === "COMPLETE" || item.status === "EXEMPT"
              ? item.status
              : "INCOMPLETE";
          compMap[item.componentId] = {
            componentId: item.componentId,
            status,
            score: Number.isFinite(num) ? num : null,
            displayScore: Number.isFinite(num) ? roundHalfUp(num, 2) : null,
          };
          if (status !== "COMPLETE") {
            const compName =
              componentNameById.get(item.componentId) ?? "考核项";
            reasons.push(
              `${compName}: ${status === "EXEMPT" ? "免修" : "待补分/缺项"}`,
            );
          }
        }
        if (reasons.length > 0 && memberInfo) {
          anomalyStudents.push({
            ...memberInfo,
            reasons: Array.from(new Set(reasons)),
          });
        }
        liveInputs.push({ studentId: st.studentId, components: compMap });
      }
      for (const [studentId, memberInfo] of memberById) {
        if (!stateByStudentId.has(studentId)) {
          anomalyStudents.push({
            ...memberInfo,
            reasons: ["尚未录入分项成绩"],
          });
        }
      }
      anomalyStudents.sort((a, b) =>
        (a.studentNo || a.studentName).localeCompare(
          b.studentNo || b.studentName,
          "zh-CN",
        ),
      );
      const unenteredCount = Math.max(
        0,
        activeStudentIds.size - bookStates.length,
      );
      const missingCount = specialOrMissingCount + unenteredCount;
      const outcomeResult = computeLiveGradebookOutcomes({
        sourcePublishedSyllabusStructureId:
          scheme.sourcePublishedSyllabusStructureId,
        components: scheme.components.map((c) => ({
          id: c.id,
          code: c.code,
          name: c.name,
          weight: c.weight.toString(),
          enabled: c.enabled,
        })),
        outcomes: scheme.outcomes.map((o) => ({
          id: o.id,
          code: o.code,
          title: o.title,
          attainmentThreshold: o.attainmentThreshold.toString(),
        })),
        mappings: scheme.publishedAssessmentOutcomeMappings.map((m) => ({
          componentId: m.componentId,
          outcomeId: m.outcomeId,
          allocationRate: m.allocationRate.toString(),
        })),
        students: liveInputs,
      });
      return {
        ...book,
        classroom: { id: classroom.id, name: classroom.name },
        scheme: {
          versionNumber: scheme.versionNumber,
          publishedSyllabusVersion: syllabus?.versionNumber ?? null,
        },
        surveyTargets: (scheme.outcomes.length
          ? scheme.outcomes
          : syllabusOnlyOutcomes(structure)
        ).map(({ code, title }) => ({ code, title })),
        gradeSummary: {
          total: activeStudentIds.size,
          scores,
          missing: missingCount,
          differences: 0,
          anomalyStudents,
          hasGrades:
            scores.length > 0 ||
            liveInputs.some((i) =>
              Object.values(i.components).some((c) => c.score !== null),
            ),
          weights: scheme.components
            .map((c) => `${c.name}${Number(c.weight)}%`)
            .join(" · "),
          outcomes: outcomeResult.outcomes.map((o) => ({
            code: o.displayLabel,
            sourceCode: o.code,
            title: o.title,
            attainmentIndex: o.attainmentIndex,
            attained: o.attained,
          })),
        },
        syllabusDefaults: {
          gradeComposition: structure
            ? buildGradeComposition(
                structure.assessments
                  .filter((item) => item.weight !== null)
                  .map((item) => ({
                    name: item.name,
                    weight: Number(item.weight) / 100,
                  })),
              )
            : "",
          ...resolvedMetadata(
            {
              courseNature: "",
              credits: 0,
              majorClass: "",
              college: "",
              major: "",
              teachingMethodDetails: "",
              scoringCriteria: "",
            },
            structure,
            classroom.name,
          ),
        },
      };
    }),
    classrooms,
    surveys,
    reports: (() => {
      const mapped = reports.map(
        ({ sourceSnapshotJson, statisticsSnapshotJson, ...report }) => {
          const source =
            qualityReportSourceSnapshotSchema.safeParse(sourceSnapshotJson);
          const resolvedClassroom = source.success
            ? source.data.classroom
            : report.classroom;
          return {
            ...report,
            reviewStats: reviewStats(statisticsSnapshotJson),
            courseName: source.success ? source.data.course.name : "课程报告",
            classroom: resolvedClassroom,
            templateName: source.success
              ? (source.data.reportTemplate?.name ??
                DEFAULT_REPORT_TEMPLATE_NAME)
              : DEFAULT_REPORT_TEMPLATE_NAME,
          };
        },
      );
      return withClassroomVersions(mapped);
    })(),
    metadataDefaults: {
      gradeComposition: structure
        ? buildGradeComposition(
            structure.assessments
              .filter((item) => item.weight !== null)
              .map((item) => ({
                name: item.name,
                weight: Number(item.weight) / 100,
              })),
          )
        : "",
      ...resolvedMetadata(
        {
          courseNature: "",
          credits: 0,
          majorClass: "",
          college: "",
          major: "",
          teachingMethodDetails: "",
          scoringCriteria: "",
        },
        structure,
        "",
      ),
      publishedSyllabusVersion:
        course.currentPublishedSyllabusStructure?.versionNumber ?? null,
    },
  };
}

export async function downloadTeacherQualityReport(
  teacherId: string,
  courseId: string | null,
  reportId: string,
  artifact: "draft-docx" | "docx" | "xlsx" | "xlsx-basic",
  context: AuditRequestContext,
) {
  const report = await prisma.courseQualityReport.findFirst({
    where: {
      id: reportId,
      courseId,
      ...(courseId === null
        ? { requestedById: teacherId }
        : { course: { teacherId } }),
    },
  });
  if (!report || report.status !== QualityReportStatus.SUCCEEDED)
    throw new ResourceNotFoundError("报告文件不存在。");
  if (
    artifact === "docx" &&
    report.reviewStatus !== QualityReportReviewStatus.APPROVED
  )
    throw new QualityReportOperationError(
      "请先完成人工审核，再下载正式 DOCX。",
      409,
      "QUALITY_REPORT_REVIEW_REQUIRED",
    );
  const storageKey =
    artifact === "docx"
      ? report.approvedDocxStorageKey
      : artifact === "draft-docx"
        ? report.docxStorageKey
        : report.workbookStorageKey;
  const fileName =
    artifact === "docx"
      ? report.approvedDocxFileName
      : artifact === "draft-docx"
        ? report.docxFileName
        : report.workbookFileName;
  if (!storageKey || !fileName)
    throw new ResourceNotFoundError("报告文件不存在。");
  const data =
    artifact === "xlsx-basic"
      ? buildGradeWorkbook(
          qualityReportSourceSnapshotSchema.parse(report.sourceSnapshotJson),
          "basic",
        )
      : await getStorageService().read(storageKey);
  await prisma.$transaction((transaction) =>
    writeGovernanceAuditLog(transaction, {
      actorId: teacherId,
      action: AuditAction.QUALITY_REPORT_DOWNLOADED,
      targetType: AuditTargetType.QUALITY_REPORT,
      targetId: reportId,
      summary: `下载课程教学质量报告${artifact === "docx" ? "正式 DOCX" : artifact === "draft-docx" ? "AI 审核稿 DOCX" : "成绩工作簿"}`,
      beforeData: null,
      afterData: { artifact, versionNumber: report.versionNumber },
      context,
    }),
  );
  return {
    data,
    fileName:
      artifact === "xlsx-basic"
        ? fileName.replace(/\.xlsx$/iu, "（不含课程目标达成度）.xlsx")
        : fileName,
  };
}
