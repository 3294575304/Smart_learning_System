import assert from "node:assert/strict";
import test from "node:test";
import { GradeValueStatus, Prisma } from "@prisma/client";

import { NAVIGATION } from "@/components/dashboard/navigation";
import {
  resolveTeacherReturnOrigin,
  withTeacherReturnOrigin,
} from "@/lib/teacher-return-origin";
import { calculateCourseGrade } from "@/services/gradebook/calculation";
import {
  computeLiveGradebookOutcomes,
  computeLiveStudentGrade,
} from "@/services/gradebook/live-table-calculation";
import { createManualGradeItemSchema } from "@/services/gradebook/schemas";
import {
  calculateClassOutcome,
  calculateStudentOutcome,
} from "@/services/outcome-attainment/calculation";

const d = (value: string | number) => new Prisma.Decimal(value);

test("表内实时计算与正式总评、课程目标达成度及导出 Excel 加权得分口径严格一致", () => {
  const components = [
    { id: "c-reg", code: "C1", name: "平时表现", weight: "10", enabled: true },
    { id: "c-hw", code: "C2", name: "课程作业", weight: "5", enabled: true },
    { id: "c-mid", code: "C3", name: "期中考试", weight: "5", enabled: true },
    { id: "c-exp", code: "C4", name: "课程实验", weight: "20", enabled: true },
    { id: "c-fin", code: "C5", name: "期末考试", weight: "60", enabled: true },
  ];

  const liveStudentA = computeLiveStudentGrade({
    components,
    entriesByComponentId: {
      "c-reg": [
        { gradeItemId: "i1", maxScore: 100, status: "SCORED", score: 98.4 },
      ],
      "c-hw": [
        { gradeItemId: "i2", maxScore: 100, status: "SCORED", score: 97 },
      ],
      "c-mid": [
        { gradeItemId: "i3", maxScore: 100, status: "SCORED", score: 79 },
      ],
      "c-exp": [
        { gradeItemId: "i4", maxScore: 100, status: "SCORED", score: 100 },
      ],
      "c-fin": [
        { gradeItemId: "i5", maxScore: 100, status: "SCORED", score: 90 },
      ],
    },
  });

  const formalStudentA = calculateCourseGrade(
    [
      {
        componentId: "c-reg",
        code: "C1",
        name: "平时表现",
        weight: d(10),
        entries: [
          {
            revisionId: "r1",
            gradeItemId: "i1",
            itemName: "平时",
            itemWeight: d(1),
            maxScore: d(100),
            status: GradeValueStatus.SCORED,
            score: d("98.4"),
          },
        ],
      },
      {
        componentId: "c-hw",
        code: "C2",
        name: "课程作业",
        weight: d(5),
        entries: [
          {
            revisionId: "r2",
            gradeItemId: "i2",
            itemName: "作业",
            itemWeight: d(1),
            maxScore: d(100),
            status: GradeValueStatus.SCORED,
            score: d(97),
          },
        ],
      },
      {
        componentId: "c-mid",
        code: "C3",
        name: "期中考试",
        weight: d(5),
        entries: [
          {
            revisionId: "r3",
            gradeItemId: "i3",
            itemName: "期中",
            itemWeight: d(1),
            maxScore: d(100),
            status: GradeValueStatus.SCORED,
            score: d(79),
          },
        ],
      },
      {
        componentId: "c-exp",
        code: "C4",
        name: "课程实验",
        weight: d(20),
        entries: [
          {
            revisionId: "r4",
            gradeItemId: "i4",
            itemName: "实验",
            itemWeight: d(1),
            maxScore: d(100),
            status: GradeValueStatus.SCORED,
            score: d(100),
          },
        ],
      },
      {
        componentId: "c-fin",
        code: "C5",
        name: "期末考试",
        weight: d(60),
        entries: [
          {
            revisionId: "r5",
            gradeItemId: "i5",
            itemName: "期末",
            itemWeight: d(1),
            maxScore: d(100),
            status: GradeValueStatus.SCORED,
            score: d(90),
          },
        ],
      },
    ],
    null,
  );

  assert.equal(
    liveStudentA.effectiveScore?.toFixed(2),
    formalStudentA.calculatedScore?.toFixed(2),
  );

  // 第二名学生期末缓考，不按零分拉低课程目标达成度
  const liveStudentDeferred = computeLiveStudentGrade({
    components,
    entriesByComponentId: {
      "c-reg": [
        { gradeItemId: "i1", maxScore: 100, status: "SCORED", score: 90 },
      ],
      "c-hw": [
        { gradeItemId: "i2", maxScore: 100, status: "SCORED", score: 85 },
      ],
      "c-mid": [
        { gradeItemId: "i3", maxScore: 100, status: "SCORED", score: 80 },
      ],
      "c-exp": [
        { gradeItemId: "i4", maxScore: 100, status: "SCORED", score: 88 },
      ],
      "c-fin": [
        { gradeItemId: "i5", maxScore: 100, status: "DEFERRED", score: null },
      ],
    },
  });
  assert.equal(liveStudentDeferred.effectiveStatus, "NOT_ENTERED");
  assert.equal(liveStudentDeferred.specialLabel, "缓考");

  const outcomes = [
    { id: "o1", code: "OBJ-1", title: "基础语法", attainmentThreshold: "65" },
    { id: "o2", code: "OBJ-2", title: "工程实践", attainmentThreshold: "65" },
  ];
  const mappings = [
    { componentId: "c-reg", outcomeId: "o1", allocationRate: "100" }, // 10 分
    { componentId: "c-hw", outcomeId: "o1", allocationRate: "100" }, // 5 分
    { componentId: "c-mid", outcomeId: "o1", allocationRate: "100" }, // 5 分
    { componentId: "c-exp", outcomeId: "o2", allocationRate: "100" }, // 20 分
    { componentId: "c-fin", outcomeId: "o2", allocationRate: "100" }, // 60 分
  ];

  const liveOutcomes = computeLiveGradebookOutcomes({
    sourcePublishedSyllabusStructureId: "syl-1",
    components,
    outcomes,
    mappings,
    students: [
      { studentId: "stu-a", components: liveStudentA.components },
      { studentId: "stu-b", components: liveStudentDeferred.components },
    ],
  });

  assert.equal(liveOutcomes.readiness.ready, true);
  assert.equal(liveOutcomes.outcomes[0]?.displayLabel, "课程目标 1");
  assert.equal(liveOutcomes.outcomes[0]?.maximum, 20);
  assert.equal(liveOutcomes.outcomes[1]?.maximum, 80);

  // 对照正式 outcome-attainment/calculation.ts 结果
  const formalO1StuA = calculateStudentOutcome(
    formalStudentA.componentResults,
    [
      { componentId: "c-reg", componentWeight: d(10), allocationRate: d(100) },
      { componentId: "c-hw", componentWeight: d(5), allocationRate: d(100) },
      { componentId: "c-mid", componentWeight: d(5), allocationRate: d(100) },
    ],
    d(65),
  );
  const liveO1StuA = liveOutcomes.studentOutcomes["stu-a"]?.["o1"];
  assert.equal(liveO1StuA?.score?.toFixed(4), formalO1StuA.score?.toFixed(4));
  // 缓考学生期末未出，不影响只依赖平时+作业+期中的课程目标 1，但应从课程目标 2 中排除
  assert.equal(
    liveOutcomes.studentOutcomes["stu-b"]?.["o1"]?.status,
    "INCLUDED",
  );
  assert.equal(
    liveOutcomes.studentOutcomes["stu-b"]?.["o2"]?.status,
    "EXCLUDED_MISSING",
  );

  const formalClassO2 = calculateClassOutcome([d("92.5")], d(65));
  assert.equal(
    liveOutcomes.outcomes[1]?.attainmentIndex?.toFixed(4),
    formalClassO2.attainmentIndex?.toFixed(4),
  );
  // 加权得分 = 0.925 * 80 = 74.00
  assert.equal(
    liveOutcomes.outcomes[1]?.meanWeightedScore?.toFixed(2),
    "74.00",
  );
});

test("总评直接按原分加权，不按展示分重算", () => {
  const components = [10, 5, 5, 20, 60].map((weight, i) => ({
    id: String(i), name: String(i), weight, enabled: true,
  }));
  const live = computeLiveStudentGrade({
    components,
    entriesByComponentId: {},
    fallbackComponentResults: [97, 11.3333, 87, 98.4375, 78.5].map((value, i) => ({
      componentId: String(i), score: String(value), status: "COMPLETE",
    })),
  });
  assert.equal(live.components["3"]?.displayScore, 98.44);
  assert.equal(live.effectiveScore?.toFixed(2), "81.40");
});

test("导入分项参与加权前保留超过四位的小数", () => {
  const live = computeLiveStudentGrade({
    components: [{ id: "lab", name: "实验", weight: 100, enabled: true }],
    entriesByComponentId: {},
    fallbackComponentResults: [
      { componentId: "lab", status: "COMPLETE", score: "93.3333333333333" },
    ],
  });
  assert.equal(live.components.lab?.score, 93.3333333333333);
  assert.equal(live.components.lab?.displayScore, 93.33);
});

test("目标得分和达成度直接使用原始小数，与正式计算一致", () => {
  const components = [
    { id: "a", name: "平时", weight: 10, enabled: true },
    { id: "b", name: "作业", weight: 5, enabled: true },
    { id: "c", name: "期中", weight: 5, enabled: true },
    { id: "d", name: "实验", weight: 20, enabled: true },
    { id: "e", name: "期末", weight: 60, enabled: true },
  ];
  const scores = [97, 11.3333333333333, 87, 98.4375, 78.5];
  const rates = [50, 60, 60, 50, 60];
  const mappings = components.map((component, index) => ({
    componentId: component.id,
    outcomeId: "o",
    allocationRate: rates[index]!,
  }));
  const live = computeLiveGradebookOutcomes({
    sourcePublishedSyllabusStructureId: "s",
    components,
    outcomes: [
      { id: "o", code: "OBJ-1", title: "目标", attainmentThreshold: 60 },
    ],
    mappings,
    students: [
      {
        studentId: "s",
        components: Object.fromEntries(
          components.map((component, index) => [
            component.id,
            {
              componentId: component.id,
              status: "COMPLETE" as const,
              score: scores[index]!,
              displayScore: Number(scores[index]!.toFixed(2)),
            },
          ]),
        ),
      },
    ],
  });
  const formal = calculateStudentOutcome(
    components.map((component, index) => ({
      componentId: component.id,
      status: "COMPLETE",
      score: String(scores[index]),
    })),
    components.map((component, index) => ({
      componentId: component.id,
      componentWeight: d(component.weight),
      allocationRate: d(rates[index]!),
    })),
    d(60),
  );
  assert.equal(live.studentOutcomes.s?.o?.weightedScore, 45.90);
  assert.equal(live.studentOutcomes.s?.o?.attainmentIndex, 0.8053);
  assert.equal(
    live.studentOutcomes.s?.o?.score?.toFixed(4),
    formal.score?.toFixed(4),
  );
});

test("缺少大纲课程目标或考核项目权重映射时主动返回提醒状态", () => {
  const noSyllabus = computeLiveGradebookOutcomes({
    sourcePublishedSyllabusStructureId: null,
    components: [{ id: "c1", name: "期末", weight: "100", enabled: true }],
    outcomes: [],
    mappings: [],
    students: [],
  });
  assert.equal(noSyllabus.readiness.ready, false);
  assert.equal(noSyllabus.readiness.reasonCode, "SYLLABUS_OUTCOMES_REQUIRED");

  const missingMapping = computeLiveGradebookOutcomes({
    sourcePublishedSyllabusStructureId: "syl-1",
    components: [{ id: "c1", name: "期末", weight: "100", enabled: true }],
    outcomes: [
      { id: "o1", code: "CO1", title: "目标1", attainmentThreshold: "65" },
      { id: "o2", code: "CO2", title: "目标2", attainmentThreshold: "65" },
    ],
    mappings: [{ componentId: "c1", outcomeId: "o1", allocationRate: "100" }],
    students: [],
  });
  assert.equal(missingMapping.readiness.ready, false);
  assert.equal(missingMapping.readiness.reasonCode, "OUTCOME_MAPPING_REQUIRED");
  assert.deepEqual(missingMapping.readiness.missingOutcomeCodes, ["CO2"]);
});

test("成绩台账从课程建设进入并保持跨页返回路径", () => {
  const teacherItems = NAVIGATION.TEACHER.flatMap((group) => group.items);
  assert.equal(
    teacherItems.some((item) => item.href === "/teacher/gradebooks"),
    false,
  );

  const courseId = "ccourse00000000000000001";
  const classroomId = "cclassroom00000000000001";
  const hubLink = withTeacherReturnOrigin(
    "/teacher/courses/ccourse00000000000000001/assessment-scheme",
    { type: "course-subpage", courseId, subpage: "gradebook", classroomId },
  );
  const resolvedHub = resolveTeacherReturnOrigin(
    Object.fromEntries(new URL(hubLink, "http://localhost").searchParams),
  );
  assert.deepEqual(resolvedHub, {
    type: "course-subpage",
    href: "/teacher/courses/ccourse00000000000000001/gradebook?classroomId=cclassroom00000000000001",
    label: "返回形成性评价数据",
  });

  const detailLink = withTeacherReturnOrigin(
    "/teacher/courses/ccourse00000000000000001/quality-report",
    {
      type: "gradebook-detail",
      courseId: "ccourse00000000000000001",
      gradebookId: "cgradebook00000000000001",
      classroomId: "cclassroom00000000000001",
    },
  );
  const resolvedDetail = resolveTeacherReturnOrigin(
    Object.fromEntries(new URL(detailLink, "http://localhost").searchParams),
  );
  assert.deepEqual(resolvedDetail, {
    type: "gradebook-detail",
    href: "/teacher/courses/ccourse00000000000000001/gradebook/cgradebook00000000000001?classroomId=cclassroom00000000000001",
    label: "返回形成性评价数据",
  });

  const parsedItem = createManualGradeItemSchema.safeParse({
    componentId: "ccomponent00000000000001",
    name: "平时测验 2",
    maxScore: 100,
  });
  assert.equal(parsedItem.success, true);
});
