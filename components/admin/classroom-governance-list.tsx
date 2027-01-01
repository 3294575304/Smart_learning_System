import { CLASSROOM_STATUS_LABELS } from "@/services/classrooms/presentation";
import { Eye, School } from "lucide-react";
import Link from "next/link";

import { ClassroomGovernanceAction } from "@/components/admin/classroom-governance-action";
import { EmptyState } from "@/components/dashboard/empty-state";
import type { AdminClassroomView } from "@/services/admin/classrooms/types";

export function ClassroomGovernanceList({
  classrooms,
  suffix = "",
}: {
  classrooms: AdminClassroomView[];
  suffix?: string;
}) {
  if (classrooms.length === 0) {
    return (
      <EmptyState
        description="调整搜索或状态条件后重试。"
        icon={School}
        title="没有找到班级"
      />
    );
  }
  return (
    <div className="overflow-x-auto rounded-xl border bg-white">
      <table className="w-full min-w-[850px] text-left text-sm">
        <thead className="bg-gray-50 text-gray-600">
          <tr>
            <th className="px-4 py-3 font-medium">班级</th>
            <th className="px-4 py-3 font-medium">教师</th>
            <th className="px-4 py-3 font-medium">学生人数</th>
            <th className="px-4 py-3 font-medium">创建时间</th>
            <th className="px-4 py-3 font-medium">状态</th>
            <th className="px-4 py-3 font-medium">操作</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {classrooms.map((classroom) => (
            <tr key={classroom.id}>
              <td className="px-4 py-3">
                <Link
                  className="font-medium hover:underline"
                  href={`/admin/classrooms/${classroom.id}${suffix}`}
                >
                  {classroom.name}
                </Link>
              </td>
              <td className="px-4 py-3">
                <p>{classroom.teacher.displayName}</p>
                <p className="text-muted-foreground text-xs">
                  {classroom.teacher.email}
                </p>
              </td>
              <td className="px-4 py-3">{classroom.activeStudentCount}</td>
              <td className="px-4 py-3">
                {classroom.createdAt.toLocaleString("zh-CN")}
              </td>
              <td className="px-4 py-3">
                {CLASSROOM_STATUS_LABELS[classroom.status]}
              </td>
              <td className="px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    aria-label={`查看班级 ${classroom.name}`}
                    className="inline-flex items-center gap-1.5 rounded-md border border-gray-200 bg-white px-2.5 py-2 text-xs font-medium text-gray-700 transition hover:bg-gray-50 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none sm:text-sm"
                    href={`/admin/classrooms/${classroom.id}${suffix}`}
                    title="查看班级详情"
                  >
                    <Eye aria-hidden="true" className="size-4" />
                    查看详情
                  </Link>
                  <ClassroomGovernanceAction classroom={classroom} />
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
