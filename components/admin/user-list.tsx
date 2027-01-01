import Link from "next/link";
import { Pencil, Users } from "lucide-react";

import { ResetUserPassword } from "@/components/admin/reset-user-password";
import { UserStatusAction } from "@/components/admin/user-status-action";
import {
  MANAGER_LABELS,
  ROLE_LABELS,
  USER_STATUS_LABELS,
} from "@/components/admin/user-labels";
import { EmptyState } from "@/components/dashboard/empty-state";
import type { AdminUserView } from "@/services/admin/users/types";

const ROLE_BADGE_COLORS: Record<AdminUserView["role"], string> = {
  ADMIN: "bg-violet-50 text-violet-700",
  TEACHER: "bg-yellow-50 text-yellow-800",
  STUDENT: "bg-sky-50 text-sky-700",
};

function roleSummary(user: AdminUserView): string {
  if (user.role === "TEACHER") {
    return (
      [
        user.collegeName,
        user.summary.teacherNo && user.summary.teacherNo !== user.loginAccount
          ? "工号 " + user.summary.teacherNo
          : null,
        user.summary.taughtClassroomCount || !user.managerRoles.length
          ? user.summary.taughtClassroomCount + " 个班级"
          : null,
      ]
        .filter(Boolean)
        .join(" · ") || "—"
    );
  }
  if (user.role === "STUDENT") {
    return `${user.summary.classMembershipCount} 个班级 · ${user.summary.submissionCount} 次提交`;
  }
  return "全校管理";
}

export function UserList({
  users,
  currentAdminId,
  suffix = "",
}: {
  users: AdminUserView[];
  currentAdminId: string;
  suffix?: string;
}) {
  if (users.length === 0) {
    return (
      <EmptyState
        description="调整搜索或筛选条件后重试。"
        icon={Users}
        title="没有找到用户"
      />
    );
  }
  return (
    <div className="rounded-xl border bg-white">
      <table className="block w-full text-left text-sm xl:table">
        <thead className="hidden bg-gray-50 text-gray-600 xl:table-header-group">
          <tr>
            <th className="px-4 py-3 font-medium">用户</th>
            <th className="px-4 py-3 font-medium">登录账号</th>
            <th className="px-4 py-3 font-medium">角色</th>
            <th className="px-4 py-3 font-medium">状态</th>
            <th className="px-4 py-3 font-medium">角色摘要</th>
            <th className="px-4 py-3 font-medium">创建时间</th>
            <th className="px-4 py-3 font-medium">操作</th>
          </tr>
        </thead>
        <tbody className="block divide-y xl:table-row-group">
          {users.map((user) => {
            const isSelf = user.id === currentAdminId;
            return (
              <tr
                key={user.id}
                className="grid grid-cols-1 items-center gap-x-3 gap-y-2 p-4 sm:grid-cols-2 xl:table-row xl:p-0 [&>td]:min-w-0 xl:[&>td]:px-4 xl:[&>td]:py-3"
              >
                <td>
                  <p className="font-medium break-all">
                    {user.displayName}
                    {isSelf ? "（当前账号）" : ""}
                  </p>
                  {user.email && user.email !== user.loginAccount && (
                    <p className="break-all text-slate-600">{user.email}</p>
                  )}
                </td>
                <td>
                  <span className="xl:hidden">登录账号　</span>
                  <span className="font-mono font-medium break-all select-all">
                    {user.loginAccount ?? "待补充"}
                  </span>
                  {user.loginAccount && (
                    <p className="text-xs text-slate-600">
                      {user.loginPath === "/admin-login"
                        ? "管理员入口"
                        : "师生入口"}{" "}
                      · {user.loginPath}
                    </p>
                  )}
                </td>
                <td>
                  <div className="flex flex-wrap gap-1">
                    {user.managerRoles.length > 0 ? (
                      user.managerRoles.map((role) => (
                        <span
                          key={role}
                          className="rounded-full bg-sky-50 px-2 py-1 whitespace-nowrap text-sky-800"
                        >
                          {MANAGER_LABELS[role]}
                        </span>
                      ))
                    ) : (
                      <span
                        className={`inline-flex rounded-full px-2 py-1 whitespace-nowrap ${ROLE_BADGE_COLORS[user.role]}`}
                      >
                        {user.role === "ADMIN"
                          ? "校级管理员"
                          : ROLE_LABELS[user.role]}
                      </span>
                    )}
                  </div>
                </td>
                <td>
                  <span
                    className={
                      user.status === "ACTIVE"
                        ? "rounded-full bg-green-50 px-2 py-1 text-green-700"
                        : "rounded-full bg-gray-100 px-2 py-1 text-gray-600"
                    }
                  >
                    {USER_STATUS_LABELS[user.status]}
                  </span>
                  {user.mustChangePassword && user.status === "ACTIVE" && (
                    <p className="mt-1 text-xs whitespace-nowrap text-amber-800">
                      登录后须改密
                    </p>
                  )}
                </td>
                <td className="break-words text-slate-600">
                  {roleSummary(user)}
                </td>
                <td className="break-words text-slate-600">
                  <span className="xl:hidden">创建时间　</span>
                  {user.createdAt.toLocaleString("zh-CN")}
                </td>
                <td>
                  <div className="flex flex-wrap items-center gap-2 xl:min-w-48 2xl:min-w-72">
                    <Link
                      aria-label={`编辑用户 ${user.displayName ?? user.email ?? user.id}`}
                      className="inline-flex items-center gap-1.5 rounded-md border border-gray-200 bg-white px-2.5 py-2 text-xs font-medium text-gray-700 transition hover:bg-gray-50 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none sm:text-sm"
                      href={`/admin/users/${user.id}/edit${suffix}`}
                      title="编辑用户"
                    >
                      <Pencil aria-hidden="true" className="size-4" />
                      编辑
                    </Link>
                    {user.role !== "ADMIN" &&
                      user.status === "ACTIVE" &&
                      user.loginAccount && (
                        <ResetUserPassword
                          canView={user.canViewInitial}
                          userId={user.id}
                          displayName={user.displayName ?? user.loginAccount}
                          account={user.loginAccount}
                          updatedAt={user.updatedAt.toISOString()}
                        />
                      )}
                    <UserStatusAction
                      displayName={user.displayName ?? user.email ?? user.id}
                      isSelf={isSelf}
                      status={user.status}
                      userId={user.id}
                    />
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
