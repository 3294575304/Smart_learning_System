import React from "react";

type Props = {
  view: "ASSIGNMENTS" | "STUDENTS";
  section: "ALL" | "CURRENT" | "HISTORY";
  courseId?: string;
  classroomId?: string;
  category?: string;
};

export function AssignmentManagementTabs({
  view,
  section,
  courseId,
  classroomId,
  category,
}: Props) {
  const tabs = [
    { label: "当前作业", view: "ASSIGNMENTS", section: "CURRENT" },
    { label: "历史作业", view: "ASSIGNMENTS", section: "HISTORY" },
    { label: "学生作业查询", view: "STUDENTS", section: "ALL" },
  ] as const;
  return (
    <nav aria-label="作业分区" className="tt-seg-tabs tt-underline-tabs">
      {tabs.map((tab) => {
        const active =
          view === tab.view && (view === "STUDENTS" || section === tab.section);
        const params = new URLSearchParams({ section: tab.section });
        if (courseId) params.set("courseId", courseId);
        if (category && tab.view === "ASSIGNMENTS")
          params.set("category", category);
        if (tab.view === "STUDENTS") {
          params.set("view", "STUDENTS");
          if (classroomId) params.set("classroomId", classroomId);
        }
        // These sections share a pathname, so resolve the selected query on the server.
        return (
          <a
            key={tab.label}
            href={`/teacher/assignments?${params}`}
            aria-current={active ? "page" : undefined}
            className="tt-seg-tab focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:outline-none"
          >
            {tab.label}
          </a>
        );
      })}
    </nav>
  );
}
