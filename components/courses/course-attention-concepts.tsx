import Link from "next/link";
import { withAnalyticsOrigin } from "@/lib/analytics-origin";
import { CONCLUSIVE_EVIDENCE_COUNT } from "@/services/learner-profiles/constants";
import { TriangleAlert } from "lucide-react";

import type { CourseAttentionConceptSummary } from "@/services/course-analytics/metrics";

type Scope = { courseId: string; section: string };

function generateHref(scope: Scope, concepts: CourseAttentionConceptSummary[]) {
  const params = new URLSearchParams({
    courseId: scope.courseId,
    conceptIds: concepts.map((item) => item.conceptId).join(","),
  });
  return withAnalyticsOrigin("/teacher/questions/ai?" + params, {
    ...scope,
    tab: "task",
  });
}

function profilesHref(scope: Scope) {
  return withAnalyticsOrigin(`/teacher/courses/${scope.courseId}/profiles`, {
    ...scope,
    tab: "task",
  });
}

function consolidationHref(
  scope: Scope,
  concepts: CourseAttentionConceptSummary[],
) {
  const params = new URLSearchParams({
    courseId: scope.courseId,
    source: "analytics",
  });
  if (concepts.length > 0) {
    params.set(
      "conceptIds",
      concepts.map((item) => item.conceptId).join(","),
    );
    params.set(
      "conceptName",
      concepts.length === 1
        ? concepts[0]!.name
        : `${concepts[0]!.name}等 ${concepts.length} 项`,
    );
  }
  return withAnalyticsOrigin(`/teacher/assignments/new?${params.toString()}`, {
    ...scope,
    tab: "task",
  });
}

function ConceptRow({
  concept,
  scope,
}: {
  concept: CourseAttentionConceptSummary;
  scope?: Scope;
}) {
  return (
    <li className="rounded-xl border border-rose-100 bg-rose-50/30 px-3.5 py-3">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 text-sm font-medium text-slate-900">
          {concept.name}
        </p>
        <span className="shrink-0 text-sm font-semibold text-rose-700 tabular-nums">
          {concept.averageMastery}%
        </span>
      </div>
      <p className="mt-1 text-xs leading-5 text-slate-600">
        {concept.code} · {concept.studentCount} 名学生已评估 ·{" "}
        {concept.attentionStudentCount} 名低于 60%
      </p>
      <div
        role="progressbar"
        aria-label={`${concept.name}平均掌握度`}
        aria-valuenow={concept.averageMastery}
        aria-valuemin={0}
        aria-valuemax={100}
        className="mt-2 h-1.5 overflow-hidden rounded-full bg-rose-100"
      >
        <div
          className="h-full rounded-full bg-rose-500"
          style={{ width: `${concept.averageMastery}%` }}
        />
      </div>
      {scope && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs font-semibold">
          <Link
            className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-sky-800 transition hover:border-sky-300 hover:bg-sky-50"
            href={withAnalyticsOrigin(
              "/teacher/questions?" +
                new URLSearchParams({
                  view: "manage",
                  courseConceptId: concept.conceptId,
                }),
              { ...scope, tab: "task" },
            )}
          >
            查看关联题目
          </Link>
          <Link
            className="rounded-md border border-violet-200 bg-white px-2.5 py-1 text-violet-800 transition hover:border-violet-300 hover:bg-violet-50"
            href={generateHref(scope, [concept])}
          >
            针对该点 AI 出题 →
          </Link>
          <Link
            className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-slate-700 transition hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800"
            href={profilesHref(scope)}
          >
            查看薄弱学生
          </Link>
          <Link
            className="rounded-md border border-emerald-200 bg-white px-2.5 py-1 text-emerald-700 transition hover:border-emerald-300 hover:bg-emerald-50"
            href={consolidationHref(scope, [concept])}
          >
            布置巩固作业
          </Link>
        </div>
      )}
    </li>
  );
}

export function CourseAttentionConcepts({
  concepts,
  expanded = false,
  scope,
}: {
  expanded?: boolean;
  scope?: Scope;
  concepts: CourseAttentionConceptSummary[];
}) {
  const lowestConcept = concepts[0];
  const maxWeakStudents = concepts.reduce(
    (max, item) => Math.max(max, item.attentionStudentCount),
    0,
  );
  const maxAssessedStudents = concepts.reduce(
    (max, item) => Math.max(max, item.studentCount),
    0,
  );

  return (
    <section
      aria-labelledby="attention-concepts-heading"
      className="min-w-0 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2
            id="attention-concepts-heading"
            className="text-base font-semibold text-slate-900"
          >
            {expanded ? "薄弱知识点" : "需关注知识点"}
          </h2>
          {concepts.length > 0 ? (
            <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-700 tabular-nums">
              {concepts.length} 项低于 60%
            </span>
          ) : null}
        </div>
        <TriangleAlert
          aria-hidden="true"
          className="size-6 shrink-0 text-rose-500"
        />
      </div>
      <p className="mt-2 text-sm leading-5 text-slate-600">
        按平均掌握度从低到高显示低于 60% 的知识点。每名学生至少有{" "}
        {CONCLUSIVE_EVIDENCE_COUNT}{" "}
        条证据且评估结果稳定，才计入该知识点的平均值。
      </p>
      {concepts.length ? (
        <>
          {scope && lowestConcept ? (
            <div className="mt-3 space-y-3 rounded-xl border border-sky-200/80 bg-sky-50/45 p-4">
              <div>
                <p className="text-xs font-bold text-sky-800">
                  教学干预建议 · 基于稳定作答证据
                </p>
                <p className="mt-1 text-sm leading-6 text-slate-800">
                  当前共有{" "}
                  <strong className="tabular-nums">
                    {concepts.length} 个薄弱知识点
                  </strong>
                  （最低为「{lowestConcept.name}」
                  <strong className="text-rose-700 tabular-nums">
                    {lowestConcept.averageMastery}%
                  </strong>
                  ，最高涉及{" "}
                  <strong className="tabular-nums">{maxWeakStudents} 名</strong>
                  学生低于
                  60%）。建议优先针对薄弱点生成巩固练习，并重点跟进薄弱学生。
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5">
                  统计依据：≥ {CONCLUSIVE_EVIDENCE_COUNT} 条稳定证据
                </span>
                <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5">
                  预警阈值：平均掌握度 &lt; 60%
                </span>
                <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 tabular-nums">
                  覆盖评估：{maxAssessedStudents} 名学生
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <Link
                  className="tt-btn-ai"
                  href={generateHref(scope, concepts.slice(0, 3))}
                >
                  {concepts.length > 1
                    ? `针对掌握度最低的 ${Math.min(3, concepts.length)} 项出题`
                    : "针对该薄弱点 AI 出题"}
                </Link>
                <Link
                  className="inline-flex h-9 items-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition-colors hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700"
                  href={profilesHref(scope)}
                >
                  查看薄弱学生画像
                </Link>
                <Link
                  className="inline-flex h-9 items-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition-colors hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700"
                  href={consolidationHref(scope, concepts.slice(0, 3))}
                >
                  布置巩固作业
                </Link>
                <Link
                  className="inline-flex h-9 items-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition-colors hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700"
                  href={withAnalyticsOrigin(
                    `/teacher/courses/${scope.courseId}/announcements`,
                    { ...scope, tab: "task" },
                  )}
                >
                  发送课程提醒
                </Link>
              </div>
            </div>
          ) : null}
          <ol
            aria-label="需关注知识点，按掌握度从低到高排列"
            className="mt-4 max-h-[28rem] space-y-2 overflow-y-auto pr-1"
          >
            {(expanded ? concepts : concepts.slice(0, 3)).map((concept) => (
              <ConceptRow
                scope={scope}
                key={concept.conceptId}
                concept={concept}
              />
            ))}
          </ol>
        </>
      ) : (
        <div className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-5 text-sm leading-6 text-slate-600">
          暂无可展示的需关注知识点。仅列出达到稳定证据门槛且平均掌握度低于 60%
          的知识点。
        </div>
      )}
    </section>
  );
}
