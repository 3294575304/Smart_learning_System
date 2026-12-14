import { Role } from "@prisma/client";
import { ArrowRight, BookOpenCheck } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { EmptyState } from "@/components/dashboard/empty-state";
import { PageHeader } from "@/components/dashboard/page-header";
import { TeacherWorkspaceScope } from "@/components/dashboard/teacher-workspace-scope";
import { TeacherWorkspaceCards } from "@/components/dashboard/teacher-workspace-cards";
import { withTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import { requirePageRole } from "@/services/auth/page-authorization";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { getTeacherDashboard } from "@/services/dashboard/teacher-dashboard";
import { teacherDashboardQuerySchema } from "@/services/dashboard/teacher-dashboard-schemas";

import styles from "@/components/dashboard/teacher-workspace.module.css";

interface Props {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function TeacherPage({ searchParams }: Props) {
  const teacher = await requirePageRole(Role.TEACHER);
  const query = teacherDashboardQuerySchema.safeParse(await searchParams);
  if (!query.success) notFound();
  let dashboard;
  try {
    dashboard = await getTeacherDashboard(teacher.id, query.data);
  } catch (error) {
    if (error instanceof ResourceNotFoundError) notFound();
    throw error;
  }
  const workspace = dashboard.workspace;
  if (!workspace)
    return (
      <section className="w-full min-w-0 space-y-5">
        <PageHeader
          title="课程工作台"
          description="选择课程，集中处理教学事项与查看班级学情。"
        />
        <EmptyState
          icon={BookOpenCheck}
          title="先建立一门课程"
          description="创建课程班级后，工作台会展示该课程的待办和知识掌握情况。"
          action={
            <Link className="tt-btn" href="/teacher/courses">
              进入课程管理
            </Link>
          }
        />
      </section>
    );
  const base = `/teacher/courses/${workspace.course.id}`;
  // Keep deadline labels identical during SSR and the client's first render.
  const renderedAt = Date.now();
  return (
    <section className="teacher-dashboard w-full min-w-0 space-y-5">
      <header
        className={`${styles.toolbar} relative grid items-end gap-4 overflow-hidden border p-5 sm:p-6 lg:grid-cols-[minmax(0,1fr)_auto]`}
      >
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full"
          preserveAspectRatio="xMidYMid slice"
          viewBox="0 0 1120 140"
        >
          <defs>
            <pattern
              height="22"
              id="teacher-hero-dots"
              patternUnits="userSpaceOnUse"
              width="22"
              x="0"
              y="0"
            >
              <circle cx="2" cy="2" fill="rgba(186,230,253,0.16)" r="1" />
            </pattern>
            <radialGradient cx="62%" cy="45%" id="teacher-hero-glow" r="42%">
              <stop offset="0%" stopColor="rgba(56,189,248,0.28)" />
              <stop offset="100%" stopColor="rgba(56,189,248,0)" />
            </radialGradient>
          </defs>
          <rect
            fill="url(#teacher-hero-dots)"
            height="140"
            width="780"
            x="340"
            y="0"
          />
          <rect fill="url(#teacher-hero-glow)" height="140" width="1120" x="0" y="0" />
          <g fill="none" stroke="rgba(125,211,252,0.28)" strokeWidth="1.2">
            <path d="M460,105 L535,55 L620,82 L710,38 L795,78 L865,45" />
            <path
              d="M535,55 L580,118 L665,112 L710,38"
              strokeDasharray="3 3"
            />
          </g>
          <g fill="#7dd3fc">
            <circle cx="460" cy="105" opacity="0.55" r="3.5" />
            <circle cx="535" cy="55" opacity="0.7" r="5" />
            <circle cx="620" cy="82" opacity="0.6" r="4" />
            <circle cx="710" cy="38" opacity="0.75" r="5.5" />
            <circle cx="795" cy="78" opacity="0.55" r="4" />
            <circle cx="865" cy="45" opacity="0.45" r="3.5" />
          </g>
        </svg>
        <div className="relative z-10 min-w-0">
          <p className="mb-1 font-mono text-[11px] tracking-[0.14em] text-sky-300 uppercase">
            SMART LEARNING · TEACHER WORKSPACE
          </p>
          <span className={styles.heroLineMask}>
            <h1
              className={`${styles.heroLineInner} text-2xl font-bold tracking-tight text-white!`}
            >
              课程工作台
            </h1>
          </span>
          <span className={styles.heroLineMask}>
            <p
              className={`${styles.heroLineInnerDelayed} mt-1 text-sm text-slate-300`}
            >
              {teacher.displayName}，查看学情与处理当前课程教学事项。
            </p>
          </span>
        </div>
        <section
          aria-label="课程范围"
          className="relative z-10 grid min-w-0 items-end gap-2.5 sm:grid-cols-[minmax(0,18rem)_auto] [&_label]:text-slate-300!"
        >
          <TeacherWorkspaceScope
            courses={dashboard.courses}
            courseId={workspace.course.id}
          />
          <Link
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-white/25 bg-white/10 px-4 text-sm font-medium text-white backdrop-blur-xs transition hover:bg-white hover:text-slate-900"
            href={withTeacherReturnOrigin(base, {
              type: "workbench",
              courseId: workspace.course.id,
            })}
          >
            课程详情
            <ArrowRight aria-hidden="true" className="size-3.5" />
          </Link>
        </section>
      </header>
      <TeacherWorkspaceCards
        key={workspace.course.id}
        renderedAt={renderedAt}
        workspace={workspace}
      />
    </section>
  );
}
