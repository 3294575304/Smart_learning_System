import assert from "node:assert/strict";
import test from "node:test";
import {
  CourseGradeCalculationStatus,
  GradeValueStatus,
  Prisma,
} from "@prisma/client";

import {
  calculateCourseGrade,
  type GradeCalculationComponent,
} from "@/services/gradebook/calculation";

const d = (value: number | string) => new Prisma.Decimal(value);
function component(
  status: GradeValueStatus,
  score: number | null,
  weight = 100,
): GradeCalculationComponent {
  return {
    componentId: "c1",
    code: "A1",
    name: "期末考试",
    weight: d(weight),
    entries: [
      {
        revisionId: "r1",
        gradeItemId: "i1",
        itemName: "期末",
        itemWeight: d(1),
        maxScore: d(100),
        status,
        score: score === null ? null : d(score),
      },
    ],
  };
}

test("总评使用 Decimal，分项向上取整后按权重计算", () => {
  const result = calculateCourseGrade(
    [
      { ...component(GradeValueStatus.SCORED, 33.335, 40), componentId: "c1" },
      { ...component(GradeValueStatus.SCORED, 66.665, 60), componentId: "c2" },
    ],
    null,
  );
  assert.equal(result.status, CourseGradeCalculationStatus.COMPLETE);
  assert.equal(result.calculatedScore?.toFixed(2), "53.80");
});

test("台账显示的整数分项与总评计算口径一致", () => {
  const result = calculateCourseGrade(
    [
      [100, 10],
      [96.25, 5],
      [79, 5],
      [100, 20],
      [90, 60],
    ].map(([score, weight]) =>
      component(GradeValueStatus.SCORED, score, weight),
    ),
    null,
  );
  assert.equal(result.calculatedScore?.toFixed(2), "92.80");
  assert.equal(result.componentResults[1]?.score, "96.2500");
});

test("课堂互动加分先计入平时分，再按权重计算总评", () => {
  const result = calculateCourseGrade(
    [
      {
        ...component(GradeValueStatus.SCORED, 85, 10),
        name: "平时表现",
        bonus: { revisionId: "bonus1", points: d(2) },
      },
      { ...component(GradeValueStatus.SCORED, 85, 90), componentId: "c2" },
    ],
    null,
  );
  assert.equal(result.componentResults[0]?.score, "87.0000");
  assert.equal(result.componentResults[0]?.bonus?.revisionId, "bonus1");
  assert.equal(result.calculatedScore?.toFixed(2), "85.20");
});

test("课堂加分不突破 100 分且可保留在待录入的平时成绩之外", () => {
  const bonus = { revisionId: "bonus1", points: d(5) };
  const capped = calculateCourseGrade(
    [{ ...component(GradeValueStatus.SCORED, 98), bonus }],
    null,
  );
  assert.equal(capped.componentResults[0]?.score, "100.0000");
  const incomplete = calculateCourseGrade(
    [{ ...component(GradeValueStatus.NOT_ENTERED, null), bonus }],
    null,
  );
  assert.equal(incomplete.status, CourseGradeCalculationStatus.INCOMPLETE);
  assert.equal(incomplete.componentResults[0]?.score, null);
  const absent = calculateCourseGrade(
    [{ ...component(GradeValueStatus.ABSENT, null), bonus }],
    null,
  );
  assert.equal(absent.componentResults[0]?.score, "0.0000");
  assert.equal(absent.componentResults[0]?.bonus, undefined);
});

test("0 分与缺失、缺考、缓考、请假、免修分别处理", () => {
  assert.equal(
    calculateCourseGrade(
      [component(GradeValueStatus.SCORED, 0)],
      null,
    ).calculatedScore?.toFixed(2),
    "0.00",
  );
  assert.equal(
    calculateCourseGrade(
      [component(GradeValueStatus.ABSENT, null)],
      null,
    ).calculatedScore?.toFixed(2),
    "0.00",
  );
  assert.equal(
    calculateCourseGrade(
      [component(GradeValueStatus.CHEATING, null)],
      null,
    ).calculatedScore?.toFixed(2),
    "0.00",
  );
  for (const status of [
    GradeValueStatus.NOT_ENTERED,
    GradeValueStatus.DEFERRED,
    GradeValueStatus.LEAVE,
    GradeValueStatus.OTHER,
  ]) {
    assert.equal(
      calculateCourseGrade([component(status, null)], null).status,
      CourseGradeCalculationStatus.INCOMPLETE,
    );
  }
  assert.equal(
    calculateCourseGrade([component(GradeValueStatus.EXEMPT, null)], null)
      .status,
    CourseGradeCalculationStatus.EXEMPT,
  );
});

test("免修项目从分母剔除，其余权重重新归一", () => {
  const result = calculateCourseGrade(
    [
      { ...component(GradeValueStatus.EXEMPT, null, 40), componentId: "c1" },
      { ...component(GradeValueStatus.SCORED, 80, 60), componentId: "c2" },
    ],
    null,
  );
  assert.equal(result.status, CourseGradeCalculationStatus.COMPLETE);
  assert.equal(result.calculatedScore?.toFixed(2), "80.00");
});

test("正式模板总评覆盖不改写组件计算证据", () => {
  const result = calculateCourseGrade(
    [component(GradeValueStatus.SCORED, 80)],
    { revisionId: "o1", status: GradeValueStatus.SCORED, score: d(72) },
  );
  assert.equal(result.calculatedScore?.toFixed(2), "80.00");
  assert.equal(result.effectiveScore?.toFixed(2), "72.00");
  assert.equal(result.componentResults[0]?.score, "80.0000");
});

test("平时表现按考勤 60% 和月考 40% 汇总", () => {
  const regular = component(GradeValueStatus.SCORED, 95);
  regular.name = "平时表现";
  regular.entries = [
    { ...regular.entries[0]!, itemName: "签到出勤率", itemWeight: d(60) },
    {
      ...regular.entries[0]!,
      revisionId: "r2",
      gradeItemId: "i2",
      itemName: "月考1",
      score: d(70),
      itemWeight: d(40),
    },
  ];
  const result = calculateCourseGrade([regular], null);
  assert.equal(result.calculatedScore?.toFixed(2), "85.00");
});
