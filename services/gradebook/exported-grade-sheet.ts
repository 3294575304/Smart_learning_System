import {
  columnNameFromIndex,
  parsedRowValues,
  type ParsedSpreadsheetSheet,
} from "@/services/student-imports/spreadsheet-parser";

// 将平台导出的两行表头还原成导入器使用的一行，保留原表行号供逐行修正。
export function normalizeExportedGradeSheet(
  sheet: ParsedSpreadsheetSheet,
): ParsedSpreadsheetSheet {
  const [first, second] = sheet.rows;
  if (
    !first ||
    !second ||
    !["总评", "平时成绩表", "总评成绩表"].includes(sheet.name)
  )
    return sheet;
  const headers = parsedRowValues(first);
  const sub = parsedRowValues(second);
  const regular = sheet.name !== "总评";
  const total =
    regular && !headers.includes("总评成绩")
      ? headers.lastIndexOf("平时成绩")
      : headers.lastIndexOf("总评成绩");
  const status = headers.length - 1;
  if (
    headers[0] !== "学号" ||
    headers[1] !== "姓名" ||
    headers[status] !== "特殊状态" ||
    sub[0] ||
    sub[1] ||
    total < 3 ||
    total >= status
  )
    return sheet;

  const weights = headers.slice(2, total).map((_, i) => sub[i + 2] ?? "");
  const splitWeights = weights.every((value) =>
    /^（\d+(?:\.\d+)?%）$/u.test(value),
  );
  if (regular || total + 1 === status) {
    if (!splitWeights || total + 1 !== status) return sheet;
  } else {
    if (total + 1 === status || (!splitWeights && weights.some(Boolean)))
      return sheet;
    for (let i = total + 1; i < status; i += 2) {
      if (
        !headers[i]?.startsWith("课程目标 ") ||
        sub[i] !== "加权得分" ||
        sub[i + 1] !== "达成度"
      )
        return sheet;
    }
  }

  // 仅保留成绩输入、参考总评和特殊状态。达成度必须按本次考核配置重新计算。
  const rows = sheet.rows
    .filter((row, index) => {
      if (index === 1) return false;
      if (index !== sheet.rows.length - 1) return true;
      const [no, name] = parsedRowValues(row);
      return no !== "平均分" || Boolean(name);
    })
    .map((row) => ({
      ...row,
      cells: row.cells.flatMap((cell) => {
        const index = cell.columnIndex;
        if (index === status)
          return [
            {
              ...cell,
              columnIndex: total + 1,
              columnName: columnNameFromIndex(total + 1),
            },
          ];
        if (index > total) return [];
        if (row !== first || index < 2) return [cell];
        // 平时成绩在此处是全科总评，避免与同名考核分项混淆。
        const value =
          index === total ? "总评成绩" : cell.value + (sub[index] ?? "");
        return [{ ...cell, value, rawValue: value }];
      }),
    }));
  return { ...sheet, rows, mergedRanges: [] };
}
