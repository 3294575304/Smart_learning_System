import { redirect } from "next/navigation";
import { isAccreditationManagementOnly } from "@/services/accreditation/access";
import { Role } from "@prisma/client";
import { Archive } from "lucide-react";

import { ClassroomForm } from "@/components/classrooms/classroom-form";
import { TeacherClassroomList } from "@/components/classrooms/teacher-classroom-list";
import { TeacherClassroomListNavigation } from "@/components/classrooms/teacher-classroom-list-navigation";
import {
  CreateEntry,
  CreateEntryProvider,
} from "@/components/dashboard/create-entry";
import { EmptyState } from "@/components/dashboard/empty-state";
import { PageHeader } from "@/components/dashboard/page-header";
import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import {
  readTeacherClassroomListFilters,
  teacherClassroomListHref,
} from "@/lib/teacher-classroom-list-route";
import { resolveTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import { requirePageRole } from "@/services/auth/page-authorization";
import {
  listTeacherBindableCourses,
  listTeacherClassrooms,
  listTeacherHistoricalClassrooms,
} from "@/services/classrooms/service";

async function HistoricalClassrooms({ teacherId }: { teacherId: string }) {
  const classrooms = await listTeacherHistoricalClassrooms(teacherId);
  if (classrooms.length === 0)
    return (
      <EmptyState
        description="删除或解散后保留的班级追溯记录会显示在这里；已结课的往期班级请返回「班级列表」按状态筛选查看。"
        icon={Archive}
        title="暂无已删除班级"
      />
    );

  return (
    <div className="bg-card overflow-x-auto rounded-xl border">
      <table className="tt-sticky-table w-full table-fixed text-left text-sm">
        <caption className="sr-only">已删除班级记录</caption>
        <thead className="bg-slate-50 text-slate-600">
          <tr>
            <th className="px-4 py-3 font-medium" scope="col">
              班级名称
            </th>
            <th className="px-4 py-3 font-medium" scope="col">
              关联课程
            </th>
            <th className="px-4 py-3 font-medium" scope="col">
              移除时间
            </th>
          </tr>
        </thead>
        <tbody>
          {classrooms.map((classroom) => (
            <tr className="border-t" key={classroom.id}>
              <th className="px-4 py-3 font-medium wrap-anywhere" scope="row">
                {classroom.name}
              </th>
              <td className="px-4 py-3 wrap-anywhere">
                {classroom.course?.name ?? "无关联课程"}
              </td>
              <td className="px-4 py-3">
                {classroom.dissolvedAt ? (
                  <time dateTime={classroom.dissolvedAt.toISOString()}>
                    {classroom.dissolvedAt.toLocaleString("zh-CN", {
                      timeZone: "Asia/Shanghai",
                      hour12: false,
                    })}
                  </time>
                ) : (
                  "未记录"
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function TeacherClassroomsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const teacher = await requirePageRole(Role.TEACHER);
  // Old notification tabs could expose the teacher's classroom shortcut.
  if (await isAccreditationManagementOnly(teacher))
    redirect("/teacher/accreditation/home");
  const params = await searchParams;
  const history = params.view === "history";
  const deleted = !history && params.deleted === "1";
  const returnOrigin = resolveTeacherReturnOrigin(params);

  // 筛选条件从链接读回，保证刷新和分享链接能还原同一份结果
  const initialFilters = readTeacherClassroomListFilters(params);

  const [classrooms, bindableCourses] = history
    ? [[], []]
    : await Promise.all([
        listTeacherClassrooms(teacher.id),
        listTeacherBindableCourses(teacher.id),
      ]);
  const activeClassrooms = classrooms.filter(
    (classroom) =>
      classroom.status === "ACTIVE" && classroom.course?.status !== "ARCHIVED",
  ).length;
  const archivedClassrooms = Math.max(0, classrooms.length - activeClassrooms);
  const totalStudents = classrooms.reduce(
    (sum, classroom) => sum + classroom.studentCount,
    0,
  );

  const page = (
    <section className="w-full min-w-0 space-y-5">
      {deleted && (
        <p
          role="status"
          className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800"
        >
          班级已删除，列表已更新。学生账号及历史教学记录已保留。
        </p>
      )}
      <PageHeader
        title={history ? "已删除班级" : "班级管理"}
        description={
          history
            ? "已删除或解散的班级记录，仅作追溯用途；往期已结课班级仍保留在「班级列表」中。"
            : `共 ${classrooms.length} 个班级 · ${activeClassrooms} 个授课中 · ${archivedClassrooms} 个已结课/归档 · 合计 ${totalStudents} 名学生`
        }
        actions={
          history ? (
            <TeacherBackLink href={teacherClassroomListHref(initialFilters)}>
              返回班级管理
            </TeacherBackLink>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <CreateEntry tone="cta" />
              {returnOrigin ? (
                <TeacherBackLink href={returnOrigin.href}>
                  {returnOrigin.label}
                </TeacherBackLink>
              ) : null}
            </div>
          )
        }
      />
      {history ? (
        <>
          <TeacherClassroomListNavigation filters={initialFilters} history />
          <HistoricalClassrooms teacherId={teacher.id} />
        </>
      ) : (
        <TeacherClassroomList
          initialClassrooms={classrooms}
          initialFilters={initialFilters}
          availableCourses={bindableCourses}
          createEntry={<CreateEntry card />}
          emptyAction={<CreateEntry />}
        />
      )}
    </section>
  );
  return history ? (
    page
  ) : (
    <CreateEntryProvider
      title="创建班级"
      form={<ClassroomForm mode="create" courses={bindableCourses} />}
    >
      {page}
    </CreateEntryProvider>
  );
}
