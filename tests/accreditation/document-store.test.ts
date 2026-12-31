import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { readSyllabi } from "@/services/accreditation/syllabus-tables";
import { unzipSync } from "fflate";
import {
  buildSyllabusBundleMarkdown,
  buildSyllabusBundleZip,
  listCycleSyllabusDocuments,
  readAccreditationDocument,
  saveAccreditationDocument,
  splitSyllabusBundleText,
  type CourseSyllabusInfo,
} from "@/services/accreditation/document-store";

test("大纲原件保存、双向汇总生成与 ZIP 分课打包保持完整", async () => {
  const tmpRoot = await mkdtemp(path.join(os.tmpdir(), "acc-docs-"));
  try {
    await saveAccreditationDocument(
      {
        workspaceId: "ws-se",
        cycleId: "cy-2026",
        kind: "plan",
        fileName: "软件工程2022版培养方案.pdf",
        buffer: Buffer.from("%PDF-1.4 sample plan"),
      },
      tmpRoot,
    );
    const savedPlan = await readAccreditationDocument(
      { workspaceId: "ws-se", cycleId: "cy-2026", kind: "plan" },
      tmpRoot,
    );
    assert.ok(savedPlan);
    assert.equal(savedPlan.meta.fileName, "软件工程2022版培养方案.pdf");

    await saveAccreditationDocument(
      {
        workspaceId: "ws-se",
        cycleId: "cy-2026",
        kind: "syllabus",
        courseName: "数据结构与算法",
        fileName: "数据结构2022版大纲.docx",
        buffer: Buffer.from("PK\x03\x04mock-docx"),
        textPreview: "OBJ1：掌握线性表与树结构\nOBJ2：掌握图算法与复杂度分析",
      },
      tmpRoot,
    );

    const listed = await listCycleSyllabusDocuments(
      "ws-se",
      "cy-2026",
      tmpRoot,
    );
    assert.equal(listed.length, 1);

    const courses: CourseSyllabusInfo[] = [
      {
        name: "数据结构与算法",
        category: "CORE",
        teacher: "张明",
        syllabusName: "数据结构2022版大纲.docx",
        syllabusSummary: "数据结构核心课程大纲",
        goals: [
          { id: "OBJ1", name: "掌握线性表与树结构" },
          { id: "OBJ2", name: "掌握图算法与复杂度分析" },
        ],
        linkedPoints: ["1-2", "2-1"],
      },
      {
        name: "操作系统原理",
        category: "CORE",
        teacher: "李华",
        syllabusName: "操作系统大纲.pdf",
        syllabusSummary: "操作系统核心大纲",
        goals: [{ id: "OBJ1", name: "理解进程调度与内存管理" }],
        linkedPoints: ["2-2"],
      },
    ];

    const storedMap = new Map(
      listed.map((m) => [m.courseName!.toLowerCase(), m]),
    );
    const bundleMd = buildSyllabusBundleMarkdown({
      majorName: "软件工程",
      cycleName: "2026级",
      version: "2022版",
      courses,
      storedMap,
    });
    assert.match(bundleMd, /《数据结构与算法》教学大纲/u);
    assert.match(bundleMd, /《操作系统原理》教学大纲/u);

    const { buffer: zipBuf, includedCount } = await buildSyllabusBundleZip(
      {
        workspaceId: "ws-se",
        cycleId: "cy-2026",
        majorName: "软件工程",
        cycleName: "2026级",
        version: "2022版",
        courses,
      },
      tmpRoot,
    );
    assert.equal(includedCount, 2);
    const unzipped = unzipSync(new Uint8Array(zipBuf));
    const names = Object.keys(unzipped);
    assert.equal(names.length, 3); // 00_汇总目录 + 2 门课独立文件
    assert.ok(names.every((n) => n.endsWith(".docx")));
    for (const name of names) {
      const entries = readSyllabi(Buffer.from(unzipped[name]), name);
      assert.equal(entries.length, name.startsWith("00_") ? 2 : 1);
      if (!name.startsWith("00_")) assert.ok(name.includes(entries[0].course));
    }
    assert.ok(names.some((n) => n.includes("操作系统原理")));

    // 反向拆分验证：汇总文档可直接解析拆分回各门课程并提取目标
    const splitItems = splitSyllabusBundleText(bundleMd, [
      "数据结构与算法",
      "操作系统原理",
    ]);
    assert.equal(splitItems.length, 2);
    assert.equal(splitItems[0].matchedCourse, "数据结构与算法");
    assert.equal(splitItems[0].goals.length, 2);
    assert.equal(splitItems[1].matchedCourse, "操作系统原理");
    assert.equal(splitItems[1].goals.length, 1);
  } finally {
    await rm(tmpRoot, { recursive: true, force: true });
  }
});
