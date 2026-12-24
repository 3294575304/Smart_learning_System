import { figureSection } from "./figure-section";
import Image from "next/image";
import { useEffect, useState } from "react";

type Figure = { name: string; caption: string; url: string; custom: boolean };

async function extractFigures(buffer: ArrayBuffer) {
  const { unzipSync, strFromU8 } = await import("fflate");
  let size = 0;
  const files = unzipSync(new Uint8Array(buffer), {
    filter: (file) => {
      if (
        !/^word\/(document\.xml|_rels\/document\.xml\.rels|media\/[^/]+\.png)$/i.test(
          file.name,
        )
      )
        return false;
      size += file.originalSize;
      if (size > 48 * 1024 * 1024) throw new Error("size");
      return true;
    },
  });
  function xml(path: string) {
    const doc = new DOMParser().parseFromString(
      strFromU8(files[path]),
      "application/xml",
    );
    if (doc.doctype || doc.querySelector("parsererror")) throw new Error("xml");
    return doc;
  }
  const paths = new Map<string, string>();
  for (const rel of Array.from(
    xml("word/_rels/document.xml.rels").getElementsByTagNameNS(
      "*",
      "Relationship",
    ),
  )) {
    const target = rel.getAttribute("Target") ?? "";
    if (!rel.hasAttribute("TargetMode") && /^media\/[^/]+\.png$/i.test(target))
      paths.set(rel.getAttribute("Id") ?? "", target);
  }
  const figures: Omit<Figure, "url">[] = [];
  const images: Blob[] = [];
  for (const drawing of Array.from(
    xml("word/document.xml").getElementsByTagNameNS("*", "drawing"),
  )) {
    const get = (tag: string) => drawing.getElementsByTagNameNS("*", tag)[0];
    const id = get("blip")?.getAttributeNS(
      "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
      "embed",
    );
    const path = id && paths.get(id);
    if (!path) continue;
    const name = get("docPr")?.getAttribute("name") ?? "";
    const filename = get("cNvPr")?.getAttribute("name") ?? name;
    const custom = path.startsWith("media/qr-figure-");
    if (
      !custom &&
      !name.startsWith("report:") &&
      !/^(grade-distribution|outcome-(summary|\d+))\.png$/.test(filename)
    )
      continue;
    let p: Element | null = drawing;
    while (p && p.localName !== "p") p = p.parentElement;
    // The built-in template keeps the caption in the drawing paragraph.
    const inline = Array.from(p?.getElementsByTagNameNS("*", "t") ?? [])
      .map((run) => run.textContent?.trim())
      .find((value) => value && /^图\s*\d/.test(value));
    const text = inline ?? p?.nextElementSibling?.textContent?.trim() ?? "";
    const caption = /^图\s*\d/.test(text) && text.length <= 120 ? text : "";
    figures.push({ name, custom, caption });
    images.push(
      new Blob([new Uint8Array(files["word/" + path])], { type: "image/png" }),
    );
  }
  return figures.map((figure, i) => ({
    ...figure,
    url: URL.createObjectURL(images[i]),
  }));
}

export function useReportFigures(
  base: string,
  active: boolean,
  codes: string[],
) {
  const [figures, setFigures] = useState<Figure[]>();
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    let loaded: Figure[] = [];
    setFigures(undefined);
    setError("");
    async function load() {
      const response = await fetch(base + "/download?artifact=draft-docx", {
        signal: controller.signal,
        cache: "no-store",
      });
      if (!response.ok) {
        if (!controller.signal.aborted)
          setError(
            [401, 403].includes(response.status)
              ? "请重新登录或确认报告访问权限。"
              : "审核稿图表加载失败。",
          );
        return;
      }
      loaded = await extractFigures(await response.arrayBuffer());
      if (controller.signal.aborted) release();
      else setFigures(loaded);
    }
    function release() {
      loaded.forEach((f) => URL.revokeObjectURL(f.url));
    }
    void load().catch(() => {
      if (!controller.signal.aborted) setError("无法读取审核稿图表。");
    });
    return () => {
      controller.abort();
      release();
    };
  }, [base, active, attempt]);
  const mapped = figures?.map((f) => ({
    ...f,
    section: figureSection(f.name, f.caption, f.custom, codes),
  }));
  const status = error ? (
    <span role="alert">
      {error}{" "}
      <button
        type="button"
        className="underline"
        onClick={() => retry((n) => n + 1)}
      >
        重试
      </button>
    </span>
  ) : !mapped ? (
    "正在加载审核稿图表…"
  ) : !mapped.length ? (
    "未找到可预览图表。"
  ) : mapped.some((f) => f.section < 0) ? (
    "部分图表无法定位，请对照审核稿。"
  ) : (
    "图表取自审核稿，完整表格及版式请查看"
  );
  return {
    status,
    notice: error || !mapped ? status : null,
    render: (section: number, label: string) => {
      const selected = mapped?.filter((f) => f.section === section);
      if (!selected?.length) return null;
      const paired =
        selected.length > 1 &&
        selected.every((f) => f.name === "report:comparison");
      const content = selected.map((f, index) => (
        <figure
          key={f.url}
          className="mx-auto my-5 max-w-2xl break-inside-avoid"
        >
          <Image
            unoptimized
            src={f.url}
            width={960}
            height={540}
            className="h-auto w-full"
            alt={
              paired
                ? (index % 2 === 0 ? "上一轮" : "本轮") + "课程目标达成情况"
                : f.caption || label + "图表"
            }
            onError={() => setError("部分图表显示失败。")}
          />
          {f.caption && (
            <figcaption className="mt-2 text-center text-sm text-slate-600">
              {f.caption}
            </figcaption>
          )}
        </figure>
      ));
      return paired ? (
        <div className="my-5">
          <div className="grid gap-x-2 sm:grid-cols-2">{content}</div>
          <p className="text-center text-sm text-slate-600">
            两期课程目标达成情况对比
          </p>
        </div>
      ) : (
        content
      );
    },
  };
}
