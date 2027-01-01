import type { Cycle, State } from "./schemas";
import type { Report } from "./calculation.mjs";
import { approvalFlow } from "./approval-flow";
import { courseMaterials } from "./course-scope";

function reportState(
  plan: Parameters<typeof courseMaterials>[0],
  cycle: Parameters<typeof courseMaterials>[1],
) {
  const data = courseMaterials(plan, cycle);
  return {
    missing: data.missingReportCourses.length - data.waitingSource,
    waitingSource: data.waitingSource,
    invalid: data.invalidReportCourses.length,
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
  received,
  count,
  dirty,
}: {
  issue: ReturnType<typeof wizardProgress>["issue"];
  missing: number;
  pending: number;
  syncing: number;
  received: number;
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
      : setup
        ? setup.message.replace(/。$/, "")
        : received
          ? `${received} 门支撑课程均已报送`
          : "";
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

export function pendingPlanHint(
  plan: Pick<State, "courses">,
  cycle: Pick<Cycle, "submitted" | "bindings">,
) {
  const { missing, waitingSource, invalid, complete } = reportState(
    plan,
    cycle,
  );
  if (missing)
    return {
      message: `还有 ${missing} 门支撑课程未报送。`,
      label: fillReportsLabel,
      step: "3",
    };
  if (waitingSource)
    return {
      message: `有 ${waitingSource} 门课程待同步正式成绩，请核对成绩来源，无需重新上传。`,
      label: "核对成绩来源",
      step: "",
    };
  if (invalid)
    return {
      message: `有 ${invalid} 门已报送课程的 OBJ 成绩不完整。`,
      label: "核对成绩",
      step: "4",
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
  "plan" | "reports" | "source" | "weights" | "mapping" | "indicator";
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
  const { missing, waitingSource, invalid, complete } = reportState(
    state,
    cycle,
  );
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
          : waitingSource || sources
            ? problem(
                "source",
                "部分课程的正式成绩待同步或来源异常，请核对成绩来源，无需重复上传。",
                "核对成绩来源",
              )
            : invalid
              ? problem(
                  "indicator",
                  `有 ${invalid} 门已报送课程的 OBJ 成绩不完整。`,
                  "核对成绩",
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
