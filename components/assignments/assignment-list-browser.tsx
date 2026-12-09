"use client";

import {
  useEffect,
  useMemo,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { ClipboardList, SearchX } from "lucide-react";
import { AssignmentListFilters } from "./assignment-list-filters";
import { AssignmentManagementTabs } from "./management-tabs";
import { EmptyState } from "@/components/dashboard/empty-state";
import { PageIndex } from "@/components/dashboard/page-index";
import {
  assignmentListQuerySchema,
  type AssignmentListQuery,
} from "@/services/assignments/schemas";
import {
  assignmentListHref,
  filterAssignmentItems,
  type AssignmentFilterItem,
} from "@/services/assignments/list-filter";

interface Props {
  initialQuery: AssignmentListQuery;
  items: Array<AssignmentFilterItem & { card: ReactNode }>;
  options: Pick<
    ComponentProps<typeof AssignmentListFilters>,
    "courses" | "classrooms" | "allClassrooms" | "statusOptions"
  >;
  initialNotice: boolean;
  emptyState: ReactNode;
}

export function AssignmentListBrowser({
  initialQuery,
  items,
  options,
  initialNotice,
  emptyState,
}: Props) {
  const [query, setQuery] = useState(initialQuery);
  const [notice, setNotice] = useState(initialNotice);
  useEffect(() => {
    setQuery(initialQuery);
    setNotice(initialNotice);
  }, [initialQuery, initialNotice]);

  useEffect(() => {
    function restore() {
      const parsed = assignmentListQuerySchema.safeParse(
        Object.fromEntries(new URLSearchParams(window.location.search)),
      );
      if (parsed.success && parsed.data.section === initialQuery.section) {
        setQuery(parsed.data);
        setNotice(false);
      }
    }
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [initialQuery.section]);

  const filtered = useMemo(
    () => filterAssignmentItems(items, query),
    [items, query],
  );
  const totalPages = Math.max(1, Math.ceil(filtered.length / query.pageSize));
  const page = Math.min(query.page, totalPages);
  const visible = filtered.slice(
    (page - 1) * query.pageSize,
    page * query.pageSize,
  );
  const resetQuery = {
    section: query.section,
    page: 1,
    pageSize: query.pageSize,
    sort: "CREATED_DESC" as const,
    pendingOnly: false,
  };
  const resetHref = assignmentListHref(resetQuery);
  const pendingToggleHref = assignmentListHref({
    ...query,
    page: 1,
    pendingOnly: !query.pendingOnly,
  });

  function navigate(href: string) {
    const url = new URL(href, window.location.origin);
    const parsed = assignmentListQuerySchema.safeParse(
      Object.fromEntries(url.searchParams),
    );
    if (!parsed.success) return;
    if (parsed.data.section !== initialQuery.section) {
      window.location.assign(href);
      return;
    }
    setQuery(parsed.data);
    setNotice(url.searchParams.get("scopeChanged") === "1");
    window.history.replaceState(null, "", href);
  }

  const hasFilters = Boolean(
    query.keyword ||
    query.courseId ||
    query.classroomId ||
    query.category ||
    query.status ||
    query.pendingOnly,
  );
  return (
    <>
      <AssignmentManagementTabs
        view="ASSIGNMENTS"
        section={query.section}
        category={query.category}
        courseId={query.courseId}
        classroomId={query.classroomId}
      />
      {query.section === "HISTORY" ? (
        <p className="text-sm text-slate-500">
          历史作业仅用于归档查看，可继续批改和发布成绩；学生不能继续作答。已撤销的作业会直接删除，不会出现在这里。
        </p>
      ) : null}
      {items.length > 0 || hasFilters ? (
        <AssignmentListFilters
          {...options}
          query={{ ...query, page }}
          notice={notice}
          resetHref={resetHref}
          pendingToggleHref={pendingToggleHref}
          onNavigate={navigate}
        />
      ) : null}
      {items.length > 0 || hasFilters ? (
        <div className="text-muted-foreground flex items-center justify-between text-sm">
          <span>共 {filtered.length} 份作业</span>
          <span className="text-xs tabular-nums">
            第 {page} / {totalPages} 页
          </span>
        </div>
      ) : null}
      {visible.length ? (
        <div className="space-y-3">
          {visible.map((item) => (
            <div key={item.id}>{item.card}</div>
          ))}
        </div>
      ) : hasFilters ? (
        <EmptyState
          title={query.pendingOnly ? "暂无待批改作业" : "没有符合条件的作业"}
          description="可调整搜索词、课程、班级、类别或状态，或清空筛选查看全部作业。"
          icon={SearchX}
          action={
            <button className="tt-btn-line" onClick={() => navigate(resetHref)}>
              清除筛选条件
            </button>
          }
        />
      ) : (
        (emptyState ?? (
          <EmptyState
            title="暂无作业"
            description="创建并发布作业后，可在此查看作答进度。"
            icon={ClipboardList}
          />
        ))
      )}
      <div
        onClick={(event) => {
          if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
            return;
          const anchor = (event.target as Element).closest("a");
          if (!anchor) return;
          event.preventDefault();
          navigate(anchor.href);
        }}
      >
        <PageIndex
          ariaLabel="作业分页"
          page={page}
          totalPages={totalPages}
          hrefForPage={(nextPage) =>
            assignmentListHref({ ...query, page: nextPage })
          }
          nativeNavigation
        />
      </div>
    </>
  );
}
