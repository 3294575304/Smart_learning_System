import { teacherTerm } from "../../components/dashboard/teacher-term-clock";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

test("DashboardShell 采用全宽通栏顶栏解耦校名并提供桌面端可折叠窄侧栏与自适应正文偏移", () => {
  const root = process.cwd();
  const shellSrc = readFileSync(
    path.join(root, "components/dashboard/dashboard-shell.tsx"),
    "utf8",
  );
  const workspaceCss = readFileSync(
    path.join(root, "app/workspace-design.css"),
    "utf8",
  );
  const globalsCss = readFileSync(path.join(root, "app/globals.css"), "utf8");

  // 1. 顶部通栏置顶（在桌面侧栏 aside 之前），包含 SchoolIdentity、折叠按钮与面包屑
  const headerIdx = shellSrc.indexOf("<header");
  const asideIdx = shellSrc.indexOf('id="desktop-sidebar-nav"');
  assert.ok(headerIdx > 0 && asideIdx > headerIdx);

  // 2. 桌面端折叠按钮与状态持久化
  assert.match(shellSrc, /SIDEBAR_COLLAPSE_STORAGE_KEY/);
  assert.match(shellSrc, /data-sidebar-toggle="true"/);
  assert.match(shellSrc, /收起左侧栏/);
  assert.match(shellSrc, /展开左侧栏/);
  assert.match(shellSrc, /aria-controls="desktop-sidebar-nav"/);

  // 3. 紧凑窄侧栏 164px ↔ 56px 图标轨与正文平滑偏移
  assert.match(shellSrc, /w-\[164px\]/);
  assert.match(shellSrc, /w-\[56px\]/);
  assert.match(shellSrc, /lg:pl-\[164px\]/);
  assert.match(shellSrc, /lg:pl-\[56px\]/);
  assert.match(shellSrc, /transition-\[width\]/);
  assert.match(shellSrc, /transition-\[padding-left\]/);
  assert.match(shellSrc, /max-w-\[1440px\]/);

  assert.match(shellSrc, /stableLayout=\{teacher\}/u);
  assert.match(shellSrc, /teacher-clock w-\[203px\]/u);
  assert.match(workspaceCss, /grid-template-columns: 56px 1fr/u);
  assert.doesNotMatch(
    shellSrc,
    /teacher && !sidebarCollapsed && <TeacherTermClock/u,
  );

  // 4. 学生考试专注模式与折叠态样式兼容
  assert.match(shellSrc, /data-exam-navigation=""/);
  assert.match(shellSrc, /data-exam-content=""/);
  assert.match(workspaceCss, /\[data-sidebar-collapsed="true"\] aside nav a/);
  assert.match(globalsCss, /padding-left:\s*0\s*!important/);
});

test("教师侧栏学期按北京时间跨月切换", () => {
  assert.equal(
    teacherTerm(new Date("2026-08-31T16:00:00Z")),
    "2026–2027 学年 · 第一学期",
  );
  assert.equal(
    teacherTerm(new Date("2027-01-31T15:59:59Z")),
    "2026–2027 学年 · 第一学期",
  );
  assert.equal(
    teacherTerm(new Date("2027-01-31T16:00:00Z")),
    "2026–2027 学年 · 第二学期",
  );
});
