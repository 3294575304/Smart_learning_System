import { Prisma } from "@prisma/client";
import { redirect } from "next/navigation";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";

import { LoginForm } from "@/components/auth/login-form";
import { SpaceAuthLayout } from "@/components/auth/space-auth-layout";
import styles from "@/components/auth/login-space.module.css";
import { roleHomePath } from "@/services/auth/authorization";
import { getCurrentUser } from "@/services/auth/session";
import { getSSOConfig } from "@/services/auth/sso";
import { getPublicSystemConfig } from "@/services/system-config/service";

export default async function LoginPage() {
  const user = await getCurrentUser();

  if (user) {
    redirect(
      user.mustChangePassword
        ? "/change-initial-password"
        : roleHomePath(user.role),
    );
  }
  let config: Awaited<ReturnType<typeof getPublicSystemConfig>>;
  try {
    config = await getPublicSystemConfig();
  } catch (error) {
    if (
      process.env.NODE_ENV === "production" ||
      process.env.LOCAL_ACCREDITATION_PREVIEW !== "1" ||
      !(error instanceof Prisma.PrismaClientInitializationError)
    )
      throw error;
    return (
      <SpaceAuthLayout
        platformName="智学课堂"
        title="本地系统尚未完成初始化"
        description="教师登录需要先连接数据库并创建教师账号。"
        entryLabel="本地部署状态"
      >
        <div className="space-y-5 text-sm leading-7 text-slate-600">
          <p>
            网页服务已启动，但 PostgreSQL
            数据库尚未连接，因此课程管理、班级管理和真实账号登录暂不可用。
          </p>
          <p>当前的认证效果预览使用演示数据，仅用于查看界面和计算流程。</p>
          <Link
            href="/local-preview"
            className="block rounded-xl bg-sky-700 px-4 py-3 text-center font-semibold text-white"
          >
            返回认证效果预览
          </Link>
        </div>
      </SpaceAuthLayout>
    );
  }
  const sso = getSSOConfig();

  return (
    <SpaceAuthLayout
      platformName={config.platformName}
      title={`登录${config.platformName}`}
      description="欢迎回来，继续今天的学习探索。"
      entryLabel="教师 · 学生统一入口"
      announcement={config.platformAnnouncement}
      bottomEntry={
        <>
          <p className={styles.adminEntry}>
            <ShieldCheck aria-hidden="true" size={14} />
            <Link className={styles.adminLink} href="/admin-login">
              管理员入口
            </Link>
          </p>

          <footer className={styles.credits}>
            <p>
              Copyright © {new Date().getFullYear()} 智学课堂. All Rights
              Reserved.
            </p>
            <p>
              南京信息工程大学　<span>计算机学院、软件学院</span>　
              <span>AIS 课题组</span>
            </p>
            <p>
              Designed &amp; Developed by{" "}
              <span>王涛、肖俊熙、谢硕、易康雄、李赞</span>
            </p>
          </footer>
        </>
      }
    >
      <LoginForm
        allowRegistration={
          config.allowSelfRegistration && !config.maintenanceMode
        }
      />
      {sso.ready ? (
        <div className="mt-4 space-y-3">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span className="h-px flex-1 bg-slate-200" />
            <span>或使用校内统一认证</span>
            <span className="h-px flex-1 bg-slate-200" />
          </div>
          <a
            href="/api/auth/sso/login"
            className="flex w-full items-center justify-center rounded-xl border border-sky-200 bg-sky-50/70 px-4 py-2.5 text-sm font-semibold text-sky-800 transition hover:border-sky-300 hover:bg-sky-100/80"
          >
            {sso.label}
          </a>
        </div>
      ) : null}
    </SpaceAuthLayout>
  );
}
