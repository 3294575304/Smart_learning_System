"use client";

import {
  useEffect,
  useMemo,
  useState,
  useTransition,
  type ComponentProps,
  type ReactNode,
} from "react";
import { ClipboardList, SearchX, Sparkles } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { workspaceNavigationEvent } from "@/lib/workspace-navigation-feedback";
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
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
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
      window.dispatchEvent(
        new CustomEvent(workspaceNavigationEvent, { detail: href }),
      );
      startTransition(() => {
        router.replace(href, { scroll: false });
      });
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
      {(() => {
        const pendingAssignmentCount = filtered.filter(
          (item) => item.hasPendingSubmission,
        ).length;
        const activeAssignmentCount = filtered.filter(
          (item) => item.displayStatus === "IN_PROGRESS",
        ).length;

        return (
          <div
            className={`tt-split-b transition-opacity duration-150 ${
              isPending ? "opacity-65" : "opacity-100"
            }`}
          >
            <div className="tt-split-b-main">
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
                  title={
                    query.pendingOnly ? "暂无待批改作业" : "没有符合条件的作业"
                  }
                  description="可调整搜索词、课程、班级、类别或状态，或清空筛选查看全部作业。"
                  icon={SearchX}
                  action={
                    <button
                      className="tt-btn-line"
                      onClick={() => navigate(resetHref)}
                    >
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
                  if (
                    event.ctrlKey ||
                    event.metaKey ||
                    event.shiftKey ||
                    event.altKey
                  )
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
            </div>

            <aside aria-label="作业与批改概况" className="tt-split-b-side">
              <div className="tt-side-card">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-[13.5px] font-bold text-slate-900">
                    作业与批改概况
                  </h2>
                  <span className="text-[11.5px] text-slate-400">
                    {query.section === "HISTORY" ? "历史归档" : "当前学期"}
                  </span>
                </div>
                <div className="tt-side-kpi-grid">
                  <div className="tt-side-kpi">
                    <div className="tt-side-kpi-num">{filtered.length}</div>
                    <div className="tt-side-kpi-lbl">作业总数</div>
                  </div>
                  <div className="tt-side-kpi">
                    <div className="tt-side-kpi-num text-amber-700">
                      {pendingAssignmentCount}
                    </div>
                    <div className="tt-side-kpi-lbl">含待批改作业</div>
                  </div>
                  <div className="tt-side-kpi">
                    <div className="tt-side-kpi-num">
                      {activeAssignmentCount}
                    </div>
                    <div className="tt-side-kpi-lbl">进行中作业</div>
                  </div>
                  <div className="tt-side-kpi">
                    <div className="tt-side-kpi-num">
                      {options.classrooms.length}
                    </div>
                    <div className="tt-side-kpi-lbl">关联教学班</div>
                  </div>
                </div>
              </div>

              <div className="tt-side-card">
                <h2 className="text-[13px] font-bold text-slate-900">
                  快捷操作
                </h2>
                <div className="tt-side-list">
                  <button
                    className="tt-side-list-item w-full text-left"
                    onClick={() => navigate(pendingToggleHref)}
                    type="button"
                  >
                    <span>
                      {query.pendingOnly ? "查看全部作业" : "只看待批改作业"}
                    </span>
                    <span className="font-semibold text-slate-900">
                      {query.pendingOnly ? "恢复 →" : `${pendingAssignmentCount} 份 →`}
                    </span>
                  </button>
                  <Link
                    className="tt-side-list-item"
                    href="/teacher/assignments?view=STUDENTS"
                  >
                    <span>按学生查询提交明细</span>
                    <span className="font-semibold text-slate-900">查询 →</span>
                  </Link>
                  <Link className="tt-side-list-item" href="/teacher/results">
                    <span>查看整体学情与薄弱点</span>
                    <span className="font-semibold text-slate-900">前往 →</span>
                  </Link>
                </div>
              </div>

              <div className="tt-side-obsidian">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-violet-300">
                  <Sparkles aria-hidden="true" className="size-3.5" />
                  高效组卷
                </span>
                <div className="text-[14.5px] font-bold leading-snug text-white">
                  智能组卷与整数自动配分
                </div>
                <p className="text-xs leading-relaxed text-slate-300">
                  按知识点与题型筛选抽题，右侧实时速览已选题目，一键完成 100
                  分整数配分。
                </p>
                <Link
                  className="tt-side-obsidian-btn mt-1"
                  href="/teacher/assignments/new"
                >
                  + 创建作业 →
                </Link>
              </div>
            </aside>
          </div>
        );
      })()}
    </>
  );
}
