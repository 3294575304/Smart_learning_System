import Link from "next/link";
import React from "react";

import {
  teacherClassroomListHref,
  type TeacherClassroomFilters,
} from "@/lib/teacher-classroom-list-route";

export function TeacherClassroomListNavigation({
  filters,
  history = false,
}: {
  filters: TeacherClassroomFilters;
  history?: boolean;
}) {
  const tabs = [
    {
      label: "班级列表",
      href: teacherClassroomListHref(filters),
      active: !history,
    },
    {
      label: "历史班级",
      href: teacherClassroomListHref(filters, true),
      active: history,
    },
  ];
  return (
    <nav aria-label="班级视图" className="flex gap-1 border-b border-sky-200">
      {tabs.map((tab) => (
        <Link
          key={tab.label}
          aria-current={tab.active ? "page" : undefined}
          className={`inline-flex min-h-11 items-center justify-center border-b-2 px-3 text-sm font-medium whitespace-nowrap transition focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:outline-none sm:px-5 ${tab.active ? "border-sky-600 text-sky-800" : "border-transparent text-slate-500 hover:bg-sky-50 hover:text-sky-700"}`}
          href={tab.href}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
