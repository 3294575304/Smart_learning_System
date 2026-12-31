import type { QualityReportSourceSnapshot } from "./schemas";
import {
  describesGradeBands,
  hasUnresolvedAnalysis,
  normalizeReportWording,
} from "./presentation";
type Source = QualityReportSourceSnapshot;
export function previousValues(source: Source) {
  return source.outcomes.flatMap((o) => {
    const scores = o.studentScores ?? [];
    const average = scores.length
      ? scores.reduce((sum, x) => sum + x, 0) / scores.length / 100
      : o.attainmentIndex;
    return average !== null && average >= 0 && average <= 1
      ? [{ code: o.code, average }]
      : [];
  });
}
export function comparisonText(source: Source, measures: string) {
  const h = source.history;
  if (!h) return measures;
  const rows = previousValues(source).map((row) => {
    const i = source.outcomes.findIndex((o) => o.code === row.code);
    const target = source.outcomes[i];
    return {
      ...row,
      label: "课程目标" + (i + 1),
      title: target.title.slice(0, 50),
      threshold: target.threshold,
      previous: h.values.find((v) => v.code === row.code)?.average,
    };
  });
  const compared = rows.filter((r) => r.previous !== undefined);
  const evaluated = rows
    .filter((r) => r.threshold != null)
    .sort(
      (a, b) =>
        a.average - Number(a.threshold) - (b.average - Number(b.threshold)),
    );
  const weakest = evaluated[0] ?? rows[0];
  const focus = weakest
    ? weakest.label +
      (weakest.title && weakest.title !== weakest.label
        ? "（" + weakest.title + "）"
        : "")
    : "课程综合应用";
  const below = evaluated.filter((row) => row.average < Number(row.threshold));
  const issue =
    !weakest || weakest.threshold == null
      ? "现有材料不足以判断本轮具体教学问题。"
      : below.length
        ? below
            .map(
              (row) =>
                row.label +
                "的平均达成度为" +
                row.average.toFixed(4) +
                "，低于期望值" +
                Number(row.threshold).toFixed(4) +
                "。",
            )
            .join("")
        : (evaluated.length === source.outcomes.length
            ? "各课程目标"
            : "已评价的课程目标") +
          "均达到期望值。" +
          focus +
          "的平均达成度为" +
          weakest.average.toFixed(4) +
          "，期望值为" +
          weakest.threshold.toFixed(4) +
          "。" +
          (evaluated.some(
            (row) =>
              row.average - Number(row.threshold) >
              weakest.average - Number(weakest.threshold) + 0.0001,
          )
            ? "该目标相对期望值的余量较小，可作为下一轮教学的巩固重点。"
            : "现有结果未显示明确的目标达成短板。");
  const goal = source.outcomes
    .find((o) => o.code === weakest?.code)
    ?.description?.split(/[。；]/u)[0]
    ?.trim();
  const task = goal && goal.length <= 85 ? "“" + goal + "”" : focus;
  const next = [
    "课堂示范。围绕" +
      task +
      "选取一个典型任务。先让学生标出关键条件，再对照两种处理思路，说明各自的适用范围。",
    "独立训练。改变原任务中的一个条件，要求学生独立提交调整后的方案和验证结果，并说明调整依据。",
    "讲评与反馈。对照" +
      focus +
      "的要求，从思路选择、执行过程和结果验证三个方面讲评。学生据此修订作业，再用同类任务检验能否独立完成。",
  ];
  const changes = compared.map((row) => {
    const previous = (row.previous ?? 0).toFixed(4);
    const current = row.average.toFixed(4);
    return {
      label: row.label,
      previous,
      current,
      delta: Number(current) - Number(previous),
    };
  });
  const change = !changes.length
    ? "两轮没有可直接比较的同一课程目标数据。"
    : changes.every((c) => c.delta === 0)
      ? "两轮可比较的课程目标平均达成度均持平。"
      : changes
          .map((c) =>
            c.delta === 0
              ? c.label + "保持在" + c.current + "。"
              : c.label +
                "的平均达成度由" +
                c.previous +
                "变为" +
                c.current +
                "，" +
                (c.delta > 0 ? "提高" : "下降") +
                Math.abs(c.delta).toFixed(4) +
                "。",
          )
          .join("");
  const parts = comparisonParts(measures);
  const clean = (text: string) =>
    text
      .replace(
        /^\s*(?:[（(][一二三四五六七八九十\d]+[）)]|(?:\d+|[一二三四五六七八九十]+)[、．.)）](?!\d)|[-•])\s*/u,
        "",
      )
      .trim();
  const statements = (note = "", limit = 3) =>
    [
      ...new Set(
        issueSentences(note)
          .map(clean)
          .filter(
            (line) =>
              line &&
              !describesGradeBands(line) &&
              !hasUnresolvedAnalysis(line),
          ),
      ),
    ]
      .slice(0, limit)
      .map((line) => (/[。！？；]$/u.test(line) ? line : line + "。"))
      .join("");
  const difficulties = issueSentences(h.problem).filter((line) =>
    /有待|不足|尚需|仍需|仍有|未达|薄弱|困难|欠缺|不够|偏低|需要|提升空间|待加强|较弱|不高|下降|不合理/u.test(
      line,
    ),
  );
  const problem = statements(
    difficulties.length ? difficulties.join("\n") : h.problem,
    2,
  );
  const plan = statements(h.plan, 2);
  const previous = [problem, plan && plan !== problem ? plan : ""]
    .filter(Boolean)
    .join("\n");
  const action = statements(h.action, 2);
  const implementation = [
    action !== plan ? action : "",
    statements(h.result),
    change,
  ]
    .filter(Boolean)
    .join("\n");
  const paragraph = (text: string) =>
    text.split(/\r?\n/u).map(clean).filter(Boolean).join("");
  const actions = parts
    ? parts.next.split(/\r?\n/u).map(clean).filter(Boolean)
    : next;
  return normalizeReportWording(
    [
      "（1）上一轮教学问题与改进计划",
      parts
        ? paragraph(parts.previous)
        : previous || "上一轮未记录具体教学问题和改进计划。",
      "（2）本轮改进措施与成效",
      parts ? paragraph(parts.implementation) : implementation,
      "（3）本轮教学存在的问题",
      parts ? paragraph(parts.issues) : issue,
      "（4）持续改进方法",
      ...actions.map((line, i) => String(i + 1) + ". " + line),
    ]
      .filter(Boolean)
      .join("\n"),
  );
}
export function comparisonParts(text: string) {
  const sections = text
    .trim()
    .match(
      /^【上一轮问题与计划】\s*([\s\S]+?)\s*【本轮落实与成效】\s*([\s\S]+?)\s*【本轮问题】\s*([\s\S]+?)\s*【改进方向】\s*([\s\S]+)$/u,
    );
  if (
    !sections ||
    sections.slice(1).some((v) => v.trim().length < 15) ||
    /本轮|本次教学/u.test(sections[1])
  )
    return null;
  return {
    previous: sections[1].trim(),
    implementation: sections[2].trim(),
    issues: sections[3].trim(),
    next: sections[4].trim(),
  };
}
export const attachmentHeading =
  /(?:^|[\r\n])\s*(?:[（(]?\s*[四五六七\d]+\s*[）).、．]?\s*)?附\s*件(?=[\s（(:：\d]|$)/u;
// 2024 版各大节分别列附件，成绩附件之后仍有课程总结。
export function bodyParagraphs(lines: readonly string[]) {
  let inAttachment = false;
  return lines.map((line) => {
    if (attachmentHeading.test(line)) inAttachment = true;
    else if (
      /^\s*(?:[一二三四五六七八九十\d]+[、.．]\s*课程质量综合评价|(?:[（(]?[三3][）)]\s*)?课程总结与持续改进|(?:1[.．、]\s*)?课程总结\s*[（(：:])/u.test(
        line,
      )
    )
      inAttachment = false;
    return !inAttachment;
  });
}
function reportBody(text: string) {
  const lines = text.split(/\r?\n/u);
  const included = bodyParagraphs(lines);
  return lines
    .filter((_, i) => included[i])
    .join("\n")
    .replace(/^.*\bHYPERLINK\b.*$/gimu, "");
}
export function teachingNotes(text: string) {
  const body = reportBody(text)
    .replace(/\r/g, "")
    .replace(/[ \t\u00a0]+/gu, " ")
    .replace(/\n\s*\n/gu, "\n")
    .trim();
  const clean = (v: string) =>
    v
      .replace(/^[：:\s]+/u, "")
      .replace(/(?:^|\n)\s*(?:[（(]?\d+[)）.、．]?)\s*$/gu, "")
      .trim();
  const summary =
    body
      .split(
        /(?:^|\n)\s*(?:1[.．、])?\s*课程总结(?:[（(][^）)\n]*[）)])?[：:\s]/u,
      )
      .at(-1) ?? body;
  const issue = summary.split(
    /(?:本次|本轮|本学期)?教学(?:中)?存在的(?:主要)?问题[：:\s]/u,
  );
  const excerpt = clean(
    (issue.at(-1) ?? "").split(
      /(?:^|\n)\s*(?:[（(]?\d+[)）.、．]?)?\s*(?:持续改进(?:方法|措施|举措)|下一轮(?:教学)?改进|审核意见)/u,
    )[0],
  );
  const problems = excerpt
    .split("\n")
    .filter((line) =>
      /有待|不足|尚需|仍需|还需|仍有|未达|薄弱|困难|欠缺|畏难|不够|偏低|需要|不理想|提升空间|待加强|消极|待提高|较弱|不高|有所下降|不积极|问题较多/u.test(
        line,
      ),
    );
  const sections = body.split(
    /持续改进(?:方法|措施|举措)|下一轮(?:教学)?改进(?:计划|措施)|下次课程的拟改进措施/u,
  );
  const draft =
    sections.length > 1
      ? clean(
          (sections.at(-1) ?? "").split(
            /(?:^|\n)\s*(?:[（(]?[四五六七\d]+[）).、．])?\s*(?:审核意见|系主任|签字|学院意见|学生评价|调查问卷|教研室意见)/u,
          )[0],
        ).replace(/^[（(]结合[^\n）)]*[）)]\s*[：:]?\s*/u, "")
      : "";
  return {
    context: summary !== body || issue.length > 1 ? excerpt.slice(0, 6000) : "",
    problem: (issue.length > 1 ? excerpt : problems.join("\n")).slice(0, 3000),
    action: /^(?:待补充|无$|请填写|由授课教师|持续改进措施待补充)/u.test(draft)
      ? ""
      : draft.slice(0, 3000),
  };
}
export function extractHistory(text: string) {
  const body = reportBody(text)
    .normalize("NFKC")
    .replace(/[ \t]+/gu, "");
  if (!/课程目标|持续改进/u.test(body)) throw new Error("无法识别历史报告");
  const means: Record<number, string> = {};
  for (const m of body.matchAll(
    /(?:课程目标|OBJ-?)(\d{1,3})(?:的)?(?:客观|平均)?达成度(?:为|:)?(1(?:\.0+)?|0(?:\.\d+)?)(?![\d.%])/giu,
  ))
    means[Number(m[1])] ??= m[2];
  for (const m of body.matchAll(
    /((?:课程目标\d{1,3}[、,和及]?){2,50})的?达成度分别为([0-9.、,]+)/gu,
  )) {
    const ids = m[1].match(/\d+/g) ?? [],
      nums = m[2].split(/[、,]/u);
    if (ids.length === nums.length)
      ids.forEach((id, i) => {
        if (/^(?:0(?:\.\d+)?|1(?:\.0+)?)$/.test(nums[i]))
          means[Number(id)] ??= nums[i];
      });
  }
  const term =
    body.match(
      /20\d{2}[-—–至]20\d{2}(?:学年)?(?:[-—–]?第?[一二12]学期|[-—–][12])?/u,
    )?.[0] ?? "";
  return { term, ...teachingNotes(text), means };
}

export function matchHistoryValues(
  targets: readonly { code: string }[],
  values: readonly { code: string; average: number; survey?: number }[],
) {
  const key = (code: string) =>
    code
      .normalize("NFKC")
      .trim()
      .toUpperCase()
      .replace(/^(?:OBJ|CO|课程目标)\s*[-‐‑–—－]?\s*0*(\d+)$/u, "OBJ-$1");
  return targets.flatMap(({ code }) => {
    const exact = values.find((v) => v.code === code);
    if (exact) return [exact];
    const normalized = key(code);
    const candidates = values.filter((v) => key(v.code) === normalized);
    if (
      candidates.length !== 1 ||
      targets.filter((t) => key(t.code) === normalized).length !== 1
    )
      return [];
    return [{ ...candidates[0], code }];
  });
}

export function issueSentences(context: string) {
  return context
    .trim()
    .split(/(?<=[。！？；])|\n/u)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 100);
}
