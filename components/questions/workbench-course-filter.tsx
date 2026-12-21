"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { SystemSelect } from "@/components/ui/system-select";

export function WorkbenchCourseFilter({
  courses,
  selectedCourseId,
  returnOriginParams,
}: {
  courses: Array<{ id: string; name: string; term?: string }>;
  selectedCourseId: string;
  returnOriginParams: Record<string, string>;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  if (courses.length === 0) return null;

  const options = [
    { value: "", label: "全部课程" },
    ...courses.map((course) => ({
      value: course.id,
      label: course.name,
      sublabel: course.term,
    })),
  ];

  function handleChange(nextCourseId: string) {
    const params = new URLSearchParams({
      view: "workbench",
      ...returnOriginParams,
    });
    if (nextCourseId) params.set("courseId", nextCourseId);
    startTransition(() => {
      router.push(`/teacher/questions?${params.toString()}`);
    });
  }

  return (
    <div className="w-52 shrink-0 sm:w-60">
      <SystemSelect
        ariaLabel="按课程筛选题库工作台"
        disabled={pending}
        onChange={handleChange}
        options={options}
        prefixLabel="课程"
        value={selectedCourseId}
      />
    </div>
  );
}
