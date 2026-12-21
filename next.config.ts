import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@napi-rs/canvas", "pdfjs-dist", "word-extractor"],
  // 容器化部署需要自包含产物。本地 run-next.ps1 用 `next start` 启动：
  // Next 15.5 会对此打一条 "does not work with output: standalone" 警告，
  // 但仍会正常提供服务（已实测 /login 返回 200），属预期噪声，非启动失败。
  output: "standalone",
  distDir: process.env.NEXT_DIST_DIR?.trim() || ".next",
  // Windows static generation can fail when Next.js starts one worker per CPU.
  experimental: { cpus: 2 },
  // Runtime uploads, backups and temporary reports are private and never part of a build.
  outputFileTracingExcludes: {
    "*": ["**/.data/**"],
  },
  outputFileTracingIncludes: {
    "/super-admin/development-logs": ["./CHANGELOG.md"],
    "/api/teacher/courses/*/syllabus/system-template": [
      "./assets/syllabus-templates/python-programming-2024.pdf",
    ],
    "/api/teacher/quality-reports/standalone/syllabus-template": [
      "./assets/syllabus-templates/python-programming-2024.pdf",
    ],
    "/api/teacher/gradebooks/system-template": [
      "./assets/gradebook-templates/成绩导入系统通用模板.xlsx",
    ],
    "/api/teacher/gradebooks/*/import-template": [
      "./assets/gradebook-templates/成绩导入系统通用模板.xlsx",
    ],
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "p1.itc.cn",
        pathname: "/q_70/images03/**",
      },
    ],
  },
  reactStrictMode: true,
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
