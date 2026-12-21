"use client";
import { Bookmark, NotebookPen } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { reviewTabHref } from "@/services/review/tab-navigation";

export function ReviewTabs({ favorites }: { favorites: boolean }) {
  const search = useSearchParams();
  const activeId = favorites ? "favorites" : "wrong";
  return (
    <nav
      aria-label="我的题库分类"
      className="inline-flex items-center gap-1 rounded-xl bg-slate-100/90 p-1"
    >
      {[
        { id: "wrong", label: "错题本", icon: NotebookPen },
        { id: "favorites", label: "我的收藏", icon: Bookmark },
      ].map((tab) => {
        const active = activeId === tab.id;
        return (
          <a
            key={tab.id}
            href={reviewTabHref(
              search.toString(),
              tab.id === "favorites" ? "favorites" : "wrong",
            )}
            aria-current={active ? "page" : undefined}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-semibold transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 ${
              active
                ? "bg-white text-sky-800 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <tab.icon className="size-4 shrink-0" aria-hidden="true" />
            <span>{tab.label}</span>
          </a>
        );
      })}
    </nav>
  );
}
