"use client";
import { safeStudentReturn } from "@/services/assignments/student-query";
import { examListContext } from "@/services/exams/classroom-navigation";

import { Role } from "@prisma/client";
import {
  ArrowLeftRight,
  ChevronDown,
  ChevronRight,
  GraduationCap,
  KeyRound,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  ShieldCheck,
  Users,
  UserPlus,
  X,
} from "lucide-react";
import Link from "next/link";
import { teacherModuleHref } from "@/lib/teacher-workbench-course";
import { usePathname, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";

import {
  NavigationMemory,
  NavigationMemoryProvider,
} from "@/components/dashboard/navigation-memory";
import { AdminDashboardCacheProvider } from "@/components/admin/dashboard/admin-dashboard-cache";
import {
  StudentSidebarArt,
  StudentTopbarArt,
  useStudentTheme,
} from "@/components/dashboard/student-theme-chrome";
import { TeacherTermClock } from "./teacher-term-clock";
import { SchoolIdentity } from "@/components/dashboard/school-identity";
import { ChangePasswordDialog } from "@/components/auth/change-password-dialog";
import { LogoutButton } from "@/components/auth/logout-button";
import { JoinClassroomForm } from "@/components/classrooms/join-classroom-form";
import { studentJoinClassroomEvent } from "@/components/classrooms/student-join-classroom-button";
import { buildBreadcrumbs } from "@/components/dashboard/breadcrumbs";
import { BackToTop } from "@/components/dashboard/back-to-top";
import { FeedbackLink } from "@/components/dashboard/feedback-link";
import {
  getDashboardPageTitle,
  isNavigationItemActive,
  NAVIGATION,
  ADMIN_FOOTER_NAVIGATION,
  filterAccreditationNavigation,
  STUDENT_FOOTER_NAVIGATION,
  TEACHER_FOOTER_NAVIGATION,
  type NavigationGroup,
} from "@/components/dashboard/navigation";
import { NotificationQuery } from "@/components/notifications/notification-link";
import { managementIdentity, notificationNavigation } from "@/components/notifications/navigation";
import { NotificationIndicator } from "@/components/notifications/notification-indicator";
import { TeacherCommandPalette } from "@/components/dashboard/teacher-command-palette";
import { WorkspaceSearch } from "@/components/dashboard/workspace-search";
import { NavigationProgress } from "@/components/ui/navigation-progress";
import { AdminDialogHost } from "@/components/ui/admin-dialog";
import { cn } from "@/lib/utils";
import { readTeacherClassroomListFilters } from "@/lib/teacher-classroom-list-route";
import type { AuthenticatedUser } from "@/services/auth/types";

interface DashboardShellProps {
  user: AuthenticatedUser;
  title: string;
  platformName: string;
  platformAnnouncement?: string;
  /** 侧栏徽标：href -> 数字。目前用于学生的「学习任务」。 */
  headerAction?: ReactNode;
  navBadges?: Record<string, number>;
  children: ReactNode;
}

const ROLE_LABELS: Record<Role, string> = {
  SUPER_ADMIN: "超级管理员",
  ADMIN: "校级管理员",
  TEACHER: "教师",
  STUDENT: "学生",
};

function displayUserName(user: AuthenticatedUser): string {
  const displayName = user.displayName?.trim();
  if (displayName?.toLowerCase() === "user") return "用户";
  return displayName || user.email || "用户";
}

function Breadcrumbs({
  pathname,
  accreditationScope,
  notificationQuery,
  batchQuery,
}: {
  notificationQuery: string;
  batchQuery: string;
  pathname: string;
  accreditationScope?: "college" | "major" | null;
}) {
  const searchParams = useSearchParams();
  const classroomId = searchParams.get("classroomId");
  const returnTo = searchParams.get("returnTo");
  const studentQueryHref = safeStudentReturn(returnTo ?? undefined);
  const examPath = pathname.split("/");
  const inExam = examPath[1] === "teacher" && examPath[2] === "exams";
  const examList = inExam
    ? examListContext(
        searchParams.get("examList") ??
          (examPath.length === 4 || examPath.length === 3
            ? Object.fromEntries(searchParams)
            : new URLSearchParams(returnTo?.split("?")[1]?.split("#")[0]).get(
                "examList",
              )),
      )
    : "";
  const crumbs = buildBreadcrumbs(pathname, undefined, {
    studentId: searchParams.get("studentId"),
    view: searchParams.get("view"),
    studentQueryHref,
    source: searchParams.get("source"),
    examList,
    profileScope: {
      classroomId,
      from: searchParams.get("from"),
      section: searchParams.get("section"),
    },
    studentScope: {
      courseId: searchParams.get("courseId"),
      classroomId,
    },
    reportCrumb: (() => {
      const reportReturn = searchParams.get("reportReturn");
      if (
        !reportReturn ||
        !/^\/student\/exams\/[^/?#]+\/report(\?|$)/.test(reportReturn)
      )
        return null;
      return { href: reportReturn.split("#")[0], label: "考试报告" };
    })(),
    classroomListFilters: readTeacherClassroomListFilters({
      keyword: searchParams.get("keyword"),
      status: searchParams.get("status"),
      courseId: searchParams.get("courseId"),
    }),
    accreditationScope,
    notificationQuery,
    batchQuery,
  }).map((crumb) =>
    classroomId &&
    crumb.href.startsWith("/student/courses/") &&
    crumb.href.endsWith("/learning-center")
      ? {
          ...crumb,
          href: `${crumb.href}?${new URLSearchParams({
            classroomId,
            ...(pathname.endsWith("/knowledge-graph")
              ? { tab: "growth", section: "knowledge" }
              : pathname.endsWith("/profile")
                ? {
                    tab: "growth",
                    section: searchParams.has("conceptId")
                      ? "knowledge"
                      : "profile",
                  }
                : {}),
          })}`,
        }
      : crumb,
  );

  const breadcrumbClassName =
    "inline-flex min-w-0 items-center gap-1 truncate rounded px-1 py-0.5 font-medium text-sky-700 underline-offset-4 transition hover:bg-sky-100 hover:underline focus-visible:outline-2 focus-visible:outline-sky-600";
  if (!crumbs.length) return null;
  return (
    <nav aria-label="面包屑" className="min-w-0 overflow-hidden">
      <ol className="text-muted-foreground flex items-center gap-1 overflow-hidden text-xs">
        {crumbs.map((crumb, index) => {
          const isCurrent = index === crumbs.length - 1;
          return (
            <li
              key={crumb.href}
              // 当前页在桌面由面包屑末项承担，移动端交给顶栏标题，避免同一名称出现两次。
              className={`min-w-0 items-center gap-1 ${isCurrent ? "hidden lg:flex" : "flex"}`}
            >
              {index > 0 ? <ChevronRight className="h-3 w-3 shrink-0" /> : null}
              {crumb.linkable && !isCurrent ? (
                pathname.startsWith("/teacher") ||
                pathname.startsWith("/student") ? (
                  <Link
                    className={breadcrumbClassName}
                    href={crumb.href}
                    prefetch={false}
                  >
                    {crumb.label}
                  </Link>
                ) : (
                  <FeedbackLink
                    className={breadcrumbClassName}
                    href={crumb.href}
                    label={crumb.label}
                    arrow={false}
                    preserveLabel
                  />
                )
              ) : (
                <span
                  aria-current={isCurrent ? "page" : undefined}
                  className={
                    isCurrent
                      ? "truncate text-sm font-semibold text-slate-900"
                      : "truncate"
                  }
                >
                  {crumb.label}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function ContextPageTitle({
  notificationQuery,
  pathname,
  groups,
  accreditationScope,
}: {
  pathname: string;
  groups: NavigationGroup[];
  notificationQuery: string;
  accreditationScope?: "college" | "major" | null;
}) {
  const query = useSearchParams();
  const reportReturn = query.get("reportReturn");
  return (
    <p className="truncate text-sm font-semibold">
      {buildBreadcrumbs(pathname, undefined, {
        studentId: query.get("studentId"),
        view: query.get("view"),
        source: query.get("source"),
        accreditationScope,
        notificationQuery,
        reportCrumb:
          reportReturn &&
          /^\/student\/exams\/[^/?#]+\/report(\?|$)/.test(reportReturn)
            ? { href: reportReturn.split("#")[0], label: "考试报告" }
            : null,
      }).at(-1)?.label ??
        getDashboardPageTitle(pathname, groups, { accreditationScope })}
    </p>
  );
}

const SIDEBAR_COLLAPSE_STORAGE_KEY = "zhixue:sidebar-collapsed";

function SidebarNavigation({
  groups,
  pathname,
  collapsed = false,
  stableLayout = false,
  batchQuery = "",
  badges,
  onNavigate,
}: {
  groups: NavigationGroup[];
  pathname: string;
  collapsed?: boolean;
  stableLayout?: boolean;
  batchQuery?: string;
  badges?: Record<string, number>;
  onNavigate?: () => void;
}) {
  // 桌面折叠时保留分组的纵向位置，链接只渲染图标和待办标记。
  const searchParams = useSearchParams();
  const courseId = searchParams.get("courseId");
  const compact = collapsed && !stableLayout;
  return (
    <nav
      aria-label="主导航"
      className={cn(
        compact ? "space-y-2 px-1.5 py-3" : "space-y-4 px-2.5 py-3",
      )}
    >
      {groups.map((group, groupIndex) => (
        <div
          key={group.label ?? "overview"}
          role={group.label ? "group" : undefined}
          aria-label={group.label}
        >
          {compact && groupIndex > 0 ? (
            <div
              aria-hidden="true"
              className="mx-1.5 my-2 border-t border-slate-200/80"
            />
          ) : null}
          {!compact && group.label ? (
            <p className="workspace-nav-group mb-1.5 px-2.5 text-xs font-medium tracking-wide text-slate-500">
              {group.label}
            </p>
          ) : null}
          <div className="space-y-1">
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = isNavigationItemActive(pathname, item);
              const isEvaluationItem =
                item.href === "/teacher/accreditation/wizard";
              const isApprovalWizardItem =
                item.href === "/teacher/accreditation/approval";
              const isFeaturedWizardItem =
                isEvaluationItem || isApprovalWizardItem;
              const badge = badges?.[item.href];
              const accessibleLabel = badge
                ? `${item.label}（${badge} 项待处理）`
                : item.label;
              return (
                <Link
                  aria-current={active ? "page" : undefined}
                  aria-label={collapsed ? accessibleLabel : undefined}
                  className={cn(
                    "relative flex items-center rounded-lg text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 focus-visible:outline-none",
                    compact
                      ? "justify-center px-0 py-2.5"
                      : "gap-2.5 px-2.5 py-2",
                    isFeaturedWizardItem
                      ? active
                        ? "ai-nav-item-active"
                        : "ai-nav-item"
                      : active
                        ? "bg-brand-soft text-brand-strong"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                  href={
                    item.href.includes("/accreditation/")
                      ? item.href + batchQuery
                      : teacherModuleHref(item.href, pathname, courseId)
                  }
                  key={item.href}
                  onClick={onNavigate}
                  title={
                    collapsed || isFeaturedWizardItem ? accessibleLabel : undefined
                  }
                >
                  <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />
                  {!collapsed ? (
                    <span className="workspace-item-label min-w-0 flex-1 truncate">
                      {item.label}
                    </span>
                  ) : null}
                  {badge ? (
                    collapsed ? (
                      <span
                        aria-hidden="true"
                        className="bg-brand absolute top-1.5 right-1.5 size-2 rounded-full ring-2 ring-white"
                      />
                    ) : (
                      <span
                        className="workspace-nav-badge tabular-nums"
                        aria-label={`${badge} 项待处理`}
                      >
                        {badge > 99 ? "99+" : badge}
                      </span>
                    )
                  ) : null}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}

export function DashboardShell({
  user,
  platformName,
  platformAnnouncement = "",
  navBadges,
  headerAction,
  children,
}: DashboardShellProps) {
  const pathname = usePathname();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [joinClassroomDialogOpen, setJoinClassroomDialogOpen] = useState(false);
  const [passwordChangeDialogOpen, setPasswordChangeDialogOpen] =
    useState(false);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const menuDialogRef = useRef<HTMLDivElement>(null);
  const menuOpenButtonRef = useRef<HTMLButtonElement>(null);
  const canSwitchTeacherIdentity =
    user.role === Role.TEACHER &&
    user.accreditationManager === true &&
    user.accreditationManagementOnly !== true;
  const query = useSearchParams();
  const { management: inAccreditationIdentity, notificationQuery, batchQuery } =
    notificationNavigation(user, pathname, query);
  const navigationGroups = useMemo(
    () =>
      filterAccreditationNavigation(
        NAVIGATION[user.role],
        user.accreditationManager === true,
        inAccreditationIdentity,
        canSwitchTeacherIdentity,
        user.accreditationScope,
      ),
    [
      user.role,
      user.accreditationManager,
      inAccreditationIdentity,
      canSwitchTeacherIdentity,
      user.accreditationScope,
    ],
  );
  const accreditationRoleLabel =
    managementIdentity(user.accreditationScope ?? "major").role;
  const roleDisplayLabel =
    user.role === Role.TEACHER && user.accreditationManagementOnly
      ? accreditationRoleLabel
      : user.role === Role.TEACHER && inAccreditationIdentity
        ? `${accreditationRoleLabel}（兼任）`
        : ROLE_LABELS[user.role];
  const footerGroups =
    user.role === Role.STUDENT
      ? STUDENT_FOOTER_NAVIGATION
      : user.role === Role.TEACHER
        ? inAccreditationIdentity
          ? null
          : TEACHER_FOOTER_NAVIGATION
        : user.role === Role.ADMIN
          ? ADMIN_FOOTER_NAVIGATION
          : null;
  const userName = displayUserName(user);
  const schoolName = user.schoolName?.trim() || platformName;
  const compactWorkspace = user.role !== Role.STUDENT;
  const isSuperAdmin = user.role === Role.SUPER_ADMIN;
  const railClass = sidebarCollapsed ? "w-[56px]" : "w-[220px]";
  const railOffsetClass = sidebarCollapsed ? "lg:pl-[56px]" : "lg:pl-[220px]";
  const currentPageTitle = useMemo(
    () =>
      getDashboardPageTitle(pathname, navigationGroups, {
        accreditationScope: user.accreditationScope,
      }),
    [navigationGroups, pathname, user.accreditationScope],
  );

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(SIDEBAR_COLLAPSE_STORAGE_KEY);
      if (stored === "1") {
        setSidebarCollapsed(true);
      }
    } catch {
      // 忽略浏览器禁用本地存储时的异常
    }
  }, []);

  function toggleSidebarCollapsed() {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(
          SIDEBAR_COLLAPSE_STORAGE_KEY,
          next ? "1" : "0",
        );
      } catch {
        // 忽略本地存储写入失败
      }
      return next;
    });
  }

  useEffect(() => {
    setMobileMenuOpen(false);
    setAccountMenuOpen(false);
    setJoinClassroomDialogOpen(false);
    setPasswordChangeDialogOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (user.role !== Role.STUDENT) return;
    const open = () => setJoinClassroomDialogOpen(true);
    window.addEventListener(studentJoinClassroomEvent, open);
    return () => window.removeEventListener(studentJoinClassroomEvent, open);
  }, [user.role]);

  useEffect(() => {
    document.body.style.overflow =
      mobileMenuOpen || joinClassroomDialogOpen || passwordChangeDialogOpen
        ? "hidden"
        : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [joinClassroomDialogOpen, mobileMenuOpen, passwordChangeDialogOpen]);

  // 移动端导航抽屉：Esc 关闭、焦点移入并在抽屉内循环，关闭后归还给触发按钮。
  // 没有这一段时，Tab 会跑到遮罩之后的正文，Esc 也关不掉。
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const dialog = menuDialogRef.current;
    if (!dialog) return;
    // 遮罩上的「关闭菜单」全屏按钮位于容器内、视觉之外，焦点与 Tab 循环只限定在面板内部。
    const panel =
      dialog.querySelector<HTMLElement>("#mobile-navigation-dialog") ?? dialog;
    const previousFocus = document.activeElement as HTMLElement | null;
    const opener = menuOpenButtonRef.current;
    const focusables = () =>
      Array.from(
        panel.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.offsetParent !== null);
    (focusables()[0] ?? panel).focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setMobileMenuOpen(false);
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusables();
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      (opener ?? previousFocus)?.focus?.();
    };
  }, [mobileMenuOpen]);

  useEffect(() => {
    if (!accountMenuOpen) return;

    function handlePointerDown(event: PointerEvent) {
      if (!accountMenuRef.current?.contains(event.target as Node)) {
        setAccountMenuOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setAccountMenuOpen(false);
      }
    }

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [accountMenuOpen]);

  useEffect(() => {
    if (!joinClassroomDialogOpen) return;
    const trigger = document.activeElement;
    const dialog = document.querySelector('[aria-label="加入班级窗口"]');
    const input = dialog?.querySelector("input");
    input?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setJoinClassroomDialogOpen(false);
      }
      if (event.key === "Tab") {
        const controls = Array.from(
          dialog?.querySelectorAll<HTMLElement>(
            'input:not(:disabled), button:not(:disabled):not([tabindex="-1"])',
          ) ?? [],
        );
        const edge = event.shiftKey ? controls[0] : controls.at(-1);
        if (edge && document.activeElement === edge) {
          event.preventDefault();
          (event.shiftKey ? controls.at(-1) : controls[0])?.focus();
        }
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      if (trigger instanceof HTMLElement && trigger.isConnected)
        trigger.focus();
    };
  }, [joinClassroomDialogOpen]);

  const studentTheme = useStudentTheme(user.role === Role.STUDENT);

  return (
    <div
      className="bg-background min-h-screen [--dashboard-header-height:calc(3.5rem+1px)]"
      data-shell-role={user.role}
      data-sidebar-collapsed={sidebarCollapsed ? "true" : "false"}
      data-student-theme={user.role === Role.STUDENT ? studentTheme : undefined}
      data-workspace-theme={compactWorkspace ? "staff" : undefined}
    >
      {/* 键盘用户可直接跳过整组侧栏导航，不必每页 Tab 穿过全部入口。 */}
      <a
        href="#dashboard-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-[60] focus:rounded-lg focus:border focus:border-sky-200 focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-sky-800 focus:shadow-lg focus:outline-2 focus:outline-offset-2 focus:outline-sky-700"
      >
        跳到正文
      </a>

      {/* 教师端校徽区域与下方导航共用宽度。 */}
      <header
        data-exam-navigation=""
        className="workspace-topbar sticky top-0 z-40 border-b bg-white/95 backdrop-blur"
      >
        {user.role === Role.STUDENT ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 overflow-hidden"
          >
            <StudentTopbarArt theme={studentTheme} />
          </div>
        ) : null}
        <div className="relative z-10 flex h-[calc(var(--dashboard-header-height)-1px)] items-center gap-2.5 px-3 sm:px-4 lg:gap-3 lg:px-5">
          <button
            ref={menuOpenButtonRef}
            aria-expanded={mobileMenuOpen}
            aria-haspopup="dialog"
            aria-controls="mobile-navigation-dialog"
            aria-label="打开菜单"
            className="rounded-md border p-2 lg:hidden"
            onClick={() => setMobileMenuOpen(true)}
            type="button"
          >
            <Menu className="h-5 w-5" />
          </button>

          <div
            className={cn(
              "workspace-brand-row flex shrink-0 items-center lg:-mr-3 lg:-ml-4 lg:overflow-hidden lg:transition-[width] lg:duration-200",
              sidebarCollapsed ? "lg:w-[56px]" : "lg:w-[204px]",
            )}
          >
            {isSuperAdmin ? (
              <Link
                className="flex items-center gap-2 font-semibold whitespace-nowrap lg:w-[204px] lg:pl-3.5"
                href="/dashboard"
              >
                <span className="bg-primary text-primary-foreground flex h-8 w-8 shrink-0 items-center justify-center rounded">
                  <GraduationCap className="h-5 w-5" />
                </span>
                <span data-school-name="">{platformName}</span>
              </Link>
            ) : (
              <div className="hidden w-[184px] shrink-0 sm:block lg:w-[204px] lg:pl-3.5">
                <SchoolIdentity
                  compact
                  logoUrl={user.schoolLogoUrl}
                  name={schoolName}
                  nameImageUrl={user.schoolNameImageUrl}
                />
              </div>
            )}
          </div>

          <span
            aria-hidden="true"
            className="hidden h-5 w-px shrink-0 bg-slate-200 lg:block"
          />

          <button
            aria-controls="desktop-sidebar-nav"
            aria-expanded={!sidebarCollapsed}
            aria-label={sidebarCollapsed ? "展开左侧栏" : "收起左侧栏"}
            className="hidden size-8 shrink-0 items-center justify-center rounded-[5px] border border-slate-200 bg-white text-slate-600 transition-colors hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 lg:inline-flex"
            data-sidebar-toggle="true"
            onClick={toggleSidebarCollapsed}
            title={sidebarCollapsed ? "展开左侧栏" : "收起左侧栏"}
            type="button"
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen aria-hidden="true" className="size-4" />
            ) : (
              <PanelLeftClose aria-hidden="true" className="size-4" />
            )}
          </button>

          <div className="flex min-w-0 flex-1 flex-col justify-center">
            {/* 桌面端侧栏已高亮当前模块、面包屑末项也给出当前位置，标题只服务于移动端。 */}
            <div className="lg:hidden">
              <Suspense
                fallback={
                  <p className="truncate text-sm font-semibold">
                    {currentPageTitle}
                  </p>
                }
              >
                <ContextPageTitle
                  notificationQuery={notificationQuery}
                  pathname={pathname}
                  groups={navigationGroups}
                  accreditationScope={user.accreditationScope}
                />
              </Suspense>
            </div>
            <Suspense fallback={null}>
              <Breadcrumbs
                notificationQuery={notificationQuery}
                batchQuery={batchQuery}
                pathname={pathname}
                accreditationScope={user.accreditationScope}
              />
            </Suspense>
          </div>

          {user.role === Role.STUDENT ? (
            <Suspense fallback={null}>
              <WorkspaceSearch action="/student/search" />
            </Suspense>
          ) : user.role === Role.TEACHER &&
            !inAccreditationIdentity ? (
            <Suspense fallback={null}>
              <TeacherCommandPalette teacherId={user.id} />
            </Suspense>
          ) : null}

          <div className="ml-auto flex shrink-0 items-center gap-2">
            {user.role === Role.STUDENT && pathname !== "/student/search" && (
              <Link
                href="/student/search"
                aria-label="搜索"
                className="rounded-md border p-2 md:hidden"
              >
                <Search aria-hidden="true" className="size-4" />
              </Link>
            )}
            {headerAction}
            <NotificationIndicator query={notificationQuery} />
            <div className="relative hidden sm:block" ref={accountMenuRef}>
              <button
                aria-expanded={accountMenuOpen}
                aria-haspopup="dialog"
                aria-label={`${userName}个人中心`}
                className="flex items-center gap-2 rounded-xl border border-sky-100 bg-white/90 px-2.5 py-1.5 text-left text-slate-900 shadow-sm transition hover:border-sky-200 hover:bg-sky-50"
                onClick={() => setAccountMenuOpen((open) => !open)}
                type="button"
              >
                <span
                  data-account-avatar=""
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-sky-500 to-emerald-500 text-sm font-semibold text-white"
                >
                  {userName.slice(0, 1).toUpperCase()}
                </span>
                <span className="max-w-28 truncate text-sm font-medium">
                  {userName}
                </span>
                <ChevronDown
                  className={cn(
                    "h-4 w-4 text-gray-500 transition-transform",
                    accountMenuOpen && "rotate-180",
                  )}
                />
              </button>
              {accountMenuOpen ? (
                <div
                  aria-label="账号菜单"
                  data-dialog-panel="menu"
                  className="absolute top-[calc(100%+0.5rem)] right-0 z-50 w-64 rounded-xl border border-sky-100 bg-white p-3 text-slate-900 shadow-xl"
                  role="dialog"
                >
                  <div className="flex items-center gap-3 border-b border-sky-100 px-1 pb-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-sky-500 to-emerald-500 font-semibold text-white">
                      {userName.slice(0, 1).toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">
                        {userName}
                      </p>
                      <p className="text-muted-foreground truncate text-xs">
                        {user.email}
                      </p>
                      <p className="mt-0.5 text-xs text-sky-700">
                        {roleDisplayLabel}
                      </p>
                    </div>
                  </div>
                  {user.role === Role.STUDENT ? (
                    <div className="my-2 space-y-1">
                      <button
                        className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium text-slate-700 transition hover:bg-sky-50 hover:text-sky-800"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          setJoinClassroomDialogOpen(true);
                        }}
                        type="button"
                      >
                        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-50 text-sky-700">
                          <UserPlus className="h-4 w-4" />
                        </span>
                        加入班级
                      </button>
                      <Link
                        className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-sky-50 hover:text-sky-800"
                        href="/student/settings"
                        onClick={() => setAccountMenuOpen(false)}
                      >
                        <span className="flex size-8 items-center justify-center rounded-lg bg-sky-50 text-sky-700">
                          <Settings aria-hidden="true" className="size-4" />
                        </span>
                        外观与设置
                      </Link>
                    </div>
                  ) : null}
                  {user.role === Role.TEACHER && (
                    <Link
                      className="my-2 flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-sky-50 hover:text-sky-800 focus-visible:outline-2 focus-visible:outline-sky-700"
                      href={"/teacher/settings" + notificationQuery}
                      onClick={() => setAccountMenuOpen(false)}
                    >
                      <span className="flex size-8 items-center justify-center rounded-lg bg-sky-50 text-sky-700">
                        <Settings aria-hidden="true" className="size-4" />
                      </span>
                      {inAccreditationIdentity ? "账号设置" : "设置"}
                    </Link>
                  )}
                  <div className="flex items-center justify-between gap-2 border-t border-sky-100 pt-3">
                    <button
                      className="flex items-center gap-2 rounded-md border border-sky-200 px-3 py-2 text-sm font-medium text-sky-800 transition hover:bg-sky-50"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        setPasswordChangeDialogOpen(true);
                      }}
                      type="button"
                    >
                      <KeyRound aria-hidden="true" className="h-4 w-4" />
                      修改密码
                    </button>
                    <LogoutButton />
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </header>

      {/* 桌面端可折叠侧栏：全角色统一采用教师端 204px ↔ 56px 稳定布局与平滑收起交互。 */}
      <Suspense fallback={null}>
        <NavigationProgress />
      </Suspense>
      <aside
        id="desktop-sidebar-nav"
        data-exam-navigation=""
        className={cn(
          "workspace-sidebar fixed top-[var(--dashboard-header-height)] bottom-0 left-0 z-30 hidden overflow-hidden border-r border-slate-200 bg-white transition-[width] duration-200 lg:flex lg:flex-col",
          railClass,
        )}
      >
        {user.role === Role.STUDENT ? (
          <StudentSidebarArt
            collapsed={sidebarCollapsed}
            theme={studentTheme}
          />
        ) : null}
        <div className="relative z-10 flex flex-1 flex-col overflow-x-hidden overflow-y-auto">
          <SidebarNavigation
            batchQuery={batchQuery}
            badges={navBadges}
            stableLayout
            collapsed={sidebarCollapsed}
            groups={navigationGroups}
            pathname={pathname}
          />
          <div className="mt-auto border-t border-slate-200/80">
            {canSwitchTeacherIdentity && (
              <div
                className={
                  sidebarCollapsed ? "max-w-[56px] py-2" : "px-2.5 pt-2.5 pb-1"
                }
              >
                <Link
                  href={
                    inAccreditationIdentity
                      ? "/teacher"
                      : "/teacher/accreditation/home"
                  }
                  title={
                    inAccreditationIdentity
                      ? "当前：院级/专业管理端 · 点击切回任课教师"
                      : "当前：任课教师 · 点击切换至院级/专业管理端"
                  }
                  className={cn(
                    "group flex items-center rounded-xl border transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600",
                    inAccreditationIdentity
                      ? "border-indigo-200/90 bg-gradient-to-r from-indigo-50/90 to-white text-indigo-800 hover:border-indigo-300"
                      : "border-sky-200/90 bg-gradient-to-r from-sky-50/90 to-white text-sky-800 hover:border-sky-300",
                    sidebarCollapsed
                      ? "mx-auto size-9 justify-center p-0"
                      : "gap-2 px-2.5 py-2",
                  )}
                >
                  <span
                    className={cn(
                      "inline-flex size-7 shrink-0 items-center justify-center rounded-lg",
                      inAccreditationIdentity
                        ? "bg-indigo-100 text-indigo-700"
                        : "bg-sky-100 text-sky-700",
                    )}
                  >
                    {inAccreditationIdentity ? (
                      <ShieldCheck aria-hidden="true" className="size-3.5" />
                    ) : (
                      <GraduationCap aria-hidden="true" className="size-3.5" />
                    )}
                  </span>
                  {!sidebarCollapsed && (
                    <>
                      <span className="min-w-0 flex-1 leading-tight">
                        <span className="block text-[10px] font-medium text-slate-500">
                          {inAccreditationIdentity
                            ? user.accreditationScope === "college"
                              ? "院级管理端"
                              : "专业管理端"
                            : "任课教师"}
                        </span>
                        <span className="block truncate text-xs font-bold">
                          {inAccreditationIdentity
                            ? "切回教师工作台"
                            : user.accreditationScope === "college"
                              ? "切换至院级端"
                              : "切换至专业端"}
                        </span>
                      </span>
                      <ArrowLeftRight
                        aria-hidden="true"
                        className="size-3.5 shrink-0 opacity-70 transition-transform group-hover:scale-110"
                      />
                    </>
                  )}
                </Link>
              </div>
            )}
            <div
              className="teacher-clock w-[203px]"
              aria-hidden={sidebarCollapsed}
            >
              <TeacherTermClock />
            </div>
            {footerGroups && (
              <SidebarNavigation
                stableLayout
                collapsed={sidebarCollapsed}
                groups={footerGroups}
                pathname={pathname}
              />
            )}
          </div>
        </div>
      </aside>

      {mobileMenuOpen ? (
        <div ref={menuDialogRef} className="fixed inset-0 z-50 lg:hidden">
          <button
            aria-label="关闭菜单"
            data-dialog-backdrop=""
            className="absolute inset-0 bg-sky-950/20"
            onClick={() => setMobileMenuOpen(false)}
            type="button"
          />
          <aside
            id="mobile-navigation-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="导航菜单"
            tabIndex={-1}
            className="bg-background relative flex h-full w-[min(20rem,86vw)] flex-col shadow-xl"
          >
            <div
              className={
                isSuperAdmin
                  ? "relative flex h-16 items-center justify-between border-b px-5"
                  : "workspace-school-brand relative flex h-16 items-center justify-start border-b px-4 pr-12"
              }
            >
              {isSuperAdmin ? (
                <Link
                  className="flex min-w-0 flex-1 items-center gap-2 font-semibold"
                  href="/dashboard"
                  onClick={() => setMobileMenuOpen(false)}
                >
                  <span className="bg-primary text-primary-foreground flex h-8 w-8 items-center justify-center rounded">
                    <GraduationCap className="h-5 w-5" />
                  </span>
                  <span>{platformName}</span>
                </Link>
              ) : (
                <div className="min-w-0 flex-1">
                  <SchoolIdentity
                    compact
                    logoUrl={user.schoolLogoUrl}
                    name={schoolName}
                    nameImageUrl={user.schoolNameImageUrl}
                  />
                </div>
              )}
              <button
                aria-label="关闭菜单"
                className={
                  isSuperAdmin
                    ? "rounded-md p-2 hover:bg-gray-100"
                    : "absolute top-3 right-2 rounded-md p-2 hover:bg-gray-100"
                }
                onClick={() => setMobileMenuOpen(false)}
                type="button"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">
              <SidebarNavigation
                batchQuery={batchQuery}
                badges={navBadges}
                groups={navigationGroups}
                onNavigate={() => setMobileMenuOpen(false)}
                pathname={pathname}
              />
            </div>
            <div className="border-t border-slate-200/80">
              {canSwitchTeacherIdentity && (
                <div className="px-3 pt-3 pb-1">
                  <Link
                    href={
                      inAccreditationIdentity
                        ? "/teacher"
                        : "/teacher/accreditation/home"
                    }
                    onClick={() => setMobileMenuOpen(false)}
                    className={cn(
                      "flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-xs font-bold transition",
                      inAccreditationIdentity
                        ? "border-indigo-200 bg-indigo-50/70 text-indigo-800"
                        : "border-sky-200 bg-sky-50/70 text-sky-800",
                    )}
                  >
                    {inAccreditationIdentity ? (
                      <ShieldCheck aria-hidden="true" className="size-4 shrink-0" />
                    ) : (
                      <GraduationCap aria-hidden="true" className="size-4 shrink-0" />
                    )}
                    <span className="flex-1">
                      {inAccreditationIdentity
                        ? "当前：院级/专业管理端 · 切回教师端"
                        : "当前：任课教师 · 切换至管理端"}
                    </span>
                    <ArrowLeftRight aria-hidden="true" className="size-3.5 shrink-0" />
                  </Link>
                </div>
              )}
              <TeacherTermClock />
              {footerGroups && (
                <SidebarNavigation
                  groups={footerGroups}
                  onNavigate={() => setMobileMenuOpen(false)}
                  pathname={pathname}
                />
              )}
            </div>
            <div className="space-y-3 border-t p-4">
              <div className="flex items-center gap-3 text-sm">
                <Users className="text-muted-foreground h-4 w-4" />
                <div className="min-w-0">
                  <p className="truncate font-medium">{userName}</p>
                  <p className="text-muted-foreground truncate text-xs">
                    {user.email} · {roleDisplayLabel}
                  </p>
                </div>
              </div>
              {user.role === Role.STUDENT ? (
                <button
                  className="flex w-full items-center gap-2 rounded-lg border border-sky-100 px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-sky-50"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setJoinClassroomDialogOpen(true);
                  }}
                  type="button"
                >
                  <UserPlus className="h-4 w-4 text-sky-600" />
                  加入班级
                </button>
              ) : null}
              <div className="flex items-center justify-between gap-2">
                <button
                  className="flex items-center gap-2 rounded-md border border-sky-200 px-3 py-2 text-sm font-medium text-sky-800 transition hover:bg-sky-50"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setPasswordChangeDialogOpen(true);
                  }}
                  type="button"
                >
                  <KeyRound aria-hidden="true" className="h-4 w-4" />
                  修改密码
                </button>
                <LogoutButton />
              </div>
            </div>
          </aside>
        </div>
      ) : null}

      <div
        className={cn(
          "transition-[padding-left] duration-200",
          railOffsetClass,
        )}
        data-exam-content=""
      >
        <main
          id="dashboard-main"
          tabIndex={-1}
          data-workspace-role={user.role}
          data-workspace-theme={compactWorkspace ? "staff" : undefined}
          className={cn(
            "mx-auto w-full min-w-0 px-4 py-5 sm:px-6 lg:px-6 lg:py-6",
            user.role === Role.TEACHER && pathname === "/teacher"
              ? "max-w-none lg:py-5"
              : "max-w-[1440px]",
          )}
        >
          {platformAnnouncement ? (
            <div
              className="mb-6 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
              role="status"
            >
              {platformAnnouncement}
            </div>
          ) : null}
          <NavigationMemoryProvider userId={user.id}>
            <Suspense fallback={null}>
              <NavigationMemory userId={user.id} />
            </Suspense>
            {user.role === Role.ADMIN ? (
              <AdminDashboardCacheProvider
                scopeKey={`${user.id}:${user.schoolName ?? "unbound"}`}
              >
                {children}
              </AdminDashboardCacheProvider>
            ) : (
              <NotificationQuery.Provider value={notificationQuery}>
                {children}
              </NotificationQuery.Provider>
            )}
          </NavigationMemoryProvider>
        </main>
      </div>

      {!pathname.endsWith("/knowledge-graph") && !accountMenuOpen && (
        <BackToTop />
      )}
      <AdminDialogHost />

      {user.role === Role.STUDENT && joinClassroomDialogOpen ? (
        <div
          aria-label="加入班级窗口"
          aria-modal="true"
          className="fixed inset-0 z-[60] flex items-center justify-center p-4"
          role="dialog"
        >
          <button
            aria-label="关闭加入班级窗口"
            data-dialog-backdrop=""
            className="absolute inset-0 bg-sky-950/25 backdrop-blur-[1px]"
            onClick={() => setJoinClassroomDialogOpen(false)}
            tabIndex={-1}
            type="button"
          />
          <section
            data-dialog-panel="center"
            className="relative w-full max-w-md border"
          >
            <div
              data-dialog-header=""
              className="flex items-start justify-between gap-4"
            >
              <div>
                <h2 className="text-lg font-semibold text-slate-950">
                  加入班级
                </h2>
                <p className="mt-1 text-sm leading-6 text-slate-500">
                  输入教师提供的班级邀请码，加入后即可查看对应课程和作业。
                </p>
              </div>
              <button
                aria-label="关闭"
                className="shrink-0 rounded-lg p-2 text-slate-500 transition hover:bg-sky-50 hover:text-slate-900"
                onClick={() => setJoinClassroomDialogOpen(false)}
                type="button"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-5">
              <JoinClassroomForm
                reloadOnSuccess={pathname === "/student/courses"}
                compact
                inputId="join-classroom-dialog-code"
                onSuccess={() => setJoinClassroomDialogOpen(false)}
              />
            </div>
          </section>
        </div>
      ) : null}
      <ChangePasswordDialog
        open={passwordChangeDialogOpen}
        onClose={() => setPasswordChangeDialogOpen(false)}
      />
    </div>
  );
}
