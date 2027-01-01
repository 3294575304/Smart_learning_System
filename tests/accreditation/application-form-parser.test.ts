import assert from "node:assert/strict";
import test from "node:test";
import { strToU8, zipSync } from "fflate";
import { parseApplicationFormDocx } from "../../services/accreditation/application-form-parser";
import { evaluate } from "../../services/accreditation/calculation.mjs";
import { planSchema } from "../../services/accreditation/schemas";
import { compareRequirements } from "../../services/accreditation/reference-report";

function buildMockDocx(documentXml: string): Buffer {
  const zipped = zipSync({
    "word/document.xml": strToU8(documentXml),
  });
  return Buffer.from(zipped);
}

function cell(text: string, vMerge?: "restart" | "cont"): string {
  const vm =
    vMerge === "restart"
      ? `<w:tcPr><w:vMerge w:val="restart"/></w:tcPr>`
      : vMerge === "cont"
        ? `<w:tcPr><w:vMerge/></w:tcPr>`
        : "";
  const paras = text
    .split("\n")
    .map((line) => `<w:p><w:r><w:t>${line}</w:t></w:r></w:p>`)
    .join("");
  return `<w:tc>${vm}${paras}</w:tc>`;
}

test("带权重版《工程教育认证申请书（表5）》可反算原始达成度并严格匹配表6与planSchema", () => {
  const xml = `
    <w:document>
      <w:body>
        <w:p><w:r><w:t>12条毕业要求中，每条毕业要求的达成情况评价结果值均大于阈值 0.65。</w:t></w:r></w:p>
        <w:tbl>
          <w:tr>${cell("申请学校")}${cell("金陵科技学院")}${cell("申请专业")}${cell("智能科学与技术")}</w:tr>
        </w:tbl>
        <w:tbl>
          <w:tr>
            ${cell("专业毕业要求")}
            ${cell("观测点")}
            ${cell("课程名称/相关课程目标")}
            ${cell("评价依据")}
            ${cell("评价方法和结果")}
            ${cell("责任人")}
          </w:tr>
          <w:tr>
            ${cell("1.工程知识：掌握数学和工程基础知识", "restart")}
            ${cell("1-1 能够将数学工具用于表述复杂工程问题", "restart")}
            ${cell("线性代数/课程目标1：掌握线性代数基本方法")}
            ${cell("（作业*0.3+期末*0.7）/（100*0.3+100*0.7）*0.4（权重）")}
            ${cell("定量评价：0.320")}
            ${cell("曾岳")}
          </w:tr>
          <w:tr>
            ${cell("", "cont")}
            ${cell("", "cont")}
            ${cell("高等数学/课程目标1：掌握高等数学建模方法")}
            ${cell("（作业*0.3+期末*0.7）/（100*0.3+100*0.7）*0.6（权重）")}
            ${cell("定量评价：0.450")}
            ${cell("曾岳")}
          </w:tr>
          <w:tr>
            ${cell("", "cont")}
            ${cell("1-2 能够运用专业模型求解复杂工程问题", "restart")}
            ${cell("高等数学/课程目标2：掌握综合微积分推演")}
            ${cell("（作业*0.2+期末*0.8）/（100*0.2+100*0.8）*1.0（权重）")}
            ${cell("定量评价：0.700")}
            ${cell("曾岳")}
          </w:tr>
        </w:tbl>
        <w:tbl>
          <w:tr>${cell("毕业要求")}${cell("基于课程的毕业要求达成值")}${cell("评价结论")}</w:tr>
          <w:tr>${cell("1工程知识")}${cell("0.700")}${cell("达成")}</w:tr>
        </w:tbl>
      </w:body>
    </w:document>
  `;

  const parsed = parseApplicationFormDocx(
    buildMockDocx(xml),
    "金陵科技学院-2026版申请书.docx",
  );
  assert.ok(parsed);
  assert.equal(parsed.documentMode, "application_weighted");
  const plan = parseApplicationFormDocx(buildMockDocx(xml), "2026版培养方案附权重.docx");
  assert.equal(plan?.documentMode, "plan");
  assert.equal(plan.source, "2026版培养方案附权重.docx");
  assert.equal(plan.threshold, 0.65);
  const unnamed = buildMockDocx(xml.replace("申请学校", "学校").replace("12条毕业要求", "人才培养 方 案 12条毕业要求"));
  assert.equal(parseApplicationFormDocx(unnamed, "附件.docx")?.documentMode, "plan");
  assert.equal(parseApplicationFormDocx(unnamed, "申请书.docx")?.documentMode, "application_weighted");
  assert.deepEqual(plan.extractedCourseScores, []);
  assert.deepEqual(plan.points[0].supports.map(s => s.weight), parsed.points[0].supports.map(s => s.weight));
  assert.ok(plan.courses.every(c => c.goals.length === 0));
  assert.ok(plan.points.every(p => p.supports.every(s => s.goals.length === 0)));
  assert.equal(parsed.threshold, 0.65);
  assert.equal(parsed.requirements.length, 1);
  assert.equal(parsed.points.length, 2);
  assert.equal(parsed.courses.length, 2);
  assert.equal(parsed.anomalies.length, 0);
  assert.equal(parsed.referenceReport?.[0]?.value, 0.7);
  for (const raw of ["", "0", "0.701236"]) {
    const alternate = parseApplicationFormDocx(
      buildMockDocx(xml.replace(cell("0.700"), cell(raw))),
      "申请书.docx",
    );
    assert.equal(
      alternate?.referenceReport?.[0]?.value,
      raw ? Number(raw) : undefined,
    );
  }

  // 验证 planSchema 兼容
  const validatedPlan = planSchema.parse({
    name: parsed.name ?? "智能科学与技术",
    version: parsed.version ?? "2026版",
    source: parsed.source,
    referenceReport: parsed.referenceReport,
    threshold: parsed.threshold ?? 0.65,
    confirmed: false,
    requirements: parsed.requirements,
    points: parsed.points,
    courses: parsed.courses,
  });

  // 验证反算原始得分：0.32/0.4=0.80，0.45/0.6=0.75，0.70/1.0=0.70
  const scores = Object.fromEntries(
    parsed.extractedCourseScores.map((c) => [
      c.courseName,
      Object.fromEntries(c.objectives.map((o) => [o.id, o.score])),
    ]),
  );
  assert.equal(scores["线性代数"]["OBJ-1"], 0.8);
  assert.equal(scores["高等数学"]["OBJ-1"], 0.75);
  assert.equal(scores["高等数学"]["OBJ-2"], 0.7);

  // 验证代入系统正式引擎计算：1-1=0.77，1-2=0.70 -> GR1=min(0.77,0.70)=0.70
  const submitted = Object.fromEntries(
    Object.keys(scores).map((k) => [k, new Date().toISOString()]),
  );
  const report = evaluate(
    {
      ...validatedPlan,
      confirmed: true,
      cycles: [{ id: "c1", name: "2026届", scores, submitted, locked: false, phase: "已发布" }],
    },
    "c1",
  );
  assert.equal(report.ready, true);
  assert.equal(Number(report.requirements[0].value?.toFixed(4)), 0.7);
  const restored = planSchema.parse(JSON.parse(JSON.stringify(validatedPlan)));
  assert.deepEqual(restored.referenceReport, parsed.referenceReport);
  const compare = (value: number | null) =>
    compareRequirements(
      [{ ...report.requirements[0], value }],
      restored.referenceReport,
    )[0];
  assert.equal(compare(0.702).status, "matched");
  assert.equal(compare(0.69).difference, -0.01);
  assert.equal(compare(0.725).difference, 0.025);
  assert.equal(compare(null).status, "pending");
  assert.equal(compare(0).status, "different");
  assert.equal(
    compareRequirements(report.requirements, undefined)[0].status,
    "missing",
  );
  assert.deepEqual(restored.referenceReport, parsed.referenceReport);
  const row = { id: 1, name: "工程知识", value: 0.7 };
  for (const rows of [
    [row, row],
    [{ ...row, id: 2 }],
    [{ ...row, value: 1.01 }],
  ]) {
    assert.equal(
      planSchema.safeParse({ ...restored, referenceReport: rows }).success,
      false,
    );
  }
});

test("无权重版《工程教育认证申请书（表4）》可拆分同格双课程并保留0%权重待核对", () => {
  const xml = `
    <w:document>
      <w:body>
        <w:tbl>
          <w:tr>${cell("申请学校")}${cell("南京工程学院")}${cell("申请专业")}${cell("自动化")}</w:tr>
        </w:tbl>
        <w:tbl>
          <w:tr>
            ${cell("专业毕业要求")}
            ${cell("观测点")}
            ${cell("用于评价的数据来源")}
            ${cell("评价数据")}
            ${cell("评价方法")}
            ${cell("责任人")}
          </w:tr>
          <w:tr>
            ${cell("毕业要求1-工程知识：工程基础应用", "restart")}
            ${cell("1-1 掌握数学与自然科学知识", "restart")}
            ${cell("过程控制系统C课程目标1：掌握过程控制建模\n机械基础C课程目标1：掌握机械装置分析")}
            ${cell("评价依据：过程40%、期末60%；评价值：0.815\n评价依据：过程40%、期末60%；评价值：0.650")}
            ${cell("定量评价")}
            ${cell("沈亚斌")}
          </w:tr>
        </w:tbl>
      </w:body>
    </w:document>
  `;

  const parsed = parseApplicationFormDocx(
    buildMockDocx(xml),
    "南京工程学院-2025版申请书.docx",
  );
  assert.ok(parsed);
  assert.equal(parsed.documentMode, "application_unweighted");
  assert.equal(parsed.points.length, 1);
  assert.equal(parsed.points[0].supports.length, 2);
  assert.equal(parsed.points[0].supports[0].weight, 0);
  assert.equal(parsed.points[0].supports[0].level, "待核对");
  assert.equal(parsed.extractedCourseScores.length, 2);
  const byCourse = Object.fromEntries(
    parsed.extractedCourseScores.map((c) => [c.courseName, c.objectives[0].score]),
  );
  assert.equal(byCourse["过程控制系统C"], 0.815);
  assert.equal(byCourse["机械基础C"], 0.65);
});
