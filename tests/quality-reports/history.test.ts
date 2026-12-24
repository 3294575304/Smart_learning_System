import assert from "node:assert/strict";
import test from "node:test";
import {
  matchHistoryValues,
  extractHistory,
} from "@/services/quality-reports/history";
import { historySelectionSchema } from "@/services/quality-reports/schemas";
test("历史 Word 仅识别目标达成度，不将问卷自评和阈值当成均值", () => {
  const data = extractHistory(
    "2024-2025 学年第一学期\n课程目标 1 客观达成度 0.75，学生自评0.85。课程目标2的达成度为0.7033。\n本次教学存在的问题：\n缺少边界测试。\n持续改进方法",
  );
  assert.deepEqual(data.means, { 1: "0.75", 2: "0.7033" });
  assert.equal(data.problem, "缺少边界测试。");
  assert.throws(() => extractHistory("无关文档"));
});
test("禁止伪造系统历史值、重复目标和超界数值，保留真实零值", () => {
  const row = { code: "OBJ-1", average: 0 };
  const input = {
    mode: "UPLOAD",
    values: [row],
    term: "2025",
    problem: "",
    action: "",
  };
  assert.ok(historySelectionSchema.safeParse(input).success);
  for (const values of [
    [row, row],
    [{ ...row, average: 1.2 }],
    [{ ...row, average: -1 }],
  ]) {
    assert.equal(
      historySelectionSchema.safeParse({ ...input, values }).success,
      false,
    );
  }
  assert.equal(
    historySelectionSchema.safeParse({
      ...input,
      mode: "PLATFORM",
      reportId: "c123456789012345678901234",
    }).success,
    false,
  );
});

test("识别系统学期、成组达成度和上一轮的改进计划", () => {
  const report = extractHistory(
    "2025-2026-2学期\n课程目标1、课程目标2、课程目标3的达成度分别为0.75、0.75、0.83。\n（2）本次教学存在的问题\n边界分析不足。\n（3）持续改进方法\n增加边界练习。\n审核意见",
  );
  assert.equal(report.term, "2025-2026-2学期");
  assert.equal(report.problem, "边界分析不足。");
  assert.equal(report.action, "增加边界练习。");
  assert.deepEqual(report.means, { 1: "0.75", 2: "0.75", 3: "0.83" });
});
test("两个报告入口只对唯一同编号目标自动匹配，保留真实零值", () => {
  const rows = [
    { code: "课程目标1", average: 0 },
    { code: "OBJ-2", average: 0.77 },
  ];
  assert.deepEqual(
    matchHistoryValues([{ code: "CO1" }, { code: "CO2" }], rows),
    [
      { code: "CO1", average: 0 },
      { code: "CO2", average: 0.77 },
    ],
  );
  assert.deepEqual(
    matchHistoryValues(
      [{ code: "CO1" }],
      [...rows, { code: "OBJ-1", average: 0.8 }],
    ),
    [],
  );
});

test("保留总结中的多项问题和连续六条计划，不在首行或160字处截断", () => {
  const actions = Array.from(
    { length: 6 },
    (_, i) =>
      i +
      1 +
      ".通过案例训练与课堂讨论强化模块设计，结合阶段反馈核查学生对工程任务的理解。",
  ).join("\n");
  const report = extractHistory(
    "1.课程总结：\n1．教学内容覆盖课程目标。\n3．综合运用Python知识的能力有待进一步提高。\n4. 模块化开发仍存在提升空间。\n5. 部分学生课后练习的参与度有待提高。\n2.持续改进措施（结合课程多维评价及总结给出下一阶段改进措施）：\n下次课程的拟改进措施：\n" +
      actions +
      "\n审核意见：不应导入",
  );
  assert.match(report.problem, /综合运用[\s\S]*模块化开发[\s\S]*课后练习/u);
  assert.doesNotMatch(report.problem, /教学内容覆盖/u);
  assert.equal(report.action, actions);
  assert.ok(
    historySelectionSchema.safeParse({
      mode: "UPLOAD",
      term: "2025",
      problem: report.problem,
      action: actions,
      plan: actions,
      result: "部分完成",
      values: [],
    }).success,
  );
});
test("连续两轮报告只提取最近一轮的问题和后续计划", () => {
  const data = extractHistory(
    "课程目标1\n（1）上一轮教学的问题及本次教学改进\n上次训练不足。\n（2）本次教学存在的问题\n模块拆分不合理。\n边界测试覆盖不足。\n（3）持续改进方法\n1. 增加代码评审。\n2. 补充测试用例。",
  );
  assert.equal(data.problem, "模块拆分不合理。\n边界测试覆盖不足。");
  assert.equal(data.action, "1. 增加代码评审。\n2. 补充测试用例。");
});

test("附件标题、附件编号及超链接域不进入历史记录", () => {
  for (const heading of [
    "（四） 附件（请保留原附件编号）",
    "附件3.1 《问卷》",
  ]) {
    const data = extractHistory(
      "持续改进措施\n增加案例。\n" +
        heading +
        "\n课程目标1达成度为0.98\n附件3.1 HYPERLINK javascript:void(0);",
    );
    assert.equal(data.action, "增加案例。");
    assert.deepEqual(data.means, {});
  }
});

test("跳过成绩附件后继续读取综合评价和课程总结，排除末尾问卷附件", () => {
  const data = extractHistory(
    "（四）附件（保留编号）\n附件2.1 考试统计\n课程目标1达成度为0.98\n三、课程质量综合评价与持续改进\n（三）课程总结与持续改进举措\n课程总结（内容包括但不限于所列）：\n3．达成度仍有提高空间。\n6．课后练习参与积极性不高。\n7．学习主动性不足。\n8．上年度考试难度偏低，本年度已调整。\n2.持续改进措施\n下次课程的拟改进措施：\n增加综合实验。\n（四）附件\n附件3.1 学生问卷",
  );
  assert.match(
    data.problem,
    /仍有提高空间[\s\S]*积极性不高[\s\S]*主动性不足[\s\S]*本年度已调整/u,
  );
  assert.equal(data.action, "增加综合实验。");
  assert.deepEqual(data.means, {});
});

test("两期对比按目标匹配问卷值，不丢零值、不接受超界自评", () => {
  const row = { code: "CO1", average: 0.76, survey: 0 };
  assert.deepEqual(matchHistoryValues([{ code: "OBJ-1" }], [row]), [
    { ...row, code: "OBJ-1" },
  ]);
  const upload = {
    mode: "UPLOAD",
    term: "2025",
    problem: "",
    action: "",
    values: [row],
  };
  assert.ok(historySelectionSchema.safeParse(upload).success);
  assert.ok(
    !historySelectionSchema.safeParse({
      ...upload,
      values: [{ ...row, survey: 1.1 }],
    }).success,
  );
});
