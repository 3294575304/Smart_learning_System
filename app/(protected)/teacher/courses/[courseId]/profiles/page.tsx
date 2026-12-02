import { EmptyState } from "@/components/dashboard/empty-state";
import { PageHeader } from "@/components/dashboard/page-header";
import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import { Role } from "@prisma/client";
import { Users } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ResourceNotFoundError } from "@/services/auth/policy";
import { requirePageRole } from "@/services/auth/page-authorization";
import { studentProfilePathSchema } from "@/services/learner-profiles/schemas";
import { listTeacherCourseLearnerProfiles } from "@/services/learner-profiles/service";
import {
  analyticsSearchParams,
  isAnalyticsOrigin,
  keepAnalyticsOrigin,
} from "@/lib/analytics-origin";
import { withClassroomQuery } from "@/lib/course-classroom";
import { resolveTeacherReturnOrigin } from "@/lib/teacher-return-origin";

const stateLabels: Record<string, string> = {
  NO_EVIDENCE: "无证据",
  INSUFFICIENT_EVIDENCE: "证据不足",
  CONCLUSIVE: "可形成结论",
};

const stateTones: Record<string, StatusTone> = {
  NO_EVIDENCE: "neutral",
  INSUFFICIENT_EVIDENCE: "warning",
  CONCLUSIVE: "success",
};

type Props = {
  params: Promise<{ courseId: string }>;
  searchParams: Promise<{
    classroomId?: string;
    section?: string;
    from?: string;
    page?: string;
  }>;
};

export default async function TeacherCourseProfilesPage({
  params,
  searchParams,
}: Props) {
  const teacher = await requirePageRole(Role.TEACHER);
  const path = studentProfilePathSchema.safeParse(await params);
  if (!path.success) notFound();
  const query = await searchParams;
  const returnOrigin = resolveTeacherReturnOrigin(query);
  // 从学情分析进来时返回学情分析，从班级详情或工作台进来返回原入口，否则返回课程工作台。
  const analyticsBackHref = isAnalyticsOrigin(query.from)
    ? `/teacher/results?${analyticsSearchParams({
        courseId: path.data.courseId,
        classroomId: query.classroomId,
        section: query.section,
      }).toString()}`
    : null;
  const backHref =
    analyticsBackHref ??
    returnOrigin?.href ??
    `/teacher/courses/${path.data.courseId}`;
  const backLabel = analyticsBackHref
    ? "返回学情分析"
    : (returnOrigin?.label ?? "返回课程");
  const pageHref = (page: number) => {
    const params = new URLSearchParams({ page: String(page) });
    if (query.classroomId) params.set("classroomId", query.classroomId);
    if (analyticsBackHref) {
      params.set("from", "analytics");
      if (query.section && query.section !== "ALL")
        params.set("section", query.section);
    }
    return `?${params.toString()}`;
  };
  try {
    const result = await listTeacherCourseLearnerProfiles(
      teacher.id,
      path.data.courseId,
      {
        classroomId: query.classroomId,
        page: /^\d+$/.test(query.page ?? "") ? Number(query.page) : 1,
      },
    );
    return (
      <section className="w-full min-w-0 space-y-5">
        <PageHeader
          actions={
            <TeacherBackLink href={backHref}>{backLabel}</TeacherBackLink>
          }
          description="按班级查看在读学生；知识掌握度是本课程的学习画像，证据不足时明确提示。"
          title={`${result.course.name} · 班级画像概览`}
        />
        <form className="tt-fbar" method="get">
          <label className="text-sm">
            <span className="sr-only">班级范围</span>
            <select
              name="classroomId"
              defaultValue={query.classroomId ?? ""}
              className="max-w-full sm:max-w-56"
            >
              <option value="">全部班级</option>
              {result.classrooms.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <button className="tt-btn">查看画像</button>
          {analyticsBackHref ? (
            <>
              <input name="from" type="hidden" value="analytics" />
              {query.section && query.section !== "ALL" ? (
                <input name="section" type="hidden" value={query.section} />
              ) : null}
            </>
          ) : null}
          <span className="text-muted-foreground ml-auto text-sm">
            共 {result.pagination.total} 名学生
          </span>
        </form>
        {result.items.length === 0 ? (
          <EmptyState
            action={
              <Link
                className="tt-btn"
                href={`/teacher/courses/${path.data.courseId}/students`}
              >
                管理学生名单
              </Link>
            }
            description="当前课程尚无在读学生，导入名单或待学生加入班级后即可查看学习画像。"
            icon={Users}
            title="暂无在读学生"
          />
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {result.items.map((item) => (
              <article
                className="bg-card flex flex-col rounded-xl border border-slate-200 p-5"
                key={item.student.id}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="font-semibold">
                      {item.student.displayName}
                    </h2>
                    <p className="text-muted-foreground mt-1 text-xs">
                      {item.student.studentNo ?? "无学号"}
                    </p>
                  </div>
                  <StatusBadge
                    tone={stateTones[item.evidenceState] ?? "neutral"}
                  >
                    {stateLabels[item.evidenceState] ?? item.evidenceState}
                  </StatusBadge>
                </div>
                <p className="mt-3 text-sm leading-6">{item.summary}</p>
                <p className="text-muted-foreground mt-3 text-xs">
                  稳定概念 {item.conclusiveConceptCount} 个 · 平均掌握度{" "}
                  {item.conclusiveAverageMastery ?? "—"}% · 快照 #
                  {item.revisionNumber}
                </p>
                <a
                  className="tt-btn mt-4 w-fit"
                  href={keepAnalyticsOrigin(
                    withClassroomQuery(
                      `/teacher/courses/${path.data.courseId}/students/${item.student.id}/profile`,
                      query.classroomId,
                    ),
                    { from: query.from, section: query.section },
                  )}
                >
                  查看证据详情
                </a>
              </article>
            ))}
          </div>
        )}
        <nav className="flex items-center justify-between text-sm">
          <span>
            第 {result.pagination.page} / {result.pagination.totalPages} 页
          </span>
          <div className="flex gap-4">
            {result.pagination.page > 1 && (
              <Link href={pageHref(result.pagination.page - 1)}>上一页</Link>
            )}
            {result.pagination.page < result.pagination.totalPages && (
              <Link href={pageHref(result.pagination.page + 1)}>下一页</Link>
            )}
          </div>
        </nav>
      </section>
    );
  } catch (error) {
    if (error instanceof ResourceNotFoundError) notFound();
    throw error;
  }
}
