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
    <nav aria-label="班级视图" className="tt-seg-tabs tt-underline-tabs">
      {tabs.map((tab) => (
        <Link
          key={tab.label}
          aria-current={tab.active ? "page" : undefined}
          className="tt-seg-tab focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:outline-none"
          href={tab.href}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
