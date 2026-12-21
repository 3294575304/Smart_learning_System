"use client";

import { ClassroomStatus } from "@prisma/client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef } from "react";

import { SystemSelect } from "@/components/ui/system-select";
import type { AdminClassroomListQuery } from "@/services/admin/classrooms/schemas";

export function ClassroomGovernanceFilters({
  query,
}: {
  query: AdminClassroomListQuery;
}) {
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
    router.push(qs ? `/admin/classrooms?${qs}` : "/admin/classrooms");
  };

  return (
    <form
      ref={formRef}
      className="grid items-center gap-3 rounded-xl border border-slate-200/80 bg-white p-4 shadow-xs md:grid-cols-[1fr_13rem_auto]"
      method="get"
    >
      <input
        className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 shadow-xs transition outline-none placeholder:text-slate-400 focus:border-sky-400 focus:ring-2 focus:ring-sky-500/15"
        defaultValue={query.keyword}
        maxLength={100}
        name="keyword"
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }
        }}
        placeholder="搜索班级名称、教师姓名或邮箱"
      />
      <SystemSelect
        ariaLabel="筛选班级状态"
        className="w-full"
        name="status"
        onChange={(next) => submitWith("status", next)}
        options={[
          { value: "", label: "全部状态" },
          { value: ClassroomStatus.ACTIVE, label: "授课中" },
          { value: ClassroomStatus.COMPLETED, label: "已结课" },
          { value: ClassroomStatus.CLOSED, label: "已关闭" },
          { value: ClassroomStatus.ARCHIVED, label: "历史班级" },
        ]}
        prefixLabel="状态"
        value={query.status ?? ""}
      />
      <div className="flex gap-2">
        <Link
          className="inline-flex h-9 items-center rounded-xl border border-slate-200 bg-slate-50 px-4 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
          href="/admin/classrooms"
        >
          重置
        </Link>
      </div>
      <input name="pageSize" type="hidden" value={query.pageSize} />
    </form>
  );
}
