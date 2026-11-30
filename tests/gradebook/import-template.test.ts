import assert from "node:assert/strict";
import test from "node:test";

import { describeWorkbookShapeProblem } from "@/services/gradebook/grade-import-service";

type SheetShape = Parameters<typeof describeWorkbookShapeProblem>[0][number];

function sheet(
  name: string,
  headers: string[],
  options: { hidden?: boolean } = {},
): SheetShape {
  return {
    name,
    hidden: options.hidden ?? false,
    rows: [
      {
        rowNumber: 1,
        cells: headers.map((value) => ({ value })),
      },
    ],
  };
}

test("多工作表完整成绩单提示改用导入模板", () => {
  const message = describeWorkbookShapeProblem([
    sheet("总评", ["学号", "姓名", "平时表现（10%）"]),
    sheet("平时表现", ["学号", "姓名", "平时表现（100分）"]),
    sheet("期末考试", ["学号", "姓名", "期末考试（100分）"]),
  ]);
  assert.match(message, /完整成绩单/u);
  assert.match(message, /3 个工作表/u);
  assert.match(message, /下载导入模板/u);
});

test("缺少总评表但仍按学号列可识别为成绩单", () => {
  const message = describeWorkbookShapeProblem([
    sheet("明细", ["学号", "姓名", "成绩"]),
    sheet("汇总", ["学号", "姓名", "成绩"]),
  ]);
  assert.match(message, /完整成绩单/u);
});

test("普通多工作表只说明只能有一个工作表", () => {
  const message = describeWorkbookShapeProblem([
    sheet("班级名单", ["序号", "姓名"]),
    sheet("说明", ["项目", "内容"]),
  ]);
  assert.match(message, /只能包含 1 个工作表/u);
  assert.doesNotMatch(message, /完整成绩单/u);
});

test("单工作表命名不符时指出实际名称", () => {
  assert.match(
    describeWorkbookShapeProblem([sheet("Sheet1", ["学年学期(文本)"])]),
    /当前为「Sheet1」/u,
  );
  assert.match(
    describeWorkbookShapeProblem([
      sheet("sheet", ["学年学期(文本)"], { hidden: true }),
    ]),
    /（已隐藏）/u,
  );
});
