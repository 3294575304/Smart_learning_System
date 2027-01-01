import { Role } from "@prisma/client";
import { Plus } from "lucide-react";
import Link from "next/link";

import { UserFilters } from "@/components/admin/user-filters";
import { UserList } from "@/components/admin/user-list";
import { listSuffix } from "@/components/admin/list-navigation";
import { PageHeader } from "@/components/dashboard/page-header";
import { PageIndex } from "@/components/dashboard/page-index";
import {
  adminUserListQuerySchema,
  type AdminUserListQuery,
} from "@/services/admin/users/schemas";
import { listAdminUsers } from "@/services/admin/users/service";
import { requirePageRole } from "@/services/auth/page-authorization";

interface AdminUsersPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function firstValues(values: Record<string, string | string[] | undefined>) {
  return Object.fromEntries(
    Object.entries(values).flatMap(([key, value]) =>
      typeof value === "string" ? [[key, value]] : [],
    ),
  );
}

function pageHref(query: AdminUserListQuery, page: number): string {
  const params = new URLSearchParams({
    page: String(page),
    pageSize: String(query.pageSize),
    sortBy: query.sortBy,
    sortOrder: query.sortOrder,
  });
  if (query.keyword) params.set("keyword", query.keyword);
  if (query.role) params.set("role", query.role);
  if (query.status) params.set("status", query.status);
  return `/admin/users?${params.toString()}`;
}

export default async function AdminUsersPage({
  searchParams,
}: AdminUsersPageProps) {
  const admin = await requirePageRole(Role.ADMIN);
  const values = await searchParams;
  const suffix = listSuffix(values);
  const parsed = adminUserListQuerySchema.safeParse(firstValues(values));
  const query = parsed.success
    ? parsed.data
    : adminUserListQuerySchema.parse({});
  const users = await listAdminUsers(admin.id, query);

  return (
    <section className="space-y-6">
      <PageHeader
        actions={
          <Link
            className="flex items-center gap-2 rounded-md bg-sky-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-sky-800"
            href={"/admin/users/new" + suffix}
          >
            <Plus className="h-4 w-4" />
            创建用户
          </Link>
        }
        description="查询、创建和维护本校账号。所有重要变更都会写入审计日志。"
        title="用户管理"
      />
      <UserFilters query={query} />
      <div className="flex items-center justify-between text-sm text-gray-500">
        <span>共 {users.pagination.total} 位用户</span>
        <span>
          第 {users.pagination.page} /{" "}
          {Math.max(users.pagination.totalPages, 1)} 页
        </span>
      </div>
      <UserList currentAdminId={admin.id} users={users.items} suffix={suffix} />
      {users.pagination.totalPages > 1 ? (
        <PageIndex
          ariaLabel="用户分页"
          hrefForPage={(page) => pageHref(query, page)}
          page={users.pagination.page}
          totalPages={users.pagination.totalPages}
        />
      ) : null}
    </section>
  );
}
