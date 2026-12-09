import { aiAttemptErrorCode, getPilotAIProvider } from "@/services/ai/gateway";
import type { AIProvider } from "@/services/ai/provider";
import type { ReportFigureProbe, ReportFigureType } from "./figure-spec";
import { reportFigureTypesOutputSchema } from "./figure-spec";

/**
 * 上游不稳时短期熔断：报告生成连着两次调用同一个不可用的接口，每次都要等满超时，
 * 反而拖死出报告。失败后 10 分钟内直接走关键词规则。
 */
const CIRCUIT_MS = 10 * 60_000;
let disabledUntil = 0;

/**
 * 让模型看模板里每个图位的原图，判断该画哪种图表。
 * 模型只参与「判断形式」，数据始终由本地渲染器按本次统计绘制，不会经过模型，
 * 所以不会出现编造数字的问题；判断失败只是退回关键词规则，不影响出报告。
 */
export async function inferReportFigureTypes(
  figures: ReportFigureProbe[],
  context: { teacherId: string; requestId?: string },
  injectedProvider?: AIProvider,
): Promise<{
  types: Record<number, ReportFigureType>;
  errorCode: string | null;
}> {
  const usable = figures.filter((figure) => figure.index > 0);
  if (usable.length === 0) return { types: {}, errorCode: null };
  if (!injectedProvider && Date.now() < disabledUntil)
    return { types: {}, errorCode: "PROVIDER_CIRCUIT_OPEN" };
  const { provider, errorCode } = await getPilotAIProvider(
    {
      capability: "quality_report",
      actorId: context.teacherId,
      requestId: context.requestId,
    },
    injectedProvider,
  );
  if (!provider?.inferReportFigureTypes)
    return { types: {}, errorCode: errorCode ?? "PROVIDER_UNSUPPORTED" };
  try {
    const raw = await provider.inferReportFigureTypes(
      { figures: usable },
      { signal: AbortSignal.timeout(20_000) },
    );
    const parsed = reportFigureTypesOutputSchema.safeParse(raw);
    if (!parsed.success)
      return { types: {}, errorCode: "PROVIDER_SCHEMA_INVALID" };
    const types: Record<number, ReportFigureType> = {};
    for (const item of parsed.data.figures) {
      if (usable.some((figure) => figure.index === item.index))
        types[item.index] = item.type;
    }
    return { types, errorCode: null };
  } catch (error) {
    disabledUntil = Date.now() + CIRCUIT_MS;
    console.error(
      JSON.stringify({
        event: "quality_report_figure_inference_failed",
        code: aiAttemptErrorCode(error),
        figures: usable.length,
      }),
    );
    return { types: {}, errorCode: aiAttemptErrorCode(error) };
  }
}
