import { Role } from "@prisma/client";

import { PageHeader } from "@/components/dashboard/page-header";
import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { withAccreditationContext } from "@/services/accreditation/access";
import {
  managementIdentity,
  notificationNavigation,
} from "@/components/notifications/navigation";
import {
  AccountSettingsCard,
  TeacherSettingsPanel,
} from "@/components/dashboard/teacher-settings-panel";
import { requirePageRole } from "@/services/auth/page-authorization";
import { teacherEvaluationAssistantEnabled } from "@/services/course-analytics/evaluation-assistant";
import {
  getTeacherTeachingPreferences,
  getTeacherWorkbenchPreferences,
} from "@/services/dashboard/teacher-settings";
import { getSystemConfigValue } from "@/services/system-config/service";

export default async function TeacherSettingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const teacher = await requirePageRole(Role.TEACHER);
  const [user, params] = await Promise.all([
    withAccreditationContext(teacher),
    searchParams,
  ]);
  const nav = notificationNavigation(user, "/teacher/settings", {
    get(key) {
      const value = params[key];
      return Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
    },
  });
  const identity =
    nav.management && user.accreditationScope
      ? managementIdentity(user.accreditationScope, nav.batchQuery)
      : null;
  const account = [
    { label: "姓名", value: teacher.displayName ?? "未填写" },
    { label: "登录邮箱", value: teacher.email ?? "未绑定邮箱" },
    { label: "学校", value: teacher.schoolName ?? "未绑定学校" },
    {
      label: "身份",
      value: identity
        ? identity.role + (user.accreditationManagementOnly ? "" : "（兼任）")
        : "教师",
    },
  ];

  if (identity)
    return (
      <div className="mx-auto w-full max-w-4xl space-y-5">
        <PageHeader
          title="账号设置"
          description="查看当前管理身份，管理登录邮箱与密码。"
          actions={
            <TeacherBackLink href={identity.home}>
              {"返回" + identity.homeLabel}
            </TeacherBackLink>
          }
        />
        <AccountSettingsCard
          account={account}
          email={teacher.email}
          management
        />
      </div>
    );
  const [preferences, teachingPreferences, platformDueDays] = await Promise.all(
    [
      getTeacherWorkbenchPreferences(teacher.id),
      getTeacherTeachingPreferences(teacher.id),
      getSystemConfigValue("assignmentDefaultDueDays"),
    ],
  );
  return (
    <div className="mx-auto w-full max-w-4xl space-y-5">
      <PageHeader
        actions={<TeacherBackLink href="/teacher">返回工作台</TeacherBackLink>}
        title="设置"
        description="管理账号安全、工作台和教学偏好。"
      />
      <TeacherSettingsPanel
        account={account}
        email={teacher.email}
        courses={preferences.courses}
        initialCourseId={preferences.defaultCourseId}
        teachingPreferences={teachingPreferences}
        platformDueDays={platformDueDays}
        teacherId={teacher.id}
        assistantEnabled={teacherEvaluationAssistantEnabled()}
      />
    </div>
  );
}
