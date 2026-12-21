import { Role } from "@prisma/client";
import type { ReactNode } from "react";

import { StudyAssistantLauncher } from "@/components/student-assistant/study-assistant-launcher";
import { isStudyAssistantPilotStudent } from "@/services/student-assistant/pilot";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { RouteTransition } from "@/components/dashboard/route-transition";
import { StudentEntranceCurtain } from "@/components/dashboard/student-entrance-curtain";
import { requirePageRole } from "@/services/auth/page-authorization";
import { getPublicSystemConfig } from "@/services/system-config/service";
import {
  getStudentTaskOverviewShared,
  sharedNowMs,
} from "@/services/dashboard/student-task-service";

export default async function StudentLayout({
  children,
}: {
  children: ReactNode;
}) {
  const user = await requirePageRole(Role.STUDENT);
  const nowMs = sharedNowMs();
  const [config, overview] = await Promise.all([
    getPublicSystemConfig(),
    getStudentTaskOverviewShared(user.id, nowMs),
  ]);
  return (
    <>
      <StudentEntranceCurtain
        platformName={config.platformName}
        studentName={user.displayName ?? ""}
      />
      <DashboardShell
        navBadges={{
          "/student/tasks": overview.counts.assignment,
        }}
        platformAnnouncement={config.platformAnnouncement}
        platformName={config.platformName}
        title="学生工作台"
        user={user}
      >
        <RouteTransition>{children}</RouteTransition>
        {isStudyAssistantPilotStudent(user.id) ? (
          <StudyAssistantLauncher
            studentId={user.id}
            studentName={user.displayName ?? "同学"}
          />
        ) : null}
      </DashboardShell>
    </>
  );
}
