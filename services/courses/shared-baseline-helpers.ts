import { createHash } from "node:crypto";
import { NotificationPriority } from "@prisma/client";

import type { SharedAssessmentComponentSummary } from "@/services/courses/shared-baseline-types";

function stableValue(value: unknown): unknown {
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

function sha256Json(value: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(stableValue(value)))
    .digest("hex");
}

export function canonicalJsonContentEqual(
  left: unknown,
  right: unknown,
): boolean {
  return sha256Json(left) === sha256Json(right);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * 归一化考核方案核心业务内容指纹（目标、考核项目、权重、满分、来源类型与目标映射），
 * 忽略易变的原文引用或提示文字，用于判断后续教师是否对共享考核方案做过个性化修改。
 */
export function assessmentSchemeContentFingerprint(
  structureJson: unknown,
): string {
  const root = asRecord(structureJson);
  const outcomes = asArray(root?.outcomes)
    .map((item) => {
      const record = asRecord(item);
      return {
        code: asString(record?.code),
        title: asString(record?.title),
        description: asString(record?.description),
        attainmentThreshold: asNumber(record?.attainmentThreshold),
        sortOrder: asNumber(record?.sortOrder),
      };
    })
    .sort((left, right) => left.code.localeCompare(right.code));

  const components = asArray(root?.components)
    .map((item) => {
      const record = asRecord(item);
      const mappings = asArray(record?.mappings)
        .map((mapping) => {
          const m = asRecord(mapping);
          return {
            objectiveCode: asString(m?.objectiveCode),
            allocationRate: asNumber(m?.allocationRate),
          };
        })
        .sort((left, right) =>
          left.objectiveCode.localeCompare(right.objectiveCode),
        );
      return {
        code: asString(record?.code),
        name: asString(record?.name),
        type: asString(record?.type),
        fullScore: asNumber(record?.fullScore),
        weight: asNumber(record?.weight),
        sourceType: asString(record?.sourceType),
        platformDataMode: asString(record?.platformDataMode),
        enabled: record?.enabled !== false,
        assignmentAggregationConfirmed:
          record?.assignmentAggregationConfirmed === true,
        mappings,
      };
    })
    .sort((left, right) => left.code.localeCompare(right.code));

  return sha256Json({ outcomes, components });
}

export function summarizeSyllabusStructure(structureJson: unknown): {
  objectiveCount: number;
  chapterCount: number;
  assessmentCount: number;
} {
  const root = asRecord(structureJson);
  return {
    objectiveCount: asArray(root?.objectives).length,
    chapterCount: asArray(root?.chapters).length,
    assessmentCount: asArray(root?.assessments).length,
  };
}

export function summarizeAssessmentStructure(structureJson: unknown): {
  components: SharedAssessmentComponentSummary[];
  componentSummary: string;
} {
  const root = asRecord(structureJson);
  const components: SharedAssessmentComponentSummary[] = [];
  for (const item of asArray(root?.components)) {
    const record = asRecord(item);
    if (!record || record.enabled === false) continue;
    const name = asString(record.name);
    const weight = asNumber(record.weight);
    if (!name || weight === null) continue;
    components.push({ name, weight });
  }
  const componentSummary = components
    .map((item) => {
      const percent = Math.round(item.weight * 100) / 100;
      return `${item.name} ${percent}%`;
    })
    .join(" · ");
  return {
    components,
    componentSummary: componentSummary || "已完成权重配置",
  };
}

export function summarizeKnowledgeGraphStructure(structureJson: unknown): {
  chapterCount: number;
  knowledgePointCount: number;
  edgeCount: number;
} {
  const root = asRecord(structureJson);
  const nodes = asArray(root?.nodes);
  let chapterCount = 0;
  let knowledgePointCount = 0;
  for (const item of nodes) {
    const record = asRecord(item);
    const type = asString(record?.type);
    if (type === "CHAPTER") chapterCount += 1;
    else if (type === "KNOWLEDGE_POINT") knowledgePointCount += 1;
  }
  return {
    chapterCount,
    knowledgePointCount,
    edgeCount: asArray(root?.edges).length,
  };
}

export function extractMaxPageFromSyllabusStructure(
  structureJson: unknown,
): number {
  let maxPage = 1;
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    const record = asRecord(value);
    if (!record) return;
    if (Array.isArray(record.sourceRefs)) {
      for (const ref of record.sourceRefs) {
        const refRecord = asRecord(ref);
        const page = asNumber(refRecord?.page);
        if (page !== null && Number.isInteger(page) && page > maxPage) {
          maxPage = page;
        }
      }
    }
    Object.values(record).forEach(visit);
  };
  visit(structureJson);
  return maxPage;
}

export function resolveSyllabusMetadataForSharedImport(
  sourceMetadata: unknown,
  structureJson: unknown,
): Record<string, unknown> {
  const record = asRecord(sourceMetadata);
  const existingPageCount = asNumber(record?.pageCount);
  if (
    record &&
    existingPageCount !== null &&
    Number.isInteger(existingPageCount) &&
    existingPageCount > 0
  ) {
    return record;
  }
  return {
    ...(record ?? {}),
    pageCount: extractMaxPageFromSyllabusStructure(structureJson),
  };
}

export type AssessmentAutoSyncDecision =
  | { action: "AUTO_SYNC" }
  | {
      action: "NOTIFY_CUSTOMIZED";
      reason: "GRADEBOOK_EXISTS" | "CUSTOMIZED_WEIGHTS" | "INDEPENDENT_SCHEME";
    };

export function decideAssessmentAutoSync(input: {
  targetSharedFromSchemeId: string | null;
  targetStructureJson: unknown;
  sourceBaseStructureJson: unknown | null;
  hasGradebooks: boolean;
}): AssessmentAutoSyncDecision {
  if (input.hasGradebooks) {
    return { action: "NOTIFY_CUSTOMIZED", reason: "GRADEBOOK_EXISTS" };
  }
  if (!input.targetSharedFromSchemeId || !input.sourceBaseStructureJson) {
    return { action: "NOTIFY_CUSTOMIZED", reason: "INDEPENDENT_SCHEME" };
  }
  const targetFp = assessmentSchemeContentFingerprint(
    input.targetStructureJson,
  );
  const baseFp = assessmentSchemeContentFingerprint(
    input.sourceBaseStructureJson,
  );
  if (targetFp !== baseFp) {
    return { action: "NOTIFY_CUSTOMIZED", reason: "CUSTOMIZED_WEIGHTS" };
  }
  return { action: "AUTO_SYNC" };
}

export function buildSharedAssetSyncNotification(input: {
  assetType: "syllabus" | "assessment" | "graph";
  mode: "AUTO_SYNCED" | "CUSTOMIZED_PROTECTED";
  courseName: string;
  targetCourseId: string;
  updaterName: string;
  sourceVersionNumber: number;
  targetVersionNumber?: number;
  sourceAssetId: string;
  extraSummary?: string;
  protectedReason?:
    "GRADEBOOK_EXISTS" | "CUSTOMIZED_WEIGHTS" | "INDEPENDENT_SCHEME";
}): {
  title: string;
  content: string;
  priority: NotificationPriority;
  actionUrl: string;
  deduplicationKey: string;
} {
  const pathSegment =
    input.assetType === "syllabus"
      ? "syllabus"
      : input.assetType === "assessment"
        ? "assessment-scheme"
        : "knowledge-graph";
  const assetLabel =
    input.assetType === "syllabus"
      ? "教学大纲"
      : input.assetType === "assessment"
        ? "考核方案"
        : "知识图谱";
  const actionUrl = `/teacher/courses/${input.targetCourseId}/${pathSegment}`;

  if (input.mode === "CUSTOMIZED_PROTECTED") {
    const reasonText =
      input.protectedReason === "GRADEBOOK_EXISTS"
        ? "您的课程已建立关联形成性评价数据"
        : "您已自定义了本课程考核方案";
    const summaryTail = input.extraSummary
      ? `（新版构成：${input.extraSummary}）`
      : "";
    return {
      title:
        `《${input.courseName}》共享${assetLabel}有新版（未自动覆盖）`.slice(
          0,
          100,
        ),
      content: `${input.updaterName}发布了同校共享${assetLabel}第 ${input.sourceVersionNumber} 版${summaryTail}。由于${reasonText}，系统已保留您的当前版本未自动覆盖；您可前往工作区查看差异并决定是否载入采用。`,
      priority: NotificationPriority.IMPORTANT,
      actionUrl,
      deduplicationKey: `shared-notify:${input.assetType}:${input.sourceAssetId}:${input.targetCourseId}`,
    };
  }

  const versionText = input.targetVersionNumber
    ? `并自动追加同步为本课第 ${input.targetVersionNumber} 版`
    : "并已同步更新本课生效版本";
  const summaryTail = input.extraSummary ? `（${input.extraSummary}）` : "";
  return {
    title: `《${input.courseName}》共享${assetLabel}已更新`.slice(0, 100),
    content: `${input.updaterName}发布了同校共享${assetLabel}第 ${input.sourceVersionNumber} 版${summaryTail}，系统已为您${versionText}。历史版本、已发布作业快照与成绩记录均完整保留，您可随时前往核对或修订。`,
    priority: NotificationPriority.NORMAL,
    actionUrl,
    deduplicationKey: `shared-sync:${input.assetType}:${input.sourceAssetId}:${input.targetCourseId}`,
  };
}
