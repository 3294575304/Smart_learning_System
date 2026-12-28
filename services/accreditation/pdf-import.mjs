// Text PDFs with an Annex 1 support/weight table. Output always requires review.
export async function extractPDF(buffer, filename, onProgress = () => {}) {
  const pdfjs = await import("pdfjs-dist/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = "/accreditation/pdf.worker.min.mjs";
  const task = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
  });
  try {
    const doc = await task.promise;
    return await extractDocument(doc, filename, onProgress);
  } finally {
    await task.destroy();
  }
}
export async function extractDocument(doc, filename, onProgress = () => {}) {
  const points = [],
    requirements = [],
    names = new Set();
  let current = null,
    reqPending = null;
  for (let pg = 1; pg <= doc.numPages; pg++) {
    onProgress(pg, doc.numPages);
    const page = await doc.getPage(pg),
      viewport = page.getViewport({ scale: 1 });
    const items = (await page.getTextContent()).items
      .filter((t) => t.str?.trim())
      .map((t) => {
        const [x, y] = viewport.convertToViewportPoint(
          t.transform[4],
          t.transform[5],
        );
        return { s: t.str.trim(), x, y };
      });
    const ch = items.find((t) =>
        t.s.replace(/\s/g, "").includes("支撑课程及教学环节"),
      ),
      wh = items.find((t) => t.s.replace(/\s/g, "") === "权重");
    if (!ch || !wh) continue;
    let pending = "";
    for (const t of items) {
      if (t.y <= ch.y + 5 || /^[-–]?\s*\d+\s*[-–]$/.test(t.s)) continue;
      if (t.x < ch.x - 300) {
        const m = t.s.match(/^(\d+)[．.]\s*(.*)/);
        if (m && +m[1] >= 1 && +m[1] <= 30)
          reqPending = { id: +m[1], text: m[2] };
        else if (reqPending) reqPending.text += t.s;
        if (reqPending && /[：:]/.test(reqPending.text)) {
          requirements[reqPending.id - 1] = reqPending.text.split(/[：:]/)[0];
          reqPending = null;
        }
      }
      const m = t.s.match(/^(\d+)[-－](\d+)[．.、]/);
      if (m && t.x < ch.x - 80) {
        if (+m[1] < 1 || +m[1] > 30 || points.length >= 150)
          throw Error("毕业要求或观测点数量超出支持范围，请核对原表");
        current = {
          id: m[1] + "-" + m[2],
          description: t.s,
          page: pg,
          supports: [],
        };
        points.push(current);
        pending = "";
        continue;
      }
      if (!current) continue;
      if (t.x >= ch.x - 300 && t.x < ch.x - 100 && !m)
        current.description += t.s;
      if (t.x >= ch.x - 100 && t.x < wh.x - 10) pending += t.s;
      if (
        t.x >= wh.x - 10 &&
        t.x < wh.x + 35 &&
        /^(?:0(?:\.\d+)?|1(?:\.0+)?)$/.test(t.s)
      ) {
        if (pending) {
          names.add(pending);
          current.supports.push({
            course: pending,
            weight: Number(t.s),
            originalWeight: Number(t.s),
            page: pg,
            goals: [],
          });
          pending = "";
        }
      }
    }
  }
  if (!points.length)
    throw Error(
      "未找到带“支撑课程及教学环节”和“权重”表头的文本表格。扫描版或不同版式需先转换为文本PDF，或使用JSON导入。",
    );
  const max = Math.max(...points.map((p) => +p.id.split("-")[0]));
  for (let i = 0; i < max; i++)
    if (!requirements[i])
      requirements[i] = "毕业要求" + (i + 1) + "（请核对名称）";
  if (new Set(points.map((x) => x.id)).size !== points.length)
    throw Error(
      "检测到重复观测点，可能存在多个方案或重复附表，请拆分文件后导入",
    );
  return {
    source: filename + " · 附表1（PDF自动提取，需核对）",
    requirements,
    points,
    courses: [...names].map((name) => ({ name, teacher: "", goals: [] })),
    confirmed: false,
  };
}
