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
  const weakest = rows.sort(
    (a, b) => a.average - (a.threshold ?? 0) - (b.average - (b.threshold ?? 0)),
  )[0];
  const gap =
    weakest?.threshold == null ? null : weakest.average - weakest.threshold;
  const focus = weakest
    ? weakest.label + (weakest.title ? "（" + weakest.title + "）" : "")
    : "课程综合应用";
  const python = /python/iu.test(source.course.name);
  const issue = weakest
    ? focus +
      "的平均达成度为" +
      weakest.average.toFixed(4) +
      (gap === null
        ? "。"
        : gap < 0
          ? "，未达到课程要求。"
          : "，已达到课程要求。")
    : "本轮未记录具体的教学问题。";
  const next = python
    ? "1. 课堂案例教学。以图书借阅记录为例，先让学生手工推演同一本书多次借还后的状态，再比较用列表逐条检索和用字典按书号查找的差异。教师结合两种解法讲解数据结构的选择如何影响程序的组织方式。\n2. 模块化实验。将借阅管理程序拆分为记录读取、借还校验和统计输出三个模块。学生先约定每个函数的输入、返回值和异常处理方式，再分组联调。遇到重复归还或书号不存在的情况，要求学生定位出错环节并解释修改理由。\n3. 作业讲评与迁移。选取同一任务的两种典型实现，围绕函数职责是否清晰、异常输入能否正确处理开展互评。讲评后将情境换为实验器材借用，增加预约冲突规则，让学生独立调整原方案，提交修改说明及能验证新规则的测试用例。"
    : "1. 围绕" +
      focus +
      "选取一个课堂案例，先让学生独立标出关键条件并提出方案，再分组比较不同方案的适用范围。教师选取两种有代表性的思路，示范如何说明选择依据。\n2. 课后改变案例中的一个关键条件，要求学生独立调整方案。下次课对照初稿与修改稿讲评，让学生解释原方案为何需要调整以及如何验证新方案。";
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
  const main = changes.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))[0];
  const change = !main
    ? "两轮没有可直接比较的同一课程目标数据。"
    : main.delta === 0
      ? compared.length === source.outcomes.length
        ? "本轮各课程目标的平均达成度均与上一轮持平。"
        : "两轮可比较的课程目标平均达成度保持不变。"
      : main.label +
        "的平均达成度由上一轮的" +
        main.previous +
        "变为本轮的" +
        main.current +
        "，" +
        (main.delta > 0 ? "提高" : "下降") +
        Math.abs(main.delta).toFixed(4) +
        "。";
  const parts = comparisonParts(measures);
  const statements = (...notes: (string | undefined)[]) =>
    notes
      .flatMap((note) => issueSentences(note ?? ""))
      .filter(
        (line) => !describesGradeBands(line) && !hasUnresolvedAnalysis(line),
      )
      .join("\n");
  const previous = statements(h.problem, h.plan);
  const action = h.action && h.action.trim() !== h.plan?.trim() ? h.action : "";
  return normalizeReportWording(
    [
      "（1）上一轮教学问题与改进计划",
      parts?.previous ?? (previous || "上一轮未记录具体教学问题和改进计划。"),
      "（2）本轮改进措施与成效",
      ...(parts
        ? [parts.implementation]
        : [statements(action, h.result), change]),
      "（3）本轮教学存在的问题",
      parts?.issues ?? issue,
      "（4）持续改进方法",
      parts?.next ?? next,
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
