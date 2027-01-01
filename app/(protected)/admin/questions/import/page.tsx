import { Role } from "@prisma/client";
import { ArrowLeft, FileStack, Sparkles } from "lucide-react";
import Link from "next/link";

import { AdminQuestionFileImport } from "@/components/admin/admin-question-file-import";
import {
  listSuffix,
  type ListSearch,
} from "@/components/admin/list-navigation";
import { requirePageRole } from "@/services/auth/page-authorization";
import { listQuestionImportCourses } from "@/services/question-import/courses";

export default async function AdminQuestionImportPage({
  searchParams,
}: {
  searchParams: Promise<ListSearch>;
}) {
  const admin = await requirePageRole(Role.ADMIN);
  const returnHref = "/admin/questions" + listSuffix(await searchParams);
  const courses = await listQuestionImportCourses(admin.id);
  return (
    <section className="mx-auto max-w-5xl space-y-4 pb-8">
      <header className="relative overflow-hidden rounded-2xl border border-sky-100 bg-gradient-to-br from-white via-sky-50 to-cyan-50 px-5 py-5 shadow-sm sm:px-6 sm:py-6">
        <div className="pointer-events-none absolute -top-20 -right-16 h-56 w-56 rounded-full bg-sky-200/30 blur-3xl" />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="hidden size-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 to-cyan-500 text-white shadow-md shadow-sky-200 sm:flex">
              <FileStack aria-hidden="true" className="size-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold tracking-tight text-slate-950 sm:text-2xl">
                  多格式文件导入题库
                </h1>
                <span className="inline-flex items-center gap-1 rounded-full bg-violet-100 px-2.5 py-1 text-xs font-medium text-violet-700">
                  <Sparkles aria-hidden="true" className="size-3.5" />
                  自动识别
                </span>
              </div>
              <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">
                上传已有 Word、PDF、文本或 JSON
                题库，系统会拆分题目、识别答案并生成知识点标签。所有内容先进入审核预览，确认后写入教师共同维护的共享题库。
              </p>
            </div>
          </div>
          <Link
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-sky-200/80 bg-white/90 px-3 text-xs font-semibold text-slate-700 shadow-xs transition hover:border-sky-300 hover:bg-white hover:text-sky-800"
            href={returnHref}
          >
            <ArrowLeft aria-hidden="true" className="size-3.5" />
            返回共享题库管理
          </Link>
        </div>
      </header>
      <AdminQuestionFileImport courses={courses} returnHref={returnHref} />
    </section>
  );
}
