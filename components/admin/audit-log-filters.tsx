"use client";

import { AuditAction } from "@prisma/client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef } from "react";

import { AUDIT_ACTION_LABELS } from "@/components/admin/user-labels";
import { SystemSelect } from "@/components/ui/system-select";
import type { AuditLogListQuery } from "@/services/audit/schemas";

function dateValue(value: Date | undefined): string {
  return value ? value.toISOString().slice(0, 10) : "";
}

export function AuditLogFilters({ query }: { query: AuditLogListQuery }) {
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
    router.push(qs ? `/admin/audit-logs?${qs}` : "/admin/audit-logs");
  };

  return (
    <form
      ref={formRef}
      className="bg-card grid items-center gap-3 rounded-xl border border-slate-200/80 p-4 shadow-xs lg:grid-cols-[minmax(12rem,1fr)_13rem_10rem_10rem_auto]"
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
        placeholder="搜索摘要或操作人"
      />
      <SystemSelect
        ariaLabel="筛选审计操作"
        className="w-full"
        name="action"
        onChange={(next) => submitWith("action", next)}
        options={[
          { value: "", label: "全部操作" },
          ...Object.values(AuditAction).map((action) => ({
            value: action,
            label: AUDIT_ACTION_LABELS[action],
          })),
        ]}
        prefixLabel="操作"
        value={query.action ?? ""}
      />
      <input
        aria-label="开始日期"
        className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 shadow-xs transition outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-500/15"
        defaultValue={dateValue(query.from)}
        name="from"
        onChange={(event) => event.currentTarget.form?.requestSubmit()}
        type="date"
      />
      <input
        aria-label="结束日期"
        className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 shadow-xs transition outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-500/15"
        defaultValue={dateValue(query.to)}
        name="to"
        onChange={(event) => event.currentTarget.form?.requestSubmit()}
        type="date"
      />
      <div className="flex gap-2">
        <Link
          className="inline-flex h-9 items-center rounded-xl border border-slate-200 bg-slate-50 px-4 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
          href="/admin/audit-logs"
        >
          重置
        </Link>
      </div>
      <input name="pageSize" type="hidden" value={query.pageSize} />
    </form>
  );
}
