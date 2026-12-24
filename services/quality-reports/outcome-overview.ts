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
  if (first && first.length <= 48) return first;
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
  const focusText = focus
    .map((item) => item.description || item.title)
    .join(" ");
  const practice =
    /函数|模块/u.test(focusText) && /数据处理|数据结构|文件/u.test(focusText)
      ? "可安排一次数据处理实验，先让学生选择数据结构并说明理由，再将处理步骤封装为函数，最后用边界样例检验结果，分别评价方案设计和独立实现能力。"
      : "可选取对应考题中的典型错误进行讲评，再安排一道变式任务，要求学生独立完成并说明解题依据，结合前后两次作答检验改进效果。";
  const focusSentence = focus.length
    ? `${names(focus)}${below.length ? "尚未达标" : "虽已达标，但达成度相对较低"}，需要进一步巩固${focus.map((item) => item.title.replace(/目标$/u, "")).join("和")}方面的学习成果。${practice}`
    : met.length
      ? "后续可结合综合任务，考查学生能否在新情境中独立运用所学知识，并根据作答过程调整练习难度。"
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
    (focus.length
      ? names(focus) + "需重点关注，建议结合典型错题开展分步训练和迁移练习。"
      : "")
  );
}

function teachingFocus(item: Evaluated) {
  const text = (item.description || item.title).replace(/\s/g, "");
  if (/计算思维/.test(text) && /资料|自主学习|自学/.test(text))
    return {
      ability: "运用计算思维分解问题、查阅资料并自主学习",
      task: "可让学生独立查阅技术文档，比较两种解法，说明资料的适用条件，并在新任务中验证所选方法。",
    };
  if (
    /算法设计|模块开发|工程实践/.test(text) &&
    /程序|函数|模块|算法/.test(text)
  )
    return {
      ability: "分析实际问题、设计算法并开发模块",
      task: "建议将综合任务分为需求分析、算法设计和模块实现三个环节，要求学生先给出输入输出示例，再独立编写函数，用边界用例验证方案。",
    };
  if (/语法/.test(text) && /数据结构|列表|字典/.test(text))
    return {
      ability: /python/i.test(text)
        ? "运用 Python 语法和常用数据结构"
        : "运用基本语法和常用数据结构",
      task:
        /列表/.test(text) && /字典/.test(text)
          ? "可让学生分别用列表和字典完成同一项数据统计，先推演程序运行结果，再解释两种实现的差异，检查其能否根据任务选择合适的数据结构。"
          : "可围绕同一问题安排程序阅读、错误定位和独立改写，检查学生能否解释语法规则并选择合适的数据结构。",
    };
  return {
    ability: requirement(item),
    task: "建议选取该目标对应的典型任务，让学生先解释解题依据，再独立完成变式练习，根据两次作答中出现的困难安排针对性讲评。",
  };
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
  const { ability, task } = teachingFocus({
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
  const interpretation =
    aboveThresholdRate === null
      ? `该目标考查学生能否${ability}，尚缺个体数据，无法判断不同学生的表现差异。`
      : aboveThresholdRate > 0.5
        ? `${aboveThresholdRate === 1 ? "所有参评学生" : aboveThresholdRate >= 0.8 ? "绝大多数参评学生" : "多数参评学生"}在${ability}方面达到了基本要求。`
        : `达到期望值的学生不超过半数，需重点检查学生能否${ability}。`;
  const followUp =
    aboveThresholdRate !== null && aboveThresholdRate < 1
      ? belowBasicRate && threshold >= 0.6
        ? "对达成度低于0.60的学生，可先用分步任务定位困难，再过渡到独立实践。"
        : "对尚未达标的学生，可结合具体作答安排针对性指导。"
      : "";
  return head + rates + interpretation + followUp + task;
}
