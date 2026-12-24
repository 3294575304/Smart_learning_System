import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { Role } from "@prisma/client";
import { BookOpenCheck, Sparkles } from "lucide-react";

import { TeacherQuestionFileImport } from "@/components/admin/admin-question-file-import";
import { QuestionCreateModeTabs } from "@/components/questions/question-create-mode-tabs";
import { resolveTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import { requirePageRole } from "@/services/auth/page-authorization";
import {
  listQuestionImportCourses,
  listTeacherImportObjectiveCourses,
} from "@/services/question-import/courses";

export default async function TeacherQuestionImportPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const teacher = await requirePageRole(Role.TEACHER);
  const returnOrigin = resolveTeacherReturnOrigin(await searchParams);
  const [courses, objectiveCourses] = await Promise.all([
    listQuestionImportCourses(teacher.id),
    listTeacherImportObjectiveCourses(teacher.id),
  ]);
  return (
    <section className="w-full min-w-0 space-y-5 pb-8">
      <header className="tt-hero-card tt-hero-import p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3.5">
            <span className="tt-hero-icon-import" aria-hidden="true">
              <BookOpenCheck className="size-5" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="tt-h1">多格式文件导入题库</h1>
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                  <Sparkles aria-hidden="true" className="size-3" />
                  自动识别
                </span>
              </div>
              <p className="mt-1.5 max-w-3xl text-sm leading-6 text-slate-600">
                上传已有 Word、PDF、文本或 JSON 题库（单次支持最多 3,000 题，超
                500
                题自动后台分批写入）。系统会拆分题目、识别答案并生成知识点标签，审核确认后按所选分类写入本校共享题库。
              </p>
            </div>
          </div>
          <TeacherBackLink href={returnOrigin?.href ?? "/teacher/questions"}>
            {returnOrigin?.label ?? "返回题库"}
          </TeacherBackLink>
        </div>
      </header>
      <QuestionCreateModeTabs active="import" />
      <TeacherQuestionFileImport
        courses={courses}
        objectiveCourses={objectiveCourses}
      />
    </section>
  );
}
