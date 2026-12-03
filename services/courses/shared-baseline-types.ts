export interface SharedAssetLocalLink {
  isFromShared: boolean;
  matchesLatestShared: boolean;
  hasLocalContent: boolean;
  hasPublished: boolean;
}

export interface SharedSyllabusSummary {
  structureId: string;
  syllabusId: string;
  versionNumber: number;
  sourceCourseId: string;
  sourceCourseName: string;
  sourceTerm: string;
  teacherName: string;
  originalFileName: string;
  updatedAt: string;
  objectiveCount: number;
  chapterCount: number;
  assessmentCount: number;
  localLink?: SharedAssetLocalLink;
}

export interface SharedAssessmentComponentSummary {
  name: string;
  weight: number;
}

export interface SharedAssessmentSummary {
  schemeId: string;
  versionNumber: number;
  sourceCourseId: string;
  sourceCourseName: string;
  sourceTerm: string;
  teacherName: string;
  updatedAt: string;
  componentSummary: string;
  components: SharedAssessmentComponentSummary[];
  localLink?: SharedAssetLocalLink;
}

export interface SharedKnowledgeGraphSummary {
  graphVersionId: string;
  versionNumber: number;
  sourceCourseId: string;
  sourceCourseName: string;
  sourceTerm: string;
  teacherName: string;
  updatedAt: string;
  chapterCount: number;
  knowledgePointCount: number;
  edgeCount: number;
  confirmedBindingCount: number;
  localLink?: SharedAssetLocalLink;
}

export interface CourseCategorySharedSummary {
  categoryId: string;
  categoryName: string;
  courseNo: string | null;
  sharedQuestionCount: number;
  syllabus: SharedSyllabusSummary | null;
  assessment: SharedAssessmentSummary | null;
  knowledgeGraph: SharedKnowledgeGraphSummary | null;
}

export interface CourseSetupSharedAssetHint {
  assetType: "syllabus" | "assessment" | "graph";
  sourceId: string;
  versionNumber: number;
  teacherName: string;
  sourceTerm: string;
  summary: string;
  badgeLabel: string;
}
