import {
  comparisonText,
  extractHistory,
} from "@/services/quality-reports/history";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import test from "node:test";

import { GradeValueStatus, QualityReportSourceType } from "@prisma/client";

import {
  buildDeterministicNarrative,
  calculateQualityReportStatistics,
} from "@/services/quality-reports/calculation";
import { buildQualityReportDocx } from "@/services/quality-reports/docx-writer";
import type { QualityReportSourceSnapshot } from "@/services/quality-reports/schemas";

const exec = promisify(execFile);
const python =
  process.env.QUALITY_REPORT_PYTHON ||
  (process.platform === "win32"
    ? path.join(
        process.env.USERPROFILE ?? "",
        ".cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe",
      )
    : "python");

test("真实 DOCX 保留模板字体与私有字段边界，图表比例和坐标正确", async (t) => {
  try {
    await exec(python, ["-c", "import docx, PIL"], { windowsHide: true });
  } catch {
    t.skip(
      "需要配置 QUALITY_REPORT_PYTHON 并安装 python-docx、Pillow 才能核验真实 DOCX",
    );
    return;
  }
  const source: QualityReportSourceSnapshot = {
    course: {
      id: "test",
      name: "Python",
      courseNo: "PY",
      term: "2026",
      teacherName: "示例教师",
      courseNature: "选修",
      credits: 2,
      majorClass: "示例班",
      college: "示例学院",
      major: "示例专业",
      teachingMethodDetails: "",
      scoringCriteria: "",
    },
    classroom: { id: null, name: "示例班" },
    sourceType: QualityReportSourceType.UPLOAD,
    components: [{ code: "final", name: "期末考试", weight: 1 }],
    students: [20, 40, 80].map((score, index) => ({
      studentId: null,
      studentNo: `000${index}`,
      displayName: "示例学生",
      status: GradeValueStatus.SCORED,
      componentScores: { final: score },
      totalScore: score,
    })),
    outcomes: ["OBJ-1", "OBJ-2", "OBJ-3"].map((code) => ({
      code,
      title: "知识目标",
      description: "掌握程序设计。",
      threshold: 0.68,
      attainmentIndex: 0.4667,
      participantCount: 3,
      studentScores: [20, 40, 80],
      componentAllocations: [{ componentCode: "final", allocationRate: 1 / 3 }],
    })),
    attendance: { sessionCount: 0, presentRate: null },
    survey: null,
    sourceReference: {},
  };
  const temp = await mkdtemp(path.join(os.tmpdir(), "report-layout-test-"));
  try {
    for (const mode of ["survey", "suppressed", "none"] as const) {
      source.survey =
        mode === "none"
          ? null
          : {
              surveyId: "test",
              title: "示例问卷",
              mode: "ANONYMOUS",
              summaryRevisionId: "test",
              summaryRevisionNumber: 1,
              responseCount: 6,
              eligibleCount: 6,
              responseRate: 1,
              minSampleSize: 5,
              isSuppressed: mode === "suppressed",
              overallMean: 4.5,
              outcomes: [
                { code: "OBJ-1", title: "知识目标", count: 6, mean: 4.5 },
              ],
              dimensions: [],
              themes: [],
              themeNarrative: "",
              ruleVersion: "test",
            };
      const statistics = calculateQualityReportStatistics(source);
      const narrative = buildDeterministicNarrative(source, statistics);
      // Old teacher-approved prose must also be normalized at the export boundary.
      narrative.outcomeAnalysis =
        "OBJ-1达成度0.47，课程目标OBJ-2、OBJ-3按正式数据展示。";
      const output = path.join(temp, `${mode}.docx`);
      await writeFile(
        output,
        await buildQualityReportDocx(source, statistics, narrative, {
          reviewed: true,
        }),
      );
      if (mode === "none") {
        assert.equal(
          comparisonText(source, narrative.improvementMeasures),
          narrative.improvementMeasures,
        );
        const history = {
          term: "2024–2025 学年",
          values: [{ code: "OBJ-1", average: 0.7033, survey: 0.9 }],
          problem: "程序边界分析不足。",
          plan: "增加异常输入练习。",
          action: "增设边界测试。",
        };
        const withHistory = { ...source, history };
        const baseOutcome = source.outcomes[0];
        assert.ok(baseOutcome);
        const sameTerm = comparisonText(
          {
            ...withHistory,
            course: { ...source.course, name: "Python 程序设计" },
            outcomes: [0.7541, 0.7506, 0.8256].map((attainmentIndex, i) => ({
              ...baseOutcome,
              code: "OBJ-" + (i + 1),
              title: ["知识", "能力", "素养"][i] ?? "",
              threshold: 0.68,
              studentScores: [],
              attainmentIndex,
            })),
            history: {
              ...history,
              values: [0.7541, 0.7506, 0.8256].map((average, i) => ({
                code: "OBJ-" + (i + 1),
                average,
              })),
            },
          },
          narrative.improvementMeasures,
        );
        assert.equal(sameTerm.match(/持平/gu)?.length, 1);
        assert.match(
          sameTerm,
          /课程目标2（能力）[\s\S]*借阅记录[\s\S]*模块化实验[\s\S]*作业讲评/u,
        );
        assert.doesNotMatch(sameTerm, /复核|待授课教师核实|稳步提升/u);
        const improvementMeasures = comparisonText(
          withHistory,
          narrative.improvementMeasures,
        );
        assert.match(improvementMeasures, /下降0.2366/u);
        assert.match(extractHistory(improvementMeasures).problem, /课程目标1/u);
        assert.doesNotMatch(
          extractHistory(improvementMeasures).problem,
          /增加异常输入练习|增设边界测试/u,
        );
        assert.match(extractHistory(improvementMeasures).action, /借阅记录/u);
        const compared = path.join(temp, "prior.docx");
        await writeFile(
          compared,
          await buildQualityReportDocx(
            withHistory,
            statistics,
            { ...narrative, improvementMeasures },
            { reviewed: true },
          ),
        );
        await exec(
          python,
          [
            "-c",
            [
              "import sys,io,zipfile",
              "from docx import Document",
              "from PIL import Image",
              "def check(file,flag):",
              " z=zipfile.ZipFile(file)",
              " text=z.read('word/document.xml').decode()",
              " for key in ['上一轮教学问题与改进计划','本轮改进措施与成效','本轮教学存在的问题','持续改进方法','report:comparison','增设边界测试','0.7033']:",
              "  assert (key in text)==flag,key",
              " assert '复核平均达成度' not in text and '复核个体未达标情况' not in text",
              " imgs=[Image.open(io.BytesIO(z.read(n))).convert('RGB') for n in z.namelist() if n.startswith('word/media/') and n.endswith('.png')]",
              " assert '绿色虚线' not in text",
              " assert not any((0,132,91) in im.getdata() for im in imgs if im.size==(1400,860))",
              " pair=[im for im in imgs if im.size==(1080,740)]",
              " assert len(pair)==2*int(flag)",
              " assert text.count('report:comparison')==2*int(flag)",
              " if flag: assert any((189,81,76) in im.getdata() for im in pair)",
              " if flag: assert not any((229,124,44) in im.getdata() for im in pair)",
              " if flag:",
              "  assert text.index('2.持续改进措施：') < text.index('report:comparison') < text.index('两期课程目标达成情况对比') < text.index('上一轮教学问题与改进计划')",
              "  paragraphs=Document(file).tables[6].cell(5,0).paragraphs",
              "  lines=[p.text for p in paragraphs]",
              "  i=lines.index('（1）上一轮教学问题与改进计划')",
              "  assert lines[i+1:i+5]==['程序边界分析不足。','增加异常输入练习。','（2）本轮改进措施与成效','增设边界测试。']",
              "  assert all(paragraphs[j].paragraph_format.keep_with_next for j in (i,i+3))",
              "check(sys.argv[1],False)",
              "check(sys.argv[2],True)",
            ].join("\n"),
            output,
            compared,
          ],
          { windowsHide: true },
        );
      }
      const checked = await exec(
        python,
        [
          "tests/quality-reports/check-docx-layout.py",
          output,
          "assets/report-templates/quality-report-2024.docx",
          mode,
        ],
        { windowsHide: true },
      );
      assert.match(checked.stdout, /checks passed/u);
      assert.equal(source.outcomes[0]?.code, "OBJ-1");
      assert.match(narrative.outcomeAnalysis, /OBJ-1/u);
    }
    const withoutAttainment: QualityReportSourceSnapshot = {
      ...source,
      sourceType: QualityReportSourceType.PLATFORM,
      outcomes: source.outcomes.map((outcome) => ({
        ...outcome,
        attainmentIndex: null,
        participantCount: 0,
        studentScores: [],
      })),
    };
    const statistics = calculateQualityReportStatistics(withoutAttainment);
    const narrative = buildDeterministicNarrative(
      withoutAttainment,
      statistics,
    );
    narrative.outcomeAnalysis = "无达成度时不应出现在文档中的分析";
    const output = path.join(temp, "missing-attainment.docx");
    await writeFile(
      output,
      await buildQualityReportDocx(withoutAttainment, statistics, narrative),
    );
    await exec(
      python,
      [
        "-c",
        [
          "import sys; from docx import Document",
          "document = Document(sys.argv[1])",
          "section = document.tables[5].cell(5, 0)",
          "assert section.tables and all(not cell.text.strip() for cell in section.tables[0].rows[-1].cells[-3:])",
          "assert not section._tc.xpath('.//w:drawing')",
          "assert sys.argv[2] not in section.text",
        ].join("\n"),
        output,
        narrative.outcomeAnalysis,
      ],
      { windowsHide: true },
    );
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
