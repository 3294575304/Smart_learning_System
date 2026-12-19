import { Role } from "@prisma/client";
import {
  BarChart3,
  BookOpen,
  ClipboardList,
  Link2,
  ShieldCheck,
  Users,
} from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ClassroomCourseBindTrigger } from "@/components/classrooms/classroom-course-bind-dialog";
import {
  ClassroomSettingsDialog,
  type ClassroomSettingsTabKey,
} from "@/components/classrooms/classroom-settings-dialog";
import { ClassroomStatusBadge } from "@/components/classrooms/classroom-status-badge";
import { CopyJoinCodeButton } from "@/components/classrooms/copy-join-code-button";
import { RemoveStudentButton } from "@/components/classrooms/remove-student-button";
import { CourseRosterManager } from "@/components/courses/course-roster-manager";
import { EmptyState } from "@/components/dashboard/empty-state";
import { PageIndex } from "@/components/dashboard/page-index";
import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import {
  resolveTeacherReturnOrigin,
  withTeacherReturnOrigin,
} from "@/lib/teacher-return-origin";
import { ResourceNotFoundError } from "@/services/auth/authorization";
import { requirePageRole } from "@/services/auth/page-authorization";
import {
  classroomIdSchema,
  classroomStudentPageSchema,
} from "@/services/classrooms/schemas";
import {
  getTeacherClassroom,
  listTeacherBindableCourses,
} from "@/services/classrooms/service";
import { listTeacherClassroomRoster } from "@/services/course-rosters/service";

interface TeacherClassroomPageProps {
  params: Promise<{ classroomId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function TeacherClassroomPage({
  params,
  searchParams,
}: TeacherClassroomPageProps) {
  const teacher = await requirePageRole(Role.TEACHER);
  const { classroomId } = await params;
  const parsedId = classroomIdSchema.safeParse(classroomId);

  if (!parsedId.success) {
    notFound();
  }

  const raw = await searchParams;
  const pageQuery = classroomStudentPageSchema.safeParse({ page: raw.page });
  if (!pageQuery.success) notFound();
  const returnOrigin = resolveTeacherReturnOrigin(raw);
  const rawSettings = Array.isArray(raw.settings)
    ? raw.settings[0]
    : raw.settings;
  const initialSettingsTab: ClassroomSettingsTabKey | undefined =
    rawSettings === "info" ||
    rawSettings === "status" ||
    rawSettings === "danger"
      ? rawSettings
      : undefined;
  const rawFocus = Array.isArray(raw.focus) ? raw.focus[0] : raw.focus;
  const initialHighlightComplete =
    initialSettingsTab === "status" && rawFocus === "complete";

  try {
    const [classroom, bindableCourses, roster] = await Promise.all([
      getTeacherClassroom(teacher.id, parsedId.data, pageQuery.data.page),
      listTeacherBindableCourses(teacher.id),
      listTeacherClassroomRoster(teacher.id, parsedId.data),
    ]);
    const rawCourse = classroom.course;
    const isCourseArchived = rawCourse?.status === "ARCHIVED";
    const activeLinkedCourse =
      rawCourse && !isCourseArchived ? rawCourse : null;
    const effectivelyStopped =
      classroom.status !== "ACTIVE" || isCourseArchived;
    const classroomOrigin = {
      type: "classroom" as const,
      classroomId: classroom.id,
    };

    return (
      <section className="w-full min-w-0 space-y-5">
        <header className="tt-hero-card tt-hero-assignment">
          <div className="p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0 flex-1 basis-64">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="min-w-0 text-xl font-semibold tracking-tight [overflow-wrap:anywhere] text-slate-900 sm:text-2xl">
                    {classroom.name}
                  </h1>
                  {classroom.status === "ACTIVE" && isCourseArchived ? (
                    <span className="inline-flex items-center rounded-md border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800">
                      课程已归档·已停课
                    </span>
                  ) : (
                    <ClassroomStatusBadge status={classroom.status} />
                  )}
                  {activeLinkedCourse ? (
                    <Link
                      href={withTeacherReturnOrigin(
                        `/teacher/courses/${activeLinkedCourse.id}?classroomId=${classroom.id}`,
                        classroomOrigin,
                      )}
                      className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-sky-200/85 bg-sky-50/85 px-2.5 py-0.5 text-xs font-medium text-sky-800 transition-colors hover:border-sky-300 hover:bg-sky-100/80"
                    >
                      <BookOpen
                        aria-hidden="true"
                        className="size-3.5 shrink-0"
                      />
                      <span className="truncate">
                        {activeLinkedCourse.name}
                        {activeLinkedCourse.term
                          ? ` · ${activeLinkedCourse.term}`
                          : ""}
                      </span>
                    </Link>
                  ) : isCourseArchived && rawCourse ? (
                    <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs text-slate-500">
                      <BookOpen aria-hidden="true" className="size-3.5" />
                      {rawCourse.name}（原课程已归档）
                    </span>
                  ) : classroom.status === "ACTIVE" ? (
                    <ClassroomCourseBindTrigger
                      classroomId={classroom.id}
                      classroomName={classroom.name}
                      courses={bindableCourses}
                      label="关联课程"
                      variant="chip"
                    />
                  ) : (
                    <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs text-slate-500">
                      未关联课程
                    </span>
                  )}
                </div>

                {classroom.description ? (
                  <p className="mt-2 text-sm leading-6 break-words text-slate-600">
                    {classroom.description}
                  </p>
                ) : null}

                <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-600">
                  <span className="inline-flex items-center gap-1.5 tabular-nums">
                    <Users
                      aria-hidden="true"
                      className="size-3.5 text-slate-400"
                    />
                    {classroom.studentCount} 名学生
                  </span>
                  <span
                    aria-hidden="true"
                    className="h-3 w-px shrink-0 bg-slate-200"
                  />
                  {!effectivelyStopped ? (
                    <CopyJoinCodeButton
                      joinCode={classroom.joinCode}
                      labelPrefix="加入码"
                    />
                  ) : (
                    <span className="inline-flex items-center text-slate-500">
                      {isCourseArchived
                        ? "加入码已停用（原课程已归档）"
                        : "加入码已停用"}
                    </span>
                  )}
                  <span
                    aria-hidden="true"
                    className="h-3 w-px shrink-0 bg-slate-200"
                  />
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldCheck
                      aria-hidden="true"
                      className="size-3.5 text-slate-400"
                    />
                    {classroom.allowStudentLeave
                      ? "允许学生主动退班"
                      : "禁止学生主动退班"}
                  </span>
                </div>
              </div>

              <div className="ms-auto flex shrink-0 flex-wrap items-center justify-end gap-2">
                <ClassroomSettingsDialog
                  classroom={classroom}
                  courses={bindableCourses}
                  initialTab={initialSettingsTab}
                  autoOpen={Boolean(initialSettingsTab)}
                  initialHighlightComplete={initialHighlightComplete}
                />
                <TeacherBackLink
                  href={returnOrigin?.href ?? "/teacher/classrooms"}
                >
                  {returnOrigin?.label ?? "返回班级管理"}
                </TeacherBackLink>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/75 px-5 py-2.5">
            <nav
              aria-label="班级快捷入口"
              className="flex flex-wrap items-center gap-2 text-xs"
            >
              <Link
                href={withTeacherReturnOrigin(
                  `/teacher/assignments?${new URLSearchParams({
                    classroomId: classroom.id,
                    section: effectivelyStopped ? "HISTORY" : "CURRENT",
                    ...(activeLinkedCourse
                      ? { courseId: activeLinkedCourse.id }
                      : {}),
                  }).toString()}`,
                  classroomOrigin,
                )}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 transition-colors hover:border-sky-300 hover:text-sky-800"
              >
                <ClipboardList aria-hidden="true" className="size-3.5" />
                本班作业
              </Link>
              {activeLinkedCourse ? (
                <>
                  <Link
                    href={withTeacherReturnOrigin(
                      `/teacher/courses/${activeLinkedCourse.id}?classroomId=${classroom.id}`,
                      classroomOrigin,
                    )}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 transition-colors hover:border-sky-300 hover:text-sky-800"
                  >
                    <BookOpen aria-hidden="true" className="size-3.5" />
                    所属课程工作区
                  </Link>
                  <Link
                    href={withTeacherReturnOrigin(
                      `/teacher/courses/${activeLinkedCourse.id}/profiles?classroomId=${classroom.id}`,
                      classroomOrigin,
                    )}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 transition-colors hover:border-sky-300 hover:text-sky-800"
                  >
                    <BarChart3 aria-hidden="true" className="size-3.5" />
                    本班学情画像
                  </Link>
                </>
              ) : (
                <>
                  <span
                    aria-disabled="true"
                    title={
                      isCourseArchived
                        ? "原关联课程已归档，无法进入课程工作区"
                        : "请先关联课程后再使用课程工作区"
                    }
                    className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-lg border border-dashed border-slate-200 bg-slate-100/70 px-3 py-1.5 text-slate-400 select-none"
                  >
                    <BookOpen aria-hidden="true" className="size-3.5" />
                    所属课程工作区
                    <span className="text-[11px]">
                      （{isCourseArchived ? "原课程已归档" : "需关联课程"}）
                    </span>
                  </span>
                  <span
                    aria-disabled="true"
                    title={
                      isCourseArchived
                        ? "原关联课程已归档，无法查看学情画像"
                        : "请先关联课程后再查看本班学情画像"
                    }
                    className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-lg border border-dashed border-slate-200 bg-slate-100/70 px-3 py-1.5 text-slate-400 select-none"
                  >
                    <BarChart3 aria-hidden="true" className="size-3.5" />
                    本班学情画像
                    <span className="text-[11px]">
                      （{isCourseArchived ? "原课程已归档" : "需关联课程"}）
                    </span>
                  </span>
                </>
              )}
            </nav>
            {activeLinkedCourse && classroom.canChangeCourse ? (
              <ClassroomCourseBindTrigger
                classroomId={classroom.id}
                classroomName={classroom.name}
                currentCourseId={activeLinkedCourse.id}
                courses={bindableCourses}
                label="调整关联课程"
                variant="line"
              />
            ) : null}
          </div>
        </header>

        {classroom.status === "COMPLETED" && (
          <section
            aria-label="班级结课说明"
            className="rounded-xl border border-sky-200/90 bg-sky-50/60 p-5 text-sm text-slate-800"
          >
            <h2 className="font-semibold text-slate-900">
              {isCourseArchived && rawCourse
                ? `原关联课程「${rawCourse.name}」已归档，本班已自动结课`
                : "班级已结课"}
            </h2>
            {classroom.completedAt && (
              <p className="mt-1 text-xs text-slate-600">
                结课时间：
                <time dateTime={classroom.completedAt.toISOString()}>
                  {classroom.completedAt.toLocaleString("zh-CN", {
                    timeZone: "Asia/Shanghai",
                    hour12: false,
                  })}
                </time>
              </p>
            )}
            <p className="mt-1.5 text-xs leading-6 text-slate-600">
              {isCourseArchived
                ? "所属课程归档后，本班已停止新学生加入、新作业发布与课堂签到，加入码已停用；历史学生名单、作答与成绩完整保留。如需开展新学期教学，请新建课程与班级。"
                : "本班已停止新学生加入与新教学活动，加入码已停用；历史学生名单、作答与成绩完整保留，教师仍可查阅历史作业与成绩记录。"}
            </p>
          </section>
        )}

        {classroom.status === "CLOSED" && (
          <section className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950">
            <h2 className="font-semibold">
              {classroom.closureReason ? "由管理员关闭" : "班级已关闭"}
            </h2>
            {classroom.closedAt && (
              <p className="mt-1">
                关闭时间：
                <time dateTime={classroom.closedAt.toISOString()}>
                  {classroom.closedAt.toLocaleString("zh-CN", {
                    timeZone: "Asia/Shanghai",
                    hour12: false,
                  })}
                </time>
              </p>
            )}
            <p className="mt-1 wrap-anywhere whitespace-pre-wrap">
              {classroom.closureReason
                ? `关闭原因：${classroom.closureReason}`
                : "未记录关闭原因。"}
            </p>
            <p className="mt-2">
              学生已停止作答，教师仍可处理符合条件的已有作业。
            </p>
          </section>
        )}

        {!rawCourse && classroom.status === "ACTIVE" ? (
          <section
            aria-label="关联课程引导"
            className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-sky-200/80 bg-sky-50/55 px-5 py-4"
          >
            <div className="min-w-0 flex-1 space-y-1">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Link2 aria-hidden="true" className="size-4 text-sky-700" />
                尚未关联课程
              </h2>
              <p className="text-xs leading-5 text-slate-600">
                关联一门启用中的课程后，可开启 Excel/CSV
                批量导入学生名单、待认领身份管理，并与课程形成性评价数据、出勤和学情画像自动打通。
              </p>
            </div>
            <ClassroomCourseBindTrigger
              classroomId={classroom.id}
              classroomName={classroom.name}
              courses={bindableCourses}
              label="立即关联课程"
              variant="primary"
            />
          </section>
        ) : isCourseArchived && rawCourse && classroom.status === "ACTIVE" ? (
          <section
            aria-label="关联课程归档说明"
            className="rounded-xl border border-amber-200 bg-amber-50/75 px-5 py-4 text-xs leading-6 text-amber-950"
          >
            <p className="font-semibold">
              原关联课程「{rawCourse.name}
              」已归档，本班已停止新学生加入与新教学活动
            </p>
            <p className="mt-1 text-amber-900/90">
              历史学生名单与作业记录仍完整保留；如需结束本班状态或清理管理列表，可在右上角「班级设置」中确认结课或删除班级。
            </p>
          </section>
        ) : null}

        {roster ? (
          <section id="classroom-roster" className="scroll-mt-24 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  学生名单管理
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  {classroom.name} · 管理本班在读、待认领及已移出学生
                </p>
              </div>
              <Link
                className="tt-btn"
                href={`/teacher/classrooms/${classroom.id}/import`}
              >
                批量导入名单
              </Link>
            </div>
            <CourseRosterManager
              key={classroom.id}
              courseId={roster.course.id}
              initialData={roster}
              lockedClassroomId={classroom.id}
            />
          </section>
        ) : (
          <section
            id="classroom-roster"
            className="bg-card scroll-mt-24 rounded-xl border border-slate-200 p-5"
          >
            <h2 className="font-semibold text-slate-900">
              学生名单{" "}
              <span className="text-sm font-normal text-slate-500">
                共 {classroom.studentCount} 人 · 每页 20 人
              </span>
            </h2>
            {classroom.students.length === 0 ? (
              <div className="mt-4">
                <EmptyState
                  compact
                  description={
                    classroom.studentCount
                      ? "当前页没有学生记录，请返回上一页查看。"
                      : effectivelyStopped
                        ? "本班已停止新学生加入，历史无在读学生记录。"
                        : "分享加入码让学生自助加入，或关联课程后批量导入学生名单。"
                  }
                  icon={Users}
                  title={
                    classroom.studentCount
                      ? "当前页暂无学生"
                      : effectivelyStopped
                        ? "暂无历史学生记录"
                        : "暂无学生加入"
                  }
                />
              </div>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="tt-sticky-table w-full text-left text-sm">
                  <thead className="text-muted-foreground border-b">
                    <tr>
                      <th className="w-16 py-3 pr-4 font-medium whitespace-nowrap">
                        序号
                      </th>
                      <th className="py-3 pr-4 font-medium">学生</th>
                      <th className="py-3 pr-4 font-medium">学号</th>
                      <th className="py-3 pr-4 font-medium">加入时间</th>
                      <th className="py-3 font-medium">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {classroom.students.map((student, index) => {
                      const serialNumber =
                        ((classroom.studentPage?.page ?? 1) - 1) *
                          (classroom.studentPage?.pageSize ?? 20) +
                        index +
                        1;
                      return (
                        <tr
                          className="border-b last:border-0"
                          key={student.membershipId}
                        >
                          <td className="py-3 pr-4 text-slate-500 tabular-nums">
                            {serialNumber}
                          </td>
                          <td className="py-3 pr-4">
                            <p className="font-medium">{student.displayName}</p>
                            <p className="text-muted-foreground">
                              {student.email}
                            </p>
                          </td>
                          <td className="py-3 pr-4">
                            {student.studentNo ?? "—"}
                          </td>
                          <td className="py-3 pr-4">
                            {student.joinedAt.toLocaleDateString("zh-CN")}
                          </td>
                          <td className="py-3">
                            {!effectivelyStopped ? (
                              <RemoveStudentButton
                                classroomId={classroom.id}
                                membershipId={student.membershipId}
                                studentName={
                                  student.displayName ??
                                  student.email ??
                                  student.studentNo ??
                                  student.studentId
                                }
                              />
                            ) : (
                              <span className="text-xs text-slate-500">
                                历史名单
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {classroom.studentPage && classroom.studentPage.totalPages > 1 && (
              <div className="mt-4">
                <PageIndex
                  page={classroom.studentPage.page}
                  ariaLabel="学生名单分页"
                  totalPages={classroom.studentPage.totalPages}
                  hrefForPage={(page) => {
                    const params = new URLSearchParams({ page: String(page) });
                    for (const key of [
                      "from",
                      "fromCourseId",
                      "fromSubpage",
                      "fromClassroomId",
                    ] as const) {
                      const rawValue = raw[key];
                      const value = Array.isArray(rawValue)
                        ? rawValue[0]
                        : rawValue;
                      if (value) params.set(key, value);
                    }
                    return `/teacher/classrooms/${classroom.id}?${params.toString()}`;
                  }}
                />
              </div>
            )}
          </section>
        )}
      </section>
    );
  } catch (error: unknown) {
    if (error instanceof ResourceNotFoundError) {
      notFound();
    }
    throw error;
  }
}
