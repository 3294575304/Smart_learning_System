"use client";

import { CourseObjectivesTable } from "@/components/accreditation/course-objectives-table";
import type { Cycle } from "@/services/accreditation/schemas";
import type { Report } from "@/services/accreditation/calculation.mjs";

export function SimulationCourses({
  cycle,
  report,
  statuses,
}: {
  cycle: Cycle;
  report: Report;
  statuses: Record<string, string>;
}) {
  return (
    <CourseObjectivesTable
      state={cycle.plan!}
      cycle={cycle}
      statuses={statuses}
      report={report}
      sourceProblems={[]}
      readOnly
      locked
      busy={false}
      onSaveCourseObj={async () => false}
      onMutate={async () => false}
    />
  );
}
