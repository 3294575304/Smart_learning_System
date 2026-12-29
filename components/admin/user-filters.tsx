"use client";

import { UserStatus } from "@prisma/client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef } from "react";

import {
  MANAGER_LABELS,
  ROLE_LABELS,
  USER_STATUS_LABELS,
} from "@/components/admin/user-labels";
import { SystemSelect } from "@/components/ui/system-select";
import type { AdminUserListQuery } from "@/services/admin/users/schemas";
import { ADMIN_MANAGED_ROLES } from "@/services/admin/users/schemas";

export function UserFilters({ query }: { query: AdminUserListQuery }) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);

  const submitWith = (field: string, nextValue: string) => {
    const form = formRef.current;
    const params = new URLSearchParams();
    if (form) {
      const fd = new FormData(form);
      for (const [key, val] of fd.entries()) {
        if (typeof val === "string" && val.length > 0) params.set(key, val);
      }
    }
    if (nextValue) {
      params.set(field, nextValue);
    } else {
      params.delete(field);
    }
    params.delete("page");
    const qs = params.toString();
    router.push(qs ? `/admin/users?${qs}` : "/admin/users");
  };

  return (
    <form
      ref={formRef}
      className="bg-card grid items-center gap-3 rounded-xl border border-slate-200/80 p-4 shadow-xs md:grid-cols-[minmax(12rem,1fr)_11rem_11rem_auto]"
      method="get"
    >
      <input
        className="h-9 min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 shadow-xs transition outline-none placeholder:text-slate-500 focus:border-sky-400 focus:ring-2 focus:ring-sky-500/15"
        defaultValue={query.keyword}
        maxLength={100}
        name="keyword"
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }
        }}
        aria-label="搜索姓名、登录账号、学号、工号或邮箱"
        placeholder="搜索姓名、登录账号、学号、工号或邮箱"
      />
      <SystemSelect
        ariaLabel="筛选角色"
        className="w-full"
        name="role"
        onChange={(next) => submitWith("role", next)}
        options={[
          { value: "", label: "全部角色" },
          ...Object.entries(MANAGER_LABELS).map(([value, label]) => ({
            value,
            label,
          })),
          ...ADMIN_MANAGED_ROLES.map((role) => ({
            value: role,
            label:
              role === "ADMIN"
                ? "校级管理员"
                : role === "TEACHER"
                  ? "教师（含管理授权）"
                  : ROLE_LABELS[role],
          })),
        ]}
        prefixLabel="角色"
        value={query.role ?? ""}
      />
      <SystemSelect
        ariaLabel="筛选状态"
        className="w-full"
        name="status"
        onChange={(next) => submitWith("status", next)}
        options={[
          { value: "", label: "全部状态" },
          ...Object.values(UserStatus).map((status) => ({
            value: status,
            label: USER_STATUS_LABELS[status],
          })),
        ]}
        prefixLabel="状态"
        value={query.status ?? ""}
      />
      <div className="flex gap-2">
        <Link
          className="inline-flex h-9 items-center rounded-xl border border-slate-200 bg-slate-50 px-4 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
          href="/admin/users"
        >
          重置
        </Link>
      </div>
      <input name="pageSize" type="hidden" value={query.pageSize} />
      <input name="sortBy" type="hidden" value={query.sortBy} />
      <input name="sortOrder" type="hidden" value={query.sortOrder} />
    </form>
  );
}
