import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  GradeImportPreviewTable,
  type GradeImportPreviewRow,
} from "../../components/courses/grade-import-preview-table";

test("逐学生预览保留零分、特殊状态和旧工作簿的校验错误", () => {
  const row: GradeImportPreviewRow = {
    rowNumber: 2,
    studentNo: "001",
    studentName: "学生甲",
    finalScore: "0",
    specialStatus: "SCORED",
    specialReason: null,
    previewStatus: "VALID",
    errorDetail: null,
    rawRow: {
      components: [
        {
          componentId: "exam",
          name: "期末考试",
          score: null,
          status: "ABSENT",
        },
      ],
    },
  };
  const html = renderToStaticMarkup(
    createElement(GradeImportPreviewTable, {
      rows: [
        row,
        {
          ...row,
          rowNumber: 3,
          studentNo: "002",
          studentName: "学生乙",
          previewStatus: "INVALID",
          errorDetail: { message: "姓名与班级名单不符" },
          rawRow: [],
        },
      ],
      statusLabel: (status) => (status === "ABSENT" ? "缺考" : status),
    }),
  );

  assert.match(html, /期末考试.*001.*学生甲.*导入后计算.*缺考.*通过/u);
  assert.match(html, /002.*学生乙.*姓名与班级名单不符/u);
});
