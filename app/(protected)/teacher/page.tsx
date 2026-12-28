import { isAccreditationManagementOnly } from "@/services/accreditation/access";
import { Role } from "@prisma/client";
import { ArrowRight, BookOpenCheck } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { EmptyState } from "@/components/dashboard/empty-state";
import { PageHeader } from "@/components/dashboard/page-header";
import { TeacherAiPromoToast } from "@/components/dashboard/teacher-ai-promo-toast";
import { TeacherWorkspaceScope } from "@/components/dashboard/teacher-workspace-scope";
import { TeacherWorkspaceCards } from "@/components/dashboard/teacher-workspace-cards";
import { withTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import { requirePageRole } from "@/services/auth/page-authorization";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { getTeacherDashboard } from "@/services/dashboard/teacher-dashboard";
import { teacherDashboardQuerySchema } from "@/services/dashboard/teacher-dashboard-schemas";

interface Props {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function TeacherPage({ searchParams }: Props) {
  const teacher = await requirePageRole(Role.TEACHER);
  if (await isAccreditationManagementOnly(teacher))
    redirect("/teacher/accreditation");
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
          description="进入课程管理创建课程，再关联班级、添加学生。完成后即可布置作业，跟踪提交和批改进度。"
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
    <section className="teacher-dashboard w-full min-w-0 space-y-3.5">
      <header className="relative z-20 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 pb-2.5">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            课程工作台 · {workspace.course.name}
          </h1>
          <span className="rounded-full bg-sky-50 px-2.5 py-0.5 text-[11px] font-semibold text-sky-700 ring-1 ring-sky-200/80">
            {workspace.course.term}
          </span>
          <span className="hidden text-xs text-slate-500 sm:inline">
            {teacher.displayName} · 全课实时汇总
          </span>
        </div>
        <section
          aria-label="课程范围"
          className="relative z-20 flex min-w-0 flex-wrap items-center gap-2"
        >
          <TeacherWorkspaceScope
            courses={dashboard.courses}
            courseId={workspace.course.id}
          />
          <Link
            className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-xs transition hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700"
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
        teacherName={teacher.displayName ?? ""}
        workspace={workspace}
      />
      <TeacherAiPromoToast />
    </section>
  );
}
