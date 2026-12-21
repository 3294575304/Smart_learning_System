import { StudentPageLink } from "./student-page-link";
import React, { type ReactNode } from "react";
import { AnimatedNumber } from "@/components/ui/animated-number";
import type { HomeKnowledgeChapter } from "./home-knowledge-matrix";

function averageScore(concepts: Array<{ masteryScore: number | null }>) {
  const scores = concepts
    .map((item) => item.masteryScore)
    .filter((score): score is number => score !== null);
  return scores.length
    ? Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length)
    : null;
}

function weakestConceptId(chapter: HomeKnowledgeChapter): string | null {
  const candidates = chapter.concepts
    .filter((item): item is typeof item & { conceptId: string } =>
      Boolean(item.conceptId),
    )
    .sort(
      (left, right) =>
        (left.masteryScore ?? Infinity) - (right.masteryScore ?? Infinity),
    );
  return candidates[0]?.conceptId ?? null;
}

function practiceHref(
  practiceContext: { courseId: string; classroomId: string },
  conceptId?: string | null,
) {
  const params = new URLSearchParams({
    view: "generate",
    mode: "PRACTICE",
    courseId: practiceContext.courseId,
    classroomId: practiceContext.classroomId,
  });
  if (conceptId) params.set("conceptId", conceptId);
  return `/student/recommendations?${params}`;
}

export function StudentKnowledgeSummary({
  chapters,
  courseName,
  courseSelector,
  practiceContext,
  footerLeft,
}: {
  chapters: HomeKnowledgeChapter[];
  courseName?: string | null;
  courseSelector?: ReactNode;
  practiceContext?: { courseId: string; classroomId: string };
  footerLeft?: ReactNode;
}) {
  const ranked = chapters
    .map((chapter) => ({ ...chapter, score: averageScore(chapter.concepts) }))
    .sort((a, b) => (a.score ?? Infinity) - (b.score ?? Infinity));
  const evaluated = ranked.filter((chapter) => chapter.score !== null).length;
  const weakestChapter = ranked.find(
    (chapter) => chapter.score !== null && chapter.score < 75,
  );

  // Deduplicate concepts for the compact donut overview
  const uniqueConcepts = [
    ...new Map(
      chapters.flatMap((c) => c.concepts).map((c) => [c.key, c]),
    ).values(),
  ];
  const totalConcepts = uniqueConcepts.length;
  const needsSupport = uniqueConcepts.filter(
    (c) => c.status === "NEEDS_SUPPORT",
  ).length;
  const developing = uniqueConcepts.filter(
    (c) => c.status === "INSUFFICIENT",
  ).length;
  const mastered = uniqueConcepts.filter((c) => c.status === "MASTERED").length;
  const noEvidence = Math.max(
    0,
    totalConcepts - needsSupport - developing - mastered,
  );

  const circumference = 2 * Math.PI * 28;
  const segLen = (count: number) =>
    totalConcepts > 0 ? (count / totalConcepts) * circumference : 0;
  const weakLen = segLen(needsSupport);
  const devLen = segLen(developing);
  const mastLen = segLen(mastered);

  return (
    <>
      <header className="st-panel-header flex flex-wrap items-center justify-between gap-2">
        <h2>课程知识掌握</h2>
        {courseSelector ? (
          <div className="st-course-select">{courseSelector}</div>
        ) : null}
      </header>
      {courseName && !courseSelector ? (
        <p className="st-knowledge-course">{courseName}</p>
      ) : null}

      {ranked.length ? (
        <>
          {totalConcepts > 0 ? (
            <div
              className="mt-3 flex items-center gap-3.5 rounded-xl border border-slate-200/80 bg-slate-50/80 px-3.5 py-2.5"
              data-chart-motion="true"
              style={{
                animation:
                  "slFadeSlide 340ms cubic-bezier(0.22, 1, 0.36, 1) both",
              }}
            >
              <svg
                aria-hidden="true"
                className="size-14 shrink-0"
                viewBox="0 0 72 72"
              >
                <circle
                  cx="36"
                  cy="36"
                  fill="none"
                  r="28"
                  stroke="#e2e8f0"
                  strokeWidth="8"
                />
                {mastLen > 0 ? (
                  <circle
                    cx="36"
                    cy="36"
                    fill="none"
                    r="28"
                    stroke="#0d9488"
                    strokeDasharray={`${mastLen} ${circumference}`}
                    strokeDashoffset={0}
                    strokeWidth="8"
                    transform="rotate(-90 36 36)"
                  />
                ) : null}
                {weakLen > 0 ? (
                  <circle
                    cx="36"
                    cy="36"
                    fill="none"
                    r="28"
                    stroke="#e11d48"
                    strokeDasharray={`${weakLen} ${circumference}`}
                    strokeDashoffset={-mastLen}
                    strokeWidth="8"
                    transform="rotate(-90 36 36)"
                  />
                ) : null}
                {devLen > 0 ? (
                  <circle
                    cx="36"
                    cy="36"
                    fill="none"
                    r="28"
                    stroke="#f59e0b"
                    strokeDasharray={`${devLen} ${circumference}`}
                    strokeDashoffset={-(mastLen + weakLen)}
                    strokeWidth="8"
                    transform="rotate(-90 36 36)"
                  />
                ) : null}
                <text
                  fill="#0f172a"
                  fontSize="14"
                  fontWeight="800"
                  textAnchor="middle"
                  x="36"
                  y="41"
                >
                  {totalConcepts}
                </text>
              </svg>
              <div className="min-w-0 flex-1 text-xs text-slate-600">
                <p className="font-bold text-slate-900">
                  <AnimatedNumber value={totalConcepts} /> 个知识点概览
                  <span className="ml-2 font-medium text-slate-400">
                    已评估 {evaluated} / {ranked.length} 章
                  </span>
                </p>
                <p className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11.5px] tabular-nums">
                  {mastered > 0 ? (
                    <span className="font-semibold text-teal-700">
                      已掌握 {mastered}
                    </span>
                  ) : null}
                  {needsSupport > 0 ? (
                    <span className="font-semibold text-rose-600">
                      需加强 {needsSupport}
                    </span>
                  ) : null}
                  {developing > 0 ? (
                    <span className="font-medium text-amber-700">
                      待评估 {developing}
                    </span>
                  ) : null}
                  <span className="text-slate-400">未评估 {noEvidence}</span>
                </p>
              </div>
            </div>
          ) : null}

          <ul className="st-chapter-progress">
            {ranked.slice(0, 4).map((chapter, idx) => {
              const isWeak = chapter.score !== null && chapter.score < 75;
              const targetConceptId = isWeak ? weakestConceptId(chapter) : null;
              return (
                <li key={chapter.key}>
                  <div className="st-chapter-label">
                    <span className="min-w-0 truncate">{chapter.name}</span>
                    <span className="flex shrink-0 items-center gap-2">
                      {isWeak && practiceContext ? (
                        <StudentPageLink
                          className="rounded-md bg-sky-50 px-1.5 py-0.5 text-[11px] font-medium text-sky-700 transition hover:bg-sky-100 hover:text-sky-800"
                          href={practiceHref(practiceContext, targetConceptId)}
                        >
                          去巩固 →
                        </StudentPageLink>
                      ) : null}
                      <span
                        className={
                          chapter.score !== null && chapter.score < 60
                            ? "st-danger-text"
                            : "text-muted-foreground"
                        }
                      >
                        {chapter.score === null ? (
                          "未评估"
                        ) : (
                          <AnimatedNumber suffix="%" value={chapter.score} />
                        )}
                      </span>
                    </span>
                  </div>
                  <div
                    className="st-chapter-track"
                    role="img"
                    aria-label={`${chapter.name}：${chapter.score === null ? "证据不足，未评估" : `掌握度 ${chapter.score}%`}`}
                  >
                    {chapter.score !== null ? (
                      <span
                        data-chart-motion="true"
                        className={chapter.score < 60 ? "is-weak" : ""}
                        style={{
                          width: `${chapter.score}%`,
                          transformOrigin: "left",
                          animation: `chartGrowX 650ms cubic-bezier(0.22, 1, 0.36, 1) ${idx * 65}ms both`,
                        }}
                      />
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>

          <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
            <div className="min-w-0">
              {footerLeft ? (
                footerLeft
              ) : (
                <p className="st-knowledge-note !mt-0">
                  已评估 {evaluated} / {ranked.length}{" "}
                  章，未评估表示证据不足，不代表零分。
                </p>
              )}
            </div>
            {weakestChapter && practiceContext ? (
              <StudentPageLink
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-sky-200 bg-sky-50/80 px-2.5 py-1 text-xs font-semibold text-sky-700 transition hover:border-sky-300 hover:bg-sky-100"
                href={practiceHref(
                  practiceContext,
                  weakestConceptId(weakestChapter),
                )}
              >
                一键巩固薄弱点 →
              </StudentPageLink>
            ) : null}
          </div>
        </>
      ) : (
        <p className="st-panel-empty">
          还没有可用的章节记录。完成作业或练习后，这里会显示知识掌握情况。
        </p>
      )}
    </>
  );
}
