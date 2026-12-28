import { redirect } from "next/navigation";
import Link from "next/link";

import { TeacherRegisterForm } from "@/components/auth/teacher-register-form";
import { SpaceAuthLayout } from "@/components/auth/space-auth-layout";
import styles from "@/components/auth/login-space.module.css";
import { roleHomePath } from "@/services/auth/authorization";
import { getCurrentUser } from "@/services/auth/session";
import { getPublicSystemConfig } from "@/services/system-config/service";
import {
  getAvailableCollegesBySchool,
  getAvailableSchools,
} from "@/services/schools/service";

export default async function TeacherRegisterPage() {
  const user = await getCurrentUser();
  if (user)
    redirect(
      user.mustChangePassword
        ? "/change-initial-password"
        : roleHomePath(user.role),
    );
  const [config, schools, collegesBySchool] = await Promise.all([
    getPublicSystemConfig(),
    getAvailableSchools(),
    getAvailableCollegesBySchool(),
  ]);
  if (config.maintenanceMode) redirect("/maintenance");
  return (
    <SpaceAuthLayout
      platformName={config.platformName}
      title="教师注册"
      description="选择所属学校，设置全系统唯一的账号，注册后即可登录使用。"
      entryLabel="教师账号注册"
      announcement={config.platformAnnouncement}
      wide
    >
      {config.allowSelfRegistration ? (
        <TeacherRegisterForm
          schools={schools}
          collegesBySchool={collegesBySchool}
        />
      ) : (
        <>
          <div className={styles.announcement} role="status">
            系统当前未开放自主注册，请联系管理员创建账号。
          </div>
          <p className={styles.adminEntry}>
            <Link className={styles.adminLink} href="/login">
              返回登录
            </Link>
          </p>
        </>
      )}
    </SpaceAuthLayout>
  );
}
