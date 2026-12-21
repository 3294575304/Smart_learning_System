import type { QuestionType, RecommendationStatus } from "@prisma/client";
import { practiceSetEntry, practiceSetStatus, type PracticeSet } from "./types";
export interface PracticeSetRecord {
  id: string;
  status: RecommendationStatus;
  assignedPoints?: { toNumber(): number } | null;
  score?: { toNumber(): number } | null;
  maxScore?: { toNumber(): number } | null;
  programmingAttempts?: Array<{ status: string }>;

  createdAt: Date;
  historicalCourse?: { id: string; name: string } | null;
  courseCycle: {
    course: { id: string; name: string };
    requestSnapshot: unknown;
  } | null;
  conceptSnapshots: Array<{ resolvedNode: { name: string } }>;
  question: {
    status?: string;
    deletedAt?: Date | null;
    title: string;
    type: QuestionType;
    graphBindings?: Array<{ courseId: string; sourceNode: { name: string } }>;
    knowledgePointLinks: Array<{ knowledgePoint: { name: string } }>;
  };
}
export function buildPracticeSet(records: PracticeSetRecord[]): PracticeSet {
  const first = records[0];
  if (!first) throw new Error("练习组不能为空");
  const questions = records.map((record) => ({
    id: record.id,
    title: record.question.title,
    type: record.question.type,
    status: record.status,
    readOnly:
      !["PENDING", "STARTED"].includes(record.status) ||
      (record.question.status !== undefined &&
        record.question.status !== "ACTIVE") ||
      record.question.deletedAt != null,
    assignedPoints: record.assignedPoints?.toNumber() ?? null,
    score: record.score?.toNumber() ?? null,
    maxScore: record.maxScore?.toNumber() ?? null,
    judgingStatus: record.programmingAttempts?.[0]?.status ?? null,
  }));
  const snapshot = first.courseCycle?.requestSnapshot;
  const test =
    snapshot &&
    typeof snapshot === "object" &&
    !Array.isArray(snapshot) &&
    "mode" in snapshot &&
    snapshot.mode === "TEST";
  const recommended =
    !first.courseCycle ||
    (snapshot &&
      typeof snapshot === "object" &&
      "origin" in snapshot &&
      snapshot.origin === "RECENT");
  return {
    kind: recommended ? "recommended" : test ? "test" : "practice",
    id: first.id,
    courseId:
      first.courseCycle?.course.id ?? first.historicalCourse?.id ?? null,
    courseName:
      first.courseCycle?.course.name ?? first.historicalCourse?.name ?? "",
    title: !recommended
      ? test
        ? "章节综合测试"
        : "课程专项练习"
      : "个性化推荐练习",
    generatedAt: first.createdAt.toISOString(),
    status: practiceSetStatus(questions.map((item) => item.status)),
    total: questions.length,
    completed: questions.filter((item) => item.status === "COMPLETED").length,
    entryId: practiceSetEntry(questions),
    questions,
    knowledgePoints: [
      ...new Set(
        records.flatMap((record) =>
          record.conceptSnapshots.length
            ? record.conceptSnapshots.map((entry) => entry.resolvedNode.name)
            : record.question.graphBindings?.some(
                  (b) =>
                    b.courseId ===
                    (first.courseCycle?.course.id ??
                      first.historicalCourse?.id),
                )
              ? record.question.graphBindings
                  .filter(
                    (b) =>
                      b.courseId ===
                      (first.courseCycle?.course.id ??
                        first.historicalCourse?.id),
                  )
                  .map((b) => b.sourceNode.name)
              : record.question.knowledgePointLinks.map(
                  (entry) => entry.knowledgePoint.name,
                ),
        ),
      ),
    ].slice(0, 5),
  };
}
