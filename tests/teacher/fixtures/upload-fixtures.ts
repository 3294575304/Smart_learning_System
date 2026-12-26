import type { CourseFileUploadFile } from "@/services/course-files/types";

/**
 * 教师端文件上传测试样例工厂（合法样例 + 异常/恶意/边界样例）。
 * 与 docs/testing/teacher-full-test-plan.md §4 清单一一对应。
 */

export function makeUploadFile(options: {
  name: string;
  type: string;
  content: Buffer | Uint8Array | string;
  declaredSize?: number;
}): CourseFileUploadFile {
  const buf =
    typeof options.content === "string"
      ? Buffer.from(options.content, "utf8")
      : Buffer.from(options.content);
  const declaredSize = options.declaredSize ?? buf.byteLength;
  return {
    name: options.name,
    type: options.type,
    size: declaredSize,
    async arrayBuffer() {
      return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    },
  };
}

export function makeWebFile(options: {
  name: string;
  type: string;
  content: Buffer | Uint8Array | string;
}): File {
  const buf =
    typeof options.content === "string"
      ? Buffer.from(options.content, "utf8")
      : Buffer.from(options.content);
  return new File([new Uint8Array(buf)], options.name, { type: options.type });
}

/** FIX-OK-CSV：合法学生名单 CSV（UTF-8） */
export function validRosterCsvFile(name = "roster-valid.csv") {
  const csv = [
    "学号,姓名,班级",
    "20240001,张明,计科1班",
    "20240002,李晓雨,计科1班",
    "20240003,陈思远,计科1班",
  ].join("\n");
  return makeUploadFile({
    name,
    type: "text/csv",
    content: csv,
  });
}

/** FIX-OK-TXT：合法题库/试卷纯文本（≥10 字符） */
export function validQuestionTxtFile(name = "questions-valid.txt") {
  const text = [
    "1. Python 中用于定义函数的关键字是（ ）。",
    "A. func  B. def  C. function  D. lambda",
    "答案：B",
  ].join("\n");
  return makeWebFile({
    name,
    type: "text/plain",
    content: text,
  });
}

/** FIX-OK-JSON：合法题库 JSON */
export function validQuestionJsonFile(name = "questions-valid.json") {
  const payload = JSON.stringify([
    {
      stem: "以下哪个数据结构遵循先进先出（FIFO）原则？",
      type: "SINGLE_CHOICE",
      options: ["栈", "队列", "二叉树", "散列表"],
      answer: "B",
    },
  ]);
  return makeWebFile({
    name,
    type: "application/json",
    content: payload,
  });
}

/** FIX-ERR-EMPTY：0 字节空文件 */
export function emptyUploadFile(name = "empty.csv", type = "text/csv") {
  return makeUploadFile({
    name,
    type,
    content: Buffer.alloc(0),
  });
}

export function emptyWebFile(name = "empty.txt", type = "text/plain") {
  return makeWebFile({
    name,
    type,
    content: Buffer.alloc(0),
  });
}

/** FIX-ERR-OVER-5M：超过 5MB 上限 1 字节的名单文件 */
export function oversizedRosterCsvFile(bytes = 5 * 1024 * 1024 + 1) {
  return makeUploadFile({
    name: "oversized-5mb.csv",
    type: "text/csv",
    content: Buffer.alloc(bytes, 0x61),
  });
}

/** FIX-ERR-OVER-20M：超过 20MB 上限 1 字节的题库/试卷文件 */
export function oversizedQuestionTxtFile(bytes = 20 * 1024 * 1024 + 1) {
  return makeWebFile({
    name: "oversized-20mb.txt",
    type: "text/plain",
    content: Buffer.alloc(bytes, 0x61),
  });
}

/** FIX-ERR-SPOOF-EXE：Windows PE (MZ) 伪装为 CSV */
export function spoofedExeAsCsvFile() {
  return makeUploadFile({
    name: "roster.csv",
    type: "text/csv",
    content: Buffer.concat([
      Buffer.from("MZ", "ascii"),
      Buffer.from([0x90, 0x00, 0x03, 0x00, 0x00, 0x00]),
    ]),
  });
}

/** FIX-ERR-SPOOF-ELF：Linux ELF 伪装为 CSV */
export function spoofedElfAsCsvFile() {
  return makeUploadFile({
    name: "roster.csv",
    type: "text/csv",
    content: Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00]),
  });
}

/** FIX-ERR-SPOOF-SH：Shell 脚本伪装为 CSV */
export function spoofedShellAsCsvFile() {
  return makeUploadFile({
    name: "roster.csv",
    type: "text/csv",
    content: "#!/bin/sh\necho pwned\n",
  });
}

/** FIX-ERR-SPOOF-PDF：纯文本伪装为 PDF（无 %PDF- 魔数） */
export function spoofedPdfWebFile() {
  return makeWebFile({
    name: "fake.pdf",
    type: "application/pdf",
    content: "Not a real PDF file at all, just plain text.",
  });
}

/** FIX-ERR-CORRUPT-PDF：含 %PDF- 头但正文损坏的 PDF */
export function corruptPdfBuffer() {
  return Buffer.from("%PDF-1.4\n1 0 obj\n<< /broken", "ascii");
}

/** FIX-ERR-SPOOF-DOCX：无 PK 头的伪装 DOCX */
export function spoofedDocxWebFile() {
  return makeWebFile({
    name: "fake.docx",
    type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    content: "Plain text disguised as docx",
  });
}

/** FIX-ERR-SHORT-TXT：内容不足 10 字符的文本 */
export function shortQuestionTxtFile() {
  return makeWebFile({
    name: "tiny.txt",
    type: "text/plain",
    content: "12345",
  });
}
