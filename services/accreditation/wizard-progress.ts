import type { Cycle, State } from "./schemas";
import type { Report } from "./calculation.mjs";
import { approvalFlow } from "./approval-flow";
import { courseMaterials } from "./course-scope";
import type { WizardIssue } from "./wizard-issues";

function reportState(
  plan: Parameters<typeof courseMaterials>[0],
  cycle: Parameters<typeof courseMaterials>[1],
) {
  const data = courseMaterials(plan, cycle);
  return {
    missing: data.missingReportCourses.length - data.waitingSource,
    waitingSource: data.waitingSource,
    invalid: data.invalidReportCourses.length,
    boundInvalid: data.invalidReportCourses.some(
      (name) => cycle.bindings?.[name],
    ),
    complete: data.totalCourses > 0 && data.totalCourses === data.reportCount,
  };
}

const fillReportsLabel = "去第三步补齐课程质量报告";

// 提示与校验分开。待保存的报告不再按缺交统计，校验仍以已入库数据为准。
export function reviewSummary({
  issue,
  missing,
  pending,
  syncing,
  count,
  dirty,
}: {
  issue: ReturnType<typeof wizardProgress>["issue"];
  missing: number;
  pending: number;
  syncing: number;
  count: number;
  dirty: boolean;
}) {
  const parts = [
    missing && `${missing} 门支撑课程未报送`,
    pending && `${pending} 份报告待保存`,
    syncing && `${syncing} 门平台课程待同步`,
  ].filter(Boolean);
  const setup = issue?.target === "plan" ? issue : null;
  if (setup && !count) return setup;
  const action = setup ?? (pending || missing || syncing ? issue : null);
  if (parts.length || count) {
    const message = parts.length
      ? "还有 " + parts.join("，")
      : (setup?.message.replace(/。$/, "") ?? "");
    const extra = count
      ? (message ? (parts.length ? "，另有 " : "，仍有 ") : "") +
        count +
        " 项问题待核对"
      : "";
    return {
      message: message + extra + "。",
      label: action?.label ?? "",
      cool: !missing && !count && !setup,
    };
  }
  if (dirty) return null;
  return issue;
}

// 单项直接定位原始记录。多项仍由问题清单逐条定位，避免把不同来源的问题指向同一步。
export function reviewProblemAction(item: WizardIssue, currentStep: number) {
  const location = [
    item.requirement && "毕业要求 " + item.requirement,
    item.pointId && "指标点 " + item.pointId,
    item.course,
    item.goalId,
  ].filter(Boolean);
  const message = [...location, item.message].join(" · ");
  if (item.field === "source") return { message, label: "核对成绩来源" };
  const subject =
    item.step === 1
      ? "培养方案"
      : item.step === 2
        ? "教学大纲"
        : item.step === 3
          ? "成绩"
          : item.field === "weight"
            ? "权重"
            : item.field === "mapping"
              ? " OBJ 映射"
              : "指标点";
  const label =
    item.step === currentStep
      ? "定位" + subject
      : "去第" + "一二三四五"[item.step - 1] + "步核对" + subject;
  return { message, label };
}

export function pendingPlanHint(
  plan: Pick<State, "courses">,
  cycle: Pick<Cycle, "submitted" | "bindings">,
) {
  const { missing, waitingSource, invalid, boundInvalid, complete } =
    reportState(plan, cycle);
  if (missing)
    return {
      message: `还有 ${missing} 门支撑课程未报送。`,
      label: fillReportsLabel,
      step: "3",
    };
  if (waitingSource || boundInvalid)
    return {
      message: boundInvalid
        ? "平台成绩不完整，请核对成绩来源，无需重新上传。"
        : `有 ${waitingSource} 门课程待同步正式成绩，请核对成绩来源，无需重新上传。`,
      label: "核对成绩来源",
      step: "",
    };
  if (invalid)
    return {
      message: `有 ${invalid} 门已报送课程的 OBJ 成绩不完整。`,
      label: "去第三步核对成绩",
      step: "3",
    };
  return {
    message: complete
      ? "课程已全部报送，无需重复上传。审核期间可查看试算结果。"
      : "审核期间可查看当前方案。",
    label: "查看达成预览",
    step: "5",
  };
}

type Target =
  | "plan"
  | "reports"
  | "scores"
  | "source"
  | "weights"
  | "mapping"
  | "indicator";
export function wizardProgress({
  state,
  cycle,
  report,
  prepared,
  approval,
  unsaved,
  weights,
  mapping,
  sources,
}: {
  state: State;
  cycle: Cycle;
  report: Report;
  approval?: ReturnType<typeof approvalFlow>;
  prepared: [boolean, boolean, boolean];
  unsaved: number;
  weights: number;
  mapping: number;
  sources: number;
}) {
  const { missing, waitingSource, invalid, boundInvalid, complete } =
    reportState(state, cycle);
  const pending = cycle.phase === "院级审核";
  const approved = cycle.phase === "已发布";
  const returned = cycle.phase === "已退回";
  const locked = !!(
    cycle.locked ||
    cycle.phase === "已发布" ||
    cycle.phase === "院级审核" ||
    cycle.phase === "历史补录" ||
    cycle.archivedReport
  );
  const ready =
    (approved || cycle.locked) && report.ready && !unsaved && !sources;
  const computed =
    !!report.requirements.length &&
    report.requirements.every((r) => r.value != null);
  const missingRequirement = report.requirements.find((r) => !r.points.length);
  const problem = (target: Target, message: string, label: string) => ({
    target,
    message,
    label,
  });
  const issue = !report.points.length
    ? problem("plan", "尚无可计算的指标点，请先核对培养方案。", "核对培养方案")
    : !prepared[0] && !locked
      ? problem(
          "plan",
          "培养方案尚未完成，请先核对方案上传结果。",
          "核对培养方案",
        )
      : unsaved
        ? problem(
            "reports",
            `有 ${unsaved} 份课程质量报告待保存，暂未计入试算。`,
            "去第三步核对并保存",
          )
        : missing
          ? problem(
              "reports",
              `还有 ${missing} 门支撑课程未报送。`,
              fillReportsLabel,
            )
          : waitingSource || sources || boundInvalid
            ? problem(
                "source",
                "部分课程的正式成绩待同步或来源异常，请核对成绩来源，无需重复上传。",
                "核对成绩来源",
              )
            : invalid
              ? problem(
                  "scores",
                  `有 ${invalid} 门已报送课程的 OBJ 成绩不完整。`,
                  "去第三步核对成绩",
                )
              : !complete
                ? problem("plan", "培养方案尚未配置支撑课程。", "核对培养方案")
                : weights
                  ? problem(
                      "weights",
                      `有 ${weights} 个指标点的支撑等级或课程权重需要核对。`,
                      "核对课程权重",
                    )
                  : mapping
                    ? problem(
                        "mapping",
                        `有 ${mapping} 条课程目标映射待核对。`,
                        "核对目标映射",
                      )
                    : missingRequirement
                      ? problem(
                          "plan",
                          `毕业要求 GR${missingRequirement.id} 尚未关联指标点。`,
                          "核对培养方案",
                        )
                      : report.issues || !computed
                        ? problem(
                            "indicator",
                            "部分指标点尚未出分，请查看对应的计算说明。",
                            "复核指标点",
                          )
                        : null;
  const flow = approval ?? approvalFlow(state, cycle, report, {}, []);
  const canSubmit = !locked && !issue && flow.canSubmit;
  const reviewed = locked || (!issue && !flow.issues.length);
  const done = [...prepared, reviewed, flow.published];
  const preparedCount = prepared.filter(Boolean).length;
  const completed = done.filter(Boolean).length;
  const reviewLabel = reviewed ? "校验通过" : "待核对";
  const resultLabel = flow.stage;
  return {
    done,
    preparedCount,
    completed,
    dataPercent: Math.round((preparedCount * 100) / 3),
    approvalPercent: flow.percent,
    reviewLabel,
    resultLabel,
    canSubmit,
    issue,
    locked,
    approved,
    pending,
    returned,
    ready,
  };
}
