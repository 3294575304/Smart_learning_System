import { createHash } from "node:crypto";
import { type ExamType, GradeSourceType, type Prisma } from "@prisma/client";

const examComponentTypes = {
  MIDTERM: "MIDTERM_EXAM",
  FINAL: "FINAL_EXAM",
  REGULAR: "REGULAR_PERFORMANCE",
} as const;

export function examGradeSyncIssue(
  exam: { type: ExamType; cancelledAt: Date | null },
  component: {
    type: string;
    enabled: boolean;
    sourceType: GradeSourceType;
    platformDataMode?: string | null;
  },
) {
  if (exam.cancelledAt) return "已取消考试不能同步成绩";
  const canSyncPlatformAssignments =
    component.sourceType === GradeSourceType.PLATFORM_ASSIGNMENT ||
    (component.sourceType === GradeSourceType.PLATFORM_DATA &&
      ["ASSIGNMENT", "BOTH"].includes(component.platformDataMode ?? ""));
  if (
    exam.type === "REGULAR" &&
    (component.type !== examComponentTypes.REGULAR ||
      !canSyncPlatformAssignments)
  )
    return "平时考试只能同步至包含平台作业的平时表现项目。";
  if (
    component.type !== examComponentTypes[exam.type] ||
    component.sourceType === GradeSourceType.ATTENDANCE ||
    component.sourceType === GradeSourceType.TEMPLATE_IMPORT ||
    !canSyncPlatformAssignments
  )
    return "考核项目与考试类型不匹配。";
  return component.enabled ? null : "考核项目尚未启用，请先确认考核方案。";
}

export function jsonValue(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

export function stableValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, child]) => [key, stableValue(child)]),
    );
  }
  return value;
}

export function gradeFingerprint(value: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(stableValue(value)))
    .digest("hex");
}
