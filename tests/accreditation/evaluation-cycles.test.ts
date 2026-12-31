import test from "node:test";
import assert from "node:assert/strict";
import { preparation } from "../../services/accreditation/approval-flow";
import { archivePaused } from "../../services/accreditation/attainment-review";
import { needsPlanReplacement } from "../../services/accreditation/helpers";
import {
  type State,
  type Cycle,
  planSchema,
} from "../../services/accreditation/schemas";
import {
  awaitingPlan,
  cohortYear,
  createEvaluationCycle,
  isEvaluationReadOnly,
  newestFirst,
  resumeEvaluationStep,
  reusablePlan,
} from "../../services/accreditation/evaluation-cycles";

const action = {
  action: "cycle",
  name: "2027级",
  revision: 0,
  workspaceId: "sample",
  reason: "测试",
} as const;
function fixture(): State {
  const plan = planSchema.parse({
    name: "软件工程",
    version: "2023版",
    source: "教学计划",
    confirmed: true,
    threshold: 0.68,
    referenceReport: [{ id: 1, name: "工程知识", value: 0.85 }],
    requirements: ["工程知识"],
    courses: [
      {
        name: "数学",
        teacher: "王老师",
        teacherId: "t1",
        sourceCourseId: "c1",
        syllabusName: "数学.docx",
        syllabusUploadedAt: "2026-12-15",
        goals: [{ id: "G1", name: "目标一" }],
      },
    ],
    points: [
      {
        id: "1-1",
        description: "应用",
        supports: [
          {
            course: "数学",
            weight: 1,
            originalWeight: 0.8,
            level: "H",
            goals: [{ id: "G1", weight: 1 }],
          },
        ],
      },
    ],
  });
  const original: Cycle = {
    id: "old",
    name: "2025级",
    locked: false,
    plan,
    bindings: {},
    submitted: { 数学: "已提交" },
    scores: { 数学: { G1: 0.85 } },
    retainedResults: [],
    reviews: {
      数学: { status: "通过", by: "teacher", reason: "复核", stamp: "1" },
    },
  };
  return { ...plan, cycles: [original], audit: [] };
}

test("新评价独立从第一步开始，空白方案不能作为复制来源", () => {
  const s = fixture();
  const next = createEvaluationCycle(s, action);
  assert.equal(awaitingPlan(next.plan!), true);
  assert.equal(needsPlanReplacement(s, next), false);
  assert.equal(resumeEvaluationStep(s, next), 1);
  assert.equal(reusablePlan(s, next, 2028), undefined);
  assert.equal(next.plan?.version, "2027版");
  assert.equal(s.cycles.length, 1);
});

test("沿用往届仅复制支撑结构和阈值，清除教学大纲、OBJ、成绩和审核信息", () => {
  const s = fixture(),
    before = structuredClone(s);
  const next = createEvaluationCycle(s, { ...action, copyFromCycleId: "old" });
  assert.equal(resumeEvaluationStep(s, next), 2);
  const plan = next.plan!;
  assert.deepEqual(preparation({ ...s, ...plan }, next, 1), [
    true,
    false,
    false,
  ]);
  assert.equal(needsPlanReplacement(s, next), true);
  assert.equal(plan.confirmed, false);
  assert.equal(plan.version, "2023版");
  assert.equal(plan.threshold, 0.68);
  assert.equal(plan.referenceReport, undefined);
  assert.equal(plan.courses[0].teacherId, "");
  assert.equal(plan.courses[0].syllabusName, undefined);
  assert.equal(plan.courses[0].syllabusUploadedAt, undefined);
  assert.equal(plan.courses[0].sourceCourseId, undefined);
  assert.deepEqual(plan.courses[0].goals, []);
  assert.deepEqual(plan.points[0].supports[0].goals, []);
  assert.equal(plan.points[0].supports[0].originalWeight, 0.8);
  assert.equal(plan.points[0].supports[0].level, "H");
  assert.deepEqual(next.scores, {});
  assert.deepEqual(next.submitted, {});
  assert.deepEqual(next.bindings, {});
  assert.equal(next.reviews, undefined);
  assert.equal(next.retainedResults, undefined);
  plan.points[0].supports[0].weight = 0.5;
  plan.requirements[0] = "修改";
  assert.deepEqual(s, before);
});

test("已有届次不可重复创建，历史汇总、跨专业和未来方案不可沿用", () => {
  const s = fixture();
  for (const name of ["25级", "２０２５ 级", "2025届", "2025级（2024版）"])
    assert.throws(
      () => createEvaluationCycle(s, { ...action, name }),
      /已有评价/,
    );
  assert.throws(
    () => createEvaluationCycle(s, { ...action, copyFromCycleId: "other" }),
    /不存在/,
  );
  assert.throws(
    () =>
      createEvaluationCycle(s, {
        ...action,
        copyFromCycleId: "old",
        name: "2024级",
      }),
    /往届评价/,
  );
  s.cycles[0].phase = "历史补录";
  assert.throws(
    () => createEvaluationCycle(s, { ...action, copyFromCycleId: "old" }),
    /往届评价/,
  );
});

test("档案完整按届次降序排列，保留 24、25 级成绩与暂缓归档限制", () => {
  const s = fixture();
  const rows = ["25级", "2024级", "2023级", "2026级（2024版）", "2027级"].map(
    (name, i) => ({ ...s.cycles[0], id: String(i), name }),
  );
  const sorted = [...rows].sort(newestFirst);
  assert.deepEqual(
    sorted.map((c) => cohortYear(c.name)),
    [2027, 2026, 2025, 2024, 2023],
  );
  assert.deepEqual(
    sorted.filter(archivePaused).map((c) => c.name),
    ["25级", "2024级"],
  );
  for (const c of rows.slice(0, 2)) {
    assert.equal(isEvaluationReadOnly(c), false);
    assert.equal(resumeEvaluationStep(s, c), 4);
    assert.equal(c.scores.数学.G1, 0.85);
  }
  assert.equal(isEvaluationReadOnly({ ...rows[0], phase: "院级审核" }), true);
  assert.equal(isEvaluationReadOnly({ ...rows[0], phase: "已发布" }), true);
  assert.equal(isEvaluationReadOnly({ ...rows[0], locked: true }), true);
});
