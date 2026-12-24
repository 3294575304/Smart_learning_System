import type { QualityReportOutcomeStatistics } from "./calculation";

type Evaluated = QualityReportOutcomeStatistics & {
  attainmentIndex: number;
  threshold: number;
};

function requirement(item: Evaluated) {
  const description = item.description
    ?.replace(/(?<=[\u4e00-\u9fff])\s+(?=[\u4e00-\u9fff])/gu, "")
    .trim();
  const first = description?.split(/[；。\n]/u)[0]?.trim();
  if (first && first.length <= 90) return first;
  const clause = first?.split(/[，,]/u)[0];
  if (clause && clause.length <= 90) return clause;
  return item.title.replace(/[。；]+$/u, "");
}

export function outcomeOverview(outcomes: QualityReportOutcomeStatistics[]) {
  const evaluated = outcomes.filter(
    (item): item is Evaluated =>
      item.attainmentIndex !== null && item.threshold !== null,
  );
  if (!evaluated.length) return "课程目标达成情况待补充。";
  const label = (item: QualityReportOutcomeStatistics) =>
    "课程目标" + (outcomes.indexOf(item) + 1);
  const names = (group: QualityReportOutcomeStatistics[]) =>
    group.map(label).join("、");
  const missing = outcomes.filter(
    (item) => item.attainmentIndex === null || item.threshold === null,
  );
  const below = evaluated.filter(
    (item) => item.attainmentIndex < item.threshold,
  );
  const met = evaluated.filter(
    (item) => item.attainmentIndex >= item.threshold,
  );
  const values = evaluated.map((item) => item.attainmentIndex.toFixed(2));
  const intro = `本课程包含${outcomes.length}个课程目标。如课程目标达成情况图所示，${names(evaluated)}的达成度${evaluated.length > 1 ? "分别" : ""}为${values.join("、")}。`;
  const compare = (group: Evaluated[], verb: string) => {
    if (!group.length) return "";
    const same = group.every((item) => item.threshold === group[0]?.threshold);
    const subject =
      group.length === outcomes.length && group.length > 1
        ? "各项目标均"
        : names(group);
    return same
      ? `${subject}${verb}期望值${group[0]?.threshold.toFixed(2)}。`
      : group
          .map(
            (item) => `${label(item)}${verb}期望值${item.threshold.toFixed(2)}`,
          )
          .join("，") + "。";
  };
  const comparison =
    compare(met, "达到") +
    compare(below, "低于") +
    (missing.length ? names(missing) + "的达成情况待补充。" : "");
  const lowest = Math.min(...values.map(Number));
  const focus = below.length
    ? below
    : values.some((value) => Number(value) > lowest)
      ? evaluated.filter(
          (item) => Number(item.attainmentIndex.toFixed(2)) === lowest,
        )
      : [];
  const focusSentence = focus.length
    ? `${names(focus)}${below.length ? "尚未达标" : "虽已达标，但达成度相对较低"}，需要进一步巩固${focus.map((item) => item.title.replace(/目标$/u, "")).join("和")}方面的学习成果。`
    : "";
  const abilities = met.length
    ? "从班级整体表现看，学生在" +
      met.map((item) => teachingFocus(item).ability).join("、") +
      "方面达到了课程的基本要求。"
    : "";
  const detail = intro + comparison + abilities + focusSentence;
  if (detail.length <= 320) return detail;
  const brief =
    intro +
    comparison +
    (met.length
      ? "班级整体达到了" +
        met.map((item) => item.title).join("、") +
        "方面的基本要求。"
      : "") +
    focusSentence;
  if (brief.length <= 320) return brief;
  return (
    intro +
    comparison +
    (focus.length ? names(focus) + "对应的学习要求仍需重点关注。" : "")
  );
}

function teachingFocus(item: Evaluated) {
  const text = (item.description || item.title).replace(/\s/g, "");
  if (/计算思维/.test(text) && /资料|自主学习|自学/.test(text))
    return {
      ability: requirement(item),
      meaning: /资料/.test(text)
        ? "计算思维与资料检索在解决问题时相互支撑。明确问题的关键条件，才能在查阅资料时判断哪些信息与当前问题相关，并将信息用于形成解决思路。"
        : "这一目标既关注学生能否分解问题、理清求解思路，也关注其能否在缺少示范时自主学习并运用所学方法。",
    };
  if (
    /算法设计|模块开发|工程实践|面向对象/.test(text) &&
    /程序设计|编程|程序开发|算法设计与模块开发/.test(text)
  )
    return {
      ability: requirement(item),
      meaning: /模块|函数/.test(text)
        ? "从理解程序设计原理到独立完成开发，关键在于能否把实际需求转化为清晰的处理步骤，合理划分功能并明确各部分之间的数据关系。"
        : "从理解程序设计原理到解决实际问题，关键在于能否识别问题的约束条件，选择合适的求解思路并将其转化为程序。",
    };
  if (
    /语法/.test(text) &&
    /数据结构|列表|字典/.test(text) &&
    /编程|程序|python|数据结构/i.test(text)
  )
    return {
      ability: requirement(item),
      meaning:
        /列表/.test(text) && /字典/.test(text)
          ? "语法知识是理解程序运行过程的基础，而运用列表和字典还要求学生辨别数据之间的关系，理解按位置访问与按键查找分别适用于哪些情形。"
          : "理解语法规则是读懂程序的基础，运用常用数据结构还要求学生根据数据之间的关系，判断怎样组织、访问和处理数据。",
    };
  const parts =
    item.description
      ?.split(/[。；;，,]|并能够|并能/u)
      .map((part) => part.trim())
      .filter(Boolean) ?? [];
  const first = parts[0];
  const next = parts.find(
    (part, index) =>
      index > 0 &&
      /^(能|运用|掌握|分析|评价|解释|设计|独立|理解|阐述|完成|撰写|辨析|判断|应用|使用|识别|比较|说明|选择|建立|解决)/u.test(
        part,
      ),
  );
  if (first && next && first.length <= 65 && next.length <= 65)
    return {
      ability: first,
      meaning: `这一目标还要求学生${next}，因而既涉及对前述内容的理解，也涉及在具体情境中的运用。`,
    };
  return { ability: requirement(item), meaning: "" };
}

export function outcomeDetail(
  item: QualityReportOutcomeStatistics,
  label: string,
) {
  if (item.attainmentIndex === null || item.threshold === null)
    return label + "的达成情况待补充。";
  const {
    attainmentIndex,
    threshold,
    aboveHighRate,
    aboveThresholdRate,
    belowBasicRate,
  } = item;
  const { ability, meaning } = teachingFocus({
    ...item,
    attainmentIndex,
    threshold,
  });
  const percent = (rate: number) => (rate * 100).toFixed(2) + "%";
  const head =
    (aboveThresholdRate === null ? "" : "从" + label + "达成情况分布图看，") +
    (aboveThresholdRate === null ? label : "该目标") +
    "的达成度为" +
    attainmentIndex.toFixed(2) +
    "，" +
    (attainmentIndex >= threshold ? "达到" : "未达到") +
    "期望值" +
    threshold.toFixed(2) +
    "。";
  const rates =
    aboveThresholdRate === null || aboveHighRate === null
      ? ""
      : `个体达成度达到0.80的占${percent(aboveHighRate)}，达到期望值${threshold.toFixed(2)}的占${percent(aboveThresholdRate)}${belowBasicRate ? "，低于0.60的占" + percent(belowBasicRate) : ""}。`;
  if (aboveThresholdRate === null)
    return (
      head +
      `该目标的要求是“${ability}”。尚缺个体数据，无法判断不同学生的表现差异。`
    );
  const group =
    aboveThresholdRate === 1
      ? "全体参评学生"
      : aboveThresholdRate >= 0.8
        ? "绝大多数参评学生"
        : aboveThresholdRate > 0.5
          ? "多数参评学生"
          : aboveThresholdRate === 0
            ? "尚无学生"
            : "不超过半数的参评学生";
  const interpretation = `这一分布表明，${group}达到了“${ability}”的基本要求。`;
  const gap =
    aboveThresholdRate === 1
      ? aboveHighRate === 1
        ? "全班在这一目标上的表现均达到较高水平。"
        : ""
      : attainmentIndex >= threshold
        ? "尽管班级整体已达标，仍有部分学生对这一要求的掌握不够充分。"
        : "从班级整体看，这一方面的学习成果与课程预期仍有差距。";
  return head + rates + interpretation + meaning + gap;
}
