import { Role } from "@prisma/client";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  listSuffix,
  type ListSearch,
} from "@/components/admin/list-navigation";

import { QuestionGovernanceAction } from "@/components/admin/question-governance-action";
import { adminQuestionIdSchema } from "@/services/admin/questions/schemas";
import { getAdminQuestion } from "@/services/admin/questions/service";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { requirePageRole } from "@/services/auth/page-authorization";
import {
  formatDefaultObjectiveKind,
  QUESTION_TYPE_LABELS,
} from "@/services/questions/constants";

interface PageProps {
  params: Promise<{ questionId: string }>;
  searchParams: Promise<ListSearch>;
}

export default async function AdminQuestionDetailPage({
  params,
  searchParams,
}: PageProps) {
  const admin = await requirePageRole(Role.ADMIN);
  const id = adminQuestionIdSchema.safeParse((await params).questionId);
  if (!id.success) notFound();
  let question;
  try {
    question = await getAdminQuestion(admin.id, id.data);
  } catch (error: unknown) {
    if (error instanceof ResourceNotFoundError) notFound();
    throw error;
  }
  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">{question.title}</h1>
          <p className="mt-2 text-sm text-gray-500">
            {QUESTION_TYPE_LABELS[question.type]} · 课程目标{" "}
            {formatDefaultObjectiveKind(question.defaultObjectiveKind)} ·{" "}
            {question.questionCategoryName ?? "待补课程分类"} ·{" "}
            {question.status === "ACTIVE"
              ? "正常"
              : question.status === "ARCHIVED"
                ? "已归档"
                : question.status === "DRAFT"
                  ? "草稿"
                  : "已停用"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <QuestionGovernanceAction question={question} />
          <Link
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800"
            href={"/admin/questions" + listSuffix(await searchParams)}
          >
            <ArrowLeft aria-hidden="true" className="size-3.5" />
            返回共享题库管理
          </Link>
        </div>
      </div>
      <div className="rounded-xl border bg-white p-6">
        <dl className="grid gap-4 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-gray-500">创建者</dt>
            <dd className="font-medium">{question.creator.displayName}</dd>
            <dd className="text-gray-500">{question.creator.email}</dd>
          </div>
          <div>
            <dt className="text-gray-500">来源</dt>
            <dd className="font-medium">
              {question.source === "ADMIN" ? "管理员来源" : "教师历史来源"}
            </dd>
          </div>
          <div>
            <dt className="text-gray-500">历史作业引用</dt>
            <dd className="font-medium">
              {question.assignmentReferenceCount} 份
            </dd>
          </div>
        </dl>
      </div>
      <div className="space-y-6 rounded-xl border bg-white p-6">
        <div>
          <h2 className="font-semibold">题干</h2>
          <p className="mt-2 whitespace-pre-wrap">{question.content}</p>
        </div>
        {question.options.length > 0 ? (
          <div>
            <h2 className="font-semibold">选项与答案</h2>
            <div className="mt-2 space-y-2">
              {question.options.map((option) => (
                <p
                  className={
                    option.isCorrect
                      ? "rounded-md border border-green-400 bg-green-50 p-3"
                      : "rounded-md border p-3"
                  }
                  key={option.id}
                >
                  {option.label}. {option.content}
                </p>
              ))}
            </div>
          </div>
        ) : question.correctBoolean !== null ? (
          <p>标准答案：{question.correctBoolean ? "正确" : "错误"}</p>
        ) : question.acceptableAnswers.length > 0 ? (
          <p>可接受答案：{question.acceptableAnswers.join("；")}</p>
        ) : question.referenceAnswer ? (
          <p className="whitespace-pre-wrap">
            参考答案：{question.referenceAnswer}
          </p>
        ) : null}
        <div>
          <h2 className="font-semibold">答案解析</h2>
          <p className="mt-2 whitespace-pre-wrap">{question.explanation}</p>
        </div>
        <div>
          <h2 className="font-semibold">知识点</h2>
          <p className="mt-2">
            {question.knowledgePoints.map((point) => point.name).join("、")}
          </p>
        </div>
      </div>
    </section>
  );
}
