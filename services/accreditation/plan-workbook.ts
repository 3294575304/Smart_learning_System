import { strToU8, zipSync } from "fflate";
import type { Plan } from "./schemas";

export const planColumns = ["毕业要求", "指标点", "支撑课程及教学环节", "权重"];
type Value = string | number;

export function planRows(plan: Plan) {
  return plan.requirements.flatMap((title, i) => {
    const points = plan.points.filter(
      (p) => Number(p.id.split("-")[0]) === i + 1,
    );
    const count = points.reduce((n, p) => n + p.supports.length, 0);
    const requirement = title.replace(
      new RegExp("^\\s*" + (i + 1) + "[.．、]\\s*"),
      "",
    );
    const label = i + 1 + ". " + requirement;
    if (!count)
      return [
        { values: [label, "", "", ""], requirementSpan: 1, pointSpan: 1 },
      ];
    return points.flatMap((point, j) =>
      point.supports.map((support, k) => ({
        values: [
          !j && !k ? label : "",
          !k
            ? point.description.startsWith(point.id)
              ? point.description
              : point.id + "  " + point.description
            : "",
          support.course,
          support.weight,
        ] as Value[],
        requirementSpan: !j && !k ? count : 0,
        pointSpan: !k ? point.supports.length : 0,
      })),
    );
  });
}

export function planWorkbook(plan: Plan) {
  const rows = planRows(plan);
  const merges: string[] = [];
  rows.forEach(({ requirementSpan, pointSpan }, i) => {
    if (requirementSpan > 1)
      merges.push(`A${i + 2}:A${i + 1 + requirementSpan}`);
    if (pointSpan > 1) merges.push(`B${i + 2}:B${i + 1 + pointSpan}`);
  });
  return workbook(
    "培养方案",
    [planColumns, ...rows.map((r) => r.values)],
    [34, 56, 44, 12],
    merges,
  );
}

export function syllabusWorkbook(rows: Value[][]) {
  return workbook(
    "教学大纲汇总",
    [
      [
        "课程名称",
        "课程归类",
        "支撑指标点",
        "教学大纲文档",
        "课程目标数",
        "课程目标明细",
        "责任教师",
        "教师端同步状态",
      ],
      ...rows,
    ],
    [34, 18, 24, 34, 14, 68, 18, 22],
  );
}

function escapeXml(text: string) {
  return Array.from(text, (ch) =>
    ch >= " " || "\t\n\r".includes(ch) ? ch : "",
  )
    .join("")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

// Use literal inline strings even when imported text starts with a formula character.
function workbook(
  name: string,
  rows: Value[][],
  widths: number[],
  merges: string[] = [],
) {
  const ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const rel =
    "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const relationships = (links: string[][]) =>
    strToU8(
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${links.map(([type, target], i) => `<Relationship Id="rId${i + 1}" Type="${rel}/${type}" Target="${target}"/>`).join("")}</Relationships>`,
    );
  const cols = widths
    .map(
      (w, i) =>
        `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`,
    )
    .join("");
  const spans = new Map(
    merges.map((m) => {
      const [a, b] = m.split(":");
      return [a, Number(b.slice(1)) - Number(a.slice(1)) + 1];
    }),
  );
  const data = rows
    .map((row, i) => {
      let height = 28;
      const cells = row
        .map((v, j) => {
          const ref = String.fromCharCode(65 + j) + (i + 1);
          if (typeof v === "string") {
            const lines = v
              .split("\n")
              .reduce(
                (n, line) =>
                  n +
                  Math.max(1, Math.ceil((line.length * 2) / (widths[j] - 3))),
                0,
              );
            height = Math.max(
              height,
              Math.ceil((lines * 17 + 6) / (spans.get(ref) ?? 1)),
            );
          }
          const attr = `r="${ref}" s="${!i ? 1 : typeof v === "number" ? 2 : 0}"`;
          if (
            name === "培养方案" &&
            i > 0 &&
            j < 2 &&
            typeof v === "string" &&
            v
          ) {
            const bold = j === 0 ? v : (v.match(/^\d+-\d+/)?.[0] ?? "");
            const rest = v.slice(bold.length);
            const tail = rest
              ? `<r><t xml:space="preserve">${escapeXml(rest)}</t></r>`
              : "";
            return `<c ${attr} t="inlineStr"><is><r><rPr><b/></rPr><t>${escapeXml(bold)}</t></r>${tail}</is></c>`;
          }
          return typeof v === "number"
            ? `<c ${attr}><v>${v}</v></c>`
            : `<c ${attr} t="inlineStr"><is><t xml:space="preserve">${escapeXml(v)}</t></is></c>`;
        })
        .join("");
      return `<row r="${i + 1}" ht="${Math.min(409, height)}" customHeight="1">${cells}</row>`;
    })
    .join("");
  const mergeXml = merges.length
    ? `<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join("")}</mergeCells>`
    : "";
  const mime = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  const edge = ["left", "right", "top", "bottom"]
    .map((side) => `<${side} style="thin"><color rgb="FF94A3B8"/></${side}>`)
    .join("");
  const styles = ["left", "center", "center"]
    .map(
      (align, i) =>
        `<xf numFmtId="0" fontId="${i === 1 ? 1 : 0}" fillId="${i === 1 ? 2 : 0}" borderId="1" xfId="0" applyAlignment="1" applyBorder="1" applyFill="1" applyFont="1"><alignment horizontal="${align}" vertical="center" wrapText="1"/></xf>`,
    )
    .join("");
  return zipSync({
    "[Content_Types].xml": strToU8(
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${mime}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${mime}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${mime}.styles+xml"/></Types>`,
    ),
    "_rels/.rels": relationships([["officeDocument", "xl/workbook.xml"]]),
    "xl/workbook.xml": strToU8(
      `<workbook xmlns="${ns}" xmlns:r="${rel}"><sheets><sheet name="${name}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    ),
    "xl/_rels/workbook.xml.rels": relationships([
      ["worksheet", "worksheets/sheet1.xml"],
      ["styles", "styles.xml"],
    ]),
    "xl/styles.xml": strToU8(
      `<styleSheet xmlns="${ns}"><fonts count="2"><font><sz val="11"/><name val="微软雅黑"/></font><font><b/><sz val="11"/><name val="微软雅黑"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border/><border>${edge}<diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3">${styles}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
    ),
    "xl/worksheets/sheet1.xml": strToU8(
      `<worksheet xmlns="${ns}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${cols}</cols><sheetData>${data}</sheetData>${mergeXml}</worksheet>`,
    ),
  });
}
