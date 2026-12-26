import type { Metadata } from "next";
import { Inter, Noto_Sans_SC } from "next/font/google";
import localFont from "next/font/local";
import { Suspense, type ReactNode } from "react";
import { CRYPTO_UUID_INIT } from "@/lib/crypto-uuid";
import { TEACHER_THEME_INIT } from "@/lib/teacher-route-theme";
import { TeacherRouteTheme } from "@/components/dashboard/teacher-route-theme";
import { FormValidationFeedback } from "@/components/ui/form-validation-feedback";

import "./globals.css";
// 共用尺寸与控件先加载，学生配色最后覆盖，所有规则仍限定在学生角色。
import "./teacher-theme.css";
import "./workspace-controls.css";
import "./workspace-design.css";
import "./student-theme.css";
import "./student-study.css";
import "./student-inputs.css";
import "./teacher-appearance.css";
import "./teacher-courses.css";
import "./workspace-select-menu.css";
import "./question-cards.css";
import "./card-radius.css";
import "./student-dialogs.css";

const teacherInter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-teacher-inter",
  display: "swap",
});

const teacherNotoSansSc = Noto_Sans_SC({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-teacher-noto-sc",
  display: "swap",
});

const teacherJetBrainsMono = localFont({
  src: "./fonts/jetbrains-mono-latin-wght-normal.woff2",
  weight: "100 800",
  variable: "--font-teacher-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "智学课堂",
  description: "面向管理员、教师和学生的 AI 智能教学平台",
};

interface RootLayoutProps {
  children: ReactNode;
}

export default function RootLayout({ children }: RootLayoutProps) {
  return (
    <html
      lang="zh-CN"
      suppressHydrationWarning
      className={`${teacherInter.variable} ${teacherNotoSansSc.variable} ${teacherJetBrainsMono.variable}`}
    >
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: CRYPTO_UUID_INIT,
          }}
        />
        <script
          dangerouslySetInnerHTML={{
            __html: TEACHER_THEME_INIT,
          }}
        />
      </head>
      <body>
        <FormValidationFeedback />
        <Suspense fallback={null}>
          <TeacherRouteTheme />
        </Suspense>
        {children}
      </body>
    </html>
  );
}
