import React from "react";

type PreviewComponent = {
  componentId: string;
  name: string;
  score: string | null;
  status: string;
};

export type GradeImportPreviewRow = {
  rowNumber: number;
  studentNo: string | null;
  studentName: string | null;
  finalScore: string | null;
  specialStatus: string;
  specialReason: string | null;
  previewStatus: string;
  errorDetail: { message?: string } | null;
  rawRow: { components: PreviewComponent[] } | string[];
};

function componentsOf(row: GradeImportPreviewRow) {
  return Array.isArray(row.rawRow) ? [] : row.rawRow.components;
}

export function GradeImportPreviewTable({
  rows,
  statusLabel,
}: {
  rows: GradeImportPreviewRow[];
  statusLabel: (status: string) => string;
}) {
  const columns = new Map<string, string>();
  for (const row of rows) {
    for (const component of componentsOf(row)) {
      columns.set(component.componentId, component.name);
    }
  }
  const componentColumns = [...columns];
  const displayGrade = (score: string | null, status: string) =>
    score ??
    (status === "NOT_ENTERED" || status === "SCORED"
      ? "—"
      : statusLabel(status));

  if (!rows.length) {
    return (
      <p className="mt-3 text-slate-600">成绩表中没有可预览的学生记录。</p>
    );
  }

  return (
    <div
      aria-label="学生成绩预览明细"
      className="mt-3 max-h-80 overflow-auto rounded-md border border-sky-200 bg-white"
      role="region"
      tabIndex={0}
    >
      <table className="min-w-full text-left text-sm">
        <caption className="sr-only">
          学生成绩导入预览，共 {rows.length} 行
        </caption>
        <thead className="sticky top-0 bg-sky-100 text-sky-950">
          <tr>
            {["原表行号", "学号", "姓名", "平台计算总评"].map((label) => (
              <th
                className="px-3 py-2 whitespace-nowrap"
                key={label}
                scope="col"
              >
                {label}
              </th>
            ))}
            {componentColumns.map(([id, name]) => (
              <th className="px-3 py-2 whitespace-nowrap" key={id} scope="col">
                {name}
              </th>
            ))}
            <th className="px-3 py-2 whitespace-nowrap" scope="col">
              校验结果
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((row) => {
            const components = componentsOf(row);
            const valid = row.previewStatus === "VALID";
            return (
              <tr
                className={valid ? "even:bg-slate-50" : "bg-red-50"}
                key={row.rowNumber}
              >
                <td className="px-3 py-2 tabular-nums">{row.rowNumber}</td>
                <td className="px-3 py-2 whitespace-nowrap">
                  {row.studentNo || "—"}
                </td>
                <td className="px-3 py-2 whitespace-nowrap">
                  {row.studentName || "—"}
                </td>
                <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                  {row.specialStatus === "NOT_ENTERED" ||
                  row.specialStatus === "SCORED"
                    ? "导入后计算"
                    : statusLabel(row.specialStatus)}
                  {row.specialReason ? `（${row.specialReason}）` : null}
                </td>
                {componentColumns.map(([id]) => {
                  const component = components.find(
                    ({ componentId }) => componentId === id,
                  );
                  return (
                    <td
                      className="px-3 py-2 whitespace-nowrap tabular-nums"
                      key={id}
                    >
                      {component
                        ? displayGrade(component.score, component.status)
                        : "—"}
                    </td>
                  );
                })}
                <td
                  className={`px-3 py-2 whitespace-nowrap ${valid ? "text-emerald-800" : "text-red-700"}`}
                >
                  {valid ? "通过" : (row.errorDetail?.message ?? "校验未通过")}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
