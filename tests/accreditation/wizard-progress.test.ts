import {
  archivePaused,
  transition,
} from "../../services/accreditation/attainment-review";
import assert from "node:assert/strict";
import test from "node:test";
import {
  wizardProgress,
  pendingPlanHint,
  reviewProblemAction,
  reviewSummary,
} from "../../services/accreditation/wizard-progress";
import {
  approvalFlow,
  reviewBlock,
} from "../../services/accreditation/approval-flow";
import { evaluate } from "../../services/accreditation/calculation.mjs";
import {
  planSchema,
  type State,
  type Cycle,
} from "../../services/accreditation/schemas";

function input(): Parameters<typeof wizardProgress>[0] {
  const cycle: Cycle = {
    id: "26",
    name: "2026级",
    locked: false,
    submitted: { 数学: "已报送" },
    bindings: {},
    scores: { 数学: { G1: 0.6 } },
  };
  const state: State = {
    ...planSchema.parse({
      name: "软件工程",
      version: "2023",
      threshold: 0.68,
      source: "方案.docx",
      confirmed: false,
      requirements: ["工程知识"],
      courses: [{ name: "数学", goals: [{ id: "G1", name: "数学应用" }] }],
      points: [
        {
          id: "1-1",
          description: "应用",
          supports: [
            { course: "数学", weight: 1, goals: [{ id: "G1", weight: 1 }] },
          ],
        },
      ],
    }),
    cycles: [cycle],
    audit: [],
  };
  return {
    state,
    cycle,
    prepared: [true, true, true],
    report: evaluate(state, cycle.id),
    weights: 0,
    unsaved: 0,
    mapping: 0,
    sources: 0,
  };
}
test("数据准备独立于审批进度，低于达标线不阻止送审或正式计算", () => {
  const x = input();
  for (const status of ["草稿", "待审核", "已退回", "已通过"] as const) {
    x.state.confirmed = status === "待审核" || status === "已通过";
    x.state.approval =
      status === "草稿"
        ? undefined
        : { status, by: "院级", reason: "核定", submittedBy: "专业" };
    x.report = evaluate(x.state, x.cycle.id);
    const p = wizardProgress(x);
    assert.equal(p.dataPercent, 100);
    assert.equal(p.canSubmit, true);
    assert.equal(p.approvalPercent, 0);
    assert.equal(p.ready, false);
  }
});
test("已报送不提示重复导入，未报送、未保存、待同步分别处理", () => {
  const x = input();
  assert.equal(pendingPlanHint(x.state, x.cycle).step, "5");
  assert.equal(wizardProgress(x).issue, null);
  x.cycle.submitted.数学 = null;
  const missing = wizardProgress(x).issue;
  assert.equal(missing?.target, "reports");
  assert.equal(missing?.label, "去第三步补齐课程质量报告");
  assert.equal(missing?.message, "还有 1 门支撑课程未报送。");
  assert.deepEqual(pendingPlanHint(x.state, x.cycle), {
    step: "3",
    message: missing?.message,
    label: missing?.label,
  });
  const pending = wizardProgress({ ...x, unsaved: 1 }).issue;
  assert.equal(pending?.target, "reports");
  assert.equal(pending?.label, "去第三步核对并保存");
  assert.doesNotMatch(pending?.message ?? "", /未报送|补齐/);
  assert.equal(wizardProgress(x).canSubmit, false);
  x.cycle.bindings.数学 = { gradebookIds: ["a"], goalMap: { G1: "g" } };
  assert.equal(pendingPlanHint(x.state, x.cycle).step, "");
  assert.equal(wizardProgress(x).issue?.target, "source");
});
test("已交报告成绩不完整时引导核对，试算不伪报缺课或已通过", () => {
  const x = input();
  x.cycle.scores.数学 = {};
  const issue = wizardProgress(x).issue;
  assert.equal(issue?.target, "scores");
  assert.equal(pendingPlanHint(x.state, x.cycle).step, "3");
  x.cycle.bindings.数学 = { gradebookIds: ["a"], goalMap: { G1: "g" } };
  assert.equal(wizardProgress(x).issue?.target, "source");
  assert.equal(pendingPlanHint(x.state, x.cycle).step, "");
  assert.doesNotMatch(issue?.message ?? "", /未报送|补齐/);
  const stats = {
    issue,
    missing: 0,
    pending: 0,
    syncing: 0,
    count: 1,
    dirty: false,
  };
  assert.equal(reviewSummary(stats)?.label, "");
  assert.match(reviewSummary(stats)?.message ?? "", /1 项问题待核对/);
  assert.equal(reviewSummary({ ...stats, dirty: true, count: 0 }), null);
  const mixed = reviewSummary({
    ...stats,
    missing: 12,
    pending: 2,
    count: 3,
    issue: {
      target: "reports",
      label: "去第三步核对并保存",
      message: "有待保存报告",
    },
  });
  assert.equal(
    mixed?.message,
    "还有 12 门支撑课程未报送，2 份报告待保存，另有 3 项问题待核对。",
  );
  assert.equal(mixed.label, "去第三步核对并保存");
});

test("数据完整的草稿和撤回批次均不显示反向引导，低分不触发异常", () => {
  const x = input();
  for (const withdrawn of [false, true]) {
    x.cycle.attainment = {
      version: 1,
      submittedAt: "",
      confirmed: [],
      sourceStamp: "",
      withdrawn,
    };
    const progress = wizardProgress(x);
    assert.equal(progress.canSubmit, true);
    assert.equal(progress.done[3], true);
    assert.equal(
      reviewSummary({
        issue: progress.issue,
        missing: 0,
        pending: 0,
        syncing: 0,
        count: 0,
        dirty: false,
      }),
      null,
    );
  }
});

test("问题入口对应实际步骤，同一步定位字段，平台成绩单独核对来源", () => {
  const base = { message: "待核对", pointId: "2-1", course: "数学" };
  for (const [step, field, expected] of [
    [1, "upload", "去第一步核对培养方案"],
    [2, "upload", "去第二步核对教学大纲"],
    [3, "score", "去第三步核对成绩"],
    [3, "source", "核对成绩来源"],
    [4, "weight", "去第四步核对权重"],
    [4, "mapping", "去第四步核对 OBJ 映射"],
  ] as const) {
    const action = reviewProblemAction({ ...base, step, field }, 5);
    assert.equal(action.label, expected);
    assert.match(action.message, /2-1.*数学/);
  }
  assert.equal(
    reviewProblemAction({ ...base, step: 4, field: "weight" }, 4).label,
    "定位权重",
  );
});

test("权重、映射和指标点异常定位到审核页，锁定批次不允许提交", () => {
  const x = input();
  for (const key of ["weights", "mapping"] as const) {
    const p = wizardProgress({ ...x, [key]: 1 });
    assert.equal(p.issue?.target, key);
    assert.equal(p.canSubmit, false);
  }
  assert.equal(
    wizardProgress({ ...x, report: { ...x.report, issues: 1 } }).issue?.target,
    "indicator",
  );
  assert.equal(wizardProgress({ ...x, sources: 1 }).canSubmit, false);
  x.cycle.locked = true;
  assert.equal(wizardProgress(x).canSubmit, false);
});

test("两端共用四个审批节点，报告退回和课程退回分别回退", () => {
  const { state, cycle } = input();
  const progress = (status: string, problems: string[] = []) =>
    approvalFlow(
      state,
      cycle,
      evaluate(state, cycle.id),
      { 数学: status },
      problems,
    );
  assert.equal(progress("待复核").percent, 0);
  state.confirmed = true;
  state.approval = {
    status: "已通过",
    submittedBy: "专业",
    by: "学院",
    reason: "复核",
  };
  assert.equal(progress("待复核").percent, 0);
  assert.equal(progress("待复核").canSubmit, true);
  assert.equal(progress("通过").percent, 0);
  assert.equal(progress("通过").canSubmit, true);
  assert.equal(progress("通过", ["数学：已变更"]).canSubmit, false);
  cycle.phase = "院级审核";
  assert.equal(progress("通过").percent, 25);
  cycle.attainment = {
    version: 1,
    submittedAt: "today",
    sourceStamp: "a",
    acceptedAt: "today",
    confirmed: [1],
  };
  assert.equal(progress("通过").percent, 50);
  assert.equal(progress("通过").canSubmit, false);
  cycle.phase = "已退回";
  assert.equal(progress("通过").canSubmit, true);
  assert.equal(progress("退回").percent, 0);
  assert.deepEqual(progress("退回").returned, ["数学"]);
  cycle.phase = "已发布";
  assert.equal(progress("通过").percent, 75);
  cycle.locked = true;
  assert.equal(progress("通过").percent, 100);
  assert.equal(progress("通过").canSubmit, false);
});

test("批量复核排除本人课程及异常，独立管理员正常处理", () => {
  const { state, cycle } = input();
  const course = state.courses[0];
  cycle.authors = { 数学: "导入人" };
  assert.ok(reviewBlock(course, cycle, "导入人", []));
  assert.ok(reviewBlock(course, cycle, "复核人", ["数学：版本变化"]));
  assert.equal(reviewBlock(course, cycle, "复核人", []), "");
});

test("多指标重复支撑只复核一次，未参与支撑的课程不计入终审分母", () => {
  const { state, cycle } = input();
  state.courses.push({ ...state.courses[0], name: "其他课程" });
  state.points.push({ ...state.points[0], id: "1-2" });
  state.confirmed = true;
  state.approval = {
    status: "已通过",
    submittedBy: "专业",
    by: "学院",
    reason: "复核",
  };
  const result = approvalFlow(
    state,
    cycle,
    evaluate(state, cycle.id),
    { 数学: "通过", 其他课程: "待报送" },
    [],
  );
  assert.equal(result.fraction, "1/1");
  assert.equal(result.canSubmit, true);
  cycle.phase = "历史补录";
  assert.equal(
    approvalFlow(state, cycle, evaluate(state, cycle.id), { 数学: "通过" }, [])
      .canSubmit,
    false,
  );
});

test("2024、2025 级暂停归档，版本年份不影响其他年级", () => {
  for (const name of [
    "2024级",
    "2025级",
    "计科 24 级",
    "2025届",
    "软件工程２５级",
  ])
    assert.equal(archivePaused({ name, id: "any" }), true);
  assert.equal(archivePaused({ name: "2026级", id: "2024" }), true);
  assert.equal(archivePaused({ name: "2026级", id: "uuid" }), false);
  assert.equal(archivePaused({ name: "2026级（2024版）", id: "uuid" }), false);
});
test("跨版本复核不覆盖原成绩，变更后的来源不能发布，未达标项须单独复核", () => {
  const { cycle, state, report } = input();
  cycle.plan = state;
  const initial = JSON.stringify(cycle.scores);
  report.requirements.push({ ...report.requirements[0], id: 2, value: 0.9 });
  const base = {
    action: "workflow" as const,
    revision: 1,
    workspaceId: "test",
    cycleId: cycle.id,
    reason: "改进安排",
  };
  transition(cycle, { ...base, step: "submit" }, report, "major", "src1");
  transition(cycle, { ...base, step: "accept" }, report, "reviewer", "src1");
  const publish = (requirements: number[]) =>
    transition(
      cycle,
      { ...base, step: "publish", requirements },
      report,
      "reviewer",
      "src1",
    );
  assert.throws(() => publish([1]), /逐项/);
  assert.throws(() => publish([2]), /逐项/);
  assert.deepEqual(cycle.attainment?.confirmed, []);
  assert.throws(
    () =>
      transition(
        cycle,
        { ...base, step: "confirm", requirements: [1, 2] },
        report,
        "reviewer",
        "src1",
      ),
    /逐项/,
  );
  transition(
    cycle,
    { ...base, step: "confirm", requirements: [1] },
    report,
    "reviewer",
    "src1",
  );
  assert.throws(
    () =>
      transition(
        cycle,
        { ...base, step: "publish" },
        report,
        "reviewer",
        "src2",
      ),
    /来源/,
  );
  const copy = structuredClone(cycle);
  assert.equal(
    transition(
      copy,
      { ...base, step: "publish", requirements: [2] },
      report,
      "reviewer",
      "src1",
    ),
    "审核通过并发布",
  );
  assert.deepEqual(copy.attainment?.confirmed, [1, 2]);
  transition(
    cycle,
    { ...base, step: "return", pointId: "1-1" },
    report,
    "reviewer",
    "src1",
  );
  transition(cycle, { ...base, step: "submit" }, report, "major", "src2");
  assert.deepEqual(cycle.reviews ?? {}, {});
  assert.deepEqual(cycle.attainment?.confirmed, []);
  assert.equal(cycle.attainment?.version, 2);
  assert.equal(JSON.stringify(cycle.scores), initial);
});
