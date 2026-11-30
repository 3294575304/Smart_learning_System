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
        className={`${styles.toolbar} grid items-end gap-4 border p-4 lg:grid-cols-[minmax(0,1fr)_auto]`}
      >
        <div className="min-w-0">
          <h1 className="tt-h1">课程工作台</h1>
          <p className="tt-sub">
            {teacher.displayName}，查看学情与处理当前课程教学事项。
          </p>
        </div>
        <section
          aria-label="课程范围"
          className="grid min-w-0 items-end gap-2 sm:grid-cols-[minmax(0,18rem)_auto]"
        >
          <TeacherWorkspaceScope
            courses={dashboard.courses}
            courseId={workspace.course.id}
          />
          <Link
            className="tt-btn-line"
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
