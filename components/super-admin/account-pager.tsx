"use client";

import { useEffect, useState, type RefObject } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { useDirectory } from "./directory-context";
import type { schoolAccounts } from "./directory-model";
import { Pager } from "./directory-shared";

function belowFold(list: HTMLElement) {
  const edge = list.getBoundingClientRect().bottom + 1;
  return Array.from(list.children).filter(
    (row) => row.getBoundingClientRect().bottom > edge,
  );
}

function scrollList(list: HTMLElement, up: boolean) {
  const next = belowFold(list)[0];
  const distance = next
    ? next.getBoundingClientRect().top - list.getBoundingClientRect().top
    : 0;
  list.scrollTo({
    top: up
      ? 0
      : list.scrollTop + (distance > 1 ? distance : list.clientHeight),
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "instant"
      : "smooth",
  });
}

export function AccountPager({
  list,
  rows,
}: {
  list: RefObject<HTMLDivElement | null>;
  rows: ReturnType<typeof schoolAccounts>;
}) {
  const { accountPosition, setAccountPosition } = useDirectory();
  const [hint, setHint] = useState("");
  const { page, totalPages, items, reveal } = rows;

  useEffect(() => {
    const el = list.current;
    if (!el) return;
    // 新建账号可能在末页的可视区域下方。只定位一次，之后保留用户的滚动位置。
    if (reveal >= 0) {
      const row = el.children[reveal];
      if (row) {
        el.scrollTop +=
          row.getBoundingClientRect().top - el.getBoundingClientRect().top;
        if (!el.closest(".school-desk")?.querySelector("dialog"))
          row.querySelector("button")?.focus({ preventScroll: true });
      }
    }
    if (
      reveal >= 0 ||
      ("page" in accountPosition && accountPosition.page !== page)
    ) {
      setAccountPosition({ page });
    }
    function update() {
      const list = el;
      if (!list) return;
      const max = list.scrollHeight - list.clientHeight;
      if (!list.clientHeight || max <= 1) return setHint("");
      if (list.scrollTop >= max - 1) return setHint("回到顶部");
      const count = belowFold(list).filter((row) =>
        row.classList.contains("cx-person"),
      ).length;
      setHint(count ? `还有 ${count} 位` : "查看更多");
    }
    const observer = new ResizeObserver(update);
    observer.observe(el);
    for (const row of Array.from(el.children)) observer.observe(row);
    el.addEventListener("scroll", update, { passive: true });
    update();
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", update);
    };
  }, [list, page, items, reveal, accountPosition, setAccountPosition]);

  const up = hint === "回到顶部";
  return (
    <footer className="ac-footer">
      <div className="ac-info">
        <span className="ac-count">
          {totalPages > 1 && (
            <span className="ac-range">
              第 {rows.first}–{rows.last} 位，
            </span>
          )}
          共 {rows.total} 位
        </span>
        {hint && (
          <button
            className="z-link ac-scroll"
            onClick={() => list.current && scrollList(list.current, up)}
          >
            {up ? <ArrowUp /> : <ArrowDown />}
            {hint}
          </button>
        )}
      </div>
      <Pager
        page={page}
        totalPages={totalPages}
        go={(page) => setAccountPosition({ page })}
        label="本校管理员分页"
        showSingle
      />
    </footer>
  );
}
