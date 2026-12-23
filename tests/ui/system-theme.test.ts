import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

async function sourceFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const target = path.join(directory, entry.name);
      if (entry.isDirectory()) return sourceFiles(target);
      return /\.(?:ts|tsx)$/u.test(entry.name) ? [target] : [];
    }),
  );
  return nested.flat();
}

test("工作区采用深蓝交互与稳定浅底，保留登录品牌背景且不使用黑色主界面", async () => {
  const [globals, shell, files] = await Promise.all([
    readFile(new URL("../../app/globals.css", import.meta.url), "utf8"),
    readFile(
      new URL(
        "../../components/dashboard/dashboard-shell.tsx",
        import.meta.url,
      ),
      "utf8",
    ),
    Promise.all([sourceFiles("app"), sourceFiles("components")]).then((items) =>
      items.flat(),
    ),
  ]);

  assert.match(globals, /--primary: var\(--brand\)/u);
  assert.match(globals, /--secondary: oklch\(0\.955 0\.035 175\)/u);
  assert.match(shell, /bg-background min-h-screen/u);
  assert.match(shell, /bg-brand-soft text-brand-strong/u);
  assert.match(shell, /from-sky-500 to-emerald-500/u);

  const forbiddenBackground =
    /(?<!backdrop:)\b(?:bg-black(?:\/\d+)?|bg-gray-(?:800|900)|bg-slate-(?:800|900|950))\b/u;
  for (const file of files) {
    if (file.endsWith("action-toast.tsx")) continue;
    const source = await readFile(file, "utf8");
    // Check page surfaces independently of transient tooltips, progress tracks and action buttons.
    for (const [, classes] of source.matchAll(
      /className=\{?["`]([^"`]+)["`]/gu,
    )) {
      if (
        /\b(?:min-h-screen|min-h-dvh|h-screen|h-dvh|inset-0|w-full min-w-0)\b/u.test(
          classes,
        )
      ) {
        assert.doesNotMatch(
          classes.replace(/bg-slate-(?:900|950)\/\d+/gu, ""),
          forbiddenBackground,
          file,
        );
      }
    }
  }
  // 三维图谱画布已改为与工作区一致的浅色舞台，不再作为深色例外。
  const canvas = await readFile(
    new URL(
      "../../components/courses/knowledge-graph-canvas.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(canvas, /border-sky-100 bg-white/u);
  assert.match(canvas, /radial-gradient\(#dceaf6 1px/u);
});
