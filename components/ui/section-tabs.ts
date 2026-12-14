/**
 * 内容区分段导航的统一外观。
 *
 * 练习中心、我的题库、课程学习中心此前各写了一套页签样式，视觉与点击高度都不一致。
 * 这里只统一「外观」，不改变语义：页内切换仍是 button + role="tab"，
 * 跨 URL 导航仍是 a + aria-current="page"，各自的键盘行为不变。
 */
export const SECTION_TABS_LIST =
  "flex w-fit max-w-full flex-wrap gap-1 rounded-xl border border-line bg-card p-1";

export function sectionTabClass(active: boolean) {
  return [
    "flex min-h-11 min-w-0 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-[background-color,color] duration-(--motion-fast) ease-(--motion-ease) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700",
    active
      ? "bg-brand-soft text-brand-strong"
      : "text-ink-soft hover:bg-muted hover:text-ink-body",
  ].join(" ");
}
