"use client";

import { standaloneInputClass } from "./standalone-workspace-types";

export function ColumnSelect({
  headers,
  value,
  onChange,
  optional = false,
}: {
  headers: string[];
  value: string;
  onChange: (value: string) => void;
  optional?: boolean;
}) {
  return (
    <select
      className={standaloneInputClass}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      required={!optional}
    >
      <option value="">{optional ? "不使用" : "选择成绩列"}</option>
      {headers.map((header, index) => (
        <option key={`${index}-${header}`} value={header}>
          {header || `第 ${index + 1} 列`}
        </option>
      ))}
    </select>
  );
}
