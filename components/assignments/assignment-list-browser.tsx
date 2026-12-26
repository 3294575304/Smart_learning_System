"use client";

import {
  useEffect,
  useMemo,
  useState,
  useTransition,
  type ComponentProps,
  type ReactNode,
} from "react";
import { ClipboardList, SearchX } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { workspaceNavigationEvent } from "@/lib/workspace-navigation-feedback";
import { AssignmentOverview } from "./assignment-overview";
import { AssignmentListFilters } from "./assignment-list-filters";
import { AssignmentManagementTabs } from "./management-tabs";
import { EmptyState } from "@/components/dashboard/empty-state";
import { TeacherAiPromoToast } from "@/components/dashboard/teacher-ai-promo-toast";
import { PageIndex } from "@/components/dashboard/page-index";
import { AnimatedNumber } from "@/components/ui/animated-number";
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
  header?: ReactNode;
  initialQuery: AssignmentListQuery;
  items: Array<AssignmentFilterItem & { card: ReactNode }>;
  sectionItems?: {
    CURRENT: Array<AssignmentFilterItem & { card: ReactNode }>;
    HISTORY: Array<AssignmentFilterItem & { card: ReactNode }>;
  };
  options: Pick<
    ComponentProps<typeof AssignmentListFilters>,
    "courses" | "classrooms" | "allClassrooms" | "statusOptions"
  >;
  sectionOptions?: {
    CURRENT: Pick<
      ComponentProps<typeof AssignmentListFilters>,
      "classrooms" | "statusOptions"
    >;
    HISTORY: Pick<
      ComponentProps<typeof AssignmentListFilters>,
      "classrooms" | "statusOptions"
    >;
  };
  initialNotice: boolean;
  emptyState: ReactNode;
}

export function AssignmentListBrowser({
  header,
  initialQuery,
  items,
  sectionItems,
  options,
  sectionOptions,
  initialNotice,
  emptyState,
}: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [overview, setOverview] = useState(false);
  const [query, setQuery] = useState(initialQuery);
  const [notice, setNotice] = useState(initialNotice);
  useEffect(() => {
    setOverview(false);
    setQuery(initialQuery);
    setNotice(initialNotice);
  }, [initialQuery, initialNotice]);

  useEffect(() => {
    function restore() {
      const params = new URLSearchParams(window.location.search);
      if (!params.size) {
        setOverview(true);
        setNotice(false);
        return;
      }
      if (params.get("view") === "STUDENTS") return;
      const parsed = assignmentListQuerySchema.safeParse(
        Object.fromEntries(params),
      );
      if (
        parsed.success &&
        (sectionItems || parsed.data.section === initialQuery.section)
      ) {
        setOverview(false);
        setQuery(parsed.data);
        setNotice(false);
      }
    }
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [initialQuery.section, sectionItems]);

  function switchView(event: React.MouseEvent<HTMLElement>) {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    const link = (event.target as Element).closest("a");
    if (!link) return;
    const url = new URL(link.href);
    if (
      url.origin !== window.location.origin ||
      url.pathname !== "/teacher/assignments" ||
      url.hash
    )
      return;
    if (!url.search) {
      event.preventDefault();
      window.history.pushState(null, "", url.pathname);
      setOverview(true);
      setNotice(false);
      window.scrollTo(0, 0);
      return;
    }
    if (url.searchParams.get("view") === "STUDENTS") return;
    const parsed = assignmentListQuerySchema.safeParse(
      Object.fromEntries(url.searchParams),
    );
    if (!parsed.success) return;
    if (!sectionItems && parsed.data.section !== query.section) return;
    event.preventDefault();
    window.history.pushState(null, "", url.pathname + url.search);
    setOverview(false);
    setQuery(parsed.data);
    setNotice(url.searchParams.get("scopeChanged") === "1");
    window.scrollTo(0, 0);
  }

  const activeItems = sectionItems ? sectionItems[query.section] : items;
  const activeOptions = sectionOptions
    ? { ...options, ...sectionOptions[query.section] }
    : options;

  const filtered = useMemo(
    () => filterAssignmentItems(activeItems, query),
    [activeItems, query],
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

  function switchSectionLocally(
    nextSection: "CURRENT" | "HISTORY",
    href: string,
  ) {
    const nextQuery: AssignmentListQuery = {
      ...query,
      section: nextSection,
      status: undefined,
      classroomId: undefined,
      pendingOnly: false,
      page: 1,
    };
    setQuery(nextQuery);
    setNotice(false);
    window.history.replaceState(null, "", href);
  }

  function navigate(href: string) {
    const url = new URL(href, window.location.origin);
    const parsed = assignmentListQuerySchema.safeParse(
      Object.fromEntries(url.searchParams),
    );
    if (!parsed.success) return;
    if (parsed.data.section !== query.section) {
      if (sectionItems) {
        setQuery(parsed.data);
        setNotice(url.searchParams.get("scopeChanged") === "1");
        window.history.replaceState(null, "", href);
        return;
      }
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
  const overviewQuery = useMemo(
    () => assignmentListQuerySchema.parse({}),
    [],
  );
  if (overview) {
    const overviewItems = sectionItems ? sectionItems.CURRENT : items;
    return (
      <div onClickCapture={switchView}>
        <AssignmentOverview items={overviewItems} query={overviewQuery} />
      </div>
    );
  }

  return (
    <section className="w-full min-w-0 space-y-5">
      {header ? <div onClickCapture={switchView}>{header}</div> : null}
      <AssignmentManagementTabs
        view="ASSIGNMENTS"
        section={query.section}
        category={query.category}
        courseId={query.courseId}
        classroomId={query.classroomId}
        onSelectSection={sectionItems ? switchSectionLocally : undefined}
      />
      {activeItems.length > 0 || hasFilters ? (
        <AssignmentListFilters
          {...activeOptions}
          hasPendingItems={activeItems.some(
            (item) => item.hasPendingSubmission,
          )}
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
        const revokedAssignmentCount = filtered.filter(
          (item) => item.displayStatus === "REVOKED",
        ).length;
        const archivedClassAssignmentCount = Math.max(
          0,
          filtered.length - revokedAssignmentCount,
        );

        return (
          <div
            className={`tt-split-b transition-opacity duration-150 ${
              isPending ? "opacity-65" : "opacity-100"
            }`}
          >
            <div className="tt-split-b-main">
              {activeItems.length > 0 || hasFilters ? (
                <div className="text-muted-foreground flex items-center justify-between text-sm">
                  <span>共 {filtered.length} 份作业</span>
                  <span className="text-xs tabular-nums">
                    第 {page} / {totalPages} 页
                  </span>
                </div>
              ) : null}
              {visible.length ? (
                <div className="space-y-3">
                  {visible.map((item, idx) => (
                    <div
                      key={item.id}
                      data-chart-motion="true"
                      style={{
                        animation: `slFadeSlide 420ms cubic-bezier(0.22, 1, 0.36, 1) ${Math.min(idx, 8) * 45}ms both`,
                      }}
                    >
                      {item.card}
                    </div>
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
              ) : query.section === "HISTORY" ? (
                <EmptyState
                  action={
                    <button
                      type="button"
                      className="tt-btn-line"
                      onClick={() =>
                        switchSectionLocally(
                          "CURRENT",
                          assignmentListHref({
                            ...query,
                            section: "CURRENT",
                            page: 1,
                          }),
                        )
                      }
                    >
                      查看当前作业
                    </button>
                  }
                  description="班级结课或关闭后，相关作业会自动显示在这里。"
                  icon={ClipboardList}
                  title="暂无历史作业"
                />
              ) : (
                (emptyState ?? (
                  <EmptyState
                    action={
                      <Link className="tt-btn" href="/teacher/assignments/new">
                        创建作业
                      </Link>
                    }
                    title="暂无作业"
                    description="创建第一份作业并发布到教学班后，可在此查看作答进度与批改成绩。"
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
              <div
                className="tt-side-card"
                data-chart-motion="true"
                style={{
                  animation:
                    "slFadeSlide 420ms cubic-bezier(0.22, 1, 0.36, 1) 80ms both",
                }}
              >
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
                    <div className="tt-side-kpi-num">
                      <AnimatedNumber value={filtered.length} />
                    </div>
                    <div className="tt-side-kpi-lbl">作业总数</div>
                  </div>
                  <div className="tt-side-kpi">
                    <div className="tt-side-kpi-num text-amber-700">
                      <AnimatedNumber value={pendingAssignmentCount} />
                    </div>
                    <div className="tt-side-kpi-lbl">含待批改作业</div>
                  </div>
                  <div className="tt-side-kpi">
                    <div className="tt-side-kpi-num">
                      <AnimatedNumber
                        value={
                          query.section === "HISTORY"
                            ? archivedClassAssignmentCount
                            : activeAssignmentCount
                        }
                      />
                    </div>
                    <div className="tt-side-kpi-lbl">
                      {query.section === "HISTORY"
                        ? "结课归档作业"
                        : "进行中作业"}
                    </div>
                  </div>
                  <div className="tt-side-kpi">
                    <div
                      className={`tt-side-kpi-num ${
                        query.section === "HISTORY" &&
                        revokedAssignmentCount > 0
                          ? "text-rose-700"
                          : ""
                      }`}
                    >
                      <AnimatedNumber
                        value={
                          query.section === "HISTORY"
                            ? revokedAssignmentCount
                            : options.classrooms.length
                        }
                      />
                    </div>
                    <div className="tt-side-kpi-lbl">
                      {query.section === "HISTORY"
                        ? "已撤销作业"
                        : "关联教学班"}
                    </div>
                  </div>
                </div>
                {filtered.length > 0 ? (
                  <div className="mt-1 space-y-1.5 border-t border-slate-100 pt-2.5">
                    <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
                      <span>
                        {query.section === "HISTORY" ? "来源构成" : "状态占比"}
                      </span>
                      <span>
                        {query.section === "HISTORY"
                          ? `结课归档 ${Math.round(
                              (archivedClassAssignmentCount / filtered.length) *
                                100,
                            )}% · 已撤销 ${Math.round(
                              (revokedAssignmentCount / filtered.length) * 100,
                            )}%`
                          : `进行中 ${Math.round(
                              (activeAssignmentCount / filtered.length) * 100,
                            )}% · 待批改 ${Math.round(
                              (pendingAssignmentCount / filtered.length) * 100,
                            )}%`}
                      </span>
                    </div>
                    <div className="flex h-2 overflow-hidden rounded-full bg-slate-100">
                      {activeAssignmentCount > 0 ? (
                        <span
                          data-chart-motion="true"
                          className="h-full bg-[#0369a1]"
                          style={{
                            width: `${Math.round((activeAssignmentCount / filtered.length) * 100)}%`,
                            transformOrigin: "left",
                            animation:
                              "chartGrowX 650ms cubic-bezier(0.22, 1, 0.36, 1) 120ms both",
                          }}
                        />
                      ) : null}
                      {pendingAssignmentCount > 0 ? (
                        <span
                          data-chart-motion="true"
                          className="h-full bg-amber-500"
                          style={{
                            width: `${Math.min(
                              100 -
                                Math.round(
                                  (activeAssignmentCount / filtered.length) *
                                    100,
                                ),
                              Math.round(
                                (pendingAssignmentCount / filtered.length) *
                                  100,
                              ),
                            )}%`,
                            transformOrigin: "left",
                            animation:
                              "chartGrowX 650ms cubic-bezier(0.22, 1, 0.36, 1) 200ms both",
                          }}
                        />
                      ) : null}
                    </div>
                  </div>
                ) : null}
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
                      {query.pendingOnly
                        ? "恢复 →"
                        : `${pendingAssignmentCount} 份 →`}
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

              <TeacherAiPromoToast
                badge="高效组卷"
                ctaLabel="+ 创建作业 →"
                description="按知识点与题型筛选抽题，右侧实时速览已选题目，一键完成 100 分整数配分。"
                href="/teacher/assignments/new"
                storageKey="zhixue:teacher-assignments-tip-toast-dismissed"
                title="智能组卷与整数自动配分"
              />
            </aside>
          </div>
        );
      })()}
    </section>
  );
}
