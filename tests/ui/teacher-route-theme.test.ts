import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { isTeacherRoute, TEACHER_THEME_INIT } from "@/lib/teacher-route-theme";

test("教师端中英文字体随依赖安装，构建无需连接 Google Fonts", () => {
  const layout = readFileSync("app/layout.tsx", "utf8");
  const theme = readFileSync("app/teacher-appearance.css", "utf8");
  const localRequire = createRequire(resolve("app/layout.tsx"));
  assert.doesNotMatch(layout, /next\/font\/google/);
  for (const name of ["inter", "noto-sans-sc"]) {
    const pkg = `@fontsource-variable/${name}`;
    assert.ok(layout.includes(pkg));
    const sheet = localRequire.resolve(pkg);
    const css = readFileSync(sheet, "utf8");
    const family = css.match(/font-family:\s*['"]([^'"]+)['"]/)?.[1];
    assert.ok(family && theme.includes(family));
    const urls = [...css.matchAll(/url\(['"]?([^'")]+)['"]?\)/g)];
    assert.ok(urls.length > 0);
    for (const [, url] of urls) {
      assert.match(url, /^\.\/files\/.+\.woff2$/);
      const font = readFileSync(resolve(dirname(sheet), url));
      assert.equal(font.toString("ascii", 0, 4), "wOF2");
    }
  }
});

test("教师首屏直接使用教师主题，与学生及其他角色隔离", () => {
  for (const pathname of [
    "/teacher",
    "/teacher/courses",
    "/teacher/assignments/a",
    "/student",
    "/student/courses",
    "/admin",
    "/super-admin",
    "/login",
    "/teacher-other",
  ]) {
    const attrs = new Map<string, string>();
    runInNewContext(TEACHER_THEME_INIT, {
      location: { pathname },
      document: {
        documentElement: {
          setAttribute: (key: string, value: string) => attrs.set(key, value),
        },
      },
    });
    assert.equal(
      attrs.has("data-teacher-route"),
      isTeacherRoute(pathname),
      pathname,
    );
    assert.equal(attrs.size, isTeacherRoute(pathname) ? 1 : 0);
  }
});
