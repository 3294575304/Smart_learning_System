import { z } from "zod";

/**
 * 模板里的图不一定是柱状图：成绩分布常是饼图，目标达成常是雷达图，个体分布常是
 * 散点或折线。这里让模型看图判断「这个图位画的是哪种图」，Python 再按判断结果
 * 用本次数据重画；判断不出来时由 chart_render 的关键词规则兜底。
 */
export const reportFigureTypes = [
  "bar",
  "grouped_bar",
  "hbar",
  "pie",
  "donut",
  "line",
  "scatter",
  "radar",
] as const;

export type ReportFigureType = (typeof reportFigureTypes)[number];

export interface ReportFigureProbe {
  index: number;
  kind: string;
  caption: string;
  context: string;
  image: string | null;
}

export const reportFigureProbeSchema = z.object({
  figures: z
    .array(
      z.object({
        index: z.number().int().positive().max(50),
        kind: z.string().max(20).default("caption"),
        caption: z.string().max(200).default(""),
        context: z.string().max(400).default(""),
        image: z.string().max(2_000_000).nullable().default(null),
      }),
    )
    .max(50),
});

export const reportFigureTypesOutputSchema = z.object({
  figures: z
    .array(
      z.object({
        index: z.number().int().positive().max(50),
        type: z.enum(reportFigureTypes),
      }),
    )
    .max(50),
});

export type ReportFigureTypesInput = { figures: ReportFigureProbe[] };

export const REPORT_FIGURE_SYSTEM_PROMPT =
  "你是教学质量报告的排版助手。输入给出报告里每个图位的图注、所在章节的文字，以及该图位原来那张图的截图。" +
  "请逐张判断它属于哪种图表：bar=纵向柱状图，grouped_bar=多系列并排的对照柱状图，hbar=横向条形图，" +
  "pie=饼图，donut=环形图（中间是空的），line=折线图，scatter=散点图（离散的点、常带一条水平期望线），" +
  "radar=雷达图（多边形网状）。判断依据以截图为主、图注为辅；截图不是图表（例如校徽、表格截图）或实在看不出来时按图注估算，仍无法判断用 bar。" +
  '只输出严格 JSON：{"figures":[{"index":1,"type":"bar"}]}。index 必须与输入的每个图位一一对应，不得新增、遗漏或改号。';

export const QUALITY_REPORT_FIGURE_PROMPT_VERSION = "quality-report-figure-v1";
