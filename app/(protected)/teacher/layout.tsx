import {
  canManageAccreditation,
  getUserAccreditationScope,
  isAccreditationManagementOnly,
} from "@/services/accreditation/access";
import { Role } from "@prisma/client";
import type { ReactNode } from "react";

import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { ToastHost } from "@/components/ui/toast";
import { requirePageRole } from "@/services/auth/page-authorization";
import { getPublicSystemConfig } from "@/services/system-config/service";
import { TeacherAssistantSurface } from "@/components/courses/teacher-assistant-surface";
import { TeacherEntranceCurtain } from "@/components/dashboard/teacher-entrance-curtain";
import { TeacherRouteTransition } from "@/components/dashboard/teacher-route-transition";

export default async function TeacherLayout({
  children,
}: {
  children: ReactNode;
}) {
  const teacher = await requirePageRole(Role.TEACHER);
  const [
    config,
    accreditationManager,
    accreditationManagementOnly,
    accreditationScope,
  ] = await Promise.all([
    getPublicSystemConfig(),
    canManageAccreditation(teacher),
    isAccreditationManagementOnly(teacher),
    getUserAccreditationScope(teacher),
  ]);
  const user = {
    ...teacher,
    accreditationManager,
    accreditationManagementOnly,
    accreditationScope,
  };
  return (
    // 外层再挂一次 data-shell-role：ToastHost 与教师助手浮层渲染在
    // DashboardShell 之外，需要同一作用域才能继承教师皮肤令牌。
    <div data-shell-role={Role.TEACHER} data-workspace-theme="staff">
      {!user.accreditationManagementOnly && (
        <TeacherEntranceCurtain
          platformName={config.platformName}
          teacherName={user.displayName ?? ""}
        />
      )}
      <DashboardShell
        platformAnnouncement={config.platformAnnouncement}
        platformName={config.platformName}
        title={
          user.accreditationManagementOnly
            ? user.accreditationScope === "college"
              ? "院级评价管理端"
              : "专业评价管理端"
            : "教师工作台"
        }
        user={user}
      >
        <TeacherRouteTransition>{children}</TeacherRouteTransition>
      </DashboardShell>
      <ToastHost />
      {!user.accreditationManagementOnly && (
        <TeacherAssistantSurface teacherId={user.id} />
      )}
    </div>
  );
}
