import type { Cycle, Plan, Action } from "./schemas";
import type { Report } from "./calculation.mjs";
import { AccreditationError } from "./errors";

// Applies to admission cohorts, never to the plan version or the calendar year of publication.
export function archivePaused(batch: Pick<Cycle, "name" | "id">) {
  if (/^(?:20)?2[45]$/.test(batch.id)) return true;
  const name = batch.name.normalize("NFKC").replace(/\s/g, "");
  const cohort = name.match(/(?:^|\D)(?:20)?(\d{2})(?:级|届)/);
  if (cohort) return ["24", "25"].includes(cohort[1]);
  return /(?:^|\D)(?:20)?2[45](?:$|[^\d版])/.test(name);
}

export function canUnpublish(cycle: Cycle) {
  return cycle.phase === "已发布" && !cycle.locked && !cycle.archivedAt;
}

export function submissionIssues(
  plan: Plan,
  cycle: Cycle,
  report: Report,
  problems: string[],
  statuses: Record<string, string>,
) {
  const required = new Set(
    plan.points.flatMap((p) => p.supports.map((s) => s.course)),
  );
  return [
    (!required.size || [...required].some((n) => !cycle.submitted[n])) &&
      "支撑课程未报送齐全",
    [...required].some((n) => statuses[n] === "退回") && "退回课程待补正",
    !!problems.length && "成绩来源待核对",
    cycle.exceptions?.some((e) => !cycle.checks?.[e.key]?.confirmed) &&
      "特殊学籍待核对",
    cycle.collaborations?.some((t) =>
      ["待本院确认", "待审批"].includes(t.status),
    ) && "跨院协作待确认",
    plan.points.some((p) => p.supports.some((s) => s.level === "待核对")) &&
      "支撑等级待核对",
    (!report.requirements.length ||
      report.issues ||
      report.requirements.some((r) => r.value == null)) &&
      "毕业要求尚未全部出分",
  ].filter((s): s is string => typeof s === "string");
}

type Workflow = Extract<Action, { action: "workflow" }>;
export function transition(
  cycle: Cycle,
  input: Workflow,
  report: Report,
  actor: string,
  sourceStamp: string,
) {
  const now = new Date().toISOString();
  const active = cycle.attainment;
  const fail = (message: string): never => {
    throw new AccreditationError(message, 409);
  };
  if (input.issues && input.step !== "return") return fail("只有退回时可指定补正事项");
  if (input.step === "unpublish") {
    if (!canUnpublish(cycle)) return fail("只能撤销已发布且尚未归档的评价");
    if (input.requirements || input.pointId) return fail("撤销发布必须针对整个评价批次");
    const plan = cycle.snapshot?.plan ?? cycle.plan;
    if (!plan) return fail("缺少本次发布的培养方案");
    // 发布时的方案、成绩和审批结果由同一事务的 before 快照留存。
    // 草稿沿用本届数据，重新送审时递增版本，不能复用上一轮的审核通过状态。
    cycle.plan = { ...structuredClone(plan), confirmed: false };
    cycle.planVersion = plan.version;
    cycle.retainedResults ??= [];
    cycle.reviews = {};
    cycle.attainment = {
      version: active?.version ?? 1,
      submittedAt: active?.submittedAt ?? "",
      sourceStamp: "",
      confirmed: [],
      revocationReason: input.reason,
    };
    delete cycle.phase;
    delete cycle.snapshot;
    delete cycle.archivedReport;
    delete cycle.sourceVersions;
    delete cycle.submittedBy;
    delete cycle.reportReturnReason;
    return "撤销发布";
  }
  if (input.step === "submit") {
    if (cycle.phase && cycle.phase !== "已退回")
      return fail("本批次已送审或冻结");
    cycle.attainment = {
      version: (active?.version ?? 0) + 1,
      submittedAt: now,
      confirmed: [],
      sourceStamp,
    };
    cycle.phase = "院级审核";
    cycle.submittedBy = actor;
    delete cycle.reportReturnReason;
    return active ? "重新提交毕业要求达成度审核" : "提交毕业要求达成度审核";
  }
  if (cycle.phase !== "院级审核") return fail("评价阶段已变化，请刷新");
  if (input.step === "withdraw") {
    if (!active || active.acceptedAt || cycle.submittedBy !== actor)
      return fail("仅提交人可在学院受理前撤回");
    active.withdrawn = true;
    delete cycle.phase;
    delete cycle.submittedBy;
    return "撤回达成度送审";
  }
  if (input.step === "return") {
    if (input.pointId && !report.points.some((p) => p.id === input.pointId))
      return fail("退回指标点不存在");
    if (input.issues?.some(i=>i.pointId && !report.points.some(p=>p.id===i.pointId)))
      return fail("补正事项中的指标点不存在");
    if (!active && input.issues?.length)
      cycle.attainment = {version:1, submittedAt:"", sourceStamp, confirmed:[]};
    cycle.phase = "已退回";
    cycle.reportReturnReason = input.reason;
    if (cycle.attainment) {
      cycle.attainment.returnPoint = input.issues?.find(i=>i.pointId)?.pointId ?? input.pointId;
      cycle.attainment.returnIssues = input.issues;
    }
    return input.pointId
      ? "退回补正 · 指标点 " + input.pointId
      : "退回达成度补正";
  }
  // Already submitted legacy reviews can be accepted without a second submission.
  if (input.step === "accept") {
    if (active?.acceptedAt) return fail("学院已受理该版本");
    cycle.attainment = {
      ...(active ?? {
        version: 1,
        submittedAt: "",
        confirmed: [],
        sourceStamp,
      }),
      acceptedAt: now,
      acceptedBy: actor,
    };
    return "学院已受理";
  }
  if (!active?.acceptedAt) return fail("请先受理本批次");
  if (sourceStamp !== active.sourceStamp)
    return fail("送审后成绩来源有变化，请退回专业重新核对");
  // 发布时可一次确认全部剩余达标项。未达标项仍须单独填写改进意见。
  if (input.step === "confirm" || input.requirements?.length) {
    const ids = input.requirements ?? [];
    const rows = report.requirements.filter((r) => ids.includes(r.id));
    if (
      !ids.length ||
      rows.length !== ids.length ||
      ids.some((id) => active.confirmed.includes(id))
    )
      return fail("请选择尚未确认的毕业要求，请勿重复确认");
    if (
      (input.step === "publish" || ids.length > 1) &&
      rows.some(
        (r) => r.value == null || r.value < (cycle.plan?.threshold ?? 0),
      )
    )
      return fail("未达标要求须逐项复核，并填写改进意见");
    if (
      input.step === "publish" &&
      report.requirements.some(
        (row) => !active.confirmed.includes(row.id) && !ids.includes(row.id),
      )
    )
      return fail("请先逐项完成毕业要求复核");
    active.confirmed.push(...ids);
    if (input.step === "confirm") return "已确认毕业要求 " + ids.join("、");
  }
  if (!report.requirements.every((r) => active.confirmed.includes(r.id)))
    return fail("请先逐项完成毕业要求复核");
  return "审核通过并发布";
}
