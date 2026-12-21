"use client";

import { RefreshFeedback } from "@/components/ui/refresh-feedback";
import { SystemSelect } from "@/components/ui/system-select";

import { useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

export type StudentClassroomOption = {
  id: string;
  name: string;
  courseName: string | null;
  term: string | null;
  /** 已退出/被移出的历史教学班，仍可回看记录。 */
  inactive?: boolean;
};

export function classroomFilterHref(
  pathname: string,
  search: string,
  classroomId: string,
) {
  const params = new URLSearchParams(search);
  params.delete("page");
  if (classroomId) params.set("classroomId", classroomId);
  else params.delete("classroomId");
  return `${pathname}${params.size ? `?${params}` : ""}`;
}

export function StudentClassroomFilter({
  classrooms,
  selectedId,
  summary,
}: {
  classrooms: StudentClassroomOption[];
  selectedId?: string;
  summary: string;
}) {
  const pathname = usePathname();
  const search = useSearchParams();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <section
      aria-label="教学班筛选"
      aria-busy={pending}
      className="flex flex-wrap items-center gap-3 rounded-xl border bg-white px-4 py-3"
    >
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-sm">
        <span className="shrink-0 font-medium text-slate-700">教学班</span>
        <SystemSelect
          ariaLabel="按教学班筛选"
          className="min-w-0 flex-1 sm:max-w-md"
          disabled={pending}
          name="classroomId"
          onChange={(next) => {
            const href = classroomFilterHref(pathname, search.toString(), next);
            startTransition(() => router.push(href, { scroll: false }));
          }}
          options={[
            { value: "", label: "全部教学班 · 查看整体" },
            ...classrooms.map((item) => ({
              value: item.id,
              label: [item.courseName, item.name, item.term]
                .filter(Boolean)
                .join(" · "),
            })),
          ]}
          value={selectedId ?? ""}
        />
      </div>
      <p className="text-xs text-slate-500">
        {summary}
        <RefreshFeedback active={pending} className="ms-2" />
      </p>
    </section>
  );
}
