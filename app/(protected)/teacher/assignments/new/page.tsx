import Link from "next/link";
import { FilePenLine, School } from "lucide-react";
import { getRecentAssignmentDrafts } from "@/services/assignments/creation-context";
import { EmptyState } from "@/components/dashboard/empty-state";
import { PageHeader } from "@/components/dashboard/page-header";
import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { Role } from "@prisma/client";
import { notFound } from "next/navigation";

import { AssignmentForm } from "@/components/assignments/assignment-form";
import { withClassroomQuery } from "@/lib/course-classroom";
import { resolveTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import { requirePageRole } from "@/services/auth/page-authorization";
import { getTeacherAssignmentEditorOptions } from "@/services/assignments/service";
import { getTeacherTeachingPreferences } from "@/services/dashboard/teacher-settings";
import { getSystemConfigValue } from "@/services/system-config/service";

export default async function NewAssignmentPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const teacher = await requirePageRole(Role.TEACHER);
  const rawQuery = await searchParams;
  const returnOrigin = resolveTeacherReturnOrigin(rawQuery);
  const classroomId = rawQuery.classroomId;
  if (classroomId !== undefined && typeof classroomId !== "string") notFound();
  const requestedCourseId =
    typeof rawQuery.courseId === "string" && rawQuery.courseId.trim()
      ? rawQuery.courseId.trim()
      : undefined;
  const requestedConceptIds =
    typeof rawQuery.conceptIds === "string" && rawQuery.conceptIds.trim()
      ? rawQuery.conceptIds
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean)
      : [];
  const requestedConceptName =
    typeof rawQuery.conceptName === "string" && rawQuery.conceptName.trim()
      ? rawQuery.conceptName.trim().slice(0, 60)
      : undefined;
  const fromAnalytics =
    rawQuery.source === "analytics" || requestedConceptIds.length > 0;
  const [options, platformDueDays, preferences, recentDrafts] =
    await Promise.all([
      getTeacherAssignmentEditorOptions(teacher.id),
      getSystemConfigValue("assignmentDefaultDueDays"),
      getTeacherTeachingPreferences(teacher.id),
      getRecentAssignmentDrafts(teacher.id, classroomId),
    ]);
  const selectedClassroom = classroomId
    ? options.classrooms.find((item) => item.id === classroomId)
    : requestedCourseId
      ? (options.classrooms.find(
          (item) => item.courseId === requestedCourseId,
        ) ?? null)
      : null;
  if (classroomId && !selectedClassroom) notFound();
  const resolvedCourseId =
    selectedClassroom?.courseId ?? requestedCourseId ?? undefined;
  const matchedConceptQuestionIds =
    requestedConceptIds.length > 0 && resolvedCourseId
      ? options.questions
          .filter((question) =>
            question.graphBindings?.some(
              (binding) =>
                binding.courseId === resolvedCourseId &&
                requestedConceptIds.includes(binding.conceptId),
            ),
          )
          .slice(0, 5)
          .map((question) => question.id)
      : [];
  const consolidationTitle = fromAnalytics
    ? requestedConceptName
      ? `巩固练习 · ${requestedConceptName}`
      : "薄弱知识点巩固练习"
    : undefined;
  const consolidationDescription = fromAnalytics
    ? requestedConceptName
      ? `来自学情分析定向巩固：重点强化「${requestedConceptName}」的掌握度与边界应用。`
      : "来自学情分析定向巩固：针对班级掌握度偏低的知识点进行专项练习。"
    : undefined;
  const backHref =
    returnOrigin?.href ??
    (selectedClassroom?.courseId
      ? withClassroomQuery(
          `/teacher/courses/${selectedClassroom.courseId}`,
          selectedClassroom.id,
        )
      : "/teacher/assignments");
  const backLabel =
    returnOrigin?.label ??
    (selectedClassroom?.courseId ? "返回课程" : "返回作业管理");
  return (
    <section className="w-full min-w-0 space-y-5">
      <PageHeader
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              className="tt-btn-line"
              href={`/teacher/assignments?status=DRAFT${selectedClassroom ? `&classroomId=${selectedClassroom.id}` : ""}`}
            >
              草稿管理
            </Link>
            <TeacherBackLink href={backHref}>{backLabel}</TeacherBackLink>
          </div>
        }
        description="按「基本信息 → 作业选题 → 核对并发布」三步完成作业创建与发布。"
        title="创建作业"
      />
      {options.classrooms.length === 0 ? (
        <EmptyState
          action={
            <Link className="tt-btn" href="/teacher/classrooms">
              前往班级管理
            </Link>
          }
          description="请先创建一个有效教学班，再为班级创建并发布作业。"
          icon={School}
          title="暂无可用班级"
        />
      ) : (
        <>
          {recentDrafts.length > 0 && (
            <section
              aria-labelledby="recent-drafts"
              className="workspace-panel space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2
                  id="recent-drafts"
                  className="flex items-center gap-2 font-semibold"
                >
                  <FilePenLine
                    aria-hidden="true"
                    className="size-4 text-sky-700"
                  />
                  最近草稿
                </h2>
              </div>
              <ul className="divide-border divide-y">
                {recentDrafts.map((draft) => (
                  <li
                    key={draft.id}
                    className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 py-2.5 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0 text-sm">
                      <p className="font-medium [overflow-wrap:anywhere]">
                        {draft.title}
                      </p>
                      <p className="text-muted-foreground mt-0.5 text-xs [overflow-wrap:anywhere]">
                        {draft.classroom.name} · 更新于{" "}
                        <time dateTime={draft.updatedAt.toISOString()}>
                          {draft.updatedAt.toLocaleString("zh-CN", {
                            timeZone: "Asia/Shanghai",
                            hour12: false,
                          })}
                        </time>
                      </p>
                    </div>
                    <Link
                      href={`/teacher/assignments/${draft.id}/edit`}
                      aria-label={`继续编辑：${draft.title} · ${draft.classroom.name}`}
                      className="border-border bg-card text-brand-strong hover:bg-muted inline-flex min-h-8 shrink-0 items-center rounded-md border px-3 text-xs font-medium"
                    >
                      继续编辑
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {fromAnalytics ? (
            <section
              aria-label="来自学情分析的定向巩固配置"
              className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-950"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-emerald-900">
                  已从「学情分析」自动带入定向巩固配置
                  {requestedConceptName ? ` · ${requestedConceptName}` : ""}
                </p>
                {matchedConceptQuestionIds.length > 0 ? (
                  <span className="rounded-full bg-white px-2.5 py-0.5 font-semibold text-emerald-800 ring-1 ring-emerald-200">
                    已自动预选 {matchedConceptQuestionIds.length} 道关联题
                  </span>
                ) : resolvedCourseId && requestedConceptIds.length > 0 ? (
                  <Link
                    href={`/teacher/questions/ai?${new URLSearchParams({
                      courseId: resolvedCourseId,
                      conceptIds: requestedConceptIds.join(","),
                    }).toString()}`}
                    className="rounded-lg bg-white px-2.5 py-1 font-semibold text-violet-700 ring-1 ring-violet-200 transition hover:bg-violet-50"
                  >
                    暂无已绑题目 · 去 AI 出题 →
                  </Link>
                ) : null}
              </div>
              <p className="mt-1 text-emerald-800">
                已默认预选当前课程授课班级与巩固标题；您可以在下方自由增删题目或修改截止时间后发布。
              </p>
            </section>
          ) : null}
          <div id="assignment-editor" className="scroll-mt-24">
            <AssignmentForm
              memoryKey={`assignment:create:v1:${JSON.stringify([teacher.id, classroomId ?? null, requestedCourseId ?? null, fromAnalytics, [...requestedConceptIds].sort(), requestedConceptName ?? null])}`}
              defaultDueDays={preferences.assignmentDueDays ?? platformDueDays}
              defaultAllowResubmission={preferences.allowAssignmentResubmission}
              initialClassroomId={selectedClassroom?.id}
              initialTitle={consolidationTitle}
              initialDescription={consolidationDescription}
              initialQuestionIds={matchedConceptQuestionIds}
              mode="create"
              returnHref={backHref}
              returnLabel={backLabel}
              {...options}
            />
          </div>
        </>
      )}
    </section>
  );
}
