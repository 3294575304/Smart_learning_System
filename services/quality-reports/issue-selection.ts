import { issueSentences } from "./history";
import { z } from "zod";
import { scrubSensitiveText } from "@/services/ai/privacy";
import type { AIProvider } from "@/services/ai/provider";

export const issueContextSchema = z
  .object({ context: z.string().trim().min(1).max(6000) })
  .strict();
export async function selectTeachingIssues(
  provider: AIProvider,
  context: string,
) {
  const sentences = issueSentences(context);
  if (!provider.selectTeachingIssues || !sentences.length) return null;
  const safe = sentences.map((line) =>
    scrubSensitiveText(
      line.replace(
        /(?:姓名|学生姓名|学号|联系电话|身份证号)\s*[:：]?\s*\S+|[\u4e00-\u9fff]{2,4}同学/gu,
        "[已隐藏]",
      ),
    ),
  );
  const raw = await provider.selectTeachingIssues(safe, {
    signal: AbortSignal.timeout(12000),
  });
  const indices = z
    .array(
      z
        .number()
        .int()
        .min(0)
        .max(sentences.length - 1),
    )
    .max(100);
  const result = z
    .object({
      indices,
      planIndices: indices,
      confidence: z.number().min(0).max(1),
    })
    .strict()
    .parse(typeof raw === "string" ? JSON.parse(raw) : raw);
  if (
    result.confidence < 0.6 ||
    result.planIndices.some((i) => result.indices.includes(i))
  )
    return null;
  return {
    ...result,
    indices: [...new Set(result.indices)].sort((a, b) => a - b),
    planIndices: [...new Set(result.planIndices)].sort((a, b) => a - b),
    model: provider.model,
    version: "teaching-issues-v2",
  };
}
