import * as CFB from "cfb";
import { zipSync } from "fflate";
import {
  columnNameFromIndex,
  extractZipEntry,
  parseWorkbookSheets,
  parseZipEntries,
  parseXlsBoundSheets,
  readBiffRecords,
} from "@/services/student-imports/spreadsheet-parser";

type Changes = ReadonlyMap<number, number>;

// 只替换目标工作表 XML 中的成绩格，保留样式索引、公式、工作表关系和其他包内容。
export function fillXlsx(
  data: Buffer,
  index: number,
  column: number,
  changes: Changes,
  text: boolean,
) {
  const files: Record<string, Uint8Array> = Object.create(null);
  let total = 0;
  for (const entry of parseZipEntries(data)) {
    const name = entry.name;
    if (
      files[name] ||
      name.includes("..") ||
      name.startsWith("/") ||
      /vbaProject\.bin$/i.test(name)
    )
      throw new Error();
    const bytes = extractZipEntry(data, entry);
    total += bytes.length;
    if (total > 64 * 1024 * 1024) throw new Error();
    files[name] = bytes;
  }
  const xml = (path: string) => Buffer.from(files[path] ?? []).toString("utf8");
  const sheet = parseWorkbookSheets(
    xml("xl/workbook.xml"),
    xml("xl/_rels/workbook.xml.rels"),
  )[index];
  if (!sheet) throw new Error();
  const target = columnNameFromIndex(column);
  const updated = xml(sheet.target).replace(
    /<row\b([^>]*)>([\s\S]*?)<\/row>/g,
    (whole, attrs: string, body: string) => {
      const row = Number(/\br=["'](\d+)["']/.exec(attrs)?.[1]);
      const value = changes.get(row);
      if (value === undefined) return whole;
      const content = text
        ? ' t="inlineStr"><is><t>' + value + "</t></is></c>"
        : "><v>" + value + "</v></c>";
      const fresh = '<c r="' + target + row + '"' + content;
      let done = false;
      const cells = body.replace(
        /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g,
        (cell, props: string, inner: string) => {
          if (done) return cell;
          const col = /\br=["']([A-Z]+)\d+["']/.exec(props)?.[1];
          if (!col) throw new Error();
          if (col === target) {
            if (/<f\b/.test(inner ?? "")) throw new Error();
            done = true;
            return "<c" + props.replace(/\s+t=["'][^"']*["']/, "") + content;
          }
          if (
            col.length > target.length ||
            (col.length === target.length && col > target)
          ) {
            done = true;
            return fresh + cell;
          }
          return cell;
        },
      );
      return "<row" + attrs + ">" + cells + (done ? "" : fresh) + "</row>";
    },
  );
  files[sheet.target] = Buffer.from(updated);
  return Buffer.from(zipSync(files, { level: 6 }));
}

// BIFF8 的 RK 整数与 LABELSST 共用相同长度和前六字节（行、列、格式）。
function rk(row: number, col: number, xf: number, value: number) {
  const b = Buffer.alloc(14);
  b.writeUInt16LE(0x27e);
  b.writeUInt16LE(10, 2);
  b.writeUInt16LE(row - 1, 4);
  b.writeUInt16LE(col, 6);
  b.writeUInt16LE(xf, 8);
  b.writeInt32LE(value * 4 + 2, 10);
  return b;
}
export function fillXls(
  data: Buffer,
  index: number,
  column: number,
  changes: Changes,
) {
  const book = CFB.read(data, { type: "buffer" });
  if (book.FullPaths.some((p) => /\/(?:VBA|_VBA_PROJECT_CUR)\//i.test(p)))
    throw new Error();
  const entry = CFB.find(book, "Workbook") ?? CFB.find(book, "Book");
  if (!entry) throw new Error();
  const stream = Buffer.from(entry.content);
  const records = readBiffRecords(stream);
  const sheet = parseXlsBoundSheets(records).filter((s) => s.sheetType === 0)[
    index
  ];
  if (!sheet) throw new Error();
  const edits = new Map<number, Buffer>();
  const pending = new Map(changes);
  const last = new Map<number, number>();
  const cells = new Set([
    0xfd, 0x201, 0x203, 0x204, 0x205, 0x27e, 0x06, 0xbe, 0xbd,
  ]);
  for (const r of records) {
    if (r.startOffset < sheet.startOffset) continue;
    if (r.type === 10) break;
    if (!cells.has(r.type)) continue;
    const p = r.payload,
      row = p.readUInt16LE(0) + 1,
      col = p.readUInt16LE(2);
    const value = pending.get(row);
    if (value === undefined) continue;
    const end =
      r.type === 0xbe || r.type === 0xbd ? p.readUInt16LE(p.length - 2) : col;
    if (end < column) {
      last.set(row, r.endOffset);
      continue;
    }
    if (col > column) {
      edits.set(
        r.startOffset,
        Buffer.concat([
          rk(row, column, 0, value),
          stream.subarray(r.startOffset, r.endOffset),
        ]),
      );
    } else if (r.type === 0xbe) {
      const parts: Buffer[] = [];
      if (end > 255) throw new Error();
      for (let i = col; i <= end; i++) {
        const xf = p.readUInt16LE(4 + 2 * (i - col));
        if (i === column) parts.push(rk(row, i, xf, value));
        else {
          const blank = rk(row, i, xf, 0).subarray(0, 10);
          blank.writeUInt16LE(0x201);
          blank.writeUInt16LE(6, 2);
          parts.push(blank);
        }
      }
      edits.set(r.startOffset, Buffer.concat(parts));
    } else if ([0xfd, 0x201, 0x204].includes(r.type)) {
      edits.set(r.startOffset, rk(row, column, p.readUInt16LE(4), value));
    } else throw new Error();
    pending.delete(row);
  }
  const append = new Map<number, Buffer>();
  for (const [row, value] of pending) {
    const offset = last.get(row);
    if (!offset) throw new Error();
    append.set(offset, rk(row, column, 0, value));
  }
  const resized =
    append.size > 0 ||
    records.some(
      (r) =>
        edits.has(r.startOffset) &&
        edits.get(r.startOffset)?.length !== r.endOffset - r.startOffset,
    );
  if (!resized) {
    for (const [offset, bytes] of edits) bytes.copy(stream, offset);
  } else {
    // 行长度改变时舍弃可选的快速查找索引，修正后续工作表的绝对偏移。
    const chunks: Buffer[] = [];
    let length = 0;
    const bounds = records.filter((r) => r.type === 0x85);
    const pointers = new Map(
      bounds.map((r) => [r.payload.readUInt32LE(0), r.payload]),
    );
    for (const r of records) {
      const extra = append.get(r.startOffset);
      if (extra) {
        chunks.push(extra);
        length += extra.length;
      }
      pointers.get(r.startOffset)?.writeUInt32LE(length, 0);
      if (r.type === 0x20b || r.type === 0xd7) continue;
      const bytes =
        edits.get(r.startOffset) ?? stream.subarray(r.startOffset, r.endOffset);
      chunks.push(bytes);
      length += bytes.length;
    }
    entry.content = Buffer.concat(chunks);
  }
  if (!resized) entry.content = stream;
  entry.size = entry.content.length;
  return Buffer.from(CFB.write(book, { type: "buffer" }));
}
