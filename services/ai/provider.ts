import type { ShortAnswerInput } from "@/services/assignments/short-answer-grading";
import type { LearningAssistantInput } from "@/services/learning-assistant/schemas";
import type { StudentAnalysisInput } from "@/services/ai/schemas";
import type { SyllabusParseInput } from "@/services/syllabus-parsing/schemas";
import type { KnowledgeGraphStructure } from "@/services/knowledge-graph/schemas";
import type { QuestionMappingAIInput } from "@/services/question-mapping/schemas";
import type { SelfReflectionAIInput } from "@/services/self-reflections/schemas";
import type { QualityReportAIInput } from "@/services/quality-reports/schemas";
import type { ReportFigureTypesInput } from "@/services/quality-reports/figure-spec";
import type {
  QuestionGenerationAIInput,
  QuestionGenerationReviewInput,
} from "@/services/ai-question-generation/schemas";
import type { ExamPaperAIInput } from "@/services/exams/paper-ai";
import type { QuestionObjectiveAIInput } from "@/services/question-objectives/schemas";

import type { AssemblyProviderInput } from "@/services/assignments/editor-assistance-schemas";
import type { CourseRecommendationFocusInput } from "@/services/course-recommendations/reason-focus";
import type { CourseCatalogAIInput } from "@/services/question-course-categories/catalog-schemas";
import type { ProgrammingCodeScoreInput } from "@/services/programming-scoring/schemas";

export interface AIProviderOptions {
  signal: AbortSignal;
  validationError?: string;
}

export interface AIProviderResponse {
  content: unknown;
  requestId: string | null;
  finishReason: string | null;
  parseBranch?: string;
  usage: {
    promptTokens: number | null;
    completionTokens: number | null;
    totalTokens: number | null;
  };
  responseLength: number;
}

export type AIEndpointType = "chat-completions" | "responses";
export type AIThinkingMode = "enabled" | "disabled";

export type AIProviderErrorCode =
  | "PROVIDER_NOT_CONFIGURED"
  | "PROVIDER_UNAUTHORIZED"
  | "PROVIDER_FORBIDDEN"
  | "PROVIDER_MODEL_NOT_FOUND"
  | "PROVIDER_RATE_LIMITED"
  | "PROVIDER_LOCAL_QUOTA_EXCEEDED"
  | "PROVIDER_TIMEOUT"
  | "PROVIDER_HTTP_ERROR"
  | "PROVIDER_EMPTY_RESPONSE"
  | "PROVIDER_UNREADABLE_RESPONSE"
  | "PROVIDER_BAD_RESPONSE"
  | "PROVIDER_SCHEMA_INVALID"
  | "PROVIDER_UNAVAILABLE";

export interface AIProviderErrorMetadata {
  provider?: string;
  model?: string;
  endpointType?: AIEndpointType;
  httpStatus?: number | null;
  contentType?: string | null;
  requestId?: string | null;
  parseBranch?: string | null;
  responseSummary?: string;
}

export class AIProviderRequestError extends Error {
  constructor(
    message: string,
    readonly code: AIProviderErrorCode,
    readonly requestId: string | null = null,
    readonly metadata: AIProviderErrorMetadata = {},
  ) {
    super(message);
    this.name = "AIProviderRequestError";
  }
}

export interface AIProvider {
  readonly name: string;
  readonly model: string;
  healthCheck?(): Promise<void>;

  analyzeStudentPerformance(
    input: StudentAnalysisInput,
    options: AIProviderOptions,
  ): Promise<unknown>;

  parseSyllabus(
    input: SyllabusParseInput,
    options: AIProviderOptions,
  ): Promise<unknown>;

  extractCourseCatalog?(
    input: CourseCatalogAIInput,
    options: AIProviderOptions,
  ): Promise<unknown>;

  inferKnowledgeGraphRelations?(
    input: KnowledgeGraphStructure,
    options: AIProviderOptions,
  ): Promise<unknown>;

  mapQuestionsToConcepts?(
    input: QuestionMappingAIInput,
    options: AIProviderOptions,
  ): Promise<unknown>;

  answerCourseLearningQuestion?(
    input: LearningAssistantInput,
    options: AIProviderOptions,
  ): Promise<unknown>;
  readonly supportsCourseLearningStream?: boolean;
  streamCourseLearningQuestion?(
    input: LearningAssistantInput,
    options: AIProviderOptions & { onText: (text: string) => Promise<void> },
  ): Promise<void>;

  structureSelfReflection?(
    input: SelfReflectionAIInput,
    options: AIProviderOptions,
  ): Promise<unknown>;

  selectTeachingIssues?(
    sentences: string[],
    options: AIProviderOptions,
  ): Promise<unknown>;

  writeQualityReportNarrative?(
    input: QualityReportAIInput,
    options: AIProviderOptions,
  ): Promise<unknown>;

  /** 看模板图位的原图，判断每个图位该画哪种图表。 */
  diagnoseCourse?(input: string, options: AIProviderOptions): Promise<unknown>;
  identifyGradeColumns?(input: string, options: AIProviderOptions): Promise<unknown>;
  inferReportFigureTypes?(
    input: ReportFigureTypesInput,
    options: AIProviderOptions,
  ): Promise<unknown>;

  assembleAssignment?(
    input: AssemblyProviderInput,
    options: AIProviderOptions,
  ): Promise<unknown>;

  classifyTeacherEvaluationIntent?(
    terms: readonly string[],
    options: AIProviderOptions,
  ): Promise<unknown>;

  classifyTeacherAssistantTopic?(
    terms: readonly string[],
    options: AIProviderOptions,
  ): Promise<unknown>;

  chooseCourseRecommendationReasonFocus?(
    input: CourseRecommendationFocusInput,
    options: AIProviderOptions,
  ): Promise<unknown>;

  generateQuestions?(
    input: QuestionGenerationAIInput,
    options: AIProviderOptions,
  ): Promise<unknown>;

  reviewGeneratedQuestions?(
    input: QuestionGenerationReviewInput,
    options: AIProviderOptions,
  ): Promise<unknown>;

  parseExamPaper?(
    input: ExamPaperAIInput,
    options: AIProviderOptions,
  ): Promise<unknown>;

  gradeShortAnswer?(
    input: ShortAnswerInput,
    options: AIProviderOptions,
  ): Promise<unknown>;

  classifyQuestionObjective?(
    input: QuestionObjectiveAIInput,
    options: AIProviderOptions,
  ): Promise<unknown>;

  scoreProgrammingCode?(
    input: ProgrammingCodeScoreInput,
    options: AIProviderOptions,
  ): Promise<unknown>;
}
