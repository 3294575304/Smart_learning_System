import { strToU8, zipSync } from "fflate";
import type { CourseSyllabusInfo } from "./document-store";
import type { Plan } from "./schemas";
import { cleanTeacherName } from "./course-source";

export function syllabusCourses(plan: Plan): CourseSyllabusInfo[] {
  return plan.courses.map((c) => {
    const supports = plan.points.flatMap((p) =>
      p.supports
        .filter((s) => s.course === c.name)
        .map((s) => ({ point: p.id, goals: s.goals })),
    );
    return {
      name: c.name,
      teacher: cleanTeacherName(c.teacher),
      category: c.category,
      syllabusName: c.syllabusName,
      syllabusSummary: c.syllabusSummary,
      syllabusUploadedAt: c.syllabusUploadedAt,
      linkedPoints: supports.map((s) => s.point),
      goals: (c.goals.length ? c.goals : (c.syllabusTargets ?? [])).map((g) => {
        const mapped = supports
          .filter((s) => s.goals.some((t) => t.id === g.id))
          .map((s) => s.point);
        const target = c.syllabusTargets?.find((t) => t.id === g.id);
        return {
          id: g.id,
          name: g.name,
          points: mapped.length ? mapped : (target?.points ?? []),
        };
      }),
    };
  });
}

function xml(value: string) {
  return Array.from(value)
    .filter((ch) => ch >= " " || ch === "\n" || ch === "\t")
    .join("")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\n", "</w:t><w:br/><w:t>");
}
function p(
  text: string,
  size = 22,
  bold = false,
  center = false,
  page = false,
) {
  return (
    "<w:p><w:pPr>" +
    (page ? "<w:pageBreakBefore/>" : "") +
    '<w:spacing w:before="80" w:after="100" w:line="340"/>' +
    (center ? '<w:jc w:val="center"/>' : "") +
    '</w:pPr><w:r><w:rPr><w:rFonts w:ascii="Calibri" w:eastAsia="宋体"/>' +
    (bold ? '<w:b/><w:color w:val="163C60"/>' : "") +
    '<w:sz w:val="' +
    size +
    '"/></w:rPr><w:t xml:space="preserve">' +
    xml(text) +
    "</w:t></w:r></w:p>"
  );
}
function table(widths: number[], rows: string[][]) {
  const borders = ["top", "bottom", "left", "right", "insideH", "insideV"]
    .map((edge) => "<w:" + edge + ' w:val="single" w:sz="5" w:color="97AEC1"/>')
    .join("");
  return (
    '<w:tbl><w:tblPr><w:tblW w:w="9600" w:type="dxa"/><w:tblBorders>' +
    borders +
    '</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>' +
    widths.map((w) => '<w:gridCol w:w="' + w + '"/>').join("") +
    "</w:tblGrid>" +
    rows
      .map(
        (row, i) =>
          "<w:tr><w:trPr><w:cantSplit/>" +
          (i === 0 ? "<w:tblHeader/>" : "") +
          "</w:trPr>" +
          row
            .map(
              (text, j) =>
                '<w:tc><w:tcPr><w:tcW w:type="dxa" w:w="' +
                widths[j] +
                '"/>' +
                (i === 0 ? '<w:shd w:fill="E5EFF7"/>' : "") +
                '<w:vAlign w:val="center"/></w:tcPr>' +
                p(text, 22, i === 0 || j === 0, j !== 1 || i === 0) +
                "</w:tc>",
            )
            .join("") +
          "</w:tr>",
      )
      .join("") +
    "</w:tbl>"
  );
}
export function syllabusWord(
  info: { majorName: string; cycleName: string; version: string },
  courses: CourseSyllabusInfo[],
) {
  const body = courses
    .map((c, index) => {
      const category =
        c.category === "PUBLIC"
          ? "外院公共课"
          : c.category === "PRACTICE"
            ? "本院实践环节"
            : c.category === "CORE"
              ? "本院核心课"
              : "未分类";
      const teacher = cleanTeacherName(c.teacher);
      const rows = c.goals.map((g) => [
        g.id,
        g.name,
        g.points?.join("、") || "待核对",
      ]);
      return (
        p("《" + c.name + "》教学大纲", 32, true, true, index > 0) +
        p(
          [info.majorName, info.cycleName, info.version].join("　"),
          20,
          false,
          true,
        ) +
        table([1600, 8000], [["课程名称", c.name]]) +
        p("课程归类：" + category + (teacher ? "　　授课教师：" + teacher : "")) +
        p("支撑指标点：" + (c.linkedPoints?.join("、") || "待核对")) +
        (c.syllabusSummary
          ? p("课程简介", 24, true) + p(c.syllabusSummary)
          : "") +
        p("课程目标", 24, true) +
        (rows.length
          ? table(
              [1350, 6100, 2150],
              [["编号", "课程目标", "支撑毕业要求指标点"], ...rows],
            )
          : p("暂未提取课程目标")) +
        p("大纲来源：" + (c.syllabusName || "系统课程记录"), 18) +
        (c.excerpt ? p("大纲内容", 24, true) + p(c.excerpt) : "")
      );
    })
    .join("");
  return Buffer.from(
    zipSync({
      "[Content_Types].xml": strToU8(
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
      ),
      "_rels/.rels": strToU8(
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
      ),
      "word/document.xml": strToU8(
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
          body +
          '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1080" w:bottom="1080" w:left="1153" w:right="1153"/></w:sectPr></w:body></w:document>',
      ),
    }),
  );
}
