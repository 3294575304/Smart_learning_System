"use client";

import { ChevronDown, Target } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useCourseHref } from "@/components/dashboard/student-page-link";

import {
  knowledgeStateColor,
  knowledgeStateDot,
} from "@/components/ui/knowledge-state";
import { type KnowledgeStatus } from "@/services/learner-profiles/knowledge-status";

export type ChapterPanelChapter = {
  key: string;
  name: string;
  concepts: Array<{
    key: string;
    conceptId?: string | null;
    name: string;
    status: KnowledgeStatus;
    evidenceCount: number;
    masteryScore: number | null;
  }>;
};

type FilterId = "all" | "needs" | "developing" | "pending";
type SortId = "order" | "weak";

const FILTERS: Array<{ id: FilterId; label: string }> = [
  { id: "all", label: "全部章节" },
  { id: "needs", label: "含需加强" },
  { id: "developing", label: "含巩固中" },
  { id: "pending", label: "含未完成" },
];

const STUDENT_STATUS_LABEL: Record<KnowledgeStatus, string> = {
  MASTERED: "已掌握",
  DEVELOPING: "巩固中",
  NEEDS_SUPPORT: "需加强",
  INSUFFICIENT: "做题较少（不满 3 题暂不评级）",
  NO_EVIDENCE: "还没做过题",
};

/** 「练本章」的落点：本章最该练的那个知识点。 */
const STATUS_PRIORITY: Record<KnowledgeStatus, number> = {
  NEEDS_SUPPORT: 0,
  DEVELOPING: 1,
  INSUFFICIENT: 2,
  NO_EVIDENCE: 3,
  MASTERED: 4,
};

function chapterStats(chapter: ChapterPanelChapter) {
  const counts: Record<KnowledgeStatus, number> = {
    MASTERED: 0,
    DEVELOPING: 0,
    NEEDS_SUPPORT: 0,
    INSUFFICIENT: 0,
    NO_EVIDENCE: 0,
  };
  for (const concept of chapter.concepts) counts[concept.status] += 1;
  const total = chapter.concepts.length;
  const assessed = counts.MASTERED + counts.DEVELOPING + counts.NEEDS_SUPPORT;
  const pending = counts.INSUFFICIENT + counts.NO_EVIDENCE;
  /** 薄弱度：需加强权重最高，其次巩固中，待评估只作提示。 */
  const weight =
    counts.NEEDS_SUPPORT * 3 + counts.DEVELOPING * 2 + counts.INSUFFICIENT;
  return { counts, total, assessed, pending, weight };
}

function weakestConcept(chapter: ChapterPanelChapter) {
  const candidates = chapter.concepts.filter((concept) => concept.conceptId);
  if (!candidates.length) return null;
  return [...candidates].sort((a, b) => {
    const byStatus = STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status];
    if (byStatus !== 0) return byStatus;
    return (a.masteryScore ?? 101) - (b.masteryScore ?? 101);
  })[0];
}

export function ChapterMasteryPanel({
  chapters,
  practiceBase,
  graphBase,
  readOnly = false,
}: {
  chapters: ChapterPanelChapter[];
  /** 练习入口前缀；为空表示不提供「练本章」（结课/只读班级）。 */
  practiceBase?: string | null;
  /** 同页知识图谱 Tab 前缀；传入后支持一键在图谱中定位当前知识点。 */
  graphBase?: string | null;
  profileHref?: string;
  generatedAt?: string | null;
  profileRevision?: number | null;
  readOnly?: boolean;
}) {
  const [open, setOpen] = useState<string[]>([]);
  const [filter, setFilter] = useState<FilterId>("all");
  const [sort, setSort] = useState<SortId>("order");
  const resolvedGraphBase = useCourseHref(graphBase ?? "");

  useEffect(() => {
    const raw = new URLSearchParams(window.location.search).get("open");
    if (raw) setOpen(raw.split(",").filter(Boolean));
  }, []);

  function toggle(key: string) {
    const next = open.includes(key)
      ? open.filter((item) => item !== key)
      : [...open, key];
    setOpen(next);
    const params = new URLSearchParams(window.location.search);
    if (next.length) params.set("open", next.join(","));
    else params.delete("open");
    const query = params.toString();
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${query ? `?${query}` : ""}`,
    );
  }

  const decorated = useMemo(
    () =>
      chapters.map((chapter, index) => ({
        chapter,
        index,
        ...chapterStats(chapter),
      })),
    [chapters],
  );

  const filterCounts: Record<FilterId, number> = {
    all: decorated.length,
    needs: decorated.filter((item) => item.counts.NEEDS_SUPPORT > 0).length,
    developing: decorated.filter((item) => item.counts.DEVELOPING > 0).length,
    pending: decorated.filter((item) => item.pending > 0).length,
  };

  const visible = decorated
    .filter((item) =>
      filter === "needs"
        ? item.counts.NEEDS_SUPPORT > 0
        : filter === "developing"
          ? item.counts.DEVELOPING > 0
          : filter === "pending"
            ? item.pending > 0
            : true,
    )
    .sort((a, b) =>
      sort === "order"
        ? a.index - b.index
        : b.weight - a.weight ||
          b.counts.NEEDS_SUPPORT - a.counts.NEEDS_SUPPORT,
    );

  const conceptTotal = chapters.reduce(
    (sum, chapter) => sum + chapter.concepts.length,
    0,
  );

  return (
    <div>
      {/* 筛选与排序：默认按课本章节顺序展示，可一键切换薄弱优先 */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div
          aria-label="章节筛选"
          className="border-line flex w-fit max-w-full flex-wrap gap-1 rounded-lg border p-0.5"
          role="group"
        >
          {FILTERS.map((option) => {
            const active = filter === option.id;
            return (
              <button
                aria-pressed={active}
                className={`min-h-9 rounded-md px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 ${
                  active
                    ? "bg-brand-soft text-brand-strong"
                    : "text-ink-soft hover:bg-muted hover:text-ink-body"
                }`}
                key={option.id}
                onClick={() => setFilter(option.id)}
                type="button"
              >
                {option.label}
                <span className="ml-1 tabular-nums opacity-70">
                  {filterCounts[option.id]}
                </span>
              </button>
            );
          })}
        </div>
        <button
          aria-label={`排序：${sort === "order" ? "章节顺序" : "薄弱优先"}，点击切换`}
          className="text-ink-soft hover:bg-muted hover:text-ink-body border-line inline-flex min-h-9 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700"
          onClick={() => setSort(sort === "order" ? "weak" : "order")}
          type="button"
        >
          <Target aria-hidden="true" className="size-3.5" />
          {sort === "order" ? "按章节顺序" : "薄弱优先"}
        </button>
      </div>

      <p className="text-ink-soft mt-3 text-xs">
        共 {chapters.length} 章 · {conceptTotal} 个知识点
        {filter !== "all" ? `，当前筛选显示 ${visible.length} 章` : ""}
      </p>

      {visible.length ? (
        <div className="border-border mt-2 rounded-xl border px-2">
          {visible.map(({ chapter, index, counts, assessed, total }) => {
            const isOpen = open.includes(chapter.key);
            const chapterNum = index + 1;
            const pendingLabel =
              counts.INSUFFICIENT > 0 ? "做题较少" : "尚未开始";
            const label =
              assessed === 0
                ? pendingLabel
                : `已掌握 ${counts.MASTERED}/${assessed}`;
            const target = readOnly ? null : weakestConcept(chapter);
            const practiceHref =
              practiceBase && target?.conceptId
                ? `${practiceBase}&conceptId=${encodeURIComponent(target.conceptId)}`
                : null;
            return (
              <div
                className="border-border border-b last:border-0"
                key={chapter.key}
              >
                <div className="flex min-h-11 items-center gap-2">
                  <button
                    aria-expanded={isOpen}
                    className="hover:bg-muted flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700"
                    onClick={() => toggle(chapter.key)}
                    type="button"
                  >
                    <span className="shrink-0 rounded-md bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-700 tabular-nums">
                      第 {chapterNum} 章
                    </span>
                    <span className="text-ink min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">
                      {chapter.name}
                    </span>
                    <span
                      aria-hidden="true"
                      className="bg-muted hidden h-1.5 w-16 shrink-0 overflow-hidden rounded-full sm:flex"
                    >
                      {(
                        [
                          "MASTERED",
                          "DEVELOPING",
                          "NEEDS_SUPPORT",
                          "INSUFFICIENT",
                          "NO_EVIDENCE",
                        ] as KnowledgeStatus[]
                      ).map((status) =>
                        counts[status] ? (
                          <span
                            className={knowledgeStateColor[status]}
                            key={status}
                            style={{ flexGrow: counts[status], flexBasis: 0 }}
                          />
                        ) : null,
                      )}
                    </span>
                    <ChevronDown
                      aria-hidden="true"
                      className={`text-ink-soft size-4 shrink-0 transition-transform ${
                        isOpen ? "rotate-180" : ""
                      }`}
                    />
                  </button>
                  <span
                    aria-label={
                      assessed === 0
                        ? `第 ${chapterNum} 章共 ${total} 个知识点，${pendingLabel}`
                        : `第 ${chapterNum} 章已掌握 ${counts.MASTERED} 个，已测出 ${assessed} 个，共 ${total} 个知识点`
                    }
                    className={`shrink-0 rounded-full px-2 py-0.5 text-xs whitespace-nowrap tabular-nums ${
                      assessed === 0
                        ? "bg-muted text-ink-soft"
                        : "bg-muted text-ink-body"
                    }`}
                  >
                    {label}
                  </span>
                  {practiceHref ? (
                    <Link
                      aria-label={`练习第 ${chapterNum} 章 ${chapter.name} 最薄弱的知识点`}
                      className="text-brand-strong border-line hover:bg-muted inline-flex min-h-9 shrink-0 items-center rounded-md border px-2 text-xs font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700"
                      href={practiceHref}
                    >
                      练本章
                    </Link>
                  ) : null}
                </div>
                {isOpen ? (
                  <ul className="space-y-2 px-2 pt-1 pb-3">
                    {chapter.concepts.length ? (
                      chapter.concepts.map((concept, conceptIdx) => (
                        <li
                          className="bg-muted/65 flex flex-wrap items-center justify-between gap-3 rounded-lg p-3 text-xs leading-5"
                          key={concept.key}
                        >
                          <div className="min-w-0 space-y-1">
                            <p className="text-ink flex flex-wrap items-center gap-1.5 font-medium [overflow-wrap:anywhere]">
                              <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[11px] font-semibold text-sky-700 tabular-nums">
                                {chapterNum}.{conceptIdx + 1}
                              </span>
                              <span>{concept.name}</span>
                              <span className="text-ink-soft font-normal">
                                · 第 {chapterNum} 章
                              </span>
                            </p>
                            <p className="text-ink-soft flex flex-wrap items-center gap-1.5">
                              <span
                                aria-hidden="true"
                                className={`size-2.5 shrink-0 ${knowledgeStateDot[concept.status]}`}
                              />
                              <span>
                                {STUDENT_STATUS_LABEL[concept.status]}
                              </span>
                              {concept.masteryScore !== null &&
                              concept.status !== "INSUFFICIENT" &&
                              concept.status !== "NO_EVIDENCE" ? (
                                <strong className="text-slate-900 tabular-nums">
                                  · {concept.masteryScore.toFixed(1)}%
                                </strong>
                              ) : null}
                            </p>
                          </div>
                          <div className="flex shrink-0 flex-wrap items-center gap-2">
                            {graphBase ? (
                              <button
                                type="button"
                                onClick={() => {
                                  const sep = resolvedGraphBase.includes("?")
                                    ? "&"
                                    : "?";
                                  window.history.pushState(
                                    null,
                                    "",
                                    `${resolvedGraphBase}${sep}node=${encodeURIComponent(concept.key)}`,
                                  );
                                }}
                                className="inline-flex min-h-8 shrink-0 items-center rounded-md border border-emerald-200 bg-emerald-50/70 px-2.5 text-xs font-medium text-emerald-700 transition hover:bg-emerald-100/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
                              >
                                图谱定位
                              </button>
                            ) : null}
                            {practiceBase &&
                            concept.conceptId &&
                            concept.status !== "MASTERED" ? (
                              <Link
                                className="text-brand-strong border-line hover:bg-muted inline-flex min-h-8 shrink-0 items-center rounded-md border bg-white px-2.5 text-xs font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700"
                                href={`${practiceBase}${practiceBase.includes("?") ? "&" : "?"}conceptId=${encodeURIComponent(concept.conceptId)}`}
                              >
                                针对练习 →
                              </Link>
                            ) : concept.status === "MASTERED" ? (
                              <span className="shrink-0 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                                已达标
                              </span>
                            ) : null}
                          </div>
                        </li>
                      ))
                    ) : (
                      <li className="text-ink-soft text-xs">
                        本章尚无知识点。
                      </li>
                    )}
                  </ul>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : (
        <p className="bg-muted/65 text-ink-soft mt-2 rounded-xl p-5 text-sm">
          当前筛选下没有章节。完整章节共 {chapters.length}{" "}
          章，可切回「全部章节」查看。
        </p>
      )}
    </div>
  );
}
