import { ReviewContent } from "@/components/wrong-questions/review-content";
import { StudentBackLink } from "@/components/dashboard/student-back-link";
import { reviewReturnUrl } from "@/services/review/navigation";
import { FavoriteButton } from "@/components/question-favorites/favorite-button";
import { Role } from "@prisma/client";
import Link from "next/link";
import { notFound } from "next/navigation";

import { MasteryToggleButton } from "@/components/wrong-questions/mastery-toggle-button";
import { WrongQuestionPractice } from "@/components/wrong-questions/wrong-question-practice";
import { requirePageRole } from "@/services/auth/page-authorization";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { QUESTION_TYPE_LABELS } from "@/services/questions/constants";
import { getWrongQuestionDetail } from "@/services/wrong-questions/service";

interface Props {
  params: Promise<{ wrongQuestionId: string }>;
  searchParams: Promise<{
    returnTo?: string;
    mode?: string;
    queue?: string;
    run?: string;
    batch?: string;
  }>;
}

function sourceHref(sourceType: string, sourceRecordId: string): string {
  return sourceType === "ASSIGNMENT"
    ? `/student/submissions/${sourceRecordId}/result`
    : `/student/recommendations/${sourceRecordId}`;
}

export default async function StudentWrongQuestionDetailPage({
  params,
  searchParams,
}: Props) {
  const student = await requirePageRole(Role.STUDENT);
  const raw = await searchParams;
  const returnTo = reviewReturnUrl(raw.returnTo, false);
  const retry = raw.mode === "retry";
  const queue =
    typeof raw.queue === "string"
      ? raw.queue
          .split(",")
          .slice(0, 50)
          .filter((id) => /^c[a-z0-9]{8,50}$/i.test(id))
      : [];
  try {
    const detail = await getWrongQuestionDetail(
      student.id,
      (await params).wrongQuestionId,
    );
    return (
      <section className="space-y-6">
        <header>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap gap-2 text-xs">
                <span className="rounded-full bg-sky-100/70 px-2.5 py-1">
                  {QUESTION_TYPE_LABELS[detail.type]}
                </span>
                <span
                  className={
                    detail.isMastered
                      ? "rounded-full bg-emerald-100 px-2.5 py-1 text-emerald-800"
                      : "rounded-full bg-amber-100 px-2.5 py-1 text-amber-800"
                  }
                >
                  {detail.isMastered ? "已掌握" : "未掌握"}
                </span>
              </div>
              <h1 className="mt-3 text-2xl font-semibold break-words">
                {detail.title}
              </h1>
              <p className="text-muted-foreground mt-2 text-sm">
                错误 {detail.wrongCount} 次 · 最近错误于{" "}
                {detail.lastWrongAt.toLocaleString("zh-CN")}
              </p>
            </div>
            <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-2">
              <FavoriteButton
                questionId={detail.questionId}
                source={{ kind: "WRONG_QUESTION", id: detail.id }}
              />
              <MasteryToggleButton
                initialIsMastered={detail.isMastered}
                wrongQuestionId={detail.id}
              />
              <StudentBackLink href={returnTo}>返回错题本</StudentBackLink>
            </div>
          </div>
        </header>

        <article className="space-y-5 rounded-xl border bg-white p-5 sm:p-6">
          <section>
            <h2 className="text-sm font-semibold">题目内容</h2>
            <ReviewContent text={detail.content} />
          </section>
          {detail.options.length > 0 ? (
            <ol className="space-y-2">
              {detail.options.map((option) => (
                <li className="rounded-md border p-3 text-sm" key={option.id}>
                  <strong>{option.label}.</strong> {option.content}
                </li>
              ))}
            </ol>
          ) : null}
          {retry && (
            <WrongQuestionPractice
              key={detail.id}
              question={detail}
              studentId={student.id}
              queue={queue}
              run={
                typeof raw.run === "string" && /^[a-z0-9]{1,16}$/.test(raw.run)
                  ? raw.run
                  : "single"
              }
              batch={raw.batch === "1"}
              returnTo={returnTo}
            />
          )}
          <details open={!retry}>
            <summary className="cursor-pointer py-2 text-sm font-medium text-sky-800">
              {retry ? "查看历史错误记录" : "错误记录与答案解析"}
            </summary>
            <dl className="grid gap-4 md:grid-cols-2">
              <div className="rounded-lg bg-red-50 p-4">
                <dt className="text-sm font-medium text-red-900">
                  最近一次错误答案
                </dt>
                <dd className="mt-2 text-sm whitespace-pre-wrap text-red-950">
                  {detail.recentWrongAnswer}
                </dd>
              </div>
              {!retry && (
                <div className="rounded-lg bg-emerald-50 p-4">
                  <dt className="text-sm font-medium text-emerald-900">
                    正确 / 参考答案
                  </dt>
                  <dd className="mt-2 text-sm whitespace-pre-wrap text-emerald-950">
                    {detail.correctAnswer}
                  </dd>
                </div>
              )}
            </dl>
            {!retry && (
              <section className="rounded-lg border-l-4 border-blue-300 bg-blue-50 p-4">
                <h2 className="text-sm font-semibold">答案解析</h2>
                <p className="mt-2 text-sm leading-6 whitespace-pre-wrap">
                  {detail.explanation}
                </p>
              </section>
            )}
          </details>
          <div className="text-muted-foreground flex flex-wrap gap-x-5 gap-y-2 border-t pt-4 text-sm">
            <span>
              知识点：
              {detail.knowledgePoints.length > 0
                ? detail.knowledgePoints.map((point) => point.name).join("、")
                : "未关联"}
            </span>
            <Link
              className="underline"
              href={sourceHref(detail.sourceType, detail.sourceRecordId)}
            >
              查看来源：{detail.sourceLabel}
            </Link>
          </div>
        </article>
        {!retry && (
          <div className="study-actions">
            <Link
              className="study-btn main"
              href={
                detail.type === "PYTHON_PROGRAMMING"
                  ? sourceHref(detail.sourceType, detail.sourceRecordId)
                  : "/student/wrong-questions/" +
                    detail.id +
                    "?" +
                    new URLSearchParams({ mode: "retry", returnTo })
              }
            >
              {detail.type === "PYTHON_PROGRAMMING" ? "查看原作答" : "重新练习"}
            </Link>
          </div>
        )}
      </section>
    );
  } catch (error: unknown) {
    if (error instanceof ResourceNotFoundError) notFound();
    throw error;
  }
}
