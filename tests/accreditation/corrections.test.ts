import test from "node:test";
import assert from "node:assert/strict";
import {
  actionSchema,
  type Cycle,
  type Plan,
} from "@/services/accreditation/schemas";
import {
  correctionRows,
  correctionStats,
  correctionEvidence,
  correctionLink,
  readCorrectionTarget,
  correctionTargetValid,
  setCorrection,
} from "@/services/accreditation/corrections";
import { courseCorrections } from "@/services/accreditation/course-data";

function fixture(): Cycle {
  return {
    id: "2026",
    name: "2026级",
    locked: false,
    phase: "已退回",
    scores: { 课程甲: { "OBJ-1": 0.75 } },
    submitted: { 课程甲: "2026-12-01" },
    bindings: {},
    attainment: {
      version: 2,
      submittedAt: "",
      confirmed: [1],
      sourceStamp: "v2",
      returnPoint: "2-2",
      returnIssues: [
        { step: 2, course: "课程甲", reason: "复查大纲" },
        { step: 3, course: "课程甲", reason: "核对成绩" },
        { step: 4, course: "课程乙", pointId: "2-2", reason: "检查权重" },
        { step: 4, pointId: "2-2", reason: "核对总和" },
      ],
    },
  };
}
function url(c: Cycle, index?: number) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(correctionLink(c, index)))
    if (value) query.set(key, value);
  return query;
}
test("退回链接逐条绑定步骤、课程、指标点和版本，不拼接其他意见的指标点", () => {
  const c = fixture();
  assert.equal(url(c).get("pointId"), null);
  for (const { index, issue } of correctionRows(c))
    assert.deepEqual(readCorrectionTarget(c, url(c, index)), issue);
  const query = url(c, 2);
  query.set("course", "课程甲");
  assert.equal(readCorrectionTarget(c, query), "stale");
  query.delete("course");
  query.delete("issue");
  assert.equal(readCorrectionTarget(c, query), "stale");
  query.set("reviewVersion", "1");
  assert.equal(readCorrectionTarget(c, query), "stale");
  const old = url(c, 1);
  c.phase = "院级审核";
  assert.equal(readCorrectionTarget(c, old), "stale");
  assert.equal(correctionStats(c).total, 0);
});
test("同一课程多条意见按步骤分开，保留原值和专业说明不会更改成绩或原退回内容", () => {
  const c = fixture(),
    old = structuredClone(c);
  setCorrection(c, 0, "major", "大纲内容正确");
  assert.equal(correctionStats(c).done, 1);
  assert.equal(url(c).get("step"), "3");
  assert.equal(courseCorrections(c, {}).size, 1);
  setCorrection(c, 1, "major", "经核对无需调整");
  assert.equal(courseCorrections(c, {}).size, 0);
  setCorrection(c, 1, "major", "再次说明");
  assert.equal(correctionStats(c).done, 2);
  assert.equal(url(c).get("course"), "课程乙");
  assert.equal(correctionRows(c)[1].response?.reason, "再次说明");
  assert.deepEqual(c.scores, old.scores);
  assert.deepEqual(c.attainment?.returnIssues, old.attainment?.returnIssues);
  setCorrection(c, 2, "major");
  setCorrection(c, 3, "major");
  assert.equal(url(c).get("step"), "5");
  assert.equal(correctionStats(c).done, 4);
});
test("旧版单点退回、已重新保存课程兼容，改变其他课程不会处理当前课程意见", () => {
  const c = fixture(),
    review = c.attainment!;
  review.correctedCourses = ["课程甲"];
  assert.equal(correctionStats(c).done, 1);
  const p: Plan = {
    name: "示例",
    threshold: 0.65,
    confirmed: false,
    source: "方案",
    version: "2023",
    requirements: ["要求"],
    courses: ["课程甲", "课程乙"].map((name) => ({
      name,
      teacher: "",
      teacherId: "",
      goals: [],
    })),
    points: [
      {
        id: "2-2",
        description: "描述",
        supports: ["课程甲", "课程乙"].map((course) => ({
          course,
          weight: 0.5,
          goals: [],
        })),
      },
    ],
  };
  const item = review.returnIssues![2];
  const before = correctionEvidence(p, c, item);
  p.points[0].supports[0].weight = 0.4;
  assert.equal(correctionEvidence(p, c, item), before);
  p.points[0].supports[1].weight = 0.6;
  assert.notEqual(correctionEvidence(p, c, item), before);
  assert.ok(correctionTargetValid(p, item));
  p.points[0].supports.pop();
  assert.equal(correctionTargetValid(p, item), false);
  delete review.returnIssues;
  assert.deepEqual(readCorrectionTarget(c, url(c)), {
    step: 4,
    pointId: "2-2",
    reason: "退回补正",
  });
});
test("补正说明拒绝空白、越界序号、超长、无版本及客户端指定审批结果", () => {
  const data = {
    action: "explainCorrection",
    workspaceId: "m",
    cycleId: "2026",
    revision: 5,
    index: 1,
    version: 2,
    reason: "核对依据",
  };
  assert.ok(actionSchema.safeParse(data).success);
  for (const bad of [
    { reason: "  " },
    { index: -1 },
    { index: 20 },
    { version: undefined },
    { reason: "a".repeat(501) },
    { status: "已保存" },
  ]) {
    assert.equal(actionSchema.safeParse({ ...data, ...bad }).success, false);
  }
});
