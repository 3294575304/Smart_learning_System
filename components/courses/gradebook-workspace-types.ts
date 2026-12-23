import type { AssignmentCategoryValue } from "@/services/assignments/category";

export type Revision = {
  revisionNumber: number;
  status: string;
  score: string | null;
};

export type Item = {
  enabled: boolean;
  id: string;
  name: string;
  maxScore: string;
  itemWeight?: string;
  sourceKey?: string;
  sourceType: string;
  componentId: string;
  entries: Array<{ studentId: string; revisions: Revision[] }>;
};

export type Student = {
  id: string;
  studentNo: string | null;
  displayName: string;
  importedComponentScores?: Record<string, string>;
  latestGrade: {
    calculationRuleVersion: string;
    calculatedScore: string | null;
    componentResultsJson?: Array<{
      componentId: string;
      score: string | null;
      status: string;
    }>;
    effectiveStatus: string;
    effectiveScore: string | null;
  } | null;
};

export type Workspace = {
  publicationMatchesDraft: boolean;
  gradebook: {
    id: string;
    course: { id?: string; name: string; courseNo?: string; term?: string };
    classroom: { id: string; name: string; courseId: string | null };
    scheme: {
      structureJson?: {
        components?: Array<{ code: string; attendancePercent?: number }>;
      };
      id?: string;
      versionNumber?: number;
      sourcePublishedSyllabusStructureId?: string | null;
      components: Array<{
        id: string;
        code?: string;
        name: string;
        enabled: boolean;
        sourceType: string;
        platformDataMode: string | null;
        type: string;
        weight: string;
        fullScore?: string;
      }>;
      outcomes?: Array<{
        id: string;
        code: string;
        title: string;
        attainmentThreshold: string;
      }>;
      publishedAssessmentOutcomeMappings?: Array<{
        componentId: string;
        outcomeId: string;
        allocationRate: string;
      }>;
    };
  };
  items: Item[];
  currentGradeSources: string[];
  students: Student[];
  assignments: Array<{
    id: string;
    title: string;
    status: string;
    examSession: { type: string } | null;
    category: AssignmentCategoryValue;
    categoryNeedsReview: boolean;
    syncBlockedReasons: Record<string, string | null>;
    legacyBindingWarning: boolean;
  }>;
  currentPublication: {
    id?: string;
    versionNumber: number;
    publishedAt: string;
  } | null;
  hasOutcomeAttainment: boolean;
  navigationContext?: {
    courses: Array<{
      id: string;
      name: string;
      courseNo: string;
      term: string;
      primaryGradebookId: string | null;
    }>;
    siblingClassrooms: Array<{
      classroomId: string;
      classroomName: string;
      studentCount: number;
      gradebookId: string | null;
      publishedVersion: number | null;
      canCreate: boolean;
      expectedSchemeId: string | null;
    }>;
  };
};

export type SourceGroupId =
  | "regular"
  | "courseAssignment"
  | "courseExperiment"
  | "midterm"
  | "final";
export type MultiSourceGroupId = "courseAssignment" | "courseExperiment";
export type SingleSourceGroupId = Exclude<SourceGroupId, MultiSourceGroupId>;
export type SourceSelections = Record<SingleSourceGroupId, string> &
  Record<MultiSourceGroupId, string[]>;

export type PlatformSyncSource = {
  assignmentId: string;
  componentId: string;
  title: string;
  typeLabel: string;
};

export type PlatformSyncSourceGroup = {
  id: SourceGroupId;
  label: string;
  items: PlatformSyncSource[];
};

export type SyncableComponent =
  Workspace["gradebook"]["scheme"]["components"][number];

export type DraftCellEdit = {
  targetType: "item" | "new-component";
  targetId: string; // gradeItemId or componentId
  studentId: string;
  status: string;
  score: string;
};

export function isMultiSourceGroup(
  id: SourceGroupId,
): id is MultiSourceGroupId {
  return id === "courseAssignment" || id === "courseExperiment";
}

export function supportsPlatformAssignmentSync(component: SyncableComponent) {
  return (
    component.sourceType === "PLATFORM_ASSIGNMENT" ||
    (component.sourceType === "PLATFORM_DATA" &&
      ["ASSIGNMENT", "BOTH"].includes(component.platformDataMode ?? ""))
  );
}

export const statusOptions = [
  ["SCORED", "数值成绩"],
  ["NOT_ENTERED", "尚未录入"],
  ["ABSENT", "缺考"],
  ["DEFERRED", "缓考"],
  ["LEAVE", "请假"],
  ["EXEMPT", "免修"],
  ["CHEATING", "作弊"],
  ["OTHER", "其他"],
] as const;

export const QUICK_PILL_STATUSES = [
  ["SCORED", "计分"],
  ["ABSENT", "缺考"],
  ["DEFERRED", "缓考"],
  ["EXEMPT", "免修"],
  ["LEAVE", "请假"],
] as const;

export async function requestJson(url: string, init?: RequestInit) {
  const response = await fetch(url, init);
  const payload = (await response.json()) as {
    success: boolean;
    data?: unknown;
    error?: string;
  };
  if (!response.ok || !payload.success)
    throw new Error(payload.error ?? "请求失败。");
  return payload.data;
}
