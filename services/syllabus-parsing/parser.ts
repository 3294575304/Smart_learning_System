import { ZodError } from "zod";

import {
  DEFAULT_SYLLABUS_AI_TIMEOUT_MS,
  SYLLABUS_MAX_AI_ATTEMPTS,
} from "@/services/syllabus-parsing/constants";
import { SyllabusParseOperationError } from "@/services/syllabus-parsing/errors";
import {
  buildDraftMappings,
  findAssessmentGrids,
  mapGridToAssessments,
} from "@/services/syllabus-parsing/assessment-grid";
import { extractObjectiveAssessmentMatrix } from "@/services/syllabus-parsing/objective-assessment-matrix";
import {
  syllabusParseOutputSchema,
  type SyllabusParseInput,
  type SyllabusParseOutput,
} from "@/services/syllabus-parsing/schemas";
import {
  AIProviderRequestError,
  type AIProvider,
  type AIProviderResponse,
} from "@/services/ai/provider";

export type SyllabusErrorPhase = "provider" | "json" | "validation" | "job";

export interface SyllabusAttemptMetrics {
  attempt: number;
  providerRequestId: string | null;
  providerDurationMs: number;
  jsonParseDurationMs: number;
  validationDurationMs: number;
  finishReason: string | null;
  promptTokens: number | null;
  completionTokens: number | null;
  totalTokens: number | null;
  responseLength: number;
  errorPhase: SyllabusErrorPhase | null;
  validationError: string | null;
}

export interface SyllabusParseExecution {
  output: SyllabusParseOutput;
  retryCount: number;
  latencyMs: number;
  attempts: SyllabusAttemptMetrics[];
}

class SourceReferenceValidationError extends Error {}

class ObjectiveTextValidationError extends Error {}

function normalizedQuote(value: string): string {
  return value.replace(/\s+/gu, " ").trim();
}

function canonicalObjectiveText(value: string): string {
  return value.normalize("NFKC").replace(/\s+/gu, "");
}

function verifySourceReferences(
  output: SyllabusParseOutput,
  input: SyllabusParseInput,
) {
  const pageText = new Map(
    input.pages.map((page) => [page.pageNumber, normalizedQuote(page.text)]),
  );
  let unverifiedQuoteCount = 0;
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(visit);
    if (!value || typeof value !== "object") return;
    const record = value as Record<string, unknown>;
    if (Array.isArray(record.sourceRefs)) {
      for (const candidate of record.sourceRefs) {
        if (!candidate || typeof candidate !== "object") continue;
        const source = candidate as Record<string, unknown>;
        const page = typeof source.page === "number" ? source.page : 0;
        const text = pageText.get(page);
        if (!text)
          throw new SourceReferenceValidationError(
            `sourceRefs references missing page ${page}`,
          );
        const quote =
          typeof source.quote === "string"
            ? normalizedQuote(source.quote)
            : null;
        source.verified = quote ? text.includes(quote) : false;
        if (quote && !source.verified) unverifiedQuoteCount += 1;
      }
    }
    Object.values(record).forEach(visit);
  };
  const verified = structuredClone(output);
  visit(verified);
  if (unverifiedQuoteCount > 0) {
    verified.warnings = [
      ...new Set([
        ...verified.warnings,
        `${unverifiedQuoteCount} source quotations could not be verified; review against the PDF.`,
      ]),
    ];
  }
  return verified;
}

function verifyCourseCreditEvidence(
  output: SyllabusParseOutput,
  input: SyllabusParseInput,
): SyllabusParseOutput {
  const explicitCredits = new Set<number>();
  for (const page of input.pages) {
    const text = page.text.normalize("NFKC").replace(/\s+/gu, "");
    for (const match of text.matchAll(/学分(?:为|[:：])?(\d+(?:\.\d+)?)/gu)) {
      explicitCredits.add(Number(match[1]));
    }
  }

  const warnings = new Set(
    output.warnings.filter((warning) => !/未提取到学分/u.test(warning)),
  );
  const [explicitCredit] = explicitCredits;
  if (explicitCredits.size === 1 && explicitCredit !== undefined) {
    if (
      output.courseInfo.credits === null ||
      Math.abs(output.courseInfo.credits - explicitCredit) > 0.000001
    ) {
      warnings.add(`学分已按原文明确标注值校正为 ${explicitCredit}。`);
      return {
        ...output,
        courseInfo: { ...output.courseInfo, credits: explicitCredit },
        warnings: [...warnings],
      };
    }
    return warnings.size === output.warnings.length
      ? output
      : { ...output, warnings: [...warnings] };
  }

  if (explicitCredits.size > 1) {
    warnings.add(
      "原文中发现多个不同的学分数值，已清除自动提取值，请人工核对。",
    );
    return {
      ...output,
      courseInfo:
        output.courseInfo.credits === null
          ? output.courseInfo
          : { ...output.courseInfo, credits: null },
      warnings: [...warnings],
    };
  }

  if (output.courseInfo.credits !== null) {
    warnings.add(
      "原文未找到与“学分”字段直接对应的数值，已清除自动推测值，请人工核对。",
    );
    return {
      ...output,
      courseInfo: { ...output.courseInfo, credits: null },
      warnings: [...warnings],
    };
  }

  return output;
}

function objectiveTitleBefore(
  documentText: string,
  sourceStart: number,
  ordinal: number,
): string | null {
  const prefix = documentText.slice(Math.max(0, sourceStart - 80), sourceStart);
  const match = prefix.match(
    new RegExp(`${ordinal}(?:[.、:：])?([\\p{Script=Han}A-Za-z]{1,12})$`, "u"),
  );
  return match?.[1] ?? null;
}

export function verifyAndEnrichObjectiveTexts(
  output: SyllabusParseOutput,
  input: SyllabusParseInput,
): SyllabusParseOutput {
  let offset = 0;
  const pages = input.pages.map((page) => {
    const text = canonicalObjectiveText(page.text);
    const segment = {
      pageNumber: page.pageNumber,
      start: offset,
      end: offset + text.length,
      text,
    };
    offset = segment.end;
    return segment;
  });
  const documentText = pages.map((page) => page.text).join("");
  output.objectives.forEach((objective, index) => {
    const objectiveText = canonicalObjectiveText(objective.description);
    const sourceStart = documentText.indexOf(objectiveText);
    if (sourceStart < 0) {
      throw new ObjectiveTextValidationError(
        `objectives.${index}.description 必须完整复现 PDF 原文，不得摘要或改写`,
      );
    }
    const sourceEnd = sourceStart + objectiveText.length;
    const sourcePages = pages
      .filter((page) => page.end > sourceStart && page.start < sourceEnd)
      .map((page) => page.pageNumber);
    objective.sourceRefs = sourcePages.map((page) => {
      const existing = objective.sourceRefs.find(
        (reference) => reference.page === page,
      );
      return existing ?? { page, verified: false };
    });
    const sourceTitle = objectiveTitleBefore(
      documentText,
      sourceStart,
      index + 1,
    );
    if (sourceTitle) objective.title = sourceTitle;
  });
  return output;
}

function applyDeterministicWarnings(
  output: SyllabusParseOutput,
): SyllabusParseOutput {
  const warnings = new Set(output.warnings);
  output.forwardAssessmentTable?.warnings.forEach((warning) =>
    warnings.add(warning),
  );
  const weights = output.assessments.map((item) => item.weight);
  if (weights.length > 0 && weights.every((weight) => weight !== null)) {
    const total = weights.reduce<number>(
      (sum, weight) => sum + (weight ?? 0),
      0,
    );
    if (Math.abs(total - 100) > 0.01)
      warnings.add(
        `Assessment weights total ${total}%, not 100%; teacher review required.`,
      );
  }
  if (
    output.assessmentMethod !== "FORWARD_DECOMPOSITION" &&
    output.assessments.length > 0 &&
    output.objectives.length > 0
  ) {
    const expected = output.assessments.length * output.objectives.length;
    const numeric = output.objectiveAssessmentMappings.filter(
      (item) => item.allocationRate !== null,
    ).length;
    if (numeric !== expected) {
      warnings.add(
        `课程目标—考核方式占比仅提取 ${numeric}/${expected} 个数值；生成课程目标达成度前请在大纲审核页补齐。`,
      );
    }
  }
  const { totalHours, theoryHours, practiceHours } = output.courseInfo;
  if (
    totalHours !== null &&
    theoryHours !== null &&
    practiceHours !== null &&
    Math.abs(theoryHours + practiceHours - totalHours) > 0.01
  ) {
    warnings.add(
      "Theory and practice hours do not equal total hours; teacher review required.",
    );
  }
  const practiceItemHours = output.practiceItems.map(
    (item) => item.suggestedHours,
  );
  if (
    practiceHours !== null &&
    practiceItemHours.length > 0 &&
    practiceItemHours.every((hours) => hours !== null)
  ) {
    const itemTotal = practiceItemHours.reduce<number>(
      (sum, hours) => sum + (hours ?? 0),
      0,
    );
    if (Math.abs(itemTotal - practiceHours) > 0.01) {
      warnings.add(
        `Practice item hours total ${itemTotal}, not ${practiceHours}; teacher review required.`,
      );
    }
  }
  if (output.courseInfo.credits === null) {
    warnings.add(
      "未提取到学分；生成教学质量报告前请对照大纲补充并发布审核修订。",
    );
  }
  if (!output.courseInfo.courseNature) {
    warnings.add(
      "未提取到课程性质；生成教学质量报告前请对照大纲补充并发布审核修订。",
    );
  }
  if (!output.courseInfo.teachingCollege) {
    warnings.add("未提取到授课学院；教学质量报告封面需要教师确认学院信息。");
  }
  if (!output.courseInfo.applicableMajors) {
    warnings.add("未提取到适用专业；教学质量报告封面需要教师确认专业信息。");
  }
  return { ...output, warnings: [...warnings] };
}

function mappingKey(objectiveCode: string, assessmentCode: string): string {
  return `${objectiveCode}\u0000${assessmentCode}`;
}

/**
 * Returns the AI matrix only when every assessment is covered by every
 * objective and each column already totals 100 (the publishable contract).
 * Small rounding drift is absorbed by the last objective so downstream
 * validation does not reject an otherwise complete matrix.
 */
function completeMatrixRates(
  output: SyllabusParseOutput,
): Map<string, number> | null {
  if (output.objectives.length === 0 || output.assessments.length === 0) {
    return null;
  }
  const rates = new Map<string, number>();
  for (const mapping of output.objectiveAssessmentMappings) {
    if (mapping.allocationRate === null) continue;
    rates.set(
      mappingKey(mapping.objectiveCode, mapping.assessmentCode),
      mapping.allocationRate,
    );
  }
  for (const assessment of output.assessments) {
    let total = 0;
    for (const objective of output.objectives) {
      const rate = rates.get(mappingKey(objective.code, assessment.code));
      if (rate === undefined) return null;
      total += rate;
    }
    if (Math.abs(total - 100) > 0.5) return null;
    if (Math.abs(total - 100) > 0.000001) {
      const last = output.objectives[output.objectives.length - 1]!;
      rates.set(
        mappingKey(last.code, assessment.code),
        Math.round(
          (rates.get(mappingKey(last.code, assessment.code))! + (100 - total)) *
            100,
        ) / 100,
      );
    }
  }
  return rates;
}

function enrichObjectiveAssessmentMatrix(
  output: SyllabusParseOutput,
  input: SyllabusParseInput,
): SyllabusParseOutput {
  if (
    input.assessmentMethodHint === "FORWARD_DECOMPOSITION" ||
    input.forwardAssessmentTable
  ) {
    const table = input.forwardAssessmentTable;
    const flat = table && table.items.every((item) => item.name === item.group);
    return {
      ...output,
      assessments: flat
        ? table.items.map((item, i) => {
            const prior = output.assessments.find((a) => a.name === item.name);
            return {
              code: `ASSESS-${i + 1}`,
              name: item.name,
              type: prior?.type ?? item.name,
              weight: item.points,
              description: prior?.description ?? null,
              sourceRefs: table.sourceRefs,
            };
          })
        : output.assessments,
      assessmentMethod: "FORWARD_DECOMPOSITION",
      forwardAssessmentTable: input.forwardAssessmentTable,
      objectiveAssessmentMappings: [],
      warnings: input.forwardAssessmentTable
        ? output.warnings
        : [
            ...output.warnings,
            "检测到正向分解考核表，但无法核对完整行列与分值；请对照原文补充，不得按总评成绩估算课程目标。",
          ],
    };
  }

  const warnings = new Set(
    output.warnings.filter(
      // The AI explains why it returned no mapping; once the deterministic
      // reader fills the matrix that explanation only confuses the review page.
      (warning) => !/objectiveAssessmentMappings\s*返回空数组/u.test(warning),
    ),
  );
  const rates = new Map<string, number>();
  const refs = new Map<
    string,
    SyllabusParseOutput["objectiveAssessmentMappings"][number]["sourceRefs"]
  >();
  for (const mapping of output.objectiveAssessmentMappings) {
    if (mapping.allocationRate === null) continue;
    const key = mappingKey(mapping.objectiveCode, mapping.assessmentCode);
    rates.set(key, mapping.allocationRate);
    refs.set(key, mapping.sourceRefs);
  }

  // 1. A syllabus table is the authoritative source: it carries both the column
  // totals and the objective rows, so a column-relative share is exact.
  const best = findAssessmentGrids(input.pages)
    .map((item) => ({
      ...item,
      result: mapGridToAssessments(
        item.grid,
        output.objectives,
        output.assessments,
        item.page,
      ),
    }))
    .filter((item) => item.result.matchedColumns > 0)
    .sort(
      (left, right) => right.result.matchedColumns - left.result.matchedColumns,
    )[0];

  if (best) {
    for (const mapping of best.result.mappings) {
      const key = mappingKey(mapping.objectiveCode, mapping.assessmentCode);
      rates.set(key, mapping.allocationRate);
      refs.set(key, [{ page: best.page, verified: false }]);
    }
    best.result.warnings.forEach((warning) => warnings.add(warning));
  } else {
    // 2. A complete AI matrix only rounds its drift; values stay untouched.
    const complete = completeMatrixRates(output);
    if (complete) {
      for (const [key, value] of complete) rates.set(key, value);
    } else {
      // 3. Percentage matrices on paged PDFs whose text has no table cells.
      const extracted = extractObjectiveAssessmentMatrix(
        input.pages,
        output.objectives.length,
        output.assessments.length,
      );
      if (extracted) {
        const matrixRefs = extracted.sourcePages.map((page, index) => ({
          page,
          ...(index === 0 ? { quote: "课程目标在各考核方式中占比" } : {}),
          verified: false,
        }));
        output.objectives.forEach((objective, objectiveIndex) => {
          output.assessments.forEach((assessment, assessmentIndex) => {
            const value =
              extracted.values[
                objectiveIndex * output.assessments.length + assessmentIndex
              ];
            if (value !== undefined) {
              const key = mappingKey(objective.code, assessment.code);
              rates.set(key, value);
              refs.set(key, matrixRefs);
            }
          });
        });
        warnings.add(
          `已从教学大纲原文第 ${extracted.sourcePages.join("、")} 页百分比矩阵提取课程目标占比。`,
        );
      }
    }
  }

  // 4. Whatever the syllabus never states becomes an explicit even draft, so
  // the review page is never a blank grid the teacher has to start from zero.
  const drafted: string[] = [];
  if (output.objectives.length > 0) {
    for (const assessment of output.assessments) {
      const covered = output.objectives.every((objective) =>
        rates.has(mappingKey(objective.code, assessment.code)),
      );
      if (covered) continue;
      for (const mapping of buildDraftMappings(output.objectives, [assessment])
        .mappings) {
        rates.set(
          mappingKey(mapping.objectiveCode, mapping.assessmentCode),
          mapping.allocationRate,
        );
      }
      drafted.push(assessment.name);
    }
  }
  if (drafted.length > 0) {
    warnings.add(
      `考核方式「${drafted.join("、")}」未能从原文提取课程目标分解，系统已按 ${output.objectives.length} 个课程目标等分生成草稿，请对照大纲核对后再发布。`,
    );
  }

  const mappings = output.objectives.flatMap((objective) =>
    output.assessments.map((assessment) => {
      const key = mappingKey(objective.code, assessment.code);
      return {
        objectiveCode: objective.code,
        assessmentCode: assessment.code,
        allocationRate: rates.get(key) ?? null,
        sourceRefs: refs.get(key) ?? [],
      };
    }),
  );
  if (!mappings.some((mapping) => mapping.allocationRate !== null)) {
    return output;
  }
  const complete = mappings.every((mapping) => mapping.allocationRate !== null);
  return {
    ...output,
    assessmentMethod: "REVERSE_MATRIX",
    objectiveAssessmentMappings: mappings,
    warnings: complete
      ? [...warnings].filter(
          // The model reported the gap before this reader filled the matrix;
          // keeping that note next to a complete grid contradicts itself.
          (warning) => !/仅提取\s*\d+\/\d+\s*个数值/u.test(warning),
        )
      : [...warnings],
  };
}

function responseEnvelope(raw: unknown): AIProviderResponse {
  if (raw && typeof raw === "object" && "content" in raw && "usage" in raw)
    return raw as AIProviderResponse;
  const responseLength =
    typeof raw === "string" ? raw.length : (JSON.stringify(raw)?.length ?? 0);
  return {
    content: raw,
    requestId: null,
    finishReason: null,
    usage: { promptTokens: null, completionTokens: null, totalTokens: null },
    responseLength,
  };
}

function validationDetails(error: unknown): string {
  if (error instanceof ZodError)
    return error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
  if (error instanceof SyntaxError) return "Response was not valid JSON";
  if (error instanceof SourceReferenceValidationError) return error.message;
  if (error instanceof ObjectiveTextValidationError) return error.message;
  return "Provider returned invalid output";
}

async function providerCall(
  provider: AIProvider,
  input: SyllabusParseInput,
  timeoutMs: number,
  validationError?: string,
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return responseEnvelope(
      await provider.parseSyllabus(input, {
        signal: controller.signal,
        validationError,
      }),
    );
  } catch (error: unknown) {
    if (
      controller.signal.aborted ||
      (error instanceof DOMException && error.name === "AbortError")
    ) {
      throw new AIProviderRequestError(
        "AI provider request timed out",
        "PROVIDER_TIMEOUT",
      );
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export async function parseSyllabusStructure(
  provider: AIProvider,
  input: SyllabusParseInput,
  timeoutMs = DEFAULT_SYLLABUS_AI_TIMEOUT_MS,
): Promise<SyllabusParseExecution> {
  const startedAt = Date.now();
  const attempts: SyllabusAttemptMetrics[] = [];
  let validationError: string | undefined;
  for (let index = 0; index < SYLLABUS_MAX_AI_ATTEMPTS; index += 1) {
    const metrics: SyllabusAttemptMetrics = {
      attempt: index + 1,
      providerRequestId: null,
      providerDurationMs: 0,
      jsonParseDurationMs: 0,
      validationDurationMs: 0,
      finishReason: null,
      promptTokens: null,
      completionTokens: null,
      totalTokens: null,
      responseLength: 0,
      errorPhase: null,
      validationError: null,
    };
    try {
      const providerStartedAt = Date.now();
      let response: AIProviderResponse;
      try {
        response = await providerCall(
          provider,
          input,
          timeoutMs,
          validationError,
        );
      } finally {
        metrics.providerDurationMs = Date.now() - providerStartedAt;
      }
      Object.assign(metrics, {
        providerRequestId: response.requestId,
        finishReason: response.finishReason,
        promptTokens: response.usage.promptTokens,
        completionTokens: response.usage.completionTokens,
        totalTokens: response.usage.totalTokens,
        responseLength: response.responseLength,
      });
      if (response.finishReason === "length") {
        metrics.errorPhase = "provider";
        metrics.validationError =
          "Provider output reached the completion-token limit.";
        attempts.push(metrics);
        if (index + 1 < SYLLABUS_MAX_AI_ATTEMPTS) {
          validationError =
            "上一次输出因长度限制被截断。请显著压缩描述，只保留页码引用，不输出 quote，优先保证完整 JSON 闭合和全部必填键。";
          continue;
        }
        throw new SyllabusParseOperationError(
          "AI output was truncated after two compact repair attempts.",
          502,
          "AI_OUTPUT_TRUNCATED",
          { attempts },
        );
      }
      const jsonStartedAt = Date.now();
      let json: unknown;
      try {
        json =
          typeof response.content === "string"
            ? JSON.parse(response.content)
            : response.content;
      } catch (error: unknown) {
        metrics.jsonParseDurationMs = Date.now() - jsonStartedAt;
        metrics.errorPhase = "json";
        metrics.validationError = validationDetails(error);
        attempts.push(metrics);
        if (index + 1 < SYLLABUS_MAX_AI_ATTEMPTS) {
          validationError = validationDetails(error);
          continue;
        }
        throw new SyllabusParseOperationError(
          "AI returned invalid JSON.",
          502,
          "INVALID_AI_JSON",
          { attempts },
        );
      }
      metrics.jsonParseDurationMs = Date.now() - jsonStartedAt;
      const validationStartedAt = Date.now();
      try {
        const output = applyDeterministicWarnings(
          verifySourceReferences(
            verifyAndEnrichObjectiveTexts(
              enrichObjectiveAssessmentMatrix(
                verifyCourseCreditEvidence(
                  syllabusParseOutputSchema.parse(json),
                  input,
                ),
                input,
              ),
              input,
            ),
            input,
          ),
        );
        metrics.validationDurationMs = Date.now() - validationStartedAt;
        attempts.push(metrics);
        return {
          output,
          retryCount: index,
          latencyMs: Date.now() - startedAt,
          attempts,
        };
      } catch (error: unknown) {
        metrics.validationDurationMs = Date.now() - validationStartedAt;
        metrics.errorPhase = "validation";
        metrics.validationError = validationDetails(error);
        attempts.push(metrics);
        if (index + 1 < SYLLABUS_MAX_AI_ATTEMPTS) {
          validationError = validationDetails(error);
          continue;
        }
        throw new SyllabusParseOperationError(
          "AI 输出未通过结构校验，教学大纲结构化解析失败。",
          502,
          "INVALID_AI_OUTPUT",
          { attempts },
        );
      }
    } catch (error: unknown) {
      if (error instanceof SyllabusParseOperationError) throw error;
      metrics.errorPhase = "provider";
      if (!attempts.includes(metrics)) attempts.push(metrics);
      const code =
        error instanceof AIProviderRequestError
          ? error.code
          : "PROVIDER_UNAVAILABLE";
      if (
        code === "PROVIDER_EMPTY_RESPONSE" &&
        index + 1 < SYLLABUS_MAX_AI_ATTEMPTS
      ) {
        validationError =
          "Provider returned empty content. Return the complete JSON object directly.";
        continue;
      }
      throw new SyllabusParseOperationError(
        "AI provider request failed.",
        502,
        code,
        { attempts },
      );
    }
  }
  throw new SyllabusParseOperationError(
    "Syllabus parsing was interrupted.",
    500,
    "JOB_INTERRUPTED",
    { attempts },
  );
}
