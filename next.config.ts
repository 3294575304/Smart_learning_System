import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@napi-rs/canvas", "pdfjs-dist", "word-extractor"],
  // 容器化部署需要自包含产物；本地 next start 仍然可用。
  output: "standalone",
  distDir: process.env.NEXT_DIST_DIR?.trim() || ".next",
  // Windows static generation can fail when Next.js starts one worker per CPU.
  experimental: { cpus: 2 },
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
};

export default nextConfig;
